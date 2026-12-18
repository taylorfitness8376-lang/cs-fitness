"""Automated pytest coverage for the CS Performance HYROX Race Simulation App (/hyrox)."""


def test_landing_page_includes_hyrox_card(client):
    """Landing hub page (/) includes the 3rd card for CS Performance HYROX Race Sim."""
    resp = client.get("/")
    assert resp.status_code == 200
    html = resp.data.decode("utf-8")
    assert "CS Performance HYROX Race Sim" in html
    assert "/hyrox/admin" in html
    assert "/hyrox/judge" in html
    assert "/hyrox/tv" in html


def test_seeded_demo_events_and_divisions_matrix(client):
    """Verify default weekend event starts with zero sample data, 16-split sequence, and 9-division matrix."""
    resp = client.get("/api/hyrox/events")
    assert resp.status_code == 200
    events = resp.get_json()
    assert len(events) >= 1
    nov_event = next(e for e in events if "Nov 2026" in e["name"] or "28th" in e["name"])

    state_resp = client.get(f"/api/hyrox/events/{nov_event['id']}/state")
    assert state_resp.status_code == 200
    state = state_resp.get_json()

    # No sample/fake athletes or entries are pre-seeded
    assert state["entries"] == []

    assert len(state["splits_template"]) == 16
    assert state["splits_template"][0]["label"].startswith("Run 1")
    assert state["splits_template"][15]["station_key"] == "wall_balls"

    divisions = state["divisions"]
    assert set(divisions.keys()) == {
        "women_open",
        "women_doubles",
        "women_pro",
        "women_pro_doubles",
        "men_open",
        "men_doubles",
        "mixed_doubles",
        "men_pro",
        "men_pro_doubles",
    }
    assert divisions["men_open"]["wall_ball_target_reps"] == 100
    assert divisions["women_open"]["wall_ball_target_reps"] == 75
    assert "202 kg" in divisions["men_pro"]["stations"]["sled_push"]["prescription"]
    assert "202 kg" in divisions["men_pro_doubles"]["stations"]["sled_push"]["prescription"]
    assert "152 kg" in divisions["women_pro_doubles"]["stations"]["sled_push"]["prescription"]

    # Verify 2-day event & 1-racer-per-slot heats + weight changeover annotations
    assert state["event"]["num_days"] == 2
    heats = state["heats"]
    assert any(h.get("day_number") == 1 for h in heats)
    assert any(h.get("day_number") == 2 for h in heats)
    assert all(h.get("max_lanes") == 1 for h in heats)
    assert any(h.get("weight_change_from_prev") is True and h.get("weight_change_alert") for h in heats)


def test_event_heat_creation_and_teamup_csv_import(client):
    """Test creating a new HYROX Sim event, generating waves, and importing a TeamUp CSV."""
    sample_resp = client.get("/api/hyrox/sample-csv")
    assert sample_resp.status_code == 200
    assert "First Name,Last Name,Email" in sample_resp.data.decode("utf-8")

    ev_resp = client.post(
        "/api/hyrox/events",
        json={
            "name": "CS Performance Spring HYROX Sim",
            "event_date": "2027-03-14",
            "venue": "CS Performance Main Floor",
            "wave_interval_mins": 15,
            "lanes_per_wave": 4,
            "first_wave_time": "08:00",
            "num_waves": 3,
        },
    )
    assert ev_resp.status_code in (200, 201)
    event_id = ev_resp.get_json()["id"]

    csv_text = (
        "First Name,Last Name,Email,DOB,Division,Partner Name,Heat Time,Volunteer\n"
        "Alex,Mercer,alex@csfitness.co.uk,1993-06-15,Men Pro,,08:00,Coach Dan\n"
        "Hannah,Cole,hannah@csfitness.co.uk,1997-02-10,Women Open,,08:15,Coach Maya\n"
        "Tom,Wright,tom@csfitness.co.uk,1989-11-20,Mixed Doubles,Lucy Wright,08:30,Coach Dan\n"
    )
    imp_resp = client.post(
        f"/api/hyrox/events/{event_id}/import-csv",
        json={"csv_text": csv_text},
    )
    assert imp_resp.status_code == 200
    imp_data = imp_resp.get_json()
    assert imp_data["imported_count"] == 3

    state = client.get(f"/api/hyrox/events/{event_id}/state").get_json()
    entries = state["entries"]
    assert len(entries) == 3
    alex = next(e for e in entries if "Alex Mercer" in e["display_name"])
    assert alex["division"] == "men_pro"
    assert alex["age_category"] in ("30-34", "35-39")
    assert len(alex["splits"]) == 16
    assert len(alex["judge_pin"]) == 4


def test_volunteer_16_split_progression_undo_and_wall_balls(client):
    """Test starting an entry, advancing through all 16 splits, undo, and Wall Ball rep counter."""
    events = client.get("/api/hyrox/events").get_json()
    event_id = events[0]["id"]

    create_resp = client.post(
        f"/api/hyrox/events/{event_id}/entries",
        json={
            "display_name": "Test Racer",
            "email": "racer@csfitness.co.uk",
            "division": "men_open",
            "age_category": "30-34",
            "volunteer_name": "Volunteer Sam",
        },
    )
    assert create_resp.status_code in (200, 201)
    entry = create_resp.get_json()
    entry_id = entry["id"]

    # Lookup by Judge PIN
    pin_resp = client.post("/api/hyrox/judge/lookup", json={"judge_pin": entry["judge_pin"]})
    assert pin_resp.status_code == 200
    assert pin_resp.get_json()["entry"]["id"] == entry_id

    # Start race at t = 1,000,000 ms
    t0 = 1_000_000
    start_resp = client.post(f"/api/hyrox/entries/{entry_id}/start", json={"started_at_ms": t0, "force": True})
    assert start_resp.status_code == 200
    assert start_resp.get_json()["entry"]["status"] == "racing"

    # Advance Split 1 (Run 1: 4m 00s = 240,000ms)
    r1 = client.post(
        f"/api/hyrox/entries/{entry_id}/advance",
        json={"timestamp_ms": t0 + 240_000},
    ).get_json()["entry"]
    assert r1["completed_splits"] == 1
    assert r1["run_total_ms"] == 240_000

    # Undo Split 1
    undo_entry = client.post(f"/api/hyrox/entries/{entry_id}/undo").get_json()["entry"]
    assert undo_entry["completed_splits"] == 0
    assert (undo_entry["run_total_ms"] or 0) == 0

    # Simulate completing Splits 1..4 + accidental tap on Split 5, then Undo Last Split
    # Even if client sends explicit undone_split_index + remaining_splits, only Split 5 is cleared
    remaining_after_undo_5 = [
        {"split_index": 1, "duration_ms": 210_000, "completed_at_ms": t0 + 210_000},
        {"split_index": 2, "duration_ms": 195_000, "completed_at_ms": t0 + 405_000},
        {"split_index": 3, "duration_ms": 220_000, "completed_at_ms": t0 + 625_000},
        {"split_index": 4, "duration_ms": 180_000, "completed_at_ms": t0 + 805_000},
    ]
    adv_5 = client.post(
        f"/api/hyrox/entries/{entry_id}/advance",
        json={
            "action": "split",
            "split_index": 5,
            "duration_ms": 2_000,
            "completed_at_ms": t0 + 807_000,
            "timestamp_ms": t0 + 807_000,
            "started_at_ms": t0,
            "splits_state": remaining_after_undo_5 + [
                {"split_index": 5, "duration_ms": 2_000, "completed_at_ms": t0 + 807_000}
            ],
        },
    ).get_json()["entry"]
    assert adv_5["completed_splits"] == 5
    assert adv_5["current_split_index"] == 6

    # Undo Split 5 -> must keep Splits 1..4 intact and move back to Split 5
    undo_5 = client.post(
        f"/api/hyrox/entries/{entry_id}/undo",
        json={
            "undone_split_index": 5,
            "started_at_ms": t0,
            "remaining_splits": remaining_after_undo_5,
        },
    ).get_json()["entry"]
    assert undo_5["status"] == "racing"
    assert undo_5["completed_splits"] == 4
    assert undo_5["current_split_index"] == 5
    assert undo_5["splits"][0]["duration_ms"] == 210_000
    assert undo_5["splits"][1]["duration_ms"] == 195_000
    assert undo_5["splits"][2]["duration_ms"] == 220_000
    assert undo_5["splits"][3]["duration_ms"] == 180_000
    assert undo_5["splits"][4]["duration_ms"] is None

    # Reset back to racing at t0 with 0 splits before testing full 16-split loop
    for idx in (4, 3, 2, 1):
        u_res = client.post(
            f"/api/hyrox/entries/{entry_id}/undo",
            json={"undone_split_index": idx, "started_at_ms": t0, "remaining_splits": remaining_after_undo_5[: idx - 1]},
        ).get_json()["entry"]
        assert u_res["completed_splits"] == idx - 1

    # Complete all 16 splits sequentially
    cur_t = t0
    for idx in range(1, 17):
        cur_t += 180_000 if idx % 2 == 1 else 150_000
        adv = client.post(
            f"/api/hyrox/entries/{entry_id}/advance",
            json={"timestamp_ms": cur_t},
        ).get_json()["entry"]

    # Update Wall Ball reps
    wb_res = client.post(
        f"/api/hyrox/entries/{entry_id}/wall-balls",
        json={"delta": 100},
    ).get_json()
    assert wb_res["wall_ball_reps"] == 100
    assert adv["status"] == "finished"
    assert adv["completed_splits"] == 16
    assert adv["run_total_ms"] == 8 * 180_000
    assert adv["station_total_ms"] == 8 * 150_000
    assert adv["total_ms"] == 8 * 330_000


def test_split_corrections_and_combined_segment_splitter(client):
    """Test Race Director split corrections and splitting a combined Run+Station segment."""
    events = client.get("/api/hyrox/events").get_json()
    event_id = events[0]["id"]
    create_resp = client.post(
        f"/api/hyrox/events/{event_id}/entries",
        json={"display_name": "Split Edit Athlete", "division": "men_open"},
    )
    assert create_resp.status_code == 201
    entry_id = create_resp.get_json()["id"]

    # Edit Split 1 and add a 15s penalty
    corr_resp = client.put(
        f"/api/hyrox/entries/{entry_id}/splits",
        json={
            "splits": [{"split_index": 1, "duration_str": "03:50"}],
            "penalty_str": "00:15",
            "edited_by": "race_director",
        },
    )
    assert corr_resp.status_code == 200
    updated = corr_resp.get_json()["entry"]
    s1 = next(s for s in updated["splits"] if s["split_index"] == 1)
    assert s1["duration_ms"] == 230_000
    assert updated["penalty_ms"] == 15_000

    # Split a combined 07:30 segment across Split 1 (04:00) and Split 2 (remainder 03:30)
    comb_resp = client.put(
        f"/api/hyrox/entries/{entry_id}/splits",
        json={
            "split_combined": {
                "first_split_index": 1,
                "combined_duration_str": "07:30",
                "first_duration_str": "04:00",
            }
        },
    )
    assert comb_resp.status_code == 200
    comb_entry = comb_resp.get_json()["entry"]
    s1_after = next(s for s in comb_entry["splits"] if s["split_index"] == 1)
    s2_after = next(s for s in comb_entry["splits"] if s["split_index"] == 2)
    assert s1_after["duration_ms"] == 240_000
    assert s2_after["duration_ms"] == 210_000


