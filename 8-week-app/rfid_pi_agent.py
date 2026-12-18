#!/usr/bin/env python3
"""
CS Performance — HYROX 2-Mat UHF RFID Raspberry Pi Edge Agent (`rfid_pi_agent.py`)
===================================================================================
Runs on a Raspberry Pi 4 / 5 (or gym laptop) connected via Ethernet/PoE to the
UHF RFID reader (`Chafon CF810` or `Impinj R700`) driving two floor mat antennas:
  - Antenna Port 1 = `OUT` Gate (Race Start + Station Exits 1..7 + Finish = 9 reads)
  - Antenna Port 2 = `IN` Gate  (Run Finishes / Station Entries 1..8     = 8 reads)

Why a Raspberry Pi at the Gates?
--------------------------------
1. Short antenna cable runs: sits right beside the reader & PoE switch between the
   OUT and IN mats (no long Ethernet cable across the gym floor to a laptop).
2. 100% Offline-Proof Spooling: every mat crossing is written immediately to a local
   SQLite database (`rfid_edge_spool.db`) on the Pi first, then synced via HTTP POST
   to `/api/hyrox/rfid/ingest` (on Render or local laptop). If gym Wi-Fi drops,
   zero reads are lost — the Pi automatically flushes buffered crossings on reconnect.
3. Peak-RSSI Crossing Detection: groups rapid tag reads during a 2.5s mat pass and
   uses the timestamp of the strongest signal (`peak_rssi_dbm`) when the shoe was
   directly over the center of the mat.

Usage Examples:
---------------
  # 1. Simulate a full 17-crossing race (9 OUT + 8 IN) against your local or Render app:
  python3 rfid_pi_agent.py --app-url http://127.0.0.1:5000 --simulate-epc E280117000000101

  # 2. Live TCP stream from Chafon CF810 / JSON line reader on Ethernet (192.168.1.190:6000):
  python3 rfid_pi_agent.py --app-url https://your-render-app.onrender.com --reader-host 192.168.1.190 --reader-port 6000
"""

import argparse
import json
import os
import socket
import sqlite3
import time
import urllib.error
import urllib.request


DEFAULT_SPOOL_DB = os.path.join(os.path.dirname(os.path.abspath(__file__)), "rfid_edge_spool.db")


def init_spool_db(db_path=DEFAULT_SPOOL_DB):
    conn = sqlite3.connect(db_path)
    conn.row_factory = sqlite3.Row
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS raw_tag_reads (
            id              INTEGER PRIMARY KEY AUTOINCREMENT,
            epc             TEXT NOT NULL,
            antenna_port    INTEGER NOT NULL,
            gate            TEXT NOT NULL,
            timestamp_ms    INTEGER NOT NULL,
            rssi_dbm        REAL,
            created_at      TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
        """
    )
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS spooled_crossings (
            id              INTEGER PRIMARY KEY AUTOINCREMENT,
            epc             TEXT NOT NULL,
            antenna_port    INTEGER NOT NULL,
            gate            TEXT NOT NULL,
            timestamp_ms    INTEGER NOT NULL,
            peak_rssi_dbm   REAL,
            read_count      INTEGER NOT NULL DEFAULT 1,
            synced          INTEGER NOT NULL DEFAULT 0,
            sync_response   TEXT NOT NULL DEFAULT '',
            created_at      TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
        """
    )
    conn.commit()
    return conn


