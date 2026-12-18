"""Staff-operated HYROX Youngstars simulation."""

import json
import time
from datetime import date
from functools import wraps

from flask import Blueprint, jsonify, redirect, render_template, request, session, url_for
from database import get_db

youngstars_bp = Blueprint("youngstars", __name__)


def _course(age, category):
    # Prescriptions follow the race-format chart supplied for this event.
    girl = category == "girls"
    if age == "8-9":
        stations = ["SkiErg 300m", "Sled Push 15m @ 35kg", "Sled Drag 15m @ 25kg",
                    "Frogger Jumps 20m", "Row 200m", "Farmers Carry 50m @ 4kg each",
                    "Lunges 20m (bodyweight)", "Wall Ball Squats 50 reps @ 1kg"]
    elif age == "10-11":
        stations = ["SkiErg 400m", "Sled Push 15m @ 50kg", "Sled Pull 15m @ 40kg",
                    "Burpee Broad Jumps 20m", "Row 300m", "Farmers Carry 50m @ 6kg each",
                    "Lunges 20m (bodyweight)", "Wall Ball Squats 50 reps @ 2kg"]
    elif age == "12-13":
        stations = ["SkiErg 500m", f"Sled Push 30m @ {60 if girl else 70}kg",
                    f"Sled Pull 30m @ {25 if girl else 50}kg", "Burpee Broad Jumps 40m",
                    "Row 400m", f"Farmers Carry 100m @ {8 if girl else 12}kg each",
                    f"Sandbag Lunges 40m @ {5 if girl else 7.5}kg",
                    f"Wall Balls 50 reps @ {2 if girl else 3}kg (2.4m target)"]
    elif age == "14-15":
        stations = ["SkiErg 600m", f"Sled Push 30m @ {70 if girl else 102}kg",
                    f"Sled Pull 30m @ {50 if girl else 78}kg", "Burpee Broad Jumps 40m",
                    "Row 500m", f"Farmers Carry 100m @ {12 if girl else 16}kg each",
                    f"Sandbag Lunges 40m @ {7.5 if girl else 10}kg",
                    f"Wall Balls 50 reps @ {3 if girl else 4}kg ({'2.4' if girl else '2.7'}m target)"]
    else:
        raise ValueError("Invalid age group")
    stages = []

    def run(laps):
        stages.append({"kind": "run", "label": f"Run: {laps} {'lap' if laps == 1 else 'laps'} (200–275m per lap)"})

    run(2 if age == "12-13" else 1)
    for i, station in enumerate(stations, 1):
        stages.append({"kind": "station", "label": f"{i}. {station}"})
        if i < 8 and (age == "14-15" or (i == 4 and age in ("8-9", "10-11")) or i == 7):
            run(2 if age == "12-13" else 1)
    return stages


def _db():
    db = get_db()
    db.execute("""CREATE TABLE IF NOT EXISTS youngstars_events (
        id INTEGER PRIMARY KEY, name TEXT NOT NULL, event_date TEXT NOT NULL)""")
    db.execute("""CREATE TABLE IF NOT EXISTS youngstars_entries (
        id INTEGER PRIMARY KEY, event_id INTEGER NOT NULL REFERENCES youngstars_events(id),
        name TEXT NOT NULL, age_group TEXT NOT NULL, category TEXT NOT NULL,
        stages TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'scheduled',
        started_ms INTEGER, finished_ms INTEGER)""")
    db.execute("""CREATE TABLE IF NOT EXISTS youngstars_splits (
        entry_id INTEGER NOT NULL REFERENCES youngstars_entries(id),
        stage_index INTEGER NOT NULL, completed_ms INTEGER NOT NULL, duration_ms INTEGER NOT NULL,
        PRIMARY KEY(entry_id, stage_index))""")
    db.commit()
    return db


def staff_required(f):
    @wraps(f)
    def wrapper(*args, **kwargs):
        if not session.get("authed"):
            if not request.path.startswith("/api/"):
                return redirect(url_for("login", next=request.path))
            return jsonify({"error": "Staff login required"}), 401
        return f(*args, **kwargs)
    return wrapper


def _entry(db, row):
    entry = dict(row)
    stages = json.loads(entry.pop("stages"))
    splits = {r["stage_index"]: dict(r) for r in db.execute(
        "SELECT * FROM youngstars_splits WHERE entry_id=?", (entry["id"],))}
    for i, stage in enumerate(stages):
        stage.update(splits.get(i, {"duration_ms": None, "completed_ms": None}))
    entry["stages"] = stages
    entry["completed"] = len(splits)
    entry["total_ms"] = (entry["finished_ms"] - entry["started_ms"]) if entry["finished_ms"] is not None else None
    return entry


@youngstars_bp.get("/hyrox/youngstars/<page>")
@staff_required
def page(page):
    if page not in ("setup", "timing", "live", "finishers"):
        return "Not found", 404
    return render_template("youngstars.html" if page == "setup" else "youngstars_race.html", page=page)