def test_historical_progression_and_web_surfaces(client):
    """Verify Roxfit-Lite historical comparison across 2 sims and HTML surfaces."""
    ev1 = client.post(
        "/api/hyrox/events",
        json={"name": "Baseline Sim", "event_date": "2026-09-19", "first_wave_time": "09:00", "num_waves": 2},
    ).get_json()
    ev2 = client.post(
        "/api/hyrox/events",
        json={"name": "Second Sim", "event_date": "2026-11-28", "first_wave_time": "14:00", "num_waves": 2},
    ).get_json()

    e1 = client.post(
        f"/api/hyrox/events/{ev1['id']}/entries",
        json={"display_name": "Ewan Taylor", "email": "ewan@csfitness.co.uk", "division": "men_open"},
    ).get_json()
    client.put(
        f"/api/hyrox/entries/{e1['id']}/splits",
        json={
            "status": "finished",
            "splits": [{"split_index": i, "duration_str": "04:00"} for i in range(1, 17)],
        },
    )

    e2 = client.post(
        f"/api/hyrox/events/{ev2['id']}/entries",
        json={"display_name": "Ewan Taylor", "email": "ewan@csfitness.co.uk", "division": "men_open"},
    ).get_json()
    client.put(
        f"/api/hyrox/entries/{e2['id']}/splits",
        json={
            "status": "finished",
            "splits": [{"split_index": i, "duration_str": "03:45"} for i in range(1, 17)],
        },
    )

    state = client.get(f"/api/hyrox/events/{ev2['id']}/state").get_json()
    ewan = next(e for e in state["entries"] if "Ewan Taylor" in e["display_name"])

    assert ewan["history"] is not None
    assert ewan["history"]["sim_count"] >= 2
    assert ewan["history"]["comparison"] is not None
    assert ewan["history"]["comparison"]["total_delta_ms"] < 0
    assert ewan["avg_run_rank"] >= 1
    assert ewan["splits"][1]["roxfit_label"] == "Ski"
    assert any(s.get("is_pb") for s in ewan["splits"])

    # Surface 1: Sim Management & Race Director Console
    root_hyrox_resp = client.get("/hyrox")
    assert root_hyrox_resp.status_code == 200
    assert b"HYROX SIM \xc2\xb7 RACE DIRECTOR" in root_hyrox_resp.data
    assert b"/static/logo.jpg" in root_hyrox_resp.data

    admin_resp = client.get("/hyrox/admin")
    assert admin_resp.status_code == 200
    assert b"ATHLETES &amp; RESULTS" in admin_resp.data
    assert b"1. Event Setup" in admin_resp.data
    assert b"2. Add Athlete(s)" in admin_resp.data
    assert b"3. Event" in admin_resp.data
    assert b"Add Athlete / Pair" not in admin_resp.data
    assert b"FAST ADD ATHLETE / PAIR &amp; BULK PASTE LIST" not in admin_resp.data
    assert b"signup-groups-board" not in admin_resp.data
    assert b"DIVISION &amp; EQUIPMENT CHANGEOVER" not in admin_resp.data
    assert b'id="modal-division"' in admin_resp.data
    assert b'<option value="men_doubles">Men&#39;s Open Doubles (M Open Dbl)</option>' in admin_resp.data
    assert b'<option value="mixed_doubles">Mixed Doubles (Mixed Dbl)</option>' in admin_resp.data
    assert b'<option value="women_pro_doubles">Female Pro Doubles (F Pro Dbl)</option>' in admin_resp.data
    assert b'href="/hyrox/judge"' in admin_resp.data
    assert b'href="/hyrox/tv"' in admin_resp.data
    assert b'href="/hyrox/tv/finisher"' in admin_resp.data
    assert b'href="/"' in admin_resp.data
    assert b"CS Hub" in admin_resp.data
    assert b'href="/cms"' not in admin_resp.data
    assert b'href="/challenge"' not in admin_resp.data
    assert b"Age Category" not in admin_resp.data
    assert b"copyResultWebLink" not in admin_resp.data
    assert b"athlete@email.com" not in admin_resp.data
    assert b'id="filter-search"' not in admin_resp.data
    assert b'title="Judge Timer"' not in admin_resp.data
    assert b'title="Results &amp; Social Card"' not in admin_resp.data

    # Surface 2: Volunteer Judge App (Direct Athlete Selector + Top Run Pace Strip)
    judge_resp = client.get(f"/hyrox/judge?entry={ewan['id']}")
    assert judge_resp.status_code == 200
    assert b"Wall Ball Rep Counter" in judge_resp.data
    assert b"UNBROKEN" in judge_resp.data
    assert b"Avg Run Pace" in judge_resp.data
    assert b"Avg Per KM" in judge_resp.data
    assert b"/static/logo.jpg" in judge_resp.data
    assert b'href="/"' in judge_resp.data
    assert b"CS Hub" in judge_resp.data

    # Surface 3A: TV 1 — Live Timings TV (/hyrox/tv)
    tv_resp = client.get("/hyrox/tv")
    assert tv_resp.status_code == 200
    assert b"LIVE TIMINGS" in tv_resp.data
    assert b"START LIST" in tv_resp.data
    assert b'href="/"' in tv_resp.data
    assert b"CS Hub" in tv_resp.data
    assert b"LIVE ON-FLOOR TIMINGS" not in tv_resp.data
    assert b"Single-Screen Rolling Broadcast" not in tv_resp.data
    assert b"tv-spotlight-select" not in tv_resp.data
    assert b"TV 2: Finisher Shot" not in tv_resp.data
    assert b"/hyrox/admin" not in tv_resp.data
    assert b"/static/logo.jpg" in tv_resp.data
    assert b"DIVISION LEADERBOARD" not in tv_resp.data

    # Surface 3B: TV 2 — Results & Finisher Certificates TV (/hyrox/tv/finisher)
    tv_fin_resp = client.get(f"/hyrox/tv/finisher?entry={ewan['id']}")
    assert tv_fin_resp.status_code == 200
    assert b"/static/logo.jpg" in tv_fin_resp.data
    assert b"CS <span>FITNESS</span>" in tv_fin_resp.data
    assert b"TRAIN HARD &amp; BE SOUND" in tv_fin_resp.data
    assert b"HYROX SIM" in tv_fin_resp.data
    assert b"OFFICIAL FINISHER TIME" in tv_fin_resp.data
    assert b"Results View" in tv_fin_resp.data
    assert b"Finisher Certificate" in tv_fin_resp.data
    assert b"Auto-Cycle: Last Hour (30s)" in tv_fin_resp.data
    assert b"CYCLE_INTERVAL_MS = 30000" in tv_fin_resp.data
    assert b"LAST_HOUR_WINDOW_MS = 60 * 60 * 1000" in tv_fin_resp.data
    assert b"openCertificateForEntry" in tv_fin_resp.data
    assert b"CS Hub" in tv_fin_resp.data

    # Surface 4: Athlete Results & Social Finisher Card
    res_resp = client.get(f"/hyrox/results/{ewan['id']}")
    assert res_resp.status_code == 200
    assert b"CS FITNESS <span>HYROX SIM</span> FINISHER ANALYTICS" in res_resp.data
    assert b"SOCIAL MEDIA FINISHER SHOT" in res_resp.data
    assert b"Clean Finisher Social Shot" in res_resp.data
    assert b"Detailed 16-Split Breakdown" in res_resp.data
    assert b"/static/logo.jpg" in res_resp.data
    assert b"Train Hard &amp; Be Sound" in res_resp.data
    assert b'href="/cms"' not in res_resp.data
    assert b'href="/hyrox/admin"' not in res_resp.data
    assert b"Age Cat" not in res_resp.data

    ath_resp = client.get(f"/hyrox/athlete/{ewan['athlete_id']}")
    assert ath_resp.status_code == 200
    assert b"Ewan Taylor" in ath_resp.data


def test_simplified_entry_pair_splitting_bulk_paste_and_clear(client):
    """Test 1-line pair name splitting, auto-slot assignment, bulk paste list, and clear-entries."""
    ev_resp = client.post(
        "/api/hyrox/events/setup-weekend",
        json={"saturday_date": "2026-11-28", "sunday_date": "2026-11-29", "sync_teamup": False},
    )
    assert ev_resp.status_code in (200, 201)
    event_id = ev_resp.get_json()["event"]["id"]

    # 1. Single-line pair entry with '&' auto-splits partner and auto-assigns Group 2 (Sat 15:30)
    pair_resp = client.post(
        f"/api/hyrox/events/{event_id}/entries",
        json={"display_name": "Luke Shaw & Dan Reid", "signup_group": "male_mixed_doubles"},
    )
    assert pair_resp.status_code == 201
    pair_entry = pair_resp.get_json()
    assert pair_entry["display_name"] == "Luke Shaw"
    assert pair_entry["partner_name"] == "Dan Reid"
    assert pair_entry["division"] == "men_doubles"
    assert pair_entry["heat_day_number"] == 1
    assert pair_entry["heat_start_time"] == "15:30"

    # 2. Bulk paste list with multiple lines across formats
    bulk_resp = client.post(
        f"/api/hyrox/events/{event_id}/entries/bulk-simple",
        json={
            "division": "women_open",
            "lines_text": (
                "10:00 Hannah Millar\n"
                "Chloe Grant & Sophie Robertson | Female Doubles | 12:10 | Coach Laura\n"
                "10:20 Emma Kerr, Coach Chris\n"
            ),
        },
    )
    assert bulk_resp.status_code == 201
    bulk_data = bulk_resp.get_json()
    assert bulk_data["added_count"] == 3
    groups_map = {g["key"]: g for g in bulk_data["signup_groups"]}
    assert groups_map["male_mixed_doubles"]["count"] == 1
    assert groups_map["female_solo"]["count"] == 2
    assert groups_map["female_doubles"]["count"] == 1

    # 3. Clear all entries resets the event cleanly back to 0 entries
    clear_resp = client.post(f"/api/hyrox/events/{event_id}/clear-entries")
    assert clear_resp.status_code == 200
    assert clear_resp.get_json()["deleted_count"] == 4
    state_after = client.get(f"/api/hyrox/events/{event_id}/state").get_json()
    assert state_after["entries"] == []