class PeakRssiCrossingDetector:
    """
    Groups raw UHF tag reads (10-40 reads per footstep over a mat) into discrete
    gate crossings using:
      1. `window_ms` (default 2,500 ms): collects burst reads and picks the timestamp
         with the highest `rssi_dbm` (strongest signal directly over the mat).
      2. `debounce_ms` (default 12,000 ms): suppresses duplicate crossings of the same
         gate by the same chip within 12 seconds.
    """

    def __init__(self, window_ms=2500, debounce_ms=12000, same_gate_debounce_ms=None):
        self.window_ms = int(window_ms)
        self.debounce_ms = int(same_gate_debounce_ms if same_gate_debounce_ms is not None else debounce_ms)
        # Active bursts keyed by (epc, antenna_port)
        self.active_windows = {}
        # Last emitted crossing timestamp keyed by (epc, antenna_port)
        self.last_emitted_ms = {}

    @staticmethod
    def port_to_gate(antenna_port):
        return "IN" if int(antenna_port) in (2, 4) else "OUT"

    def ingest_raw_read(self, epc, antenna_port, rssi_dbm=-55.0, timestamp_ms=None):
        return self.ingest_raw_tag_read(epc, antenna_port, timestamp_ms=timestamp_ms, rssi_dbm=rssi_dbm)

    def ingest_raw_tag_read(self, epc, antenna_port, timestamp_ms=None, rssi_dbm=-55.0):
        epc_norm = str(epc or "").strip().upper()
        if not epc_norm:
            return []
        port = int(antenna_port or 1)
        now_ms = int(timestamp_ms if timestamp_ms is not None else (time.time() * 1000))
        rssi = float(rssi_dbm if rssi_dbm is not None else -60.0)

        emitted = self.flush_expired(now_ms)
        key = (epc_norm, port)

        last_done = self.last_emitted_ms.get(key)
        if last_done is not None and 0 <= (now_ms - last_done) < self.debounce_ms:
            return emitted

        win = self.active_windows.get(key)
        if win is None:
            self.active_windows[key] = {
                "epc": epc_norm,
                "antenna_port": port,
                "gate": self.port_to_gate(port),
                "first_seen_ms": now_ms,
                "last_seen_ms": now_ms,
                "peak_timestamp_ms": now_ms,
                "peak_rssi_dbm": rssi,
                "read_count": 1,
            }
        else:
            win["last_seen_ms"] = now_ms
            win["read_count"] += 1
            if rssi >= win["peak_rssi_dbm"]:
                win["peak_rssi_dbm"] = rssi
                win["peak_timestamp_ms"] = now_ms

        return emitted

    def flush_expired(self, current_ms=None, now_ms=None):
        ts = current_ms if current_ms is not None else now_ms
        now_ms = int(ts if ts is not None else (time.time() * 1000))
        ready = []
        for key in list(self.active_windows.keys()):
            win = self.active_windows[key]
            if (now_ms - win["last_seen_ms"]) >= self.window_ms:
                del self.active_windows[key]
                last_done = self.last_emitted_ms.get(key)
                if last_done is not None and 0 <= (win["peak_timestamp_ms"] - last_done) < self.debounce_ms:
                    continue
                self.last_emitted_ms[key] = win["peak_timestamp_ms"]
                ready.append({
                    "epc": win["epc"],
                    "antenna_port": win["antenna_port"],
                    "gate": win["gate"],
                    "timestamp_ms": win["peak_timestamp_ms"],
                    "peak_rssi_dbm": win["peak_rssi_dbm"],
                    "peak_rssi": win["peak_rssi_dbm"],
                    "read_count": win["read_count"],
                })
        return ready


def spool_and_sync_crossings(conn, app_url, crossings, event_id=None, enforce_min_time=True, source_device="pi-edge"):
    """Save crossings to local SQLite spool first, then flush all unsynced crossings to `/api/hyrox/rfid/ingest`."""
    for c in crossings:
        conn.execute(
            "INSERT INTO spooled_crossings (epc, antenna_port, gate, timestamp_ms, peak_rssi_dbm, read_count, synced) "
            "VALUES (?, ?, ?, ?, ?, ?, 0)",
            (
                c["epc"],
                int(c["antenna_port"]),
                c["gate"],
                int(c["timestamp_ms"]),
                float(c.get("peak_rssi_dbm") or -50.0),
                int(c.get("read_count") or 1),
            ),
        )
    conn.commit()
    return flush_unsynced_spool(conn, app_url, event_id=event_id, enforce_min_time=enforce_min_time, source_device=source_device)