@youngstars_bp.get("/api/hyrox/youngstars/courses")
@staff_required
def courses():
    return jsonify({age: {cat: _course(age, cat) for cat in ("girls", "boys")}
                    for age in ("8-9", "10-11", "12-13", "14-15")})


@youngstars_bp.route("/api/hyrox/youngstars/events", methods=["GET", "POST"])
@staff_required
def events():
    db = _db()
    if request.method == "GET":
        return jsonify([dict(r) for r in db.execute("SELECT * FROM youngstars_events ORDER BY event_date DESC, id DESC")])
    data = request.get_json(silent=True) or {}
    name = str(data.get("name") or "").strip()
    event_date = str(data.get("event_date") or "")
    try:
        date.fromisoformat(event_date)
    except ValueError:
        return jsonify({"error": "Enter a valid event date."}), 400
    if not name or len(name) > 120:
        return jsonify({"error": "Enter an event name (maximum 120 characters)."}), 400
    result = db.execute("INSERT INTO youngstars_events(name, event_date) VALUES (?, ?)", (name, event_date))
    db.commit()
    return jsonify(dict(db.execute("SELECT * FROM youngstars_events WHERE id=?", (result.lastrowid,)).fetchone())), 201


@youngstars_bp.get("/api/hyrox/youngstars/events/<int:event_id>")
@staff_required
def event_state(event_id):
    db = _db()
    event = db.execute("SELECT * FROM youngstars_events WHERE id=?", (event_id,)).fetchone()
    if not event:
        return jsonify({"error": "Event not found."}), 404
    return jsonify({"event": dict(event), "server_time_ms": int(time.time() * 1000), "entries": [_entry(db, r) for r in db.execute(
        "SELECT * FROM youngstars_entries WHERE event_id=? ORDER BY id", (event_id,))]})


@youngstars_bp.post("/api/hyrox/youngstars/events/<int:event_id>/entries")
@staff_required
def add_entry(event_id):
    db = _db()
    if not db.execute("SELECT 1 FROM youngstars_events WHERE id=?", (event_id,)).fetchone():
        return jsonify({"error": "Event not found."}), 404
    data = request.get_json(silent=True) or {}
    name = str(data.get("name") or "").strip()
    age = data.get("age_group")
    category = data.get("category")
    if not name or len(name) > 120 or age not in ("8-9", "10-11", "12-13", "14-15") or category not in ("girls", "boys"):
        return jsonify({"error": "Enter a name, age group and category."}), 400
    result = db.execute(
        "INSERT INTO youngstars_entries(event_id,name,age_group,category,stages) VALUES (?,?,?,?,?)",
        (event_id, name, age, category, json.dumps(_course(age, category))))
    db.commit()
    return jsonify(_entry(db, db.execute("SELECT * FROM youngstars_entries WHERE id=?", (result.lastrowid,)).fetchone())), 201


@youngstars_bp.post("/api/hyrox/youngstars/entries/<int:entry_id>/<action>")
@staff_required
def timing(entry_id, action):
    if action not in ("start", "advance", "undo"):
        return jsonify({"error": "Invalid action."}), 404
    db = _db()
    db.execute("BEGIN IMMEDIATE")
    row = db.execute("SELECT * FROM youngstars_entries WHERE id=?", (entry_id,)).fetchone()
    if not row:
        db.rollback()
        return jsonify({"error": "Entry not found."}), 404
    now = int(time.time() * 1000)
    previous = db.execute("SELECT * FROM youngstars_splits WHERE entry_id=? ORDER BY stage_index DESC LIMIT 1", (entry_id,)).fetchone()
    completed = previous["stage_index"] + 1 if previous else 0
    data = request.get_json(silent=True) or {}
    if action in ("advance", "undo") and data.get("expected_stage") != completed:
        db.rollback()
        return jsonify({"error": "Race state changed; refresh before trying again."}), 409
    if action == "start" and row["status"] == "scheduled":
        db.execute("UPDATE youngstars_entries SET status='racing', started_ms=? WHERE id=?", (now, entry_id))
    elif action == "advance" and row["status"] == "racing":
        index = completed
        prior_ms = previous["completed_ms"] if previous else row["started_ms"]
        if now < prior_ms:
            db.rollback()
            return jsonify({"error": "Clock moved backwards; timing paused."}), 409
        db.execute("INSERT INTO youngstars_splits VALUES (?, ?, ?, ?)", (entry_id, index, now, now - prior_ms))
        if index + 1 == len(json.loads(row["stages"])):
            db.execute("UPDATE youngstars_entries SET status='finished', finished_ms=? WHERE id=?", (now, entry_id))
    elif action == "undo" and previous and row["status"] in ("racing", "finished"):
        db.execute("DELETE FROM youngstars_splits WHERE entry_id=? AND stage_index=?", (entry_id, previous["stage_index"]))
        db.execute("UPDATE youngstars_entries SET status='racing', finished_ms=NULL WHERE id=?", (entry_id,))
    else:
        db.rollback()
        return jsonify({"error": "Action is not valid for this race status."}), 409
    db.commit()
    return jsonify(_entry(db, db.execute("SELECT * FROM youngstars_entries WHERE id=?", (entry_id,)).fetchone()))