def test_teamup_api_v2_sync_and_webhooks(client):
    """Test TeamUp REST API v2 config, attendance expansion sync, idempotent upsert, and webhook receiver."""
    # 1. Check status & save config
    st_resp = client.get("/api/hyrox/teamup/status")
    assert st_resp.status_code == 200
    st_data = st_resp.get_json()
    assert st_data["api_spec"]["base_url"] == "https://goteamup.com/api/v2"

    cfg_resp = client.post(
        "/api/hyrox/teamup/config",
        json={
            "api_token": "Bearer tu_m2m_test_token_12345678",
            "provider_id": "285151",
            "webhook_secret": "cs_secret_99",
        },
    )
    assert cfg_resp.status_code == 200
    cfg_json = cfg_resp.get_json()
    assert cfg_json["configured"] is True
    assert cfg_json["provider_id"] == "285151"
    assert "••••" in cfg_json["masked_token"]

    # 2. Sync a TeamUp v2 /api/v2/attendances?expand=event,customer payload into a fresh Sim event
    ev_resp = client.post(
        "/api/hyrox/events",
        json={
            "name": "CS Performance HYROX Sim — TeamUp API Sync Test",
            "event_date": "2026-12-12",
            "first_wave_time": "09:00",
            "num_waves": 2,
            "wave_interval_mins": 15,
            "lanes_per_wave": 4,
        },
    )
    event_id = ev_resp.get_json()["id"]

    teamup_v2_payload = {
        "count": 2,
        "next": None,
        "previous": None,
        "results": [
            {
                "id": 9001,
                "status": "registered",
                "customer": {
                    "id": 818974,
                    "first_name": "Rory",
                    "last_name": "MacDonald",
                    "email": "rory.macdonald@example.com",
                    "date_of_birth": "1990-06-15",
                },
                "event": {
                    "id": 14947247,
                    "name": "HYROX Sim — Men Pro Wave",
                    "local_starts_at": "2026-12-12T09:00:00",
                    "offering_type": {"id": 55, "name": "HYROX Men Pro"},
                    "instructors": [{"id": 12, "name": "Coach Chris"}],
                },
            },
            {
                "id": 9002,
                "status": "registered",
                "customer": {
                    "id": 818975,
                    "name": "Chloe & Sophie",
                    "email": "chloe.sophie@example.com",
                    "date_of_birth": "1995-03-20",
                    "custom_fields": {
                        "division": "Women Doubles",
                        "partner_name": "Sophie Robertson",
                    },
                },
                "event": {
                    "id": 14947248,
                    "name": "HYROX Sim — 09:15 Wave",
                    "starts_at": "2026-12-12T09:15:00Z",
                },
            },
        ],
    }

    sync_resp = client.post(
        f"/api/hyrox/events/{event_id}/sync-teamup",
        json=teamup_v2_payload,
    )
    assert sync_resp.status_code == 200
    sync_data = sync_resp.get_json()
    assert sync_data["synced_count"] == 2

    # Re-syncing the exact same payload should be idempotent (updates in place, still 2 entries total)
    resync_resp = client.post(
        f"/api/hyrox/events/{event_id}/sync-teamup",
        json=teamup_v2_payload,
    )
    assert resync_resp.status_code == 200
    state = client.get(f"/api/hyrox/events/{event_id}/state").get_json()
    assert len(state["entries"]) == 2
    rory = next(e for e in state["entries"] if "Rory MacDonald" in e["display_name"])
    assert rory["division"] == "men_pro"
    assert rory["age_category"] == "35-39"
    assert rory["heat_start_time"] == "09:00"
    assert rory["volunteer_name"] == "Coach Chris"

    # 3. Test TeamUp v2 Webhook receiver (with secret + TEAMUP-WEBHOOK-ID deduplication)
    bad_wh = client.post(
        f"/api/hyrox/teamup/webhook?event_id={event_id}&secret=wrong",
        json={"feed_items": []},
    )
    assert bad_wh.status_code == 403

    wh_payload = {
        "feed_items": [
            {
                "id": 501,
                "type": "event_registration.late_cancelled",
                "resources": {"customer": 818974, "event": 14947247, "business": 285151},
            }
        ]
    }
    wh_resp = client.post(
        f"/api/hyrox/teamup/webhook?event_id={event_id}&secret=cs_secret_99",
        headers={"TEAMUP-WEBHOOK-ID": "tu-wh-uuid-001"},
        json=wh_payload,
    )
    assert wh_resp.status_code == 200
    wh_json = wh_resp.get_json()
    assert wh_json["deduplicated"] is False
    assert wh_json["processed_count"] == 1

    # 4. Edit an imported single athlete to add a Doubles partner, change division, age group, volunteer, and custom 1:1 slot
    edit_resp = client.put(
        f"/api/hyrox/entries/{rory['id']}",
        json={
            "display_name": "Rory MacDonald",
            "partner_name": "Kirsty Stewart",
            "division": "mixed_doubles",
            "age_category": "40-44",
            "volunteer_name": "Coach Emma",
            "custom_slot_day": 2,
            "custom_slot_time": "09:40",
        },
    )
    assert edit_resp.status_code == 200
    edited_entry = edit_resp.get_json()
    assert edited_entry["partner_name"] == "Kirsty Stewart"
    assert edited_entry["full_display_name"] == "Rory MacDonald & Kirsty Stewart"
    assert edited_entry["division"] == "mixed_doubles"
    assert edited_entry["age_category"] == "40-44"
    assert edited_entry["volunteer_name"] == "Coach Emma"
    assert edited_entry["heat_day_number"] == 2
    assert edited_entry["heat_start_time"] == "09:40"
    assert edited_entry["partner_athlete_id"] is not None

    # Re-syncing from TeamUp should preserve the Race Director's manual Doubles partner, division, slot, and volunteer
    resync_after_edit = client.post(
        f"/api/hyrox/events/{event_id}/sync-teamup",
        json=teamup_v2_payload,
    )
    assert resync_after_edit.status_code == 200
    state_after = client.get(f"/api/hyrox/events/{event_id}/state").get_json()
    rory_after = next(e for e in state_after["entries"] if "Rory MacDonald" in e["display_name"])
    assert rory_after["partner_name"] == "Kirsty Stewart"
    assert rory_after["division"] == "mixed_doubles"
    assert rory_after["volunteer_name"] == "Coach Emma"
    assert rory_after["heat_start_time"] == "09:40"



    # Duplicate delivery with same TEAMUP-WEBHOOK-ID is deduplicated
    wh_dup = client.post(
        f"/api/hyrox/teamup/webhook?event_id={event_id}&secret=cs_secret_99",
        headers={"TEAMUP-WEBHOOK-ID": "tu-wh-uuid-001"},
        json=wh_payload,
    )
    assert wh_dup.status_code == 200
    assert wh_dup.get_json()["deduplicated"] is True

    # Verify Rory's entry was marked DNS by the late_cancelled webhook
    state_after = client.get(f"/api/hyrox/events/{event_id}/state").get_json()
    rory_after = next(e for e in state_after["entries"] if "Rory MacDonald" in e["display_name"])
    assert rory_after["status"] == "dns"

    # 4. Verify SSL CERTIFICATE_VERIFY_FAILED fallback on macOS Python framework builds
    import io
    import ssl
    import urllib.error
    import urllib.request
    from unittest.mock import patch

    calls = []

    class _DummyResp:
        def __enter__(self):
            return self
        def __exit__(self, *args):
            pass
        def read(self):
            return b'{"name": "CS Performance HYROX", "scoped_providers": [{"id": 285151, "name": "CS Performance"}]}'

    def _fake_urlopen(req, timeout=15, context=None):
        calls.append(req.headers.get("Authorization"))
        if len(calls) == 1:
            raise urllib.error.URLError(ssl.SSLCertVerificationError(1, "[SSL: CERTIFICATE_VERIFY_FAILED] certificate verify failed"))
        return _DummyResp()

    with patch.object(urllib.request, "urlopen", side_effect=_fake_urlopen):
        test_resp = client.post("/api/hyrox/teamup/test", json={"api_token": "tu_test_ssl_fallback_token"})
        assert test_resp.status_code == 200
        tdata = test_resp.get_json()
        assert tdata["ok"] is True
        assert tdata["provider_id"] == "285151"
        assert len(calls) == 2

    # 5. Verify PWA manifest & pre-hydrated instant Judge UI
    manifest_resp = client.get("/hyrox/manifest.json")
    assert manifest_resp.status_code == 200
    assert manifest_resp.get_json()["display"] == "standalone"

    judge_resp = client.get(f"/hyrox/judge?entry={rory_after['id']}")
    assert judge_resp.status_code == 200
    judge_html = judge_resp.get_data(as_text=True)
    assert "initialEntryData" in judge_html
    assert "toggleFocusLock" in judge_html
    assert "handleFastTap" in judge_html
    assert "Judging &amp; Athlete Briefing — Iron Works" in judge_html

    idx_clocks = judge_html.index('class="clocks-grid"')
    idx_slider = judge_html.index('id="start-slider-wrap"')
    idx_btn = judge_html.index('id="primary-action-btn"')
    idx_presc = judge_html.index('id="presc-card"')
    idx_undo = judge_html.index('id="undo-btn"')
    idx_run_pace = judge_html.index('id="run-telemetry-strip"')
    idx_notes = judge_html.index('id="judge-notes-card"')
    assert idx_clocks < idx_slider < idx_btn < idx_presc < idx_undo < idx_run_pace < idx_notes
    assert 'id="start-slider-input"' in judge_html
    assert "initSliderTouchAndPointer" in judge_html
    assert 'id="judge-splits-container"' not in judge_html
    assert 'id="results-link"' not in judge_html
    assert 'id="judge-notes-input"' in judge_html
    assert 'maxlength="400"' in judge_html
    assert 'id="countdown-cancel-btn"' in judge_html
    assert "SLIDE TO START RACE" in judge_html
    assert "SLIDE TO COMPLETE" in judge_html
    assert "SLIDE TO FINISH WALL BALLS" in judge_html
    assert "triggerStartCountdown" in judge_html
    assert "triggerSliderAction" in judge_html
    assert "tap-btn-well" in judge_html
    assert "btn-theme-green" in judge_html

    admin_html = client.get("/hyrox/admin").get_data(as_text=True)
    assert "saveAllInlineRows" in admin_html
    assert 'href="/hyrox/results/${e.id}"' in admin_html
    assert "Results &amp; Card" in admin_html
    assert "✏️ Splits" not in admin_html
    assert "onInlineHeatChange" in admin_html
    assert "onInlineDivisionChange" in admin_html
    assert "btn-save-all-inline" in admin_html
    assert "openStartListModal" in admin_html
    assert "downloadStartListPng" in admin_html
    assert "copyStartListWhatsApp" in admin_html
    assert "shareStartListWhatsApp" in admin_html
    assert "toggleStartListCleanMode" in admin_html

    sl_resp = client.get("/hyrox/start-list")
    assert sl_resp.status_code == 200
    assert "start-list-capture-card" in sl_resp.get_data(as_text=True)


def test_open_slots_allow_both_divisions_on_either_day_without_changing_existing_entries(client, app):
    event = client.post("/api/hyrox/events", json={
        "name": "Small sim", "event_date": "2026-12-19", "end_date": "2026-12-20",
        "num_days": 2, "num_waves": 0,
    }).get_json()
    event_id = event["id"]
    response = client.post(f"/api/hyrox/events/{event_id}/open-slots", json={"interval_mins": 5})
    assert response.status_code == 201
    state = client.get(f"/api/hyrox/events/{event_id}/state").get_json()
    heats = state["heats"]
    for day in (1, 2):
        day_heats = [h for h in heats if h["day_number"] == day]
        assert len(day_heats) == 97
        assert day_heats[0]["start_time"] == "08:00"
        assert day_heats[-1]["start_time"] == "16:00"
        assert all(not h["division_block"] for h in day_heats)

    noon = next(h for h in heats if h["day_number"] == 1 and h["start_time"] == "12:00")
    assert noon["max_lanes"] >= 2
    for name, division in (("Runner One", "men_open"), ("Runner Two", "women_open")):
        entry = client.post(f"/api/hyrox/events/{event_id}/entries", json={
            "display_name": name, "division": division, "heat_id": noon["id"],
        })
        assert entry.status_code == 201
        assert entry.get_json()["heat_id"] == noon["id"]

    again = client.post(f"/api/hyrox/events/{event_id}/open-slots", json={"interval_mins": 5})
    assert again.get_json()["created_count"] == 0
    after = client.get(f"/api/hyrox/events/{event_id}/state").get_json()
    assert len(after["heats"]) == len(heats)
    assert len([e for e in after["entries"] if e["heat_id"] == noon["id"]]) == 2
    assert after["event"]["name"] == "Small sim"

    from database import get_db
    from hyrox import _assign_weekend_group_slot
    with app.app_context():
        mapped = {"display_name": "Runner Two", "division": "women_open"}
        _assign_weekend_group_slot(get_db(), event_id, mapped)
        assert mapped["heat_id"] == noon["id"]


def test_open_slots_single_day_and_invalid_interval(client):
    event = client.post("/api/hyrox/events", json={
        "name": "One day", "event_date": "2026-12-19", "num_days": 1,
        "num_waves": 1, "first_wave_time": "12:00",
    }).get_json()
    url = f"/api/hyrox/events/{event['id']}/open-slots"
    assert client.post(url, json={"interval_mins": 0}).status_code == 400
    before = client.get(f"/api/hyrox/events/{event['id']}/state").get_json()["heats"]
    response = client.post(url, json={"interval_mins": 5})
    assert response.status_code == 201
    slots = client.get(f"/api/hyrox/events/{event['id']}/state").get_json()["heats"]
    assert len(slots) == 97
    assert all(slot["day_number"] == 1 for slot in slots)
    assert next(slot for slot in slots if slot["start_time"] == "12:00")["id"] == before[0]["id"]


