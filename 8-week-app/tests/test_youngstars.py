def test_youngstars_courses_and_timing_flow(authed_client):
    client = authed_client
    courses = client.get("/api/hyrox/youngstars/courses").get_json()
    assert [s["kind"] for s in courses["8-9"]["girls"]] == [
        "run", "station", "station", "station", "station", "run",
        "station", "station", "station", "run", "station",
    ]
    assert len(courses["12-13"]["boys"]) == 10
    assert len(courses["14-15"]["girls"]) == 16
    for age, expected_runs in (("8-9", 3), ("10-11", 3), ("12-13", 2), ("14-15", 8)):
        for category in ("girls", "boys"):
            stages = courses[age][category]
            assert sum(s["kind"] == "run" for s in stages) == expected_runs
            assert sum(s["kind"] == "station" for s in stages) == 8
    assert "25kg" in courses["12-13"]["girls"][3]["label"]
    assert "78kg" in courses["14-15"]["boys"][5]["label"]
    event = client.post("/api/hyrox/youngstars/events", json={
        "name": "Youngstars test", "event_date": "2027-01-15",
    }).get_json()
    entry = client.post(f"/api/hyrox/youngstars/events/{event['id']}/entries", json={
        "name": "Test Racer", "age_group": "8-9", "category": "girls",
    }).get_json()
    assert len(entry["stages"]) == 11
    response = client.post(f"/api/hyrox/youngstars/entries/{entry['id']}/start")
    assert response.status_code == 200
    for index in range(11):
        response = client.post(f"/api/hyrox/youngstars/entries/{entry['id']}/advance", json={"expected_stage": index})
        assert response.status_code == 200
    finished = response.get_json()
    assert finished["status"] == "finished"
    assert len([s for s in finished["stages"] if s["duration_ms"] is not None]) == 11
    state = client.get(f"/api/hyrox/youngstars/events/{event['id']}").get_json()
    assert state["entries"][0]["status"] == "finished"
    assert isinstance(state["server_time_ms"], int)
    undo = client.post(f"/api/hyrox/youngstars/entries/{entry['id']}/undo", json={"expected_stage": 11})
    assert undo.status_code == 200
    assert undo.get_json()["status"] == "racing"
    assert undo.get_json()["completed"] == 10
    for page in ("setup", "timing", "live", "finishers"):
        assert client.get(f"/hyrox/youngstars/{page}").status_code == 200


def test_youngstars_requires_login_and_rejects_bad_categories(app, authed_client):
    assert app.test_client().get("/api/hyrox/youngstars/events").status_code == 401
    page = app.test_client().get("/hyrox/youngstars/setup")
    assert page.status_code == 302
    assert "/login?next=/hyrox/youngstars/setup" in page.location
    event = authed_client.post("/api/hyrox/youngstars/events", json={
        "name": "Test", "event_date": "2027-01-15",
    }).get_json()
    assert authed_client.post(f"/api/hyrox/youngstars/events/{event['id']}/entries", json={
        "name": "Test", "age_group": "16-17", "category": "girls",
    }).status_code == 400


def test_stale_timing_tap_does_not_skip_stage(authed_client):
    event = authed_client.post("/api/hyrox/youngstars/events", json={
        "name": "Test", "event_date": "2027-01-15",
    }).get_json()
    entry = authed_client.post(f"/api/hyrox/youngstars/events/{event['id']}/entries", json={
        "name": "Test", "age_group": "8-9", "category": "boys",
    }).get_json()
    url = f"/api/hyrox/youngstars/entries/{entry['id']}"
    authed_client.post(url + "/start")
    assert authed_client.post(url + "/advance", json={"expected_stage": 0}).status_code == 200
    assert authed_client.post(url + "/advance", json={"expected_stage": 0}).status_code == 409
    assert authed_client.post(url + "/undo", json={"expected_stage": 0}).status_code == 409


def test_10_11_uses_sled_push_and_pull(authed_client):
    courses = authed_client.get("/api/hyrox/youngstars/courses").get_json()
    for category in ("girls", "boys"):
        labels = [stage["label"] for stage in courses["10-11"][category]]
        assert "2. Sled Push 15m @ 50kg" in labels
        assert "3. Sled Pull 15m @ 40kg" in labels
    html = authed_client.get("/hyrox/youngstars/setup").get_data(as_text=True)
    assert "calls it a drag" not in html


def test_youngstars_has_separate_hub_entry_and_age_setup(client, authed_client):
    hub = client.get("/").get_data(as_text=True)
    assert "HYROX Youngstars" in hub
    assert 'href="/hyrox/youngstars/setup"' in hub
    adult = client.get("/hyrox/admin").get_data(as_text=True)
    assert 'href="/hyrox/youngstars/setup"' not in adult
    setup = authed_client.get("/hyrox/youngstars/setup").get_data(as_text=True)
    assert 'href="/"' in setup
    assert 'href="/hyrox/admin"' not in setup
    for age in ("8-9", "10-11", "12-13", "14-15"):
        assert f"<option>{age}</option>" in setup


def test_youngstars_race_screens_have_dedicated_layouts(authed_client):
    timing = authed_client.get("/hyrox/youngstars/timing").get_data(as_text=True)
    assert 'id="athlete-search"' in timing
    assert 'id="timer-view"' in timing
    assert 'id="clock-total"' in timing
    assert 'id="clock-stage"' in timing
    live = authed_client.get("/hyrox/youngstars/live").get_data(as_text=True)
    assert 'id="live-racers"' in live
    assert "LIVE TIMINGS" in live
    finishers = authed_client.get("/hyrox/youngstars/finishers").get_data(as_text=True)
    assert 'id="finisher-results"' in finishers
    assert 'id="finisher-certificate"' in finishers
    assert "FINISHER TIME" in finishers