def flush_unsynced_spool(conn, app_url, event_id=None, enforce_min_time=True, source_device="pi-edge"):
    pending = conn.execute(
        "SELECT * FROM spooled_crossings WHERE synced=0 ORDER BY timestamp_ms ASC, id ASC LIMIT 50"
    ).fetchall()
    if not pending:
        return {"synced": 0, "pending": 0}

    endpoint = f"{app_url.rstrip('/')}/api/hyrox/rfid/ingest"
    reads_payload = [
        {
            "epc": r["epc"],
            "antenna_port": r["antenna_port"],
            "gate": r["gate"],
            "timestamp_ms": r["timestamp_ms"],
            "peak_rssi_dbm": r["peak_rssi_dbm"],
            "read_count": r["read_count"],
            "source_device": source_device,
            "enforce_min_time": enforce_min_time,
            **({"event_id": int(event_id)} if event_id else {}),
        }
        for r in pending
    ]
    body = json.dumps({
        "event_id": int(event_id) if event_id else None,
        "enforce_min_time": enforce_min_time,
        "reads": reads_payload,
    }).encode("utf-8")

    req = urllib.request.Request(
        endpoint,
        data=body,
        headers={"Content-Type": "application/json", "Accept": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=8) as resp:
            resp_data = json.loads(resp.read().decode("utf-8", errors="replace"))
            results = resp_data.get("results") or []
            for idx, r in enumerate(pending):
                r_res = results[idx] if idx < len(results) else resp_data
                conn.execute(
                    "UPDATE spooled_crossings SET synced=1, sync_response=? WHERE id=?",
                    (json.dumps(r_res)[:500], r["id"]),
                )
            conn.commit()
            return {"synced": len(pending), "pending": 0, "response": resp_data}
    except (urllib.error.URLError, OSError) as err:
        # Offline-safe: crossings stay in local SQLite (`synced=0`) and retry on next tick!
        return {"synced": 0, "pending": len(pending), "offline_error": str(err)}


def run_simulated_17_crossings(app_url, epc, event_id=None, fast_demo=True):
    """
    Simulate all 17 UHF mat crossings (`9 OUT` + `8 IN`) for an athlete:
      1. OUT #1 (Start -> Run 1)
      2. IN  #1 (End Run 1 -> 1. SkiErg)
      3. OUT #2 (End SkiErg -> Run 2)
      ...
      16. IN #8 (End Run 8 -> 8. Wall Balls)
      17. OUT #9 (End Wall Balls -> FINISH)
    """
    conn = init_spool_db()
    base_ts = int(time.time() * 1000) - (72 * 60 * 1000)  # Start 72 mins ago so timestamps are realistic
    cur_ts = base_ts
    # Realistic 16 split durations in seconds (8 runs + 8 stations)
    split_secs = [
        265, 245,  # Run 1, SkiErg
        272, 195,  # Run 2, Sled Push
        278, 220,  # Run 3, Sled Pull
        285, 260,  # Run 4, Burpee Broad Jumps
        282, 255,  # Run 5, Row
        276, 155,  # Run 6, Farmers Carry
        288, 235,  # Run 7, Sandbag Lunges
        270, 250,  # Run 8, Wall Balls
    ]
    crossings = [
        {"epc": epc.upper(), "antenna_port": 1, "gate": "OUT", "timestamp_ms": cur_ts, "peak_rssi_dbm": -46.5, "read_count": 18}
    ]
    for idx, dur_s in enumerate(split_secs, start=1):
        cur_ts += dur_s * 1000
        port = 2 if (idx % 2 == 1) else 1
        gate = "IN" if port == 2 else "OUT"
        crossings.append({
            "epc": epc.upper(),
            "antenna_port": port,
            "gate": gate,
            "timestamp_ms": cur_ts,
            "peak_rssi_dbm": -47.0 - (idx % 4),
            "read_count": 14 + (idx % 6),
        })

    print(f"Simulating {len(crossings)} crossings (9 OUT + 8 IN) for EPC={epc} -> {app_url} ...")
    res = spool_and_sync_crossings(conn, app_url, crossings, event_id=event_id, enforce_min_time=not fast_demo)
    print(json.dumps(res, indent=2))
    return res


def main():
    parser = argparse.ArgumentParser(description="CS Performance HYROX 2-Mat RFID Raspberry Pi Edge Agent")
    parser.add_argument("--app-url", default=os.environ.get("HYROX_APP_URL", "http://127.0.0.1:5000"), help="Base URL of CS Fitness app")
    parser.add_argument("--event-id", type=int, default=None, help="Optional HYROX event_id")
    parser.add_argument("--reader-host", default=os.environ.get("RFID_READER_HOST", ""), help="Chafon CF810 / Impinj reader IP (e.g. 192.168.1.190)")
    parser.add_argument("--reader-port", type=int, default=int(os.environ.get("RFID_READER_PORT", "6000")), help="Reader TCP port")
    parser.add_argument("--simulate-epc", default="", help="Simulate a 17-crossing race for the given EPC")
    args = parser.parse_args()

    if args.simulate_epc:
        run_simulated_17_crossings(args.app_url, args.simulate_epc, event_id=args.event_id, fast_demo=False)
        return

    conn = init_spool_db()
    detector = PeakRssiCrossingDetector(window_ms=2500, debounce_ms=12000)
    print(f"[RFID Pi Edge] Local SQLite spool ready at {DEFAULT_SPOOL_DB}")
    print(f"[RFID Pi Edge] Forwarding confirmed OUT (Port 1) / IN (Port 2) crossings to {args.app_url}/api/hyrox/rfid/ingest")

    if not args.reader_host:
        print("[RFID Pi Edge] No --reader-host specified; flushing any pending spooled crossings and exiting.")
        print(json.dumps(flush_unsynced_spool(conn, args.app_url, event_id=args.event_id), indent=2))
        return

    while True:
        try:
            print(f"[RFID Pi Edge] Connecting to reader {args.reader_host}:{args.reader_port} ...")
            with socket.create_connection((args.reader_host, args.reader_port), timeout=5.0) as sock:
                sock.settimeout(0.5)
                buf = ""
                while True:
                    try:
                        chunk = sock.recv(4096)
                        if not chunk:
                            break
                        buf += chunk.decode("utf-8", errors="ignore")
                        while "\n" in buf:
                            line, buf = buf.split("\n", 1)
                            line = line.strip()
                            if not line:
                                continue
                            try:
                                pkt = json.loads(line)
                                emitted = detector.ingest_raw_tag_read(
                                    epc=pkt.get("epc"),
                                    antenna_port=pkt.get("antenna_port") or pkt.get("port") or 1,
                                    timestamp_ms=pkt.get("timestamp_ms"),
                                    rssi_dbm=pkt.get("rssi") or pkt.get("peak_rssi_dbm") or -55.0,
                                )
                                if emitted:
                                    spool_and_sync_crossings(conn, args.app_url, emitted, event_id=args.event_id)
                            except json.JSONDecodeError:
                                pass
                    except socket.timeout:
                        emitted = detector.flush_expired()
                        if emitted:
                            spool_and_sync_crossings(conn, args.app_url, emitted, event_id=args.event_id)
                        flush_unsynced_spool(conn, args.app_url, event_id=args.event_id)
        except OSError as e:
            print(f"[RFID Pi Edge] Reader connection retry in 3s ({e})")
            flush_unsynced_spool(conn, args.app_url, event_id=args.event_id)
            time.sleep(3.0)


if __name__ == "__main__":
    main()