def test_custom_slot_windows_feb_2026_sim_and_auto_bibs(client):
    """Test custom 2-day event slot windows, loading the Feb 7-8 2026 Sim (72 entries), and auto-bibs."""
    # 1. Custom 2 full days (08:00-17:00 @ 30m interval = 19 slots per day = 38 heats total)
    full_days_resp = client.post(
        "/api/hyrox/events/setup-weekend",
        json={
            "name": "CS Fitness Glasgow 2-Day Sim",
            "saturday_date": "2026-10-10",
            "sunday_date": "2026-10-11",
            "day1_start": "08:00",
            "day1_end": "17:00",
            "day2_start": "08:00",
            "day2_end": "17:00",
            "interval_mins": 30,
            "sync_teamup": False,
        },
    )
    assert full_days_resp.status_code in (200, 201)
    fd_data = full_days_resp.get_json()
    assert fd_data["ok"] is True
    assert fd_data["heats_total_count"] == 38
    slots = client.get(f"/api/hyrox/events/{fd_data['event']['id']}/state").get_json()["heats"]
    assert all(not slot["division_block"] and slot["max_lanes"] == 2 for slot in slots)

    # 2. Load the real Feb 7-8, 2026 HYROX Sim roster (72 entries: 36 Sat + 36 Sun)
    feb_resp = client.post("/api/hyrox/events/load-feb-2026-sim")
    assert feb_resp.status_code in (200, 201)
    feb_data = feb_resp.get_json()
    assert feb_data["ok"] is True
    assert feb_data["entries_count"] == 72
    feb_ev_id = feb_data["event"]["id"]

    feb_state = client.get(f"/api/hyrox/events/{feb_ev_id}/state").get_json()
    assert len(feb_state["entries"]) == 72
    assert "Iron Works (Aesthetics room)" in feb_state["judging_briefing"]
    own_judges = [e for e in feb_state["entries"] if e["volunteer_name"] == "Own Judge"]
    assert len(own_judges) == 5

    # 3. Auto-number bibs per category block
    bib_resp = client.post(f"/api/hyrox/events/{feb_ev_id}/auto-bibs")
    assert bib_resp.status_code == 200
    assert bib_resp.get_json()["updated_count"] == 72


def test_weekend_sat28_sun29_four_group_signups_and_setup(client):
    """
    Verify Saturday 28th (14:00-17:00) & Sunday 29th (10:00-14:00) 4-group TeamUp sign-up
    classification, morning class exclusion, and 1:1 staggered slot assignment:
      1. Male Solo (Sat 14:00-15:20)
      2. Male Doubles / Mixed Doubles (Sat 15:30-16:50)
      3. Female Solo (Sun 10:00-11:50)
      4. Female Doubles (Sun 12:00-13:50)
    """
    sample_attendances = [
        # Regular morning classes on Sat 28th & Sun 29th that should be excluded
        {
            "id": 9101,
            "status": "registered",
            "customer": {"id": 801, "first_name": "Early", "last_name": "Riser", "email": "early@example.com"},
            "event": {
                "id": 701,
                "name": "05:30 Thresholds",
                "starts_at": "2026-11-28T05:30:00Z",
                "offering_type": {"name": "05:30 Thresholds"},
            },
        },
        {
            "id": 9102,
            "status": "registered",
            "customer": {"id": 802, "first_name": "Junior", "last_name": "Kid", "email": "kid@example.com"},
            "event": {
                "id": 702,
                "name": "Hyrox Youngstars specific training (age 8-16)",
                "starts_at": "2026-11-28T10:45:00Z",
                "offering_type": {"name": "Hyrox Youngstars specific training (age 8-16)"},
            },
        },
        {
            "id": 9103,
            "status": "registered",
            "customer": {"id": 803, "first_name": "Sunday", "last_name": "Early", "email": "sunearly@example.com"},
            "event": {
                "id": 703,
                "name": "Hyrox Specific Training",
                "starts_at": "2026-11-29T07:00:00Z",
                "offering_type": {"name": "Hyrox Specific Training"},
            },
        },
        # Group 1: Male Solo (Saturday 28th 14:00-17:00)
        {
            "id": 9201,
            "status": "registered",
            "customer": {"id": 811, "first_name": "Callum", "last_name": "Boyd", "email": "callum@example.com", "gender": "M"},
            "event": {
                "id": 711,
                "name": "HYROX Simulation — Male Solo",
                "starts_at": "2026-11-28T14:00:00Z",
                "offering_type": {"name": "HYROX Simulation — Male Solo"},
            },
        },
        # Group 2: Male Doubles & Mixed Doubles (Saturday 28th 14:00-17:00)
        {
            "id": 9202,
            "status": "registered",
            "notes": "Partner: Dan Reid",
            "customer": {"id": 812, "first_name": "Luke", "last_name": "Shaw", "email": "luke@example.com", "gender": "M"},
            "event": {
                "id": 712,
                "name": "HYROX Simulation — Male Pairs",
                "starts_at": "2026-11-28T15:30:00Z",
                "offering_type": {"name": "HYROX Simulation — Male Doubles"},
            },
        },
        {
            "id": 9203,
            "status": "registered",
            "notes": "Partner: Chloe Grant (Mixed Doubles)",
            "customer": {"id": 813, "first_name": "Sam", "last_name": "Kerr", "email": "sam@example.com"},
            "event": {
                "id": 713,
                "name": "HYROX Simulation — Mixed Doubles",
                "starts_at": "2026-11-28T16:00:00Z",
                "offering_type": {"name": "HYROX Simulation — Mixed Doubles"},
            },
        },
        # Group 3: Female Solo (Sunday 29th 10:00-14:00)
        {
            "id": 9204,
            "status": "registered",
            "customer": {"id": 814, "first_name": "Hannah", "last_name": "Millar", "email": "hannah@example.com", "gender": "F"},
            "event": {
                "id": 714,
                "name": "HYROX Simulation — Female Solo",
                "starts_at": "2026-11-29T10:00:00Z",
                "offering_type": {"name": "HYROX Simulation — Female Solo"},
            },
        },
        # Group 4: Female Doubles (Sunday 29th 10:00-14:00)
        {
            "id": 9205,
            "status": "registered",
            "notes": "Partner: Isla Vance",
            "customer": {"id": 815, "first_name": "Megan", "last_name": "Ross", "email": "megan@example.com", "gender": "F"},
            "event": {
                "id": 715,
                "name": "HYROX Simulation — Female Pairs",
                "starts_at": "2026-11-29T12:00:00Z",
                "offering_type": {"name": "HYROX Simulation — Female Pairs"},
            },
        },
    ]

    # 1. Preview sign-ups via POST /api/hyrox/teamup/signups
    prev_res = client.post(
        "/api/hyrox/teamup/signups",
        json={
            "saturday_date": "2026-11-28",
            "sunday_date": "2026-11-29",
            "attendances": sample_attendances,
        },
    )
    assert prev_res.status_code == 200
    prev_data = prev_res.get_json()
    assert prev_data["ok"] is True
    # Only the 5 HYROX weekend entries should be kept (morning non-sim classes excluded)
    assert prev_data["total_signups"] == 5
    groups_by_key = {g["key"]: g for g in prev_data["signup_groups"]}
    assert groups_by_key["male_solo"]["count"] == 1
    assert groups_by_key["male_mixed_doubles"]["count"] == 2
    assert groups_by_key["female_solo"]["count"] == 1
    assert groups_by_key["female_doubles"]["count"] == 1

    # 2. Setup the Saturday 28th & Sunday 29th event + import sign-ups into 1:1 slots
    setup_res = client.post(
        "/api/hyrox/events/setup-weekend",
        json={
            "name": "CS Performance HYROX — Sat 28th & Sun 29th",
            "saturday_date": "2026-11-28",
            "sunday_date": "2026-11-29",
            "interval_mins": 10,
            "force_new": True,
            "attendances": sample_attendances,
        },
    )
    assert setup_res.status_code in (200, 201)
    sdata = setup_res.get_json()
    assert sdata["ok"] is True
    assert sdata["saturday_date"] == "2026-11-28"
    assert sdata["sunday_date"] == "2026-11-29"
    assert sdata["synced_count"] == 5

    entries_by_name = {e["display_name"]: e for e in sdata["entries"]}
    assert entries_by_name["Callum Boyd"]["signup_group"] == "male_solo"
    assert entries_by_name["Callum Boyd"]["heat_day_number"] == 1
    assert entries_by_name["Callum Boyd"]["heat_start_time"] == "14:00"

    assert entries_by_name["Luke Shaw"]["signup_group"] == "male_mixed_doubles"
    assert entries_by_name["Luke Shaw"]["division"] == "men_doubles"
    assert entries_by_name["Luke Shaw"]["heat_day_number"] == 1
    assert entries_by_name["Luke Shaw"]["heat_start_time"] == "15:30"

    assert entries_by_name["Sam Kerr"]["signup_group"] == "male_mixed_doubles"
    assert entries_by_name["Sam Kerr"]["division"] == "mixed_doubles"
    assert entries_by_name["Sam Kerr"]["heat_day_number"] == 1
    assert entries_by_name["Sam Kerr"]["heat_start_time"] == "15:40"

    assert entries_by_name["Hannah Millar"]["signup_group"] == "female_solo"
    assert entries_by_name["Hannah Millar"]["heat_day_number"] == 2
    assert entries_by_name["Hannah Millar"]["heat_start_time"] == "10:00"

    assert entries_by_name["Megan Ross"]["signup_group"] == "female_doubles"
    assert entries_by_name["Megan Ross"]["division"] == "women_doubles"
    assert entries_by_name["Megan Ross"]["heat_day_number"] == 2
    assert entries_by_name["Megan Ross"]["heat_start_time"] == "12:00"


def test_teamup_real_event_names_and_sync_filters_regular_classes(client):
    """
    Verify that `/api/hyrox/events/<id>/sync-teamup` filters out regular gym classes
    ('Hot Strength & Ergs', 'Hyrox Youngstars specific training (age 8-16)', 'Thresholds')
    and accurately sorts CS Fitness's exact TeamUp class names into the 4 groups:
      - Sat 'Hyrox simulation solo' (even with shared offering 'Hyrox simulation solo males ,solo woman pro & female pro double') -> 1. Male Solo
      - Sat 'Hyrox simulation doubles male and mixed doubles' -> 2. Male Doubles / Mixed Doubles
      - Sun 'Hyrox simulations female open solo' & Sun 'Hyrox simulation solo' -> 3. Female Solo
      - Sun 'Hyrox simulations female open doubles' & Sun 'Hyrox simulation doubles' -> 4. Female Doubles
    """
    events = client.get("/api/hyrox/events").get_json()
    event_id = events[0]["id"]

    real_weekend_payload = {
        "results": [
            # Regular Saturday morning classes that previously inflated count to 45 (must be skipped!)
            {
                "id": 9901,
                "status": "registered",
                "customer": {"id": 501, "first_name": "Eilidh", "last_name": "Mcmanus", "gender": "F"},
                "event": {
                    "id": 111112517,
                    "name": "Hot Strength & Ergs",
                    "starts_at": "2026-11-28T09:30:00Z",
                    "offering_type": {"name": "Hot Strength & Ergs"},
                },
            },
            {
                "id": 9902,
                "status": "registered",
                "customer": {"id": 502, "first_name": "Young", "last_name": "Athlete"},
                "event": {
                    "id": 104498152,
                    "name": "Hyrox Youngstars specific training (age 8-16)",
                    "starts_at": "2026-11-28T10:45:00Z",
                },
            },
            # Saturday 14:00 Group 1: Hyrox simulation solo (with misleading shared offering_type name)
            {
                "id": 9903,
                "status": "registered",
                "customer": {"id": 503, "first_name": "Lucas", "last_name": "Kane"},
                "event": {
                    "id": 112225965,
                    "name": "Hyrox simulation solo",
                    "starts_at": "2026-11-28T14:00:00Z",
                    "offering_type": {"name": "Hyrox simulation solo males ,solo woman pro & female pro double"},
                },
            },
            # Saturday 14:00 Group 2: Hyrox simulation doubles male and mixed doubles
            {
                "id": 9904,
                "status": "registered",
                "customer": {"id": 501, "first_name": "Eilidh", "last_name": "Mcmanus", "gender": "F"},
                "event": {
                    "id": 112228753,
                    "name": "Hyrox simulation doubles male and mixed doubles",
                    "starts_at": "2026-11-28T14:00:00Z",
                    "offering_type": {"name": "Hyrox simulation doubles male and mixed doubles"},
                },
            },
            {
                "id": 9905,
                "status": "registered",
                "customer": {"id": 504, "first_name": "Ewan", "last_name": "Stewart", "gender": "M"},
                "event": {
                    "id": 112228753,
                    "name": "Hyrox simulation doubles male and mixed doubles",
                    "starts_at": "2026-11-28T14:00:00Z",
                    "offering_type": {"name": "Hyrox simulation doubles male and mixed doubles"},
                },
            },
            # Sunday 10:00 Group 3: Hyrox simulations female open solo + Sunday Hyrox simulation solo
            {
                "id": 9906,
                "status": "registered",
                "customer": {"id": 505, "first_name": "Eve", "last_name": "Cunningham", "gender": "F"},
                "event": {
                    "id": 112228742,
                    "name": "Hyrox simulations female open solo",
                    "starts_at": "2026-11-29T10:00:00Z",
                    "offering_type": {"name": "Hyrox simulations female open solo"},
                },
            },
            {
                "id": 9907,
                "status": "registered",
                "customer": {"id": 506, "first_name": "Ava", "last_name": "Stewart"},
                "event": {
                    "id": 112226190,
                    "name": "Hyrox simulation solo",
                    "starts_at": "2026-11-29T10:00:00Z",
                    "offering_type": {"name": "Hyrox simulation solo males ,solo woman pro & female pro double"},
                },
            },
            # Sunday 10:00 Group 4: Hyrox simulations female open doubles + Sunday Hyrox simulation doubles
            {
                "id": 9908,
                "status": "registered",
                "customer": {"id": 507, "first_name": "Claire", "last_name": "Robertson"},
                "event": {
                    "id": 112228735,
                    "name": "Hyrox simulations female open doubles",
                    "starts_at": "2026-11-29T10:00:00Z",
                    "offering_type": {"name": "Hyrox simulations female open doubles"},
                },
            },
        ]
    }

    sync_res = client.post(f"/api/hyrox/events/{event_id}/sync-teamup", json=real_weekend_payload)
    assert sync_res.status_code == 200
    sync_json = sync_res.get_json()
    assert sync_json["synced_count"] == 6
    assert sync_json["skipped_count"] == 2

    groups = {g["key"]: g for g in sync_json["signup_groups"]}
    assert groups["male_solo"]["count"] == 1
    assert groups["male_solo"]["entries"][0]["display_name"] == "Lucas Kane"
    assert groups["male_solo"]["entries"][0]["teamup_event_name"] == "Hyrox simulation solo"

    assert groups["male_mixed_doubles"]["count"] == 2
    dbl_by_name = {e["display_name"]: e for e in groups["male_mixed_doubles"]["entries"]}
    assert dbl_by_name["Eilidh Mcmanus"]["division"] == "mixed_doubles"
    assert dbl_by_name["Eilidh Mcmanus"]["partner_name"] == "Jax Stevenson"
    assert dbl_by_name["Ewan Stewart"]["division"] == "men_doubles"
    assert dbl_by_name["Ewan Stewart"]["partner_name"] == "Ewan Taylor"

    assert groups["female_solo"]["count"] == 2
    fsolo_names = {e["display_name"] for e in groups["female_solo"]["entries"]}
    assert fsolo_names == {"Eve Cunningham", "Ava Stewart"}

    assert groups["female_doubles"]["count"] == 1
    assert groups["female_doubles"]["entries"][0]["display_name"] == "Claire Robertson"
    assert groups["female_doubles"]["entries"][0]["division"] == "women_doubles"


def test_confirmed_13_road_to_glasgow_signups_enrichment(client):
    """
    Verify all 13 confirmed Saturday 28th & Sunday 29th HYROX Sim sign-ups
    cross-referenced with Road to Glasgow are enriched with the exact partners,
    divisions, and 4-group assignments.
    """
    events_res = client.get("/api/hyrox/events").get_json()
    event_id = events_res[0]["id"]

    apply_res = client.post(f"/api/hyrox/events/{event_id}/apply-road-to-glasgow")
    assert apply_res.status_code == 200
    apply_json = apply_res.get_json()
    assert apply_json["ok"] is True
    assert apply_json["seeded_count"] == 13

    entries = apply_json["entries"]
    assert len(entries) == 13
    by_name = {e["display_name"]: e for e in entries}

    # 1-3: Group 1 — Male Solo Open (Saturday 28th)
    for solo_male in ("Lucas Kane", "Ross Martin", "Scott Firth"):
        assert by_name[solo_male]["division"] == "men_open"
        assert by_name[solo_male]["partner_name"] == ""
        assert by_name[solo_male]["signup_group"] == "male_solo"
    assert by_name["Lucas Kane"]["volunteer_name"] == "Danielle"
    assert by_name["Lucas Kane"]["heat_start_time"] == "14:00"
    assert by_name["Ross Martin"]["volunteer_name"] == "Connie"
    assert by_name["Ross Martin"]["heat_start_time"] == "14:00"
    assert by_name["Scott Firth"]["volunteer_name"] == "Hannah"
    assert by_name["Scott Firth"]["heat_start_time"] == "14:00"

    # 4-9: Group 2 — Male Doubles / Mixed Doubles (Saturday 28th) + Joe Wardle Solo
    assert by_name["Eilidh Mcmanus"]["division"] == "mixed_doubles"
    assert by_name["Eilidh Mcmanus"]["partner_name"] == "Jax Stevenson"
    assert by_name["Eilidh Mcmanus"]["volunteer_name"] == "Joely"
    assert by_name["Eilidh Mcmanus"]["heat_start_time"] == "14:20"
    assert by_name["Eilidh Mcmanus"]["signup_group"] == "male_mixed_doubles"

    assert by_name["Ewan Stewart"]["division"] == "men_doubles"
    assert by_name["Ewan Stewart"]["partner_name"] == "Ewan Taylor"
    assert by_name["Ewan Stewart"]["volunteer_name"] == "Ross Crombie"
    assert by_name["Ewan Stewart"]["heat_start_time"] == "14:45"
    assert by_name["Ewan Stewart"]["signup_group"] == "male_mixed_doubles"

    assert by_name["Keiran Jackson"]["division"] == "men_doubles"
    assert by_name["Keiran Jackson"]["partner_name"] == "Ricky Simpson"
    assert by_name["Keiran Jackson"]["volunteer_name"] == "Katie Sharkey"
    assert by_name["Keiran Jackson"]["heat_start_time"] == "14:25"
    assert by_name["Keiran Jackson"]["signup_group"] == "male_mixed_doubles"

    assert by_name["Scott McDonald"]["division"] == "men_doubles"
    assert by_name["Scott McDonald"]["partner_name"] == "Liam Blair"
    assert by_name["Scott McDonald"]["volunteer_name"] == "Robert Myler"
    assert by_name["Scott McDonald"]["heat_start_time"] == "14:30"
    assert by_name["Scott McDonald"]["signup_group"] == "male_mixed_doubles"

    assert by_name["Steven Rosie"]["division"] == "mixed_doubles"
    assert by_name["Steven Rosie"]["partner_name"] == "Fiona Sharp"
    assert by_name["Steven Rosie"]["volunteer_name"] == "Allen Gibson"
    assert by_name["Steven Rosie"]["heat_start_time"] == "14:35"
    assert by_name["Steven Rosie"]["signup_group"] == "male_mixed_doubles"

    assert by_name["Joe Wardle"]["division"] == "men_open"
    assert by_name["Joe Wardle"]["partner_name"] == ""
    assert by_name["Joe Wardle"]["volunteer_name"] == "Jamie"
    assert by_name["Joe Wardle"]["heat_start_time"] == "14:40"
    assert by_name["Joe Wardle"]["notes"] == ""
    assert by_name["Joe Wardle"]["signup_group"] == "male_solo"

    # Verify editing an entry (e.g. changing Doubles -> Solo and changing time slot) persists across requests without reverting
    state_before = client.get(f"/api/hyrox/events/{event_id}/state").get_json()
    heats = state_before["heats"]
    target_heat = next(h for h in heats if h["start_time"] == "14:25" and int(h.get("day_number") or 1) == 1)
    keiran = by_name["Keiran Jackson"]
    edit_res = client.put(
        f"/api/hyrox/entries/{keiran['id']}",
        json={
            "division": "men_open",
            "display_name": "Keiran Jackson & Ricky Simpson",
            "heat_id": target_heat["id"],
            "volunteer_name": "Coach Sarah",
        },
    )
    assert edit_res.status_code == 200
    edited = edit_res.get_json()
    assert edited["division"] == "men_open"
    assert edited["partner_name"] == ""
    assert edited["full_display_name"] == "Keiran Jackson"
    assert edited["heat_id"] == target_heat["id"]
    assert edited["heat_start_time"] == "14:25"

    # Subsequent splits save + state fetch must NOT revert division, partner_name, or heat_id
    splits_res = client.put(
        f"/api/hyrox/entries/{keiran['id']}/splits",
        json={"splits": [], "status": "scheduled", "penalty_str": "00:00", "wall_ball_reps": 0},
    )
    assert splits_res.status_code == 200
    state_after = client.get(f"/api/hyrox/events/{event_id}/state").get_json()
    keiran_after = next(e for e in state_after["entries"] if e["id"] == keiran["id"])
    assert keiran_after["division"] == "men_open"
    assert keiran_after["partner_name"] == ""
    assert keiran_after["full_display_name"] == "Keiran Jackson"
    assert keiran_after["heat_id"] == target_heat["id"]
    assert keiran_after["heat_start_time"] == "14:25"

    # Verify batch-update endpoint saves multiple inline row edits in one transaction
    lucas_entry = by_name["Lucas Kane"]
    ross_entry = by_name["Ross Martin"]
    batch_res = client.post(
        "/api/hyrox/entries/batch-update",
        json={
            "updates": [
                {
                    "id": lucas_entry["id"],
                    "heat_id": lucas_entry["heat_id"],
                    "display_name": "Lucas Kane",
                    "partner_name": "",
                    "division": "men_open",
                    "volunteer_name": "Volunteer Alpha",
                },
                {
                    "id": ross_entry["id"],
                    "heat_id": ross_entry["heat_id"],
                    "display_name": "Ross Martin",
                    "partner_name": "",
                    "division": "men_open",
                    "volunteer_name": "Volunteer Beta",
                },
            ]
        },
    )
    assert batch_res.status_code == 200
    assert batch_res.get_json()["updated_count"] == 2
    state_batch = client.get(f"/api/hyrox/events/{event_id}/state").get_json()
    lucas_after = next(e for e in state_batch["entries"] if e["id"] == lucas_entry["id"])
    ross_after = next(e for e in state_batch["entries"] if e["id"] == ross_entry["id"])
    assert lucas_after["volunteer_name"] == "Volunteer Alpha"
    assert ross_after["volunteer_name"] == "Volunteer Beta"

    # 10-13: Group 3 — Female Solo Open (Sunday 29th)
    for solo_female in ("Eve Cunningham", "Joanne Campbell", "Lesley Anne Cooper", "Ava Stewart"):
        assert by_name[solo_female]["division"] == "women_open"
        assert by_name[solo_female]["partner_name"] == ""
        assert by_name[solo_female]["notes"] == ""
        assert by_name[solo_female]["signup_group"] == "female_solo"
    assert by_name["Eve Cunningham"]["volunteer_name"] == "Sheryl"
    assert by_name["Eve Cunningham"]["heat_start_time"] == "10:00"
    assert by_name["Joanne Campbell"]["volunteer_name"] == "Eilidh"
    assert by_name["Joanne Campbell"]["heat_start_time"] == "10:05"
    assert by_name["Lesley Anne Cooper"]["volunteer_name"] == "Scott McDonald"
    assert by_name["Lesley Anne Cooper"]["heat_start_time"] == "10:10"
    assert by_name["Ava Stewart"]["volunteer_name"] == "Allen Gibson"
    assert by_name["Ava Stewart"]["heat_start_time"] == "10:15"

    # Also verify that _restore_screenshot_volunteers_and_slots (include_additional=True)
    # seeds/restores the 14th entry from the screenshot: Louise Menealy & Louise (Sun 10:20, women_doubles, Volunteer Jamie)
    restore_res = client.post(
        f"/api/hyrox/events/{event_id}/apply-road-to-glasgow",
        json={"include_additional": True},
    )
    assert restore_res.status_code == 200
    state_restored = restore_res.get_json()
    assert state_restored["seeded_count"] == 14
    by_restored_name = {e["display_name"]: e for e in state_restored["entries"]}
    assert "Louise Menealy" in by_restored_name
    assert by_restored_name["Louise Menealy"]["partner_name"] == "Louise"
    assert by_restored_name["Louise Menealy"]["division"] == "women_doubles"
    assert by_restored_name["Louise Menealy"]["volunteer_name"] == "Jamie"
    assert by_restored_name["Louise Menealy"]["heat_start_time"] == "10:20"

    # Verify the 4-Athlete Sim Test Lab UI and batch mock API
    sim_page = client.get(f"/hyrox/sim-test?event_id={event_id}")
    assert sim_page.status_code == 200
    sim_html = sim_page.get_data(as_text=True)
    assert "4-ATHLETE SIM TEST LAB" in sim_html
    assert "judge-frame-0" in sim_html
    assert "judge-frame-3" in sim_html
    assert "tv-preview-frame" in sim_html
    assert "runSimBatchAction" in sim_html

    four_solo_ids = [
        by_restored_name["Lucas Kane"]["id"],
        by_restored_name["Ross Martin"]["id"],
        by_restored_name["Scott Firth"]["id"],
        by_restored_name["Joe Wardle"]["id"],
    ]

    # 1. Start all 4 solo athletes simultaneously
    res_start = client.post(
        f"/api/hyrox/events/{event_id}/sim-test",
        json={"action": "start_all", "entry_ids": four_solo_ids},
    )
    assert res_start.status_code == 200
    started_entries = res_start.get_json()["entries"]
    assert len(started_entries) == 4
    assert all(e["status"] == "racing" and e["completed_splits"] == 0 for e in started_entries)

    # 2. Advance all 4 by +1 split
    res_adv = client.post(
        f"/api/hyrox/events/{event_id}/sim-test",
        json={"action": "advance_all", "entry_ids": four_solo_ids},
    )
    assert res_adv.status_code == 200
    adv_entries = res_adv.get_json()["entries"]
    assert all(e["status"] == "racing" and e["completed_splits"] == 1 for e in adv_entries)

    # 3. Mock mid-race staggered stages (3, 6, 9, 15 completed splits)
    res_mid = client.post(
        f"/api/hyrox/events/{event_id}/sim-test",
        json={"action": "staggered_stages", "entry_ids": four_solo_ids},
    )
    assert res_mid.status_code == 200
    mid_entries = res_mid.get_json()["entries"]
    assert [e["completed_splits"] for e in mid_entries] == [3, 6, 9, 15]
    assert mid_entries[3]["wall_ball_reps"] == 45

    # 4. Reset all 4 back to clean scheduled state (00:00)
    res_rst = client.post(
        f"/api/hyrox/events/{event_id}/sim-test",
        json={"action": "reset_all", "entry_ids": four_solo_ids},
    )
    assert res_rst.status_code == 200
    rst_entries = res_rst.get_json()["entries"]
    assert all(e["status"] == "scheduled" and e["completed_splits"] == 0 and e["wall_ball_reps"] == 0 for e in rst_entries)

    # 5. Regression test: RFC-2822 timestamp strings in TIMESTAMP columns must not crash state or judge routes
    from database import get_db
    with client.application.app_context():
        db = get_db()
        db.execute("UPDATE hyrox_entries SET updated_at='Sun, 29 Nov 2026 09:09:39 GMT'")
        db.commit()
    res_state_rfc = client.get(f"/api/hyrox/events/{event_id}/state")
    assert res_state_rfc.status_code == 200
    assert len(res_state_rfc.get_json()["entries"]) == 14
    res_judge_rfc = client.get("/hyrox/judge")
    assert res_judge_rfc.status_code == 200

    # 6. Verify Judge Notes, Tips & Feedback endpoint (400-char limit) and final Athlete Results rendering
    lucas_id = by_restored_name["Lucas Kane"]["id"]
    feedback_text = "Strong SkiErg & Sled Push pacing! Tip: keep transitions under 10s on Runs 5-7 and breathe rhythmically on Wall Balls."
    res_notes = client.post(
        f"/api/hyrox/entries/{lucas_id}/notes",
        json={"notes": feedback_text},
    )
    assert res_notes.status_code == 200
    notes_json = res_notes.get_json()
    assert notes_json["ok"] is True
    assert notes_json["entry"]["judge_notes"] == feedback_text

    # Verify 400-character truncation safety
    long_notes = "A" * 450
    res_long = client.post(
        f"/api/hyrox/entries/{lucas_id}/notes",
        json={"notes": long_notes},
    )
    assert res_long.status_code == 200
    assert len(res_long.get_json()["entry"]["judge_notes"]) == 400

    # Restore real feedback and verify it renders on the Final Athlete Results page (/hyrox/results/<id>)
    client.post(f"/api/hyrox/entries/{lucas_id}/notes", json={"notes": feedback_text})
    res_results_page = client.get(f"/hyrox/results/{lucas_id}")
    assert res_results_page.status_code == 200
    results_html = res_results_page.get_data(as_text=True)
    assert "JUDGE / COACH NOTES, TIPS &amp; FEEDBACK" in results_html
    assert "Strong SkiErg &amp; Sled Push pacing!" in results_html
    assert "keep transitions under 10s on Runs 5-7 and breathe rhythmically on Wall Balls." in results_html


def test_spreadsheet_athlete_partner_dob_equipment_rigs_and_footer(client):
    """
    Verify:
      1. Separate First Name, Last Name, and DOB columns for both Athlete 1 and Partner (Athlete 2)
         are saved, inline-editable, and tracked across sims even when racing first as a Partner
         and later as Athlete 1.
      2. Equipment Weight Rigs (rig_1_female_open, rig_2_open_heavy, rig_3_men_pro) and spreadsheet
         Group By modes (day_time, weight_rig, category, flat) are exposed in state & /hyrox/admin.
      3. Consistent Taylor Fitness footer (.cs-app-footer) and 3-column Hub UI appear across surfaces.
    """
    ev1 = client.post(
        "/api/hyrox/events",
        json={"name": "Sim 1 — Doubles Baseline", "event_date": "2026-10-10", "first_wave_time": "10:00", "num_waves": 2},
    ).get_json()
    ev2 = client.post(
        "/api/hyrox/events",
        json={"name": "Sim 2 — Solo Progression", "event_date": "2026-12-05", "first_wave_time": "14:00", "num_waves": 2},
    ).get_json()

    # Sim 1: Jamie Kerr races as Partner (Athlete 2) in Male Doubles with separate first_name, last_name, dob
    e1_resp = client.post(
        f"/api/hyrox/events/{ev1['id']}/entries",
        json={
            "first_name": "Callum",
            "last_name": "Reid",
            "dob": "1992-04-12",
            "partner_first_name": "Jamie",
            "partner_last_name": "Kerr",
            "partner_dob": "1994-08-22",
            "division": "men_doubles",
        },
    )
    assert e1_resp.status_code == 201
    e1 = e1_resp.get_json()
    assert e1["first_name"] == "Callum"
    assert e1["last_name"] == "Reid"
    assert e1["dob"] == "1992-04-12"
    assert e1["age_category"] == "30-34"
    assert e1["partner_first_name"] == "Jamie"
    assert e1["partner_last_name"] == "Kerr"
    assert e1["partner_dob"] == "1994-08-22"
    assert e1["partner_age_category"] == "30-34"
    assert e1["rig_key"] == "rig_2_open_heavy"

    # Mark Sim 1 finished
    client.put(
        f"/api/hyrox/entries/{e1['id']}/splits",
        json={
            "status": "finished",
            "splits": [{"split_index": i, "duration_str": "04:00"} for i in range(1, 17)],
        },
    )

    # Sim 2: Jamie Kerr now signs up as Solo (Athlete 1) matched by (first_name, last_name, dob)
    e2_resp = client.post(
        f"/api/hyrox/events/{ev2['id']}/entries",
        json={
            "first_name": "Jamie",
            "last_name": "Kerr",
            "dob": "1994-08-22",
            "division": "men_open",
        },
    )
    assert e2_resp.status_code == 201
    e2 = e2_resp.get_json()
    assert e2["athlete_id"] == e1["partner_athlete_id"]

    # Inline spreadsheet patch updating First Name, Last Name, DOB, Partner First/Last/DOB
    patch_resp = client.put(
        f"/api/hyrox/entries/{e1['id']}",
        json={
            "first_name": "Callum",
            "last_name": "Reid-Smith",
            "dob": "1985-01-15",
            "partner_first_name": "Jamie",
            "partner_last_name": "Kerr",
            "partner_dob": "1994-08-22",
            "division": "men_pro_doubles",
        },
    )
    assert patch_resp.status_code == 200
    patched = patch_resp.get_json()
    assert patched["last_name"] == "Reid-Smith"
    assert patched["display_name"] == "Callum Reid-Smith"
    assert patched["dob"] == "1985-01-15"
    assert patched["age_category"] == "40-44"
    assert patched["rig_key"] == "rig_3_men_pro"

    # Verify equipment_rigs in event state
    state2 = client.get(f"/api/hyrox/events/{ev2['id']}/state").get_json()
    assert "equipment_rigs" in state2
    assert set(state2["equipment_rigs"].keys()) == {
        "rig_1_female_open",
        "rig_2_open_heavy",
        "rig_3_men_pro",
    }

    # Verify /hyrox/admin spreadsheet columns, group-by selector, and footer
    admin_html = client.get("/hyrox/admin").get_data(as_text=True)
    for expected in (
        "First Name",
        "Last Name",
        "DOB",
        "Partner First",
        "Partner Last",
        "Partner DOB",
        'id="group-by-mode"',
        'value="day_time"',
        'value="weight_rig"',
        'class="cs-app-footer"',
        "taylorfitness.co.uk",
    ):
        assert expected in admin_html

    # Verify footer & consistent hub across app routes
    for route in ("/", "/hyrox/judge", "/hyrox/tv", "/hyrox/tv/finisher", "/hyrox/signup", "/display"):
        r = client.get(route)
        assert r.status_code == 200
        html = r.get_data(as_text=True)
        assert 'class="cs-app-footer"' in html
        assert "taylorfitness.co.uk" in html


def test_progressive_signup_flow(client):
    events = client.get("/api/hyrox/events").get_json()
    ev_id = events[0]["id"]

    # 1. Create a basic TeamUp-synced entry where we know the athlete's name, but no email/partner/expected time yet
    create_res = client.post(
        f"/api/hyrox/events/{ev_id}/entries",
        json={
            "display_name": "Kieran Boyle",
            "division": "men_open",
        },
    )
    assert create_res.status_code == 201
    base_entry = create_res.get_json()
    entry_id = base_entry["id"]

    # 2. Lookup by entry_id confirms we know who it is signing up and flags missing TeamUp email
    lookup_res = client.get(f"/api/hyrox/signup/lookup?entry_id={entry_id}&event_id={ev_id}")
    assert lookup_res.status_code == 200
    lookup_data = lookup_res.get_json()
    assert lookup_data["found"] is True
    assert lookup_data["has_teamup_email"] is False
    assert lookup_data["entry"]["display_name"] == "Kieran Boyle"

    # 3. Progressive Sign-Up: update existing TeamUp booking as Partner + Mixed + Open + Age Category + Expected/PB + Partner Name/Email
    signup_res = client.post(
        "/api/hyrox/signup",
        json={
            "event_id": ev_id,
            "entry_id": entry_id,
            "email": "kieran.boyle@example.com",
            "format_type": "partner",
            "gender_type": "mixed",
            "weight_tier": "open",
            "age_category": "35-39",
            "expected_time": "1:14:00",
            "hyrox_pb": "1:18:30",
            "partner_first_name": "Sarah",
            "partner_last_name": "Boyle",
            "partner_email": "sarah.boyle@example.com",
        },
    )
    assert signup_res.status_code == 200
    saved = signup_res.get_json()["entry"]
    assert saved["display_name"] == "Kieran Boyle"
    assert saved["email"] == "kieran.boyle@example.com"
    assert saved["division"] == "mixed_doubles"
    assert saved["format_type"] == "partner"
    assert saved["gender_type"] == "mixed"
    assert saved["weight_tier"] == "open"
    assert saved["age_category"] == "35-39"
    assert saved["expected_time"] == "1:14:00"
    assert saved["hyrox_pb"] == "1:18:30"
    assert saved["partner_name"] == "Sarah Boyle"
    assert saved["partner_email"] == "sarah.boyle@example.com"

    # 4. Progressive Sign-Up: switch to Solo + Male + Pro -> automatically clears partner details & resolves men_pro
    solo_res = client.post(
        "/api/hyrox/signup",
        json={
            "event_id": ev_id,
            "entry_id": entry_id,
            "format_type": "solo",
            "gender_type": "male",
            "weight_tier": "pro",
            "age_category": "35-39",
            "expected_time": "1:08:00",
        },
    )
    assert solo_res.status_code == 200
    solo_saved = solo_res.get_json()["entry"]
    assert solo_saved["division"] == "men_pro"
    assert solo_saved["format_type"] == "solo"
    assert solo_saved["gender_type"] == "male"
    assert solo_saved["weight_tier"] == "pro"
    assert solo_saved["partner_name"] == ""
    assert solo_saved["partner_email"] == ""
    assert solo_saved["expected_time"] == "1:08:00"


def test_teamup_setup_and_update_solo_doubles_forms_and_sync(client, monkeypatch):
    """
    Verify:
      1. POST /api/hyrox/teamup/forms/setup-solo-doubles updates existing TeamUp forms and creates separate
         Solo (Male/Female + Open/Pro + Age Category + Expected Time/PB) and
         Doubles (Male/Female/Mixed + Open/Pro + Age Category + Partner Name/Email/Age + Expected Time/PB) forms.
      2. Syncing TeamUp attendances with CustomerFieldValues from the Solo and Doubles forms maps all fields accurately.
    """
    import hyrox as hyrox_mod

    state = {
        "offering_types": [
            {"id": 334692, "name": "Hyrox simulation solo"},
            {"id": 334693, "name": "Hyrox simulation double"},
        ],
        "fields": [
            {
                "id": 501,
                "label": "select category",
                "full_text": "select category",
                "type": "choice",
                "forms": [901],
                "choices": [
                    {"id": 1, "value": "Female Open Solo"},
                    {"id": 2, "value": "Female pro solo"},
                    {"id": 3, "value": "rela"},
                ],
            },
            {
                "id": 502,
                "label": "Full name/names if doubles",
                "full_text": "Full name/names if doubles",
                "type": "short_text",
                "forms": [901],
            },
            {
                "id": 503,
                "label": "Please provide email address for all athletes",
                "full_text": "Please provide email address for all athletes",
                "type": "short_text",
                "forms": [901],
            },
            {
                "id": 504,
                "label": "What time do you expect to finish in",
                "full_text": "What time do you expect to finish in",
                "type": "short_text",
                "forms": [901],
            },
            {
                "id": 505,
                "label": "If competed in Hyrox please let us know your most recent time",
                "full_text": "If competed in Hyrox please let us know your most recent time",
                "type": "short_text",
                "forms": [901],
            },
        ],
        "forms": [
            {
                "id": 901,
                "name": "Sign Up Form",
                "offering_types": [],
                "fields": [501, 502, 503, 504, 505],
            }
        ],
        "next_field_id": 506,
        "next_form_id": 902,
    }

    def fake_request(self, method, path, params=None, json_body=None, include_provider=True):
        if method == "GET" and path == "/offering_types":
            return {"results": state["offering_types"]}
        if method == "GET" and path == "/customer_fields":
            return {"results": state["fields"]}
        if method == "POST" and path == "/customer_fields":
            fid = state["next_field_id"]
            state["next_field_id"] += 1
            created = dict(json_body or {}, id=fid)
            state["fields"].append(created)
            return created
        if method == "PATCH" and path.startswith("/customer_fields/"):
            fid = int(path.rsplit("/", 1)[-1])
            for f in state["fields"]:
                if f["id"] == fid:
                    f.update(json_body or {})
                    return f
        if method == "GET" and path == "/customer_forms":
            return {"results": state["forms"]}
        if method == "POST" and path == "/customer_forms":
            fmid = state["next_form_id"]
            state["next_form_id"] += 1
            created = dict(json_body or {}, id=fmid)
            state["forms"].append(created)
            return created
        if method == "PATCH" and path.startswith("/customer_forms/"):
            fmid = int(path.rsplit("/", 1)[-1])
            for fm in state["forms"]:
                if fm["id"] == fmid:
                    fm.update(json_body or {})
                    return fm
        return {}

    monkeypatch.setattr(hyrox_mod.TeamUpClient, "request", fake_request)

    res = client.post(
        "/api/hyrox/teamup/forms/setup-solo-doubles",
        json={
            "api_token": "test-token-for-forms",
            "provider_id": "13050192",
            "update_existing": True,
        },
    )
    assert res.status_code == 200
    body = res.get_json()
    assert body["ok"] is True

    # Existing form #901 was updated in-place for Solo, and #902 created for Doubles
    assert body["solo_form"]["id"] == 901
    assert body["solo_form"]["action"] == "updated"
    assert body["solo_form"]["offering_type_id"] == 334692
    assert len(body["solo_form"]["field_ids"]) == 4
    assert body["solo_form"]["fields"] == [
        "HYROX Solo Category (Male / Female)",
        "HYROX Weight Division (Open / Pro)",
        "HYROX Age Category",
        "Expected Finish Time or HYROX PB",
    ]
    # Solo category choices are strictly Male / Female (no Mixed) and updated legacy field #501 in-place
    solo_cat_field_def = next(f for f in state["fields"] if f["label"] == "HYROX Solo Category")
    assert solo_cat_field_def["id"] == 501
    assert [c["value"] for c in solo_cat_field_def["choices"]] == ["Male", "Female"]
    # Redundant legacy time field #505 was detached from both forms
    detached_fld = next(f for f in state["fields"] if f["id"] == 505)
    assert detached_fld["forms"] == []
    assert 505 in body["detached_legacy_field_ids"]

    assert body["doubles_form"]["id"] == 902
    assert body["doubles_form"]["action"] == "created"
    assert body["doubles_form"]["offering_type_id"] == 334693
    assert len(body["doubles_form"]["field_ids"]) == 7
    assert body["doubles_form"]["fields"] == [
        "HYROX Doubles Category (Male / Female / Mixed)",
        "HYROX Weight Division (Open / Pro)",
        "HYROX Age Category",
        "Partner Full Name",
        "Partner Email Address",
        "Partner Age Category",
        "Expected Finish Time or HYROX PB",
    ]
    doubles_cat_field_def = next(f for f in state["fields"] if f["label"] == "HYROX Doubles Category")
    assert [c["value"] for c in doubles_cat_field_def["choices"]] == ["Male", "Female", "Mixed"]

    # Verify syncing TeamUp attendances populated from the Solo Form & Doubles Form
    events_res = client.get("/api/hyrox/events")
    ev_id = events_res.get_json()[0]["id"]

    sync_res = client.post(
        f"/api/hyrox/events/{ev_id}/sync-teamup",
        json={
            "attendances": [
                {
                    "id": 88001,
                    "status": "registered",
                    "event": {
                        "id": 113355222,
                        "name": "Hyrox simulation solo",
                        "starts_at": "2026-12-25T08:00:00Z",
                    },
                    "customer": {
                        "id": 77001,
                        "first_name": "Hannah",
                        "last_name": "Reid",
                        "email": "hannah.reid@example.com",
                        "fields": [
                            {"field": {"label": "HYROX Solo Category"}, "choice": {"value": "Female"}},
                            {"field": {"label": "HYROX Weight Division"}, "choice": {"value": "Pro"}},
                            {"field": {"label": "HYROX Age Category"}, "choice": {"value": "30-34"}},
                            {"field": {"label": "Expected Finish Time or HYROX PB"}, "value": "1:11:30"},
                        ],
                    },
                },
                {
                    "id": 88002,
                    "status": "registered",
                    "event": {
                        "id": 113355192,
                        "name": "Hyrox simulation double",
                        "starts_at": "2026-12-25T09:00:00Z",
                    },
                    "customer": {
                        "id": 77002,
                        "first_name": "Jamie",
                        "last_name": "Stewart",
                        "email": "jamie.stewart@example.com",
                        "fields": [
                            {"field": {"label": "HYROX Doubles Category"}, "choice": {"value": "Mixed"}},
                            {"field": {"label": "HYROX Weight Division"}, "choice": {"value": "Open"}},
                            {"field": {"label": "HYROX Age Category"}, "choice": {"value": "35-39"}},
                            {"field": {"label": "Partner Full Name"}, "value": "Sheryl Ferguson"},
                            {"field": {"label": "Partner Email Address"}, "value": "sheryl@example.com"},
                            {"field": {"label": "Partner Age Category"}, "choice": {"value": "35-39"}},
                            {"field": {"label": "Expected Finish Time or HYROX PB"}, "value": "PB 1:06:15"},
                        ],
                    },
                },
            ]
        },
    )
    assert sync_res.status_code == 200
    synced_entries = {e["display_name"]: e for e in sync_res.get_json()["entries"]}

    hannah = synced_entries["Hannah Reid"]
    assert hannah["division"] == "women_pro"
    assert hannah["age_category"] == "30-34"
    assert hannah["expected_time"] == "1:11:30"

    jamie = synced_entries["Jamie Stewart"]
    assert jamie["division"] == "mixed_doubles"
    assert jamie["age_category"] == "35-39"
    assert jamie["partner_name"] == "Sheryl Ferguson"
    assert jamie["partner_email"] == "sheryl@example.com"
    assert jamie["expected_time"] == "PB 1:06:15"
    assert jamie["hyrox_pb"] == "PB 1:06:15"


def test_doubles_checkin_uses_one_tag(client):
    event_id = client.get("/api/hyrox/events").get_json()[0]["id"]
    entry = client.post(f"/api/hyrox/events/{event_id}/entries", json={
        "display_name": "A", "division": "mixed_doubles", "partner_name": "B",
    }).get_json()
    response = client.post(f"/api/hyrox/entries/{entry['id']}/rfid-assign", json={
        "rfid_epc": "ABC123", "partner_rfid_epc": "DEF456",
    })
    assert response.status_code == 400
    html = client.get("/hyrox/admin").get_data(as_text=True)
    assert "Doubles teams use one tag" in html
    assert 'id="rfid-partner"' not in html


def test_existing_partner_tag_is_retained_until_checkin_updates_it(client):
    event_id = client.get("/api/hyrox/events").get_json()[0]["id"]
    entry = client.post(f"/api/hyrox/events/{event_id}/entries", json={
        "display_name": "A", "division": "mixed_doubles", "partner_name": "B",
        "partner_rfid_epc": "OLDTAG",
    }).get_json()
    assert entry["partner_rfid_epc"] == "OLDTAG"
    response = client.post(f"/api/hyrox/entries/{entry['id']}/rfid-assign", json={
        "rfid_epc": "OLDTAG", "partner_rfid_epc": "",
    })
    assert response.status_code == 200
    assert response.get_json()["entry"]["rfid_epc"] == "OLDTAG"
    assert response.get_json()["entry"]["partner_rfid_epc"] == ""


def test_rfid_checkin_assignment_and_duplicate_protection(client):
    event_id = client.get("/api/hyrox/events").get_json()[0]["id"]
    def create(name):
        return client.post(f"/api/hyrox/events/{event_id}/entries", json={
            "display_name": name, "division": "mixed_doubles", "partner_name": "Partner",
        }).get_json()["id"]

    first, second = create("First Racer"), create("Second Racer")
    response = client.post(f"/api/hyrox/entries/{first}/rfid-assign", json={
        "rfid_epc": " abc123 ",
    })
    assert response.status_code == 200
    assert response.get_json()["entry"]["rfid_epc"] == "ABC123"
    duplicate = client.post(f"/api/hyrox/entries/{second}/rfid-assign", json={"rfid_epc": "abc123"})
    assert duplicate.status_code == 409
    assert client.post(f"/api/hyrox/entries/{first}/rfid-assign", json={
        "rfid_epc": "",
    }).status_code == 200
    assert client.post(f"/api/hyrox/entries/{second}/rfid-assign", json={"rfid_epc": "abc123"}).status_code == 200
    crossing = client.post("/api/hyrox/rfid/ingest", json={
        "event_id": event_id, "epc": "abc123", "antenna_port": 1, "timestamp_ms": 1760000000000,
    })
    assert crossing.status_code == 200
    assert crossing.get_json()["entry"]["id"] == second
    assert crossing.get_json()["action"] == "started"


def test_rfid_17_crossings_full_race_and_projected_times(client):
    """Verify 2-mat UHF RFID state machine: 9 OUT (Port 1) + 8 IN (Port 2) = 17 crossings -> 16 splits + projected times."""
    events_res = client.get("/api/hyrox/events")
    ev_id = events_res.get_json()[0]["id"]

    create_res = client.post(
        f"/api/hyrox/events/{ev_id}/entries",
        json={
            "display_name": "RFID Solo Racer",
            "partner_name": "RFID Partner",
            "division": "mixed_doubles",
            "age_category": "30-34",
            "expected_time": "1:12:00",
            "rfid_epc": "E280117000000201",
            "partner_rfid_epc": "E280117000000202",
        },
    )
    assert create_res.status_code == 201
    entry = create_res.get_json()
    entry_id = entry["id"]
    assert entry["rfid_epc"] == "E280117000000201"
    assert entry["partner_rfid_epc"] == "E280117000000202"
    assert entry["next_expected_gate"] == "OUT"
    assert entry["next_expected_port"] == 1
    assert entry["next_crossing_number"] == 1
    assert entry["projected_total_ms"] == 72 * 60 * 1000

    t0 = 1_760_000_000_000
    # Crossing #1: Port 1 (OUT) starts Race & Run 1
    r1 = client.post(
        "/api/hyrox/rfid/ingest",
        json={
            "event_id": ev_id,
            "epc": "E280117000000201",
            "antenna_port": 1,
            "peak_rssi": -46.5,
            "timestamp_ms": t0,
        },
    )
    assert r1.status_code == 200
    res1 = r1.get_json()
    assert res1["status"] == "accepted"
    assert res1["action"] == "started"
    assert res1["entry"]["out_reads_count"] == 1
    assert res1["entry"]["in_reads_count"] == 0

    # Doubles partner crosses Port 1 (OUT) 2.5 seconds later -> debounced!
    r_partner_debounce = client.post(
        "/api/hyrox/rfid/ingest",
        json={
            "event_id": ev_id,
            "epc": "E280117000000202",
            "antenna_port": 1,
            "peak_rssi": -49.0,
            "timestamp_ms": t0 + 2500,
        },
    )
    assert r_partner_debounce.get_json()["status"] == "debounced"

    # Crossing IN mat too early (e.g. 45s into Run 1, min run is 3:00 = 180s) -> rejected as too_fast
    r_too_fast = client.post(
        "/api/hyrox/rfid/ingest",
        json={
            "event_id": ev_id,
            "epc": "E280117000000201",
            "antenna_port": 2,
            "peak_rssi": -51.0,
            "timestamp_ms": t0 + 45_000,
        },
    )
    assert r_too_fast.get_json()["status"] == "too_fast"

    # Now run all remaining 16 crossings (#2 .. #17): alternating IN (Port 2) and OUT (Port 1)
    cursor_ms = t0
    for split_idx in range(1, 17):
        is_run = split_idx % 2 == 1
        dur_ms = 270_000 if is_run else 150_000  # 4:30 run, 2:30 station -> 56:00 total
        cursor_ms += dur_ms
        port = 2 if is_run else 1
        # Alternate between primary athlete chip and partner chip to prove doubles chip support
        epc_to_use = "E280117000000201" if split_idx % 2 == 1 else "E280117000000202"
        resp = client.post(
            "/api/hyrox/rfid/ingest",
            json={
                "event_id": ev_id,
                "epc": epc_to_use,
                "antenna_port": port,
                "peak_rssi": -48.0,
                "timestamp_ms": cursor_ms,
            },
        )
        assert resp.status_code == 200
        res_item = resp.get_json()
        if split_idx < 16:
            assert res_item["status"] == "accepted"
            assert res_item["action"] == "split_completed"
            assert res_item["completed_split_index"] == split_idx
            assert res_item["duration_ms"] == dur_ms
            # Check mid-race projected finish time after 4 splits
            if split_idx == 4:
                mid_entry = res_item["entry"]
                assert mid_entry["completed_splits"] == 4
                assert mid_entry["next_expected_gate"] == "IN"
                assert mid_entry["next_expected_port"] == 2
                # Projected blends observed splits with expected_time (1:12:00) during early splits
                assert mid_entry["projected_total_ms"] > 0
                assert mid_entry["projected_total_formatted"] != "--:--"
        else:
            assert res_item["status"] == "accepted"
            assert res_item["action"] == "finished"
            assert res_item["completed_split_index"] == 16
            final_entry = res_item["entry"]
            assert final_entry["status"] == "finished"
            assert final_entry["out_reads_count"] == 9
            assert final_entry["in_reads_count"] == 8
            assert final_entry["total_rfid_reads"] == 17
            assert final_entry["rfid_completeness_label"] == "9/9 OUT · 8/8 IN"
            assert final_entry["total_ms"] == 8 * 270_000 + 8 * 150_000
            assert final_entry["next_expected_gate"] == "DONE"


def test_rfid_missed_read_auto_recovery_and_flagging(client):
    """Verify missed IN mat read is auto-recovered when athlete hits OUT mat after enough time for Run + Station."""
    events_res = client.get("/api/hyrox/events")
    ev_id = events_res.get_json()[0]["id"]

    create_res = client.post(
        f"/api/hyrox/events/{ev_id}/entries",
        json={
            "display_name": "Missed Mat Athlete",
            "division": "men_open",
            "rfid_epc": "E280117000000999",
        },
    )
    entry_id = create_res.get_json()["id"]
    t0 = 1_760_100_000_000

    # 1. Start on OUT mat (Port 1)
    client.post(
        "/api/hyrox/rfid/ingest",
        json={"event_id": ev_id, "epc": "E280117000000999", "antenna_port": 1, "timestamp_ms": t0},
    )

    # 2. Athlete misses IN mat after Run 1, completes SkiErg, and crosses OUT mat (Port 1) 7m00s (420,000ms) later
    r_recover = client.post(
        "/api/hyrox/rfid/ingest",
        json={
            "event_id": ev_id,
            "epc": "E280117000000999",
            "antenna_port": 1,
            "timestamp_ms": t0 + 420_000,
        },
    )
    assert r_recover.status_code == 200
    result = r_recover.get_json()
    assert result["status"] == "missed_read_recovered"
    assert result["estimated_split_indices"] == [1, 2]
    assert result["completed_split_index"] == 2

    updated_entry = result["entry"]
    assert updated_entry["rfid_flagged"] is True
    assert "Missed IN read" in updated_entry["rfid_flag_reason"]
    assert updated_entry["completed_splits"] == 2
    assert updated_entry["out_reads_count"] == 2
    assert updated_entry["in_reads_count"] == 0

    # Check RFID status monitor endpoint
    status_res = client.get(f"/api/hyrox/events/{ev_id}/rfid/status")
    assert status_res.status_code == 200
    status_data = status_res.get_json()
    assert any(f["id"] == entry_id for f in status_data["flagged_entries"])


def test_pi_agent_peak_rssi_window_detector():
    """Verify Raspberry Pi PeakRssiCrossingDetector picks strongest RSSI timestamp and debounces same gate."""
    import rfid_pi_agent

    detector = rfid_pi_agent.PeakRssiCrossingDetector(window_ms=2500, same_gate_debounce_ms=12000)
    # Burst of 4 reads as athlete approaches, crosses center of mat, and leaves Port 2 (IN)
    assert detector.ingest_raw_read("E280117000000555", 2, -64.0, 1000) == []
    assert detector.ingest_raw_read("E280117000000555", 2, -45.2, 1650) == []  # Peak RSSI at 1650ms
    assert detector.ingest_raw_read("E280117000000555", 2, -58.0, 2200) == []

    # Flush after window_ms (last read at 2200ms + 2500ms window -> ready at 4800ms)
    emitted = detector.flush_expired(now_ms=4800)
    assert len(emitted) == 1
    assert emitted[0]["epc"] == "E280117000000555"
    assert emitted[0]["gate"] == "IN"
    assert emitted[0]["timestamp_ms"] == 1650
    assert emitted[0]["peak_rssi"] == -45.2
    assert emitted[0]["read_count"] == 3

    # Athlete stands near mat at t=6000ms (within 12s debounce of 1650ms) -> ignored
    assert detector.ingest_raw_read("E280117000000555", 2, -50.0, 6000) == []
    assert detector.flush_expired(now_ms=9500) == []

