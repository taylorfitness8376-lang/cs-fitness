import json
from database import calculate_challenge_targets


def test_chris_excel_formulas_for_ewan():
    calc = calculate_challenge_targets(
        start_weight_kg=84.0,
        target_weight_kg=78.3,
        start_body_fat_pct=16.0,
        target_body_fat_pct=14.0,
        protein_g=150,
        start_date="2026-10-19",
        goal="Weight Loss",
        returning_member=False,
    )
    assert calc["fat_mass_kg"] == 13.44
    assert calc["lean_body_mass_kg"] == 70.56
    assert calc["to_lose_kg"] == -5.7
    assert calc["target_calories"] == 2173
    assert calc["target_protein_g"] == 150
    assert calc["target_fats_g"] == 72
    assert calc["target_carbs_g"] == 230
    assert calc["target_water_l"] == 3.66
    assert calc["end_date"] == "2026-12-14"

    wt = calc["weekly_targets"]
    assert len(wt) == 8
    expected_weights = [84.00, 83.16, 82.33, 81.51, 80.69, 79.88, 79.08, 78.29]
    expected_steps = [10000, 11000, 12000, 13000, 14000, 15000, 16000, 17000]
    for i in range(8):
        assert wt[i]["target_weight_kg"] == expected_weights[i]
        assert wt[i]["min_steps"] == expected_steps[i]


def test_returning_member_step_targets():
    calc = calculate_challenge_targets(start_weight_kg=68.0, target_weight_kg=62.5, returning_member=True)
    steps = [w["min_steps"] for w in calc["weekly_targets"]]
    assert steps[:5] == [14000, 14000, 14000, 14000, 14000]
    assert steps[5:] == [15000, 16000, 17000]


def test_challenge_page_and_overview(client):
    res = client.get("/challenge")
    assert res.status_code == 200
    assert b"CS FITNESS" in res.data

    ov = client.get("/api/challenge/overview?date=2026-10-17").get_json()
    assert ov["profile"]["client_name"] == "Ewan Taylor"
    assert ov["profile"]["target_calories"] == 2173
    assert ov["checkin"]["steps"] == 0
    assert len(ov["staple_meals"]) >= 10
    assert len(ov["step_routes"]) >= 5
    assert "#Ewan" in ov["whatsapp_share"]["caption"]


def test_checkin_quick_actions_and_class_mapping(client):
    # Log morning weight & water +500ml on Week 1 Day 1
    res = client.post("/api/challenge/checkins", json={
        "date": "2026-10-19",
        "weight_kg": 83.8,
        "steps": 6200,
        "water_add_l": 0.5,
        "cs_class": "mwf-6am-cardio",
    })
    assert res.status_code == 200
    c = res.get_json()["checkin"]
    assert c["weight_kg"] == 83.8
    assert c["water_l"] == 0.5
    assert c["training_type"] == "CARDIO"

    # Add a strength session on the same day -> auto-upgrades to GYM & CARDIO
    res2 = client.post("/api/challenge/checkins", json={
        "date": "2026-10-19",
        "cs_class": "tt-6am-strength",
        "add_staple_id": 1,
    })
    c2 = res2.get_json()["checkin"]
    assert c2["training_type"] == "GYM & CARDIO"
    assert c2["protein_g"] >= 35


def test_workouts_and_logging(client):
    w_res = client.get("/api/challenge/workouts?track=mens").get_json()
    assert len(w_res["workouts"]) == 4
    assert w_res["workouts"][0]["title"] == "WORKOUT 1 - FULL BODY"

    log_res = client.post("/api/challenge/workouts/log", json={
        "track": "mens",
        "workout_num": 1,
        "week_num": 2,
        "row_key": "W1_A_1",
        "exercise_order": "A",
        "exercise_name": "Barbell Back Squat",
        "target_sets": 1,
        "target_reps": "8",
        "weight_reps": "75kg x8",
        "logged_date": "2026-10-26",
        "mark_checkin_gym": True,
    })
    assert log_res.status_code == 200
    assert log_res.get_json()["weight_reps"] == "75kg x8"


def test_garmin_and_mfp_sync_endpoints(client):
    sim = client.post("/api/challenge/sync/simulate", json={"date": "2026-10-20"}).get_json()
    assert sim["ok"] is True
    assert sim["checkin"]["steps"] >= 10000
    assert sim["checkin"]["protein_g"] >= 150

    wh = client.post("/api/challenge/sync/webhook", json={
        "date": "2026-10-21",
        "steps": 13450,
        "weight_kg": 83.5,
        "sleep_mins": 495,
        "activities": [{"activityType": "strength_training", "activityName": "Men's Workout 2"}],
        "calories": 2160,
        "protein_g": 156,
        "water_ml": 3700,
    }).get_json()
    assert wh["ok"] is True
    assert wh["checkin"]["steps"] == 13450
    assert wh["checkin"]["training_type"] == "GYM"
    assert wh["checkin"]["water_l"] == 3.7


def test_telegram_and_whatsapp_integrations(client):
    # Inbound Telegram Bot commands
    r_wt = client.post("/api/challenge/telegram/webhook", json={"command": "/weight 83.2", "date": "2026-10-22"}).get_json()
    assert r_wt["checkin"]["weight_kg"] == 83.2

    r_st = client.post("/api/challenge/telegram/webhook", json={"command": "/steps 12400", "date": "2026-10-22"}).get_json()
    assert r_st["checkin"]["steps"] == 12400

    # Outbound Telegram weekly summary
    tg = client.post("/api/challenge/telegram/send", json={"week_num": 0}).get_json()
    assert tg["ok"] is True
    assert "t.me/" in tg["deep_link_url"]
    assert "WEEKLY AVERAGES" in tg["message"]

    # WhatsApp export importer
    sample_chat = (
        "[16/10/2026, 10:04:49] L: Classes at CS Fitness green heart Mon/Wed/Fri 6am Cardio and Tue/Thu Strength!\n"
        "[17/10/2026, 20:15:00] ~ Ewan: 11,450 steps banked and steak burger fakeaway done! #Ewan #steps #dinner #macros\n"
    )
    imp = client.post("/api/challenge/whatsapp/import", json={"chat_text": sample_chat}).get_json()
    assert imp["extracted_count"] == 2
    assert len(imp["coach_announcements"]) == 1
    assert imp["member_posts"][0]["steps_extracted"] == 11450


def test_daily_activities_manual_and_garmin_runs(client):
    # Log manual gym class on Tomorrow (2026-10-18)
    r1 = client.post("/api/challenge/activities", json={
        "date": "2026-10-18",
        "source": "Strength Logger",
        "category": "GYM",
        "title": "Men's Workout 1 - Full Body",
        "duration_mins": 50,
    }).get_json()
    assert r1["ok"] is True

    # Log Garmin 5k run on the same day -> auto-calculates pace & upgrades training_type to GYM & CARDIO
    r2 = client.post("/api/challenge/activities", json={
        "date": "2026-10-18",
        "source": "Garmin Connect",
        "activity_type": "running",
        "category": "CARDIO",
        "title": "Garmin Helix 5k Run",
        "distance_km": 5.0,
        "duration_mins": 26.0,
        "avg_hr": 154,
        "calories": 390,
        "steps": 4800,
    }).get_json()
    assert r2["checkin"]["training_type"] == "GYM & CARDIO"
    assert "5.0km @ 5:12 /km" in r2["checkin"]["class_attended"]


def test_progress_summary_workout_rollup_photos_and_sync(client):
    # 1. Log a workout set in Week 1 and roll it up to Today + Check-In Sheet + Week-over-Week
    client.post("/api/challenge/workouts/log", json={
        "track": "mens",
        "workout_num": 1,
        "week_num": 1,
        "row_key": "W1_A_1",
        "exercise_order": "A",
        "exercise_name": "Barbell Back Squat",
        "target_sets": 4,
        "target_reps": "6",
        "weight_reps": "80kg x6, 6, 6, 6",
        "logged_date": "2026-10-19",
    })
    rollup = client.post("/api/challenge/workouts/rollup", json={
        "track": "mens",
        "workout_num": 1,
        "week_num": 1,
        "date": "2026-10-19",
    }).get_json()
    assert rollup["ok"] is True
    assert rollup["rolled_up"] is True
    assert rollup["sets"] == 4
    assert rollup["volume_kg"] == 1920

    # 2. Upload all 3 weekly poses (Front, Side, Back) for Week 1
    for pose in ("Front", "Side", "Back"):
        p_res = client.post("/api/challenge/photos/upload", json={
            "week_num": 1,
            "pose": pose,
            "taken_date": "2026-10-19",
            "weight_kg": 83.6,
            "photo_data_url": "data:image/jpeg;base64,abc123",
        }).get_json()
        assert p_res["ok"] is True

    # 3. Verify Week-over-Week progress summary includes the workout volume & 3/3 photos
    prog = client.get("/api/challenge/progress/summary?week=1").get_json()
    assert prog["ok"] is True
    wk1 = [w for w in prog["weeks"] if w["week_num"] == 1][0]
    assert wk1["workout_sets_logged"] == 4
    assert wk1["workout_volume_kg"] == 1920
    assert wk1["photos_count"] == 3
    assert set(wk1["poses_logged"]) == {"Front", "Side", "Back"}

    # 4. Save Garmin & MyFitnessPal account details and import a CSV export
    conn = client.post("/api/challenge/sync/connect", json={
        "date": "2026-10-19",
        "garmin_email": "ewan@example.com",
        "mfp_username": "ewan_mfp",
    }).get_json()
    assert conn["ok"] is True
    assert conn["integrations"]["garmin_email"] == "ewan@example.com"
    assert conn["integrations"]["mfp_username"] == "ewan_mfp"

    csv_imp = client.post("/api/challenge/sync/import-data", json={
        "source": "mfp",
        "date": "2026-10-19",
        "content": "Date,Calories,Protein (g),Carbohydrates (g),Fat (g),Fiber\n2026-10-19,2150,158,220,70,32\n",
    }).get_json()
    assert csv_imp["ok"] is True
    assert csv_imp["imported_count"] == 1


def test_in_app_weekly_checkin_submit_and_coach_review(client):
    sub = client.post("/api/challenge/weekly-checkin/submit", json={
        "week_num": 1,
        "challenger_comments": "Hit all step targets, squat felt strong, energy high.",
    }).get_json()
    assert sub["ok"] is True
    assert sub["status"] == "Submitted"

    rev = client.post("/api/challenge/weekly-checkin/review", json={
        "week_num": 1,
        "coach_feedback": "Awesome Week 1 Ewan! Keep calories at 2173 and steps moving to 11k.",
        "new_target_calories": 2173,
        "new_target_protein_g": 155,
    }).get_json()
    assert rev["ok"] is True
    assert rev["status"] == "Reviewed"

    prog = client.get("/api/challenge/progress/summary").get_json()
    wk1 = [w for w in prog["weeks"] if w["week_num"] == 1][0]
    assert wk1["submission_status"] == "Reviewed"
    assert "Hit all step targets" in wk1["challenger_comments"]
    assert "Awesome Week 1 Ewan!" in wk1["coach_feedback"]


def test_garmin_oauth1_signature_and_client(tmp_path):
    from sync_service import _oauth1_auth_header, _BuiltinGarminClient
    hdr = _oauth1_auth_header(
        "GET",
        "https://connectapi.garmin.com/oauth-service/oauth/preauthorized",
        {"ticket": "ST-12345", "login-url": "https://sso.garmin.com/sso/embed"},
        "ck_test",
        "cs_test",
    )
    assert hdr.startswith("OAuth ")
    assert 'oauth_consumer_key="ck_test"' in hdr
    assert 'oauth_signature="' in hdr
    gc = _BuiltinGarminClient(email="ewan@example.com", password="secret", cookie_path=str(tmp_path / "garmin.json"))
    assert gc.session.headers.get("DI-Backend") == "connectapi.garmin.com"


def test_cohort_blocks_enroll_rollover_and_auth(client):
    # 1. List 5 annual 8-week cohort blocks
    blocks_res = client.get("/api/challenge/blocks").get_json()
    assert blocks_res["ok"] is True
    assert len(blocks_res["blocks"]) >= 5
    active_block = [b for b in blocks_res["blocks"] if b["status"] == "Active"][0]
    upcoming_block = [b for b in blocks_res["blocks"] if b["status"] == "Upcoming"][0]
    assert active_block["invite_code"] == "CS-OCT2026"

    # 2. Create a new 8-week block
    new_blk = client.post("/api/challenge/blocks", json={
        "name": "Block 4 · Late Summer 2027",
        "start_date": "2027-08-16",
        "invite_code": "CS-AUG2027",
        "gap_weeks_after": 2,
    }).get_json()
    assert new_blk["ok"] is True
    assert new_blk["block"]["end_date"] == "2027-10-11"
    assert new_blk["block"]["pre_coaching_date"] == "2027-08-09"

    # 3. Payment / Signup form webhook enrolls a new challenger into the active block
    enroll_res = client.post("/api/challenge/blocks/webhook/enroll", json={
        "invite_code": active_block["invite_code"],
        "client_name": "James Miller",
        "email": "james@example.com",
        "start_weight_kg": 92.0,
        "target_weight_kg": 85.0,
        "start_body_fat_pct": 20.0,
        "protein_g": 170,
        "payment_reference": "stripe_pi_998877",
    }).get_json()
    assert enroll_res["ok"] is True
    assert enroll_res["block"]["invite_code"] == "CS-OCT2026"
    james_pid = enroll_res["profile_id"]

    # 4. Sign in with James's email (sets password on first login)
    login_res = client.post("/api/challenge/auth/login", json={
        "email": "james@example.com",
    }).get_json()
    assert login_res["ok"] is True
    assert login_res["profile_id"] == james_pid

    # 5. Non-admin challenger cannot roll over an entire block; Admin (Ewan) performs the block rollover
    non_admin_roll = client.post("/api/challenge/blocks/rollover", json={
        "from_block_id": active_block["id"],
        "to_block_id": upcoming_block["id"],
    })
    assert non_admin_roll.status_code == 403

    client.post("/api/challenge/auth/login", json={"email": "taylor.ewan@googlemail.com", "password": "csfitness"})
    roll_res = client.post("/api/challenge/blocks/rollover", json={
        "from_block_id": active_block["id"],
        "to_block_id": upcoming_block["id"],
    }).get_json()
    assert roll_res["ok"] is True
    assert roll_res["rolled_over_count"] >= 2


def test_coach_admin_portal_and_three_admins(client):
    # 1. Challenger page no longer shows TV CMS link and shows 4. Settings & Sync
    ch_page = client.get("/challenge")
    assert ch_page.status_code == 200
    html = ch_page.get_data(as_text=True)
    assert "4. Settings &amp; Sync" in html
    assert ">TV CMS<" not in html

    # 2. Dedicated Coach & Admin Portal renders cleanly
    adm_page = client.get("/challenge/admin")
    assert adm_page.status_code == 200
    assert "COACH &amp; ADMIN PORTAL" in adm_page.get_data(as_text=True)

    # 3. 3 Admins (Chris, Laura, Ewan Admin) are configured
    admins_res = client.get("/api/challenge/admin/admins").get_json()
    assert admins_res["ok"] is True
    names = {a["client_name"].lower() for a in admins_res["admins"]}
    assert {"ewan (admin)", "chris", "laura"}.issubset(names)
    ewan_adm = next(a for a in admins_res["admins"] if a["email"] == "taylor.ewan@googlemail.com")
    assert ewan_adm["role"] == "admin"
    assert ewan_adm["has_password"] == 1

    # 4. Update Chris's admin email address
    chris_row = [a for a in admins_res["admins"] if a["client_name"].lower() == "chris"][0]
    upd = client.post("/api/challenge/admin/update-admin-account", json={
        "profile_id": chris_row["profile_id"],
        "email": "chris.coach@taylorfitness.co.uk",
        "role": "admin",
    }).get_json()
    assert upd["ok"] is True
    assert upd["admin"]["email"] == "chris.coach@taylorfitness.co.uk"

    # 5. Challenger deep-dive endpoint returns weekly sheet, trajectory & photos for comparison
    det = client.get("/api/challenge/admin/challenger-detail?profile_id=1&week=1").get_json()
    assert det["ok"] is True
    assert det["profile"]["client_name"] == "Ewan Taylor"
    assert len(det["week_over_week"]) == 9
    assert len(det["week_sheet"]["days"]) == 7

    # 6. 100-challenger summary roster endpoint returns KPIs and summary rows
    ros = client.get("/api/challenge/admin/cohort-summary?week=1").get_json()
    assert ros["ok"] is True
    assert ros["kpis"]["total_challengers"] >= 1
    assert any(r["client_name"] == "Ewan Taylor" for r in ros["roster"])


def test_monday_start_friday_checkin_and_workout_delete(client):
    # 1. Verify Check-In Schedule:
    #    - Week 0 = Day 1 Monday Start (photos_required=True)
    #    - Week 1 = First Friday Check-In (photos_required=False)
    #    - Week 2..8 = Friday Check-Ins (photos_required=True)
    wk0 = client.get("/api/challenge/week/0").get_json()
    assert wk0["checkin_day"] == "Monday (Day 1 Start)"
    assert wk0["photos_required"] is True

    wk1 = client.get("/api/challenge/week/1").get_json()
    assert wk1["checkin_day"] == "Friday"
    assert wk1["checkin_date"] == "2026-10-23"
    assert wk1["photos_required"] is False

    wk2 = client.get("/api/challenge/week/2").get_json()
    assert wk2["checkin_day"] == "Friday"
    assert wk2["checkin_date"] == "2026-10-30"
    assert wk2["photos_required"] is True

    # 2. Add a manual gym workout and a Garmin-synced run on the same day, then delete both
    d = "2026-10-22"
    add_gym = client.post("/api/challenge/activities", json={
        "date": d,
        "activity_type": "strength",
        "category": "GYM",
        "title": "Men's Club",
        "duration_mins": 45,
        "calories": 380,
    }).get_json()
    assert add_gym["ok"] is True
    assert add_gym["checkin"]["training_type"] == "GYM"
    gym_act_id = add_gym["daily_activities"][0]["id"]

    # Simulate a Garmin-synced run activity
    garmin_webhook = client.post("/api/challenge/sync/garmin", json={
        "date": d,
        "steps": 12400,
        "activities": [
            {
                "activityId": "garmin_run_999",
                "activityName": "Morning 5k Run",
                "activityType": "running",
                "durationInSeconds": 1500,
                "distanceInMeters": 5000,
                "ActiveKilocalories": 340,
            }
        ],
    }).get_json()
    assert garmin_webhook["ok"] is True
    ov = client.get(f"/api/challenge/overview?date={d}").get_json()
    assert ov["checkin"]["training_type"] == "GYM & CARDIO"
    assert len(ov["daily_activities"]) == 2
    run_act = [a for a in ov["daily_activities"] if a["garmin_activity_id"] == "garmin_run_999"][0]

    # Delete the Garmin-synced run
    del_run = client.delete(f"/api/challenge/activities/{run_act['id']}").get_json()
    assert del_run["ok"] is True
    assert del_run["training_type"] == "GYM"
    assert len(del_run["daily_activities"]) == 1

    # Re-syncing the same Garmin run should NOT re-import it because it was deleted (tombstoned)
    client.post("/api/challenge/sync/garmin", json={
        "date": d,
        "steps": 12500,
        "activities": [
            {
                "activityId": "garmin_run_999",
                "activityName": "Morning 5k Run",
                "activityType": "running",
                "durationInSeconds": 1500,
                "distanceInMeters": 5000,
            }
        ],
    })
    ov_after_resync = client.get(f"/api/challenge/overview?date={d}").get_json()
    assert len(ov_after_resync["daily_activities"]) == 1

    # Delete the remaining manual gym workout -> training_type resets to REST
    del_gym = client.delete(f"/api/challenge/activities/{gym_act_id}").get_json()
    assert del_gym["ok"] is True
    assert del_gym["training_type"] == "REST"
    assert len(del_gym["daily_activities"]) == 0


def test_multi_user_data_isolation_for_alan_vs_ewan(client):
    """Challengers signing up via invite (e.g. Alan) must NEVER see Ewan's data, photos, Garmin config, or admin endpoints."""
    # 1. Seed Ewan's data (profile_id=1) with a check-in, photo, Garmin email, and weekly submission
    client.post("/api/challenge/checkin", json={
        "date": "2026-10-19",
        "weight_kg": 84.0,
        "steps": 14200,
        "calories": 2150,
        "protein_g": 155,
    })
    client.post("/api/challenge/photos/upload", json={
        "week_num": 0,
        "pose": "Front",
        "taken_date": "2026-10-19",
        "weight_kg": 84.0,
        "photo_data_url": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
    })
    client.post("/api/challenge/integrations", json={
        "garmin_email": "taylor.ewan@gmail.com",
        "mfp_username": "ewantaylor",
    })
    client.post("/api/challenge/weekly-checkin/submit", json={
        "week_num": 1,
        "challenger_comments": "Ewan private week 1 notes",
    })

    # 2. Unauthenticated visitor with challenge_force_unauthed is redirected to /challenge/login
    with client.session_transaction() as sess:
        sess.clear()
        sess["challenge_force_unauthed"] = True
    unauth_resp = client.get("/challenge")
    assert unauth_resp.status_code in (301, 302)
    assert "/challenge/login" in unauth_resp.headers["Location"]

    # 3. Attempting to hijack Ewan's admin account via public /api/challenge/blocks/join is blocked (403)
    hijack_resp = client.post("/api/challenge/blocks/join", json={
        "invite_code": "CS-OCT2026",
        "client_name": "Ewan t",
        "email": "taylor.ewan@gmail.com",
    })
    assert hijack_resp.status_code == 403

    # 4. Alan signs up via the invite code CS-OCT2026
    join_resp = client.post("/api/challenge/blocks/join", json={
        "invite_code": "CS-OCT2026",
        "client_name": "Alan",
        "email": "alan@example.com",
        "password": "alanpassword",
        "start_weight_kg": 90.0,
        "target_weight_kg": 83.0,
        "start_body_fat_pct": 20.0,
        "protein_g": 160,
    })
    assert join_resp.status_code == 200
    join_data = join_resp.get_json()
    assert join_data["ok"] is True
    alan_pid = join_data["profile_id"]
    assert alan_pid != 1

    # 5. Alan fetches /api/challenge/overview -> sees ONLY Alan's empty data, 0 of Ewan's photos, and blank Garmin email
    alan_ov = client.get("/api/challenge/overview?date=2026-10-19").get_json()
    assert alan_ov["profile"]["id"] == alan_pid
    assert alan_ov["profile"]["client_name"] == "Alan"
    assert alan_ov["checkin"]["steps"] == 0
    assert alan_ov["checkin"]["weight_kg"] is None
    assert len(alan_ov["progress_photos"]) == 0
    assert alan_ov["integrations"]["garmin_email"] == ""
    assert alan_ov["integrations"]["mfp_username"] == ""

    # 6. Even if Alan passes ?profile_id=1 on API endpoints, server ignores it and keeps Alan isolated
    spoof_ov = client.get("/api/challenge/overview?date=2026-10-19&profile_id=1").get_json()
    assert spoof_ov["profile"]["id"] == alan_pid
    assert len(spoof_ov["progress_photos"]) == 0

    spoof_photos = client.get("/api/challenge/photos?profile_id=1").get_json()
    assert len(spoof_photos) == 0

    alan_prog = client.get("/api/challenge/progress/summary?profile_id=1").get_json()
    assert alan_prog["profile"]["id"] == alan_pid
    assert len(alan_prog["all_profiles"]) == 1
    assert alan_prog["all_profiles"][0]["id"] == alan_pid
    assert len(alan_prog["weekly_submissions"]) == 0

    # 7. Alan cannot switch user to Ewan (403) or access Coach Admin endpoints (403)
    sw_resp = client.post("/api/challenge/auth/switch-user", json={"profile_id": 1})
    assert sw_resp.status_code in (401, 403)

    assert client.get("/api/challenge/coach/cohort").status_code == 403
    assert client.get("/api/challenge/admin/cohort-summary").status_code == 403
    assert client.get("/api/challenge/admin/challenger-detail?profile_id=1").status_code == 403
    assert client.get("/api/challenge/admin/admins").status_code == 403
    admin_page_resp = client.get("/challenge/admin")
    assert admin_page_resp.status_code in (301, 302)

    # 8. Alan's /api/challenge/blocks only lists Alan, never Ewan or other challengers
    alan_blocks = client.get("/api/challenge/blocks").get_json()
    assert len(alan_blocks["users"]) == 1
    assert alan_blocks["users"][0]["profile_id"] == alan_pid

    # 9. Admin (Ewan Admin: taylor.ewan@googlemail.com / csfitness) signs in and CAN access Admin endpoints and view both Ewan & Alan
    login_ewan = client.post("/api/challenge/auth/login", json={
        "email": "taylor.ewan@googlemail.com",
        "password": "csfitness",
    }).get_json()
    assert login_ewan["ok"] is True
    assert login_ewan["role"] == "admin"

    cohort_sum = client.get("/api/challenge/admin/cohort-summary?week=1").get_json()
    assert cohort_sum["ok"] is True
    names = [r["client_name"] for r in cohort_sum["roster"]]
    assert "Ewan Taylor" in names
    assert "Alan" in names
    assert "Ewan (Admin)" not in names


def test_coach_chris_excel_export_import_and_heic_photos(client):
    """Verify Coach Chris .xlsx workbook export/import and photo convert/upload/delete."""
    import base64
    import io
    import zipfile

    # 1. Log a Week 2 daily check-in and a Men's Workout 1 set log
    ci_res = client.post("/api/challenge/checkins", json={
        "date": "2026-10-26",
        "weight_kg": 81.9,
        "training_type": "GYM",
        "steps": 13631,
        "protein_g": 182,
        "calories": 2095,
        "water_l": 4.0,
        "sleep_mins": 473,
        "stick_to_plan": "Y",
        "notes": "Mens Club - Heavy Deadlifts",
    }).get_json()
    assert ci_res["checkin"]["weight_kg"] == 81.9

    wl_res = client.post("/api/challenge/workouts/log", json={
        "track": "mens",
        "workout_num": 1,
        "week_num": 2,
        "row_key": "W1_A_1",
        "exercise_order": "A",
        "exercise_name": "Barbell Back Squat",
        "target_sets": 1,
        "target_reps": "8",
        "weight_reps": "80kg x8",
        "logged_date": "2026-10-26",
        "mark_checkin_gym": True,
    }).get_json()
    assert wl_res["ok"] is True

    # 2. Export Coach Chris .xlsx for Week 2
    xls_res = client.get("/api/challenge/export/excel?week_num=2")
    assert xls_res.status_code == 200
    assert "spreadsheetml.sheet" in xls_res.mimetype
    xls_bytes = xls_res.data
    assert len(xls_bytes) > 50000

    with zipfile.ZipFile(io.BytesIO(xls_bytes), "r") as zf:
        names = set(zf.namelist())
        # All 6 sheets + 8 embedded CS Fitness JPEG logos preserved
        for idx in range(1, 7):
            assert f"xl/worksheets/sheet{idx}.xml" in names
        for idx in range(1, 9):
            assert f"xl/media/image{idx}.jpeg" in names
        sheet2_xml = zf.read("xl/worksheets/sheet2.xml").decode("utf-8")
        sheet3_xml = zf.read("xl/worksheets/sheet3.xml").decode("utf-8")
        assert "81.9" in sheet2_xml
        assert "13631" in sheet2_xml
        assert "81.9" in sheet3_xml

    # 3. Round-trip import the generated .xlsx back into the app
    imp_res = client.post(
        "/api/challenge/import/excel",
        data={"file": (io.BytesIO(xls_bytes), "Ewan_t_CS_Fitness_Week_2_CheckIn.xlsx")},
        content_type="multipart/form-data",
    ).get_json()
    assert imp_res["ok"] is True
    assert imp_res["imported_days"] >= 1
    assert imp_res["imported_workouts"] >= 1

    # 4. Test photo convert endpoint and pose upload + delete
    png_1x1 = base64.b64decode(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="
    )
    conv_res = client.post(
        "/api/challenge/photos/convert",
        data={"file": (io.BytesIO(png_1x1), "IMG_1838.HEIC"), "max_dim": "600"},
        content_type="multipart/form-data",
    ).get_json()
    assert conv_res["ok"] is True
    assert conv_res["photo_data_url"].startswith("data:image/jpeg;base64,")

    up_res = client.post("/api/challenge/photos/upload", json={
        "week_num": 2,
        "pose": "Side",
        "taken_date": "2026-10-30",
        "weight_kg": 81.9,
        "photo_data_url": conv_res["photo_data_url"],
    }).get_json()
    assert up_res["ok"] is True
    assert any(p["week_num"] == 2 and p["pose"] == "Side" for p in up_res["photos"])

    del_res = client.delete("/api/challenge/photos/upload", json={
        "week_num": 2,
        "pose": "Side",
    }).get_json()
    assert del_res["ok"] is True
    assert not any(p["week_num"] == 2 and p["pose"] == "Side" for p in del_res["photos"])


def test_simplified_daily_mobile_and_garmin_2fa(client, monkeypatch):
    # 1. Verify /challenge contains the simplified mobile-first Daily view + Desktop Garmin 2FA input
    res = client.get("/challenge")
    assert res.status_code == 200
    html = res.get_data(as_text=True)
    assert "op-btn-sync-garmin" in html
    assert "op-training-btns" in html
    assert "e.g. 3 x 5k at 5 min miles" in html
    assert "Submit Monday" in html
    assert "Weekly Round-Up (Auto-Collated)" in html
    assert "cfg-garmin-mfa-code" in html
    assert "Verify 2FA Code" in html

    # 2. Save Monday daily entry with BOTH (GYM & CARDIO) and workout note, verify weekly round-up collation
    save_res = client.post("/api/challenge/checkins", json={
        "date": "2026-10-19",
        "weight_kg": 83.4,
        "steps": 12450,
        "calories": 2160,
        "protein_g": 155,
        "water_l": 3.8,
        "sleep": "8h 15m",
        "training_type": "GYM & CARDIO",
        "notes": "3 x 5k at 5 min miles",
    }).get_json()
    assert "checkin" in save_res
    assert save_res["checkin"]["training_type"] == "GYM & CARDIO"
    assert save_res["checkin"]["notes"] == "3 x 5k at 5 min miles"
    assert save_res["checkin"]["sleep_mins"] == 495

    ov = client.get("/api/challenge/overview?date=2026-10-19").get_json()
    avgs = ov["current_week_sheet"]["averages"]
    assert avgs["days_logged"] >= 1
    assert avgs["avg_steps"] >= 12450

    # 3. Verify Garmin 2FA challenge propagation via /api/challenge/sync/connect
    import challenge_progress

    def fake_fetch_garmin(email, pw, target_date=None, tokenstore_dir=None, mfa_code=None, **kwargs):
        if not mfa_code:
            return {
                "ok": False,
                "needs_mfa": True,
                "error": "🔐 Garmin 2-Factor Auth: Enter the 6-digit verification code sent by Garmin.",
            }
        return {
            "ok": True,
            "parsed": {
                "steps": 11800,
                "sleep_mins": 480,
                "sleep_str": "8h 00m",
                "parsed_activities": [],
            },
        }

    monkeypatch.setattr(challenge_progress, "fetch_live_garmin_data", fake_fetch_garmin)

    r_mfa = client.post("/api/challenge/sync/connect", json={
        "date": "2026-10-19",
        "garmin_email": "ewan@example.com",
        "garmin_password": "secret",
    }).get_json()
    assert r_mfa["ok"] is True
    assert r_mfa["needs_mfa"] is True
    assert "6-digit" in r_mfa["garmin_status"]

    r_verified = client.post("/api/challenge/sync/connect", json={
        "date": "2026-10-19",
        "garmin_email": "ewan@example.com",
        "garmin_password": "secret",
        "mfa_code": "654321",
    }).get_json()
    assert r_verified["ok"] is True
    assert r_verified["needs_mfa"] is False
    assert "11,800 steps" in r_verified["garmin_status"]


def test_blank_fields_forgot_password_garmin_non2fa_and_apple_health(client, monkeypatch, tmp_path):
    """Verify blank daily inputs, forgot password flow, Garmin non-2FA + 2FA login, and Apple Health workflow."""
    # 1. Daily fields in /challenge have blank placeholders (no target numbers pre-populated)
    ch_html = client.get("/challenge").get_data(as_text=True)
    assert 'id="op-steps" class="op-big-input" placeholder=""' in ch_html
    assert 'id="op-cals" class="op-big-input" placeholder=""' in ch_html
    assert 'id="op-prot" class="op-big-input" placeholder=""' in ch_html
    assert 'id="op-water" class="op-big-input" placeholder=""' in ch_html

    # 2. Forgot password & reset password flow (via Cohort Invite Code & via 6-digit reset_code)
    join_res = client.post("/api/challenge/blocks/join", json={
        "invite_code": "CS-OCT2026",
        "client_name": "Sarah",
        "email": "sarah@example.com",
        "password": "oldpassword123",
    }).get_json()
    assert join_res["ok"] is True

    fp_res = client.post("/api/challenge/auth/forgot-password", json={
        "email": "sarah@example.com",
    }).get_json()
    assert fp_res["ok"] is True

    # Reset using cohort block invite code CS-OCT2026
    rst_res = client.post("/api/challenge/auth/reset-password", json={
        "email": "sarah@example.com",
        "verification": "CS-OCT2026",
        "new_password": "newpassword456",
    }).get_json()
    assert rst_res["ok"] is True

    # Login with old password fails; login with new password succeeds
    bad_login = client.post("/api/challenge/auth/login", json={
        "email": "sarah@example.com",
        "password": "oldpassword123",
    })
    assert bad_login.status_code == 401
    good_login = client.post("/api/challenge/auth/login", json={
        "email": "sarah@example.com",
        "password": "newpassword456",
    }).get_json()
    assert good_login["ok"] is True

    # 3. Apple Health workflow: tokenized webhook URL & 1-click simulate test
    integ_res = client.get("/api/challenge/integrations").get_json()
    webhook_token = integ_res["webhook_token"]
    assert webhook_token.startswith("csf-p")

    # Simulate Apple Health + MFP HealthKit sync
    ah_sim = client.post("/api/challenge/sync/apple-health", json={
        "simulate": True,
        "date": "2026-10-20",
    }).get_json()
    assert ah_sim["ok"] is True
    assert ah_sim["checkin"]["steps"] == 11420
    assert ah_sim["checkin"]["protein_g"] > 0

    # Unauthenticated iOS Shortcut call using ?token=<webhook_token> updates Sarah's profile
    with client.session_transaction() as sess:
        sess.clear()
        sess["challenge_force_unauthed"] = True
    ah_tok = client.post(
        f"/api/challenge/sync/apple-health?token={webhook_token}",
        json={
            "date": "2026-10-21",
            "steps": 13850,
            "sleep_hours": 8.2,
            "weight_kg": 71.4,
            "calories": 1950,
            "protein_g": 148,
            "water_l": 3.5,
        },
    ).get_json()
    assert ah_tok["ok"] is True
    assert ah_tok["profile_id"] == join_res["profile_id"]
    assert ah_tok["checkin"]["steps"] == 13850
    assert ah_tok["checkin"]["calories"] == 1950

    # 4. Garmin non-2FA login works even when return_on_mfa=True is used
    import sys
    import types
    from sync_service import fetch_live_garmin_data

    class FakeGarth:
        profile = {"displayName": "ewan_garmin", "fullName": "Ewan Taylor"}
        def dump(self, path):
            import os
            os.makedirs(path, exist_ok=True)
            with open(os.path.join(path, "oauth1_token.json"), "w") as f:
                f.write("{}")
        def dumps(self):
            return '{"oauth1":"ok"}'
        def loads(self, s):
            pass

    class FakeGarmin:
        def __init__(self, email=None, pw=None, return_on_mfa=False):
            self.email = email
            self.pw = pw
            self.return_on_mfa = return_on_mfa
            self.display_name = None
            self.garth = FakeGarth()
        def login(self, tokenstore=None):
            if tokenstore:
                self.display_name = "ewan_garmin"
                return True
            if self.return_on_mfa:
                # Simulate garminconnect returning early without setting self.display_name
                return ("oauth1_tok", "oauth2_tok")
            self.display_name = "ewan_garmin"
            return True
        def get_stats(self, d):
            assert self.display_name == "ewan_garmin", "display_name must be initialized!"
            return {"totalSteps": 12345, "restingHeartRate": 54, "bodyBatteryMostRecentValue": 82}
        def get_sleep_data(self, d):
            return {"dailySleepDTO": {"sleepTimeSeconds": 28800, "sleepScores": {"overall": {"value": 86}}}}
        def get_body_composition(self, d):
            return {"totalAverage": {"weight": 83200}}
        def get_activities_by_date(self, s, e):
            return []

    fake_mod = types.ModuleType("garminconnect")
    fake_mod.Garmin = FakeGarmin
    monkeypatch.setitem(sys.modules, "garminconnect", fake_mod)

    g_res = fetch_live_garmin_data(
        "taylor.ewan@gmail.com",
        "mygarminpass",
        target_date="2026-10-20",
        tokenstore_dir=str(tmp_path / "garmin_tok"),
        force_relogin=True,
    )
    assert g_res["ok"] is True
    assert g_res["parsed"]["steps"] == 12345
    assert g_res["parsed"]["weight_kg"] == 83.2
    assert g_res["token_dump"] == '{"oauth1":"ok"}'

    # 5. garminconnect 0.3+ compatibility: Garmin has .client (NativeGarminClient) and NO .garth attribute!
    class FakeNativeClient03:
        profile = {"displayName": "ewan_native_03", "fullName": "Ewan Taylor"}
        def dump(self, path):
            import os
            os.makedirs(path, exist_ok=True)
            with open(os.path.join(path, "garmin_tokens.json"), "w") as f:
                f.write('{"di_token":"ok_03"}')
        def dumps(self):
            return '{"di_token":"ok_03"}'
        def loads(self, s):
            if "oauth1_token" in s:
                raise ValueError("Legacy garth token format not supported in 0.3+")

    class FakeGarmin03NoGarth:
        def __init__(self, email=None, pw=None, return_on_mfa=False):
            self.email = email
            self.pw = pw
            self.return_on_mfa = return_on_mfa
            self.display_name = None
            self.full_name = None
            self.unit_system = None
            self.client = FakeNativeClient03()
            # Intentionally NO self.garth attribute!
        def _load_profile_and_settings(self):
            self.display_name = "ewan_native_03"
            self.full_name = "Ewan Taylor"
            self.unit_system = "metric"
        def login(self, tokenstore=None):
            if tokenstore:
                self._load_profile_and_settings()
                return (None, None)
            if self.return_on_mfa:
                # garminconnect 0.3+ returns (None, None) when MFA is not needed
                return (None, None)
            self._load_profile_and_settings()
            return (None, None)
        def get_stats(self, d):
            assert not hasattr(self, "garth"), "Must not rely on .garth in 0.3+"
            assert self.display_name == "ewan_native_03"
            return {"totalSteps": 14560, "restingHeartRate": 52, "bodyBatteryMostRecentValue": 88}
        def get_sleep_data(self, d):
            return {"dailySleepDTO": {"sleepTimeSeconds": 29400, "sleepScores": {"overall": {"value": 89}}}}
        def get_body_composition(self, d):
            return {"totalAverage": {"weight": 82900}}
        def get_activities_by_date(self, s, e):
            return [{"activityType": {"typeKey": "strength_training"}, "activityName": "Men Workout 1"}]

    fake_mod_03 = types.ModuleType("garminconnect")
    fake_mod_03.Garmin = FakeGarmin03NoGarth
    monkeypatch.setitem(sys.modules, "garminconnect", fake_mod_03)

    # Also test that a legacy garth token_dump ("oauth1_token.json") in DB/dir is cleanly ignored in 0.3+
    tok_dir_03 = tmp_path / "garmin_tok_03"
    tok_dir_03.mkdir(parents=True, exist_ok=True)
    (tok_dir_03 / "oauth1_token.json").write_text("{}")

    g_res_03 = fetch_live_garmin_data(
        "taylor.ewan@gmail.com",
        "mygarminpass",
        target_date="2026-10-20",
        tokenstore_dir=str(tok_dir_03),
        saved_token_dump='[{"filename":"oauth1_token.json"}]',
        force_relogin=False,
    )
    assert g_res_03["ok"] is True, f"Expected ok=True without garth error, got: {g_res_03}"
    assert "garth" not in g_res_03.get("error", "").lower()
    assert g_res_03["parsed"]["steps"] == 14560
    assert g_res_03["parsed"]["weight_kg"] == 82.9
    assert g_res_03["parsed"]["training_type"] == "GYM"
    assert g_res_03["token_dump"] == '{"di_token":"ok_03"}'
    assert not (tok_dir_03 / "oauth1_token.json").exists()

    # 6. Verify Daily WhatsApp Summary + 4-Photo Collage UI and API
    re_login = client.post("/api/challenge/auth/login", json={
        "email": "sarah@example.com",
        "password": "newpassword456",
    }).get_json()
    assert re_login["ok"] is True

    html_page = client.get("/challenge").get_data(as_text=True)
    assert 'id="op-whatsapp-summary-card"' in html_page
    assert 'id="op-daily-4photos-grid"' in html_page
    assert 'id="op-wa-caption-box"' in html_page
    assert 'id="op-daily-collage-canvas"' in html_page

    for idx, slot_name in enumerate(["Breakfast", "Lunch", "Dinner", "Workout / Event"], start=1):
        dm_res = client.post("/api/challenge/daily-moments", json={
            "date": "2026-10-20",
            "slot": slot_name,
            "caption": f"Photo {idx}",
            "photo_data_url": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
        }).get_json()
        assert dm_res["ok"] is True
    assert len(dm_res["moments"]) == 4



def test_email_username_verification_morning_weight_and_teamup(client):
    """Test Email + Username signup, clickable Email Verification link, Morning Weight vs End-of-Day save, and TeamUp integration."""
    # 1. Create account with both email (primary sign-in) and username
    join_res = client.post("/api/challenge/blocks/join", json={
        "invite_code": "CS-OCT2026",
        "email": "liam@example.com",
        "username": "liamfit",
        "client_name": "Liam Connor",
        "password": "liampass123",
        "start_weight_kg": 86.0,
        "target_weight_kg": 79.5,
        "start_body_fat_pct": 18.0,
        "protein_g": 160,
    }).get_json()
    assert join_res["ok"] is True
    assert join_res["email"] == "liam@example.com"
    assert join_res["username"] == "liamfit"
    assert join_res["email_verified"] is False
    assert join_res["verification_url"].startswith("/challenge/verify-email?token=")

    # 2. Clicking the email verification link marks email_verified = True and redirects to /challenge/login?verified=1
    ver_resp = client.get(join_res["verification_url"])
    assert ver_resp.status_code in (301, 302)
    assert "verified=1" in ver_resp.headers["Location"]

    st_res = client.get("/api/challenge/auth/status").get_json()
    assert st_res["ok"] is True
    assert st_res["email"] == "liam@example.com"
    assert st_res["username"] == "liamfit"
    assert st_res["email_verified"] is True

    # 3. Morning Weight Save (first thing in the morning) followed by End-of-Day Stats Save tonight
    #    Morning: user records only weight_kg + weigh_time
    am_save = client.post("/api/challenge/checkins", json={
        "date": "2026-10-20",
        "weight_kg": 85.4,
        "weigh_time": "06:40",
    }).get_json()
    assert am_save["checkin"]["weight_kg"] == 85.4
    assert am_save["checkin"]["weigh_time"] == "06:40"
    assert am_save["checkin"]["steps"] == 0

    #    End of Day: user syncs/submits steps, calories, protein, water, sleep, training & note WITHOUT sending weight_kg
    pm_save = client.post("/api/challenge/checkins", json={
        "date": "2026-10-20",
        "steps": 13200,
        "calories": 2140,
        "protein_g": 162,
        "water_l": 3.8,
        "sleep": "7h 50m",
        "training_type": "GYM",
        "notes": "Heavy squats & RDLs",
    }).get_json()
    # Morning weight (85.4 kg @ 06:40) MUST still be preserved alongside End-of-Day stats!
    assert pm_save["checkin"]["weight_kg"] == 85.4
    assert pm_save["checkin"]["weigh_time"] == "06:40"
    assert pm_save["checkin"]["steps"] == 13200
    assert pm_save["checkin"]["calories"] == 2140
    assert pm_save["checkin"]["protein_g"] == 162
    assert pm_save["checkin"]["training_type"] == "GYM"
    assert pm_save["checkin"]["notes"] == "Heavy squats & RDLs"

    # 4. TeamUp gym management webhook: auto-enrolls/links member by email & auto-logs attended class
    tu_webhook = client.post("/api/challenge/teamup/webhook", json={
        "event": "class.attended",
        "email": "liam@example.com",
        "customer_id": "tu_cust_7788",
        "class_name": "CS Sweat Conditioning",
        "date": "2026-10-20",
    }).get_json()
    assert tu_webhook["ok"] is True
    assert tu_webhook["profile_id"] == join_res["profile_id"]
    assert tu_webhook["teamup_customer_id"] == "tu_cust_7788"
    assert tu_webhook["class_logged"] == "CS Sweat Conditioning"

    # Since Liam already had GYM on 2026-10-20 and attended a CARDIO class in TeamUp, training_type upgrades to GYM & CARDIO
    ov_after_tu = client.get("/api/challenge/overview?date=2026-10-20").get_json()
    assert ov_after_tu["checkin"]["training_type"] == "GYM & CARDIO"
    assert "CS Sweat Conditioning" in ov_after_tu["checkin"]["notes"]


def test_multi_day_checkin_and_garmin_persistence_across_restart(client):
    """Verify multi-day check-ins, workout logs, daily moments, and Garmin credentials/tokens survive backup export + rehydration."""
    # Log in as Ewan (profile_id=1)
    client.post("/api/challenge/auth/login", json={"email": "taylor.ewan@gmail.com"})

    # 1. Save Garmin sync credentials & token
    integ_res = client.post("/api/challenge/integrations", json={
        "garmin_email": "taylor.ewan@gmail.com",
        "garmin_password": "mygarminsecretpassword",
        "garmin_token_dump": '{"di_token":"valid_garmin_token_123"}',
    }).get_json()
    assert integ_res["garmin_email"] == "taylor.ewan@gmail.com"
    assert integ_res["garmin_password_set"] == 1
    assert integ_res["garmin_password_b64"] != ""
    assert integ_res["garmin_token_dump"] == '{"di_token":"valid_garmin_token_123"}'

    # 2. Save multiple consecutive days of check-ins (e.g. Oct 26, Oct 27, Oct 28)
    for d_str, wt, steps, cals, prot, slp in [
        ("2026-10-26", 83.2, 13400, 2150, 154, "8h 10m"),
        ("2026-10-27", 83.0, 14100, 2120, 158, "7h 55m"),
        ("2026-10-28", 82.8, 12950, 2170, 152, "8h 05m"),
    ]:
        c_res = client.post("/api/challenge/checkins", json={
            "date": d_str,
            "weight_kg": wt,
            "steps": steps,
            "calories": cals,
            "protein_g": prot,
            "water_l": 3.7,
            "sleep": slp,
            "training_type": "GYM",
            "notes": f"Completed session on {d_str}",
        }).get_json()
        assert c_res["checkin"]["weight_kg"] == wt
        assert c_res["checkin"]["steps"] == steps

    # 3. Export full profile backup (includes daily_checkins, workout_logs, integrations with Garmin auth)
    backup = client.get("/api/challenge/backup/export").get_json()
    assert backup["ok"] is True
    assert backup["integrations"]["garmin_email"] == "taylor.ewan@gmail.com"
    assert backup["integrations"]["garmin_password_b64"] != ""
    assert backup["integrations"]["garmin_token_dump"] == '{"di_token":"valid_garmin_token_123"}'
    exported_dates = {c["date"] for c in backup["daily_checkins"]}
    assert {"2026-10-26", "2026-10-27", "2026-10-28"}.issubset(exported_dates)

    # 4. Simulate an ephemeral container restart wiping daily_checkins, workout_logs, and user_sync_integrations
    from database import get_db
    with client.application.app_context():
        db = get_db()
        db.execute("DELETE FROM daily_checkins WHERE profile_id=1 AND date >= '2026-10-26'")
        db.execute("DELETE FROM user_sync_integrations WHERE profile_id=1")
        db.commit()

    # 5. Rehydrate via /api/challenge/backup/import (and verify workout_logs ON CONFLICT does not throw)
    backup["workout_logs"] = [
        {
            "track": "mens",
            "workout_num": 1,
            "week_num": 2,
            "row_key": "M1_A1",
            "exercise_order": "A1",
            "exercise_name": "BB Back Squat",
            "target_sets": 4,
            "target_reps": "8",
            "weight_reps": "100kg x 8",
            "set_logs_json": "[]",
            "logged_date": "2026-10-26",
            "notes": "Strong",
        },
        {
            "track": "mens",
            "workout_num": 2,
            "week_num": 2,
            "row_key": "M1_A1",
            "exercise_order": "A1",
            "exercise_name": "Incline DB Bench",
            "target_sets": 4,
            "target_reps": "10",
            "weight_reps": "34kg x 10",
            "set_logs_json": "[]",
            "logged_date": "2026-10-27",
            "notes": "Solid",
        },
    ]
    imp_res = client.post("/api/challenge/backup/import", json=backup).get_json()
    assert imp_res["ok"] is True
    assert imp_res["restored"]["daily_checkins"] >= 3
    assert imp_res["restored"]["workout_logs"] == 2
    assert imp_res["restored"]["integrations"] == 1

    # 6. Verify all 3 days + Garmin credentials/tokens are restored on the server
    ov_oct28 = client.get("/api/challenge/overview?date=2026-10-28").get_json()
    assert ov_oct28["checkin"]["weight_kg"] == 82.8
    assert ov_oct28["checkin"]["steps"] == 12950
    assert ov_oct28["checkin"]["sleep_mins"] == 485
    assert ov_oct28["checkin"]["sleep_str"] == "8hrs 05 mins"
    assert ov_oct28["integrations"]["garmin_email"] == "taylor.ewan@gmail.com"
    assert ov_oct28["integrations"]["garmin_password_set"] == 1
    assert ov_oct28["integrations"]["garmin_token_dump"] == '{"di_token":"valid_garmin_token_123"}'


def test_mobile_daily_notes_carryover_to_weekly_sheet_and_excel(client):
    """Verify daily notes captured on mobile (mindset_win) carry over next to workouts in the Weekly Sheet and Excel."""
    import io
    import zipfile

    ch_html = client.get("/challenge").get_data(as_text=True)
    assert 'id="op-daily-note"' in ch_html
    assert 'id="op-weekly-notes-rollup"' in ch_html
    assert 'id="op-wk-daily-notes-review"' in ch_html
    assert 'id="desktop-wk-daily-notes-review"' in ch_html

    # 1. Save a day with both a workout note and a daily context note
    res = client.post("/api/challenge/checkins", json={
        "date": "2026-10-29",
        "weight_kg": 81.9,
        "steps": 14800,
        "calories": 2110,
        "protein_g": 165,
        "training_type": "GYM",
        "notes": "Strength (50 min)",
        "mindset_win": "High energy today, slept great despite travel",
    }).get_json()
    assert res["checkin"]["notes"] == "Strength (50 min)"
    assert res["checkin"]["mindset_win"] == "High energy today, slept great despite travel"

    # 2. Fetch Week 2 sheet and verify workout + daily note appear side-by-side
    sheet = client.get("/api/challenge/week/2").get_json()
    thu_row = [r for r in sheet["rows"] if r["date"] == "2026-10-29"][0]
    assert thu_row["workout_note"] == "Strength (50 min)"
    assert thu_row["daily_note"] == "High energy today, slept great despite travel"
    assert thu_row["notes"] == "Strength (50 min) · 📝 High energy today, slept great despite travel"

    # 3. Editing the combined string from the Weekly Check-In Sheet table splits cleanly without duplicating "· 📝"
    edit_res = client.post("/api/challenge/checkins", json={
        "date": "2026-10-29",
        "notes": "Strength (50 min) · 📝 High energy today, hit PB on incline press",
    }).get_json()
    assert edit_res["checkin"]["notes"] == "Strength (50 min)"
    assert edit_res["checkin"]["mindset_win"] == "High energy today, hit PB on incline press"

    # 4. Verify Coach Chris .xlsx export includes both workout and daily note side-by-side
    xls_bytes = client.get("/api/challenge/export/excel?week_num=2").data
    with zipfile.ZipFile(io.BytesIO(xls_bytes), "r") as zf:
        shared_strings_xml = zf.read("xl/sharedStrings.xml").decode("utf-8")
        assert "Strength (50 min)" in shared_strings_xml
        assert "High energy today, hit PB on incline press" in shared_strings_xml


def test_multi_user_data_isolation_and_restart_recovery(client):
    """Verify Alan's account has zero data leakage from Ewan, survives ephemeral DB resets, and TV Nov 9-13 schedule is seeded."""
    from database import get_db, seed_default_tv_sessions

    # 1. Unauthenticated requests must be rejected with 401 and never leak Ewan's profile
    with client.session_transaction() as sess:
        sess.clear()
        sess["challenge_force_unauthed"] = True

    unauthed_ov = client.get("/api/challenge/overview?date=2026-10-20")
    assert unauthed_ov.status_code == 401
    unauthed_st = client.get("/api/challenge/auth/status").get_json()
    assert unauthed_st["authenticated"] is False
    assert unauthed_st["client_name"] == ""
    assert unauthed_st["profile_id"] is None

    # 2. Enroll Alan as a challenger (profile_id > 1)
    join_res = client.post("/api/challenge/blocks/join", json={
        "invite_code": "CS-OCT2026",
        "email": "alan@example.com",
        "username": "alan_test",
        "client_name": "Alan Tester",
        "password": "alanpassword123",
        "start_weight_kg": 92.5,
        "target_weight_kg": 85.0,
        "start_body_fat_pct": 20.0,
        "protein_g": 170,
    }).get_json()
    assert join_res["ok"] is True
    alan_pid = join_res["profile_id"]
    assert alan_pid > 1

    # Clear force_unauthed flag now that Alan is logged in
    with client.session_transaction() as sess:
        sess.pop("challenge_force_unauthed", None)

    # 3. Verify Alan's overview, integrations, check-ins, and WhatsApp feed have zero Ewan data
    alan_ov = client.get("/api/challenge/overview?date=2026-10-20").get_json()
    assert alan_ov["profile"]["id"] == alan_pid
    assert alan_ov["profile"]["client_name"] == "Alan Tester"
    assert alan_ov["profile"]["start_weight_kg"] == 92.5
    assert alan_ov["profile"]["target_weight_kg"] == 85.0
    assert alan_ov["integrations"]["garmin_email"] == ""
    assert alan_ov["checkin"]["steps"] == 0
    assert alan_ov["checkin"]["weight_kg"] is None

    # Attempting to pass ?profile_id=1 while logged in as Alan (challenger role) must still return Alan's profile
    spoof_ov = client.get("/api/challenge/overview?date=2026-10-20&profile_id=1").get_json()
    assert spoof_ov["profile"]["id"] == alan_pid
    assert spoof_ov["profile"]["client_name"] == "Alan Tester"

    wa_feed = client.get("/api/challenge/whatsapp/feed").get_json()
    for msg in wa_feed.get("posts", []):
        assert msg["sender"] not in ("Ewan Taylor", "Ewan t")

    # 4. Log check-in and Garmin email for Alan and export backup
    client.post("/api/challenge/checkins", json={
        "date": "2026-10-20",
        "weight_kg": 91.8,
        "steps": 11500,
        "calories": 2250,
        "protein_g": 172,
        "notes": "Alan upper body session",
    })
    client.post("/api/challenge/integrations", json={
        "garmin_email": "alan.garmin@example.com",
    })
    alan_backup = client.get("/api/challenge/backup/export").get_json()
    assert alan_backup["ok"] is True
    assert alan_backup["profile"]["client_name"] == "Alan Tester"

    # 5. Simulate ephemeral container restart wiping Alan's SQLite rows while his signed session cookie remains
    with client.application.app_context():
        db = get_db()
        db.execute("DELETE FROM daily_checkins WHERE profile_id=?", (alan_pid,))
        db.execute("DELETE FROM user_sync_integrations WHERE profile_id=?", (alan_pid,))
        db.execute("DELETE FROM challenge_user_accounts WHERE profile_id=?", (alan_pid,))
        db.execute("DELETE FROM challenge_profiles WHERE id=?", (alan_pid,))
        db.commit()

    # Alan's next request must auto-recover Alan's profile from his signed session (NOT fall back to Ewan t!)
    recovered_ov = client.get("/api/challenge/overview?date=2026-10-20").get_json()
    assert recovered_ov["profile"]["client_name"] == "Alan Tester"
    assert recovered_ov["profile"]["start_weight_kg"] == 92.5

    # And rehydrating Alan's backup payload succeeds for profile_id > 1
    imp_res = client.post("/api/challenge/backup/import", json=alan_backup).get_json()
    assert imp_res["ok"] is True
    restored_ov = client.get("/api/challenge/overview?date=2026-10-20").get_json()
    assert restored_ov["profile"]["client_name"] == "Alan Tester"
    assert restored_ov["checkin"]["weight_kg"] == 91.8
    assert restored_ov["checkin"]["steps"] == 11500
    assert restored_ov["integrations"]["garmin_email"] == "alan.garmin@example.com"

    # 6. Verify TV workouts and calendar schedule for Mon 9 Nov - Fri 13 Nov 2026 are seeded
    with client.application.app_context():
        db = get_db()
        seed_default_tv_sessions(db)
        db.commit()
        cal_rows = db.execute(
            """SELECT c.date, s.name
               FROM calendar c
               JOIN sessions s ON s.id = c.session_id
               WHERE c.date BETWEEN '2026-11-09' AND '2026-11-13'
               ORDER BY c.date"""
        ).fetchall()
        assert [ (r["date"], r["name"]) for r in cal_rows ] == [
            ("2026-11-09", "CS Performance - Mon 9 Nov | Full Body"),
            ("2026-11-10", "CS Performance - Tue 10 Nov | Cardio + Conditioning"),
            ("2026-11-11", "CS Performance - Wed 11 Nov | Full Body"),
            ("2026-11-12", "CS Performance - Thu 12 Nov | Active Rest"),
            ("2026-11-13", "CS Performance - Fri 13 Nov | Full Body"),
        ]


def test_legacy_daily_checkins_unique_date_migration_and_day_switch(client):
    """Verify legacy single-column UNIQUE(date) on daily_checkins is auto-migrated to UNIQUE(profile_id, date) so switching days or syncing Garmin never 500s."""
    from database import get_db

    # Simulate an existing DB that still had legacy `date TEXT NOT NULL UNIQUE`
    with client.application.app_context():
        db = get_db()
        db.execute("DROP TABLE IF EXISTS daily_checkins_legacy_tmp")
        db.execute(
            """CREATE TABLE daily_checkins_legacy_tmp (
                id                    INTEGER PRIMARY KEY AUTOINCREMENT,
                profile_id            INTEGER NOT NULL DEFAULT 1,
                date                  TEXT NOT NULL UNIQUE,
                weight_kg             REAL,
                weigh_time            TEXT NOT NULL DEFAULT '06:30',
                training_type         TEXT NOT NULL DEFAULT 'REST',
                steps                 INTEGER NOT NULL DEFAULT 0,
                protein_g             INTEGER NOT NULL DEFAULT 0,
                calories              INTEGER NOT NULL DEFAULT 0,
                carbs_g               INTEGER NOT NULL DEFAULT 0,
                fats_g                INTEGER NOT NULL DEFAULT 0,
                fibre_g               INTEGER NOT NULL DEFAULT 0,
                water_l               REAL NOT NULL DEFAULT 0.0,
                sleep_mins            INTEGER NOT NULL DEFAULT 0,
                sleep_str             TEXT NOT NULL DEFAULT '',
                sleep_score           INTEGER,
                body_battery          INTEGER,
                resting_hr            INTEGER,
                stick_to_plan         TEXT NOT NULL DEFAULT 'Y',
                notes                 TEXT NOT NULL DEFAULT '',
                caffeine_cutoff_met   INTEGER NOT NULL DEFAULT 0,
                electrolytes_taken    INTEGER NOT NULL DEFAULT 0,
                morning_steps_banked  INTEGER NOT NULL DEFAULT 0,
                checkpoint_12pm_5k    INTEGER NOT NULL DEFAULT 0,
                checkpoint_5pm_10k    INTEGER NOT NULL DEFAULT 0,
                mindset_win           TEXT NOT NULL DEFAULT '',
                class_attended        TEXT NOT NULL DEFAULT '',
                sync_source_garmin    TEXT NOT NULL DEFAULT '',
                sync_source_nutrition TEXT NOT NULL DEFAULT '',
                updated_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )"""
        )
        # Insert a row on 2026-11-04 (Wed 4 Nov) belonging to another profile (profile_id=6)
        db.execute(
            "INSERT INTO daily_checkins_legacy_tmp (profile_id, date, steps) VALUES (6, '2026-11-04', 0)"
        )
        db.execute(
            "INSERT INTO daily_checkins_legacy_tmp (profile_id, date, weight_kg, steps) VALUES (1, '2026-11-06', 84.5, 17435)"
        )
        db.execute("DROP TABLE daily_checkins")
        db.execute("ALTER TABLE daily_checkins_legacy_tmp RENAME TO daily_checkins")
        db.commit()

    # Log in as Ewan (profile_id=1) and switch from Fri 6 Nov (2026-11-06) to Wed 4 Nov (2026-11-04)
    client.post("/api/challenge/auth/login", json={"email": "taylor.ewan@gmail.com"})
    r_fri = client.get("/api/challenge/overview?date=2026-11-06")
    assert r_fri.status_code == 200
    assert r_fri.get_json()["checkin"]["date"] == "2026-11-06"
    assert r_fri.get_json()["checkin"]["steps"] == 17435

    r_wed = client.get("/api/challenge/overview?date=2026-11-04")
    assert r_wed.status_code == 200
    wed_data = r_wed.get_json()
    assert wed_data["date"] == "2026-11-04"
    assert wed_data["checkin"]["date"] == "2026-11-04"
    assert wed_data["checkin"]["profile_id"] == 1

    # Saving check-in data on 2026-11-04 for profile_id=1 must succeed without colliding with profile_id=6
    r_save = client.post("/api/challenge/checkins", json={
        "date": "2026-11-04",
        "weight_kg": 84.8,
        "steps": 13100,
    })
    assert r_save.status_code == 200
    assert r_save.get_json()["checkin"]["weight_kg"] == 84.8
    assert r_save.get_json()["checkin"]["steps"] == 13100


def test_weekly_checkin_persistence_and_cropped_photos_restore(client):
    """Verify Week 0 & Week 3 cropped photos and Week 3 write-up restore cleanly and survive ensure_blocks_and_auth_tables."""
    import json
    import os
    from database import get_db
    from challenge_blocks import _restore_backup_payload, ensure_blocks_and_auth_tables

    client.post("/api/challenge/auth/login", json={"email": "taylor.ewan@gmail.com"})

    seed_path = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "data", "ewan_seed_backup.json"))
    with open(seed_path, "r") as f:
        seed_payload = json.load(f)

    with client.application.app_context():
        db = get_db()
        counts = _restore_backup_payload(db, seed_payload, target_profile_id=1)
        assert counts["weekly_submissions"] >= 2
        assert counts["progress_photos"] == 9
        # Calling ensure_blocks_and_auth_tables repeatedly must be fast and must never wipe weekly_submissions or Week 0 photos
        ensure_blocks_and_auth_tables(db)

    summary = client.get("/api/challenge/progress/summary").get_json()
    assert summary["ok"] is True
    photos = summary["photos"]
    wk0_poses = {p["pose"] for p in photos if p["week_num"] == 0 and len(p.get("photo_data_url") or "") > 1000}
    wk3_poses = {p["pose"] for p in photos if p["week_num"] == 3 and len(p.get("photo_data_url") or "") > 1000}
    assert wk0_poses == {"Front", "Side", "Back"}
    assert wk3_poses == {"Front", "Side", "Back"}

    wk3_row = next(w for w in summary["weeks"] if w["week_num"] == 3)
    assert "Frankfurt" in wk3_row["challenger_comments"]
    assert wk3_row["submission_status"] == "Submitted"


def test_saturday_to_friday_summary_start_weight_share_report_and_cohort_onboarding(client):
    """Verify:
    1. Workouts tab pill removed from Challenger topbar.
    2. Week-over-Week Start Weight (Week 0) is pinned to profile.start_weight_kg (88.6 kg) with total_delta_kg.
    3. Weekly Summary (Weeks 1..8) spans Saturday to Friday (Sat..Fri).
    4. Shareable Coach Chris HTML page (/challenge/share/<pid>/<week>) renders Side-by-Side photos, Write-Up, Sat-Fri Summary, and Week-over-Week table.
    5. Admin Post-Payment Cohort Bulk Invite (/api/challenge/admin/invite-users) handles New vs Returning cohort members + 1st-login Onboarding (/api/challenge/onboarding).
    """
    client.post("/api/challenge/auth/login", json={"email": "taylor.ewan@gmail.com"})

    # 1. Challenger UI has no Workouts topbar pill and includes Coach Chris Web Report + 1st-Login Block Setup modal
    html = client.get("/challenge").get_data(as_text=True)
    assert 'id="nav-pill-workouts"' not in html
    assert "openCoachChrisWebReport" in html
    assert 'id="first-login-onboarding-modal"' in html

    # 2. Update Start Weight to 88.6 kg and verify Week 0 in Week-over-Week uses 88.6 kg (not pre-coaching daily average)
    prof_res = client.post("/api/challenge/profile", json={
        "start_weight_kg": 88.6,
        "target_weight_kg": 78.3,
    }).get_json()
    assert prof_res["start_weight_kg"] == 88.6

    summary = client.get("/api/challenge/progress/summary").get_json()
    wk0 = next(w for w in summary["weeks"] if w["week_num"] == 0)
    assert wk0["avg_weight_kg"] == 88.6
    assert wk0["weight_change_vs_prev_kg"] == 0.0
    assert wk0["total_delta_kg"] == 0.0

    # 3. Verify Weekly Summary for Week 3 spans Saturday to Friday (Sat -> Fri)
    wk3_sheet = client.get("/api/challenge/week/3").get_json()
    day_names = [r["day_name"] for r in wk3_sheet["rows"]]
    assert day_names == ["Sat", "Sun", "Mon", "Tue", "Wed", "Thu", "Fri"]
    assert wk3_sheet["start_date"] == "2026-10-31"
    assert wk3_sheet["end_date"] == "2026-11-06"

    # 4. Verify Shareable Coach Chris Weekly Report HTML page (/challenge/share/1/3)
    share_res = client.get("/challenge/share/1/3")
    assert share_res.status_code == 200
    share_html = share_res.get_data(as_text=True)
    assert "Side-by-Side Progress Photos" in share_html
    assert "1. Write-Up of the Week" in share_html
    assert "2. Summary of the Week (Saturday" in share_html
    assert "3. Week-over-Week Progress" in share_html
    assert "88.60 kg" in share_html
    assert "openCoachCompareModal" in share_html
    assert "stepCoachPose" in share_html
    assert "object-fit: contain" in share_html

    # 5. Admin Post-Payment Cohort Bulk Invite: sign in as Admin, create a new block, invite a new user + a returning user
    client.post("/api/challenge/auth/login", json={"email": "taylor.ewan@googlemail.com", "password": "csfitness"})
    blk_res = client.post("/api/challenge/blocks", json={
        "name": "January 2027 8-Week Transformation Block",
        "pre_coaching_Start": "2027-01-04",
        "week1_monday": "2027-01-11",
    }).get_json()
    assert blk_res["ok"] is True
    jan_block_id = blk_res["block"]["id"]

    inv_res = client.post("/api/challenge/admin/invite-users", json={
        "block_id": jan_block_id,
        "send_email": False,
        "entries": [
            "Emma Watson, emma.new@example.com",
            "Ewan Taylor, taylor.ewan@gmail.com",
        ],
    }).get_json()
    assert inv_res["ok"] is True
    assert inv_res["count"] == 2
    by_email = {i["email"]: i for i in inv_res["invited"]}
    assert by_email["emma.new@example.com"]["is_returning"] is False
    assert "invite=" in by_email["emma.new@example.com"]["signup_url"]
    assert by_email["taylor.ewan@gmail.com"]["is_returning"] is True
    assert "returning=1" in by_email["taylor.ewan@gmail.com"]["signup_url"]

    # 6. New user joins with First Name, Last Name, Age, Start Weight and completes 1st-Login Block Setup
    join_emma = client.post("/api/challenge/blocks/join", json={
        "invite_code": blk_res["block"]["invite_code"],
        "first_name": "Emma",
        "last_name": "Watson",
        "age": 34,
        "email": "emma.new@example.com",
        "password": "emmapassword123",
        "start_weight_kg": 68.4,
        "target_weight_kg": 62.0,
        "initial_checkin_notes": "Excited for Block 1! Focusing on 10k steps and 140g protein.",
    }).get_json()
    assert join_emma["ok"] is True

    ob_res = client.post("/api/challenge/onboarding", json={
        "first_name": "Emma",
        "last_name": "Watson",
        "age": 34,
        "start_weight_kg": 68.2,
        "target_weight_kg": 62.0,
        "start_body_fat_pct": 22.0,
        "initial_checkin_notes": "Day 1 morning fasted weigh-in complete & 3 starting photos uploaded.",
    }).get_json()
    assert ob_res["ok"] is True
    assert ob_res["profile"]["first_name"] == "Emma"
    assert ob_res["profile"]["last_name"] == "Watson"
    assert ob_res["profile"]["age"] == 34
    assert ob_res["profile"]["start_weight_kg"] == 68.2
    assert ob_res["profile"]["onboarding_completed"] == 1
    assert "Day 1 morning fasted" in ob_res["profile"]["initial_checkin_notes"]


def test_ewan_taylor_week3_share_report_and_training_inference(client):
    """Verify Ewan Taylor title, Week 3 share report data, training_type auto-inference, and sleep formatting."""
    import json
    import os
    import sqlite3
    from challenge_blocks import _restore_backup_payload, ensure_blocks_and_auth_tables

    # Sync on-disk data/gym.db with ewan_seed_backup.json as well
    repo_db_path = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", "data", "gym.db"))
    seed_path = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", "data", "ewan_seed_backup.json"))
    if os.path.exists(repo_db_path) and os.path.exists(seed_path):
        conn = sqlite3.connect(repo_db_path)
        conn.row_factory = sqlite3.Row
        ensure_blocks_and_auth_tables(conn)
        with open(seed_path, "r") as f:
            payload = json.load(f)
        _restore_backup_payload(conn, payload, target_profile_id=1, persist_backup=False)
        conn.execute(
            "UPDATE challenge_profiles SET client_name='Ewan Taylor', first_name='Ewan', last_name='Taylor' WHERE id=1"
        )
        conn.commit()
        conn.close()

    # Load seed payload into test client for profile 1
    with open(seed_path, "r") as f:
        seed_payload = json.load(f)
    imp = client.post("/api/challenge/backup/import", json=seed_payload).get_json()
    assert imp["ok"] is True

    # Also test bare numeric sleep_str ("7" -> "7hrs 00 mins") and REST training_type inference
    client.post("/api/challenge/checkins", json={
        "date": "2026-11-05",
        "training_type": "REST",
        "sleep_str": "7",
        "notes": "EMOM",
        "class_attended": "Street Running (2.96km @ 23:31 /km)",
    })

    share_resp = client.get("/challenge/share/1/3")
    assert share_resp.status_code == 200
    html = share_resp.get_data(as_text=True)
    assert "Ewan Taylor · Week 3 Check-In Summary" in html
    assert "Ewan Taylor · Week 3 Weekly Summary" in html
    assert "30,392" in html
    assert "40,352" in html
    assert "17,753" in html
    assert "7hrs 00 mins" in html
    assert "2 Gym · 5 Cardio" in html

    share_wk4 = client.get("/challenge/share/1/4")
    assert share_wk4.status_code == 200
    html_wk4 = share_wk4.get_data(as_text=True)
    assert "Ewan Taylor · Week 4 Check-In Summary" in html_wk4
    assert "Claude Code meetup in Edinburgh" in html_wk4
    assert "22,417" in html_wk4


def test_separate_ewan_admin_account_and_unlisted_challenge_app(client):
    """Verify:
    1. Ewan's user account (taylor.ewan@gmail.com, profile_id=1) is a regular challenger (role='challenger', is_admin=False)
       and does NOT see the Admin Page on the landing page (/) or /challenge, nor can it access /challenge/admin.
    2. Ewan's separate Admin account (taylor.ewan@googlemail.com, password='csfitness') has role='admin',
       sees the Admin Page on /challenge, and has full access to /challenge/admin.
    3. The Hub has no challenge mentions or links, regardless of login or admin status.
    """
    def assert_challenge_unlisted():
        response = client.get("/")
        assert response.status_code == 200
        html = response.get_data(as_text=True).lower()
        assert "challenge" not in html
        assert "8-week" not in html
        assert "8 week" not in html
        for path in ("/cms", "/display", "/classes", "/classes/display", "/hyrox/admin"):
            assert f'href="{path}"' in html

    assert_challenge_unlisted()
    assert client.get("/challenge/login").status_code == 200
    assert client.get("/8-week-app").headers["Location"] == "/challenge"

    # 1. Log in as Ewan's regular user account (taylor.ewan@gmail.com)
    user_login = client.post("/api/challenge/auth/login", json={
        "email": "taylor.ewan@gmail.com",
    }).get_json()
    assert user_login["ok"] is True
    assert user_login["profile_id"] == 1
    assert user_login["role"] == "challenger"

    ov_user = client.get("/api/challenge/overview?date=2026-11-06").get_json()
    assert ov_user["is_admin"] is False

    assert_challenge_unlisted()

    challenge_user = client.get("/challenge").get_data(as_text=True)
    assert 'id="op-admin-btn" class="btn btn-sm" style="display:none' in challenge_user

    adm_deny = client.get("/challenge/admin")
    assert adm_deny.status_code in (301, 302)
    assert "/challenge/login" in adm_deny.headers["Location"]
    assert client.get("/api/challenge/admin/cohort-summary").status_code == 403

    # 2. Separate Admin account (taylor.ewan@googlemail.com) requires password 'csfitness'
    bad_pw = client.post("/api/challenge/auth/login", json={
        "email": "taylor.ewan@googlemail.com",
        "password": "wrongpassword",
    })
    assert bad_pw.status_code == 401

    adm_login = client.post("/api/challenge/auth/login", json={
        "email": "taylor.ewan@googlemail.com",
        "password": "csfitness",
    }).get_json()
    assert adm_login["ok"] is True
    assert adm_login["role"] == "admin"
    assert adm_login["profile_id"] != 1

    ov_adm = client.get("/api/challenge/overview?date=2026-11-06").get_json()
    assert ov_adm["is_admin"] is True

    assert_challenge_unlisted()

    challenge_adm = client.get("/challenge").get_data(as_text=True)
    assert 'id="op-admin-btn" class="btn btn-sm" style="display:inline-flex' in challenge_adm

    adm_ok = client.get("/challenge/admin")
    assert adm_ok.status_code == 200
    assert "COACH &amp; ADMIN PORTAL" in adm_ok.get_data(as_text=True)


def test_streamlined_admin_portal_no_dummy_users_threaded_comments_and_voice_notes(client):
    """Verify:
    1. Dummy @taylorfitness.co.uk users and auto-seeded test challengers (Alan Mackay, Anton Cully, etc.) are purged.
    2. Coach Admin Portal (/challenge/admin) has the 4 streamlined tabs (1. All Challengers Summary, 2. Challenger Check-In & Review, 3. Manage Blocks, 4. Users & Admins).
    3. Excel download button is removed from Coach Admin UI (/challenge/admin) and Coach Share Web Report (/challenge/share/1/3), while kept in Challenger App (/challenge).
    4. Two-way back-and-forth comment thread + Coach Voice Note works across Coach Portal, Share Report, and Challenger App.
    """
    from database import get_db
    from challenge_blocks import ensure_blocks_and_auth_tables

    # 1. Insert a dummy @taylorfitness.co.uk challenger and verify ensure_blocks_and_auth_tables purges it
    with client.application.app_context():
        db = get_db()
        cur = db.execute(
            "INSERT INTO challenge_profiles (client_name, start_weight_kg, target_weight_kg) VALUES ('Anton Cully', 90.0, 82.0)"
        )
        dummy_pid = cur.lastrowid
        db.execute(
            "INSERT INTO challenge_user_accounts (profile_id, email, username, role) VALUES (?, 'anton.cully@taylorfitness.co.uk', 'anton', 'challenger')",
            (dummy_pid,),
        )
        db.commit()
        ensure_blocks_and_auth_tables(db)

    # Log in as Admin (taylor.ewan@googlemail.com)
    adm_login = client.post("/api/challenge/auth/login", json={
        "email": "taylor.ewan@googlemail.com",
        "password": "csfitness",
    }).get_json()
    assert adm_login["ok"] is True

    cohort = client.get("/api/challenge/admin/cohort-summary").get_json()
    assert cohort["ok"] is True
    names = [c["client_name"] for c in cohort["roster"]]
    emails = [c.get("email", "") for c in cohort["roster"]]
    assert "Anton Cully" not in names
    assert "Jane Bell" not in names
    assert not any(e.endswith("@taylorfitness.co.uk") for e in emails)
    assert "Ewan Taylor" in names
    assert "Alan Mackay" in names

    # 2. Verify 4-tab layout on /challenge/admin and no Excel button in Coach Admin UI or Coach Share Report
    admin_html = client.get("/challenge/admin").get_data(as_text=True)
    assert "1. All Challengers Summary" in admin_html
    assert "2. Challenger Check-In &amp; Review" in admin_html
    assert "3. Manage Blocks" in admin_html
    assert "4. Users &amp; Admins" in admin_html
    assert "/api/challenge/export/excel" not in admin_html

    # Verify Alan Mackay can sign in on 1st login using his email or username and bind his password + email cleanly
    login_page_html = client.get("/challenge/login?user=alan").get_data(as_text=True)
    assert login_page_html.count('id="join-email"') == 1
    alan_login = client.post("/api/challenge/auth/login", json={
        "email": "alan.mackay@gmail.com",
        "password": "alanpassword",
    }).get_json()
    assert alan_login["ok"] is True
    assert alan_login["client_name"] == "Alan Mackay"
    assert alan_login["email"] == "alan.mackay@gmail.com"

    share_html = client.get("/challenge/share/1/3").get_data(as_text=True)
    assert "/api/challenge/export/excel" not in share_html

    # Challenger App (/challenge) still has Excel export for users
    client.post("/api/challenge/auth/login", json={"email": "taylor.ewan@gmail.com"})
    challenger_html = client.get("/challenge").get_data(as_text=True)
    assert "downloadCoachChrisExcel" in challenger_html

    # 3. Challenger submits Week 3 check-in write-up
    sub_res = client.post("/api/challenge/weekly-checkin/submit", json={
        "week_num": 3,
        "challenger_comments": "Week 3 complete! Hit step targets in Frankfurt and kept protein high.",
    }).get_json()
    assert sub_res["ok"] is True
    assert any("Frankfurt" in m["text"] and m["role"] == "challenger" for m in sub_res["thread"])

    # 4. Coach posts review comment + Voice Note from Coach Portal
    client.post("/api/challenge/auth/login", json={
        "email": "taylor.ewan@googlemail.com",
        "password": "csfitness",
    })
    sample_voice_note = "data:audio/webm;base64,GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQRChYECGFOAZwH/////////"
    rev_res = client.post("/api/challenge/weekly-checkin/review", json={
        "profile_id": 1,
        "week_num": 3,
        "author": "Coach Chris",
        "coach_feedback": "Mega effort in Frankfurt Ewan! Keep calories at 2,173 and push 13k steps for Week 4.",
        "coach_voice_note_url": sample_voice_note,
    }).get_json()
    assert rev_res["ok"] is True
    assert rev_res["coach_voice_note_url"] == sample_voice_note
    assert any(m["role"] == "coach" and m["voice_note_url"] == sample_voice_note for m in rev_res["thread"])

    # 5. Challenger replies back in the thread from the Challenger App
    client.post("/api/challenge/auth/login", json={"email": "taylor.ewan@gmail.com"})
    reply_res = client.post("/api/challenge/weekly-checkin/thread", json={
        "week_num": 3,
        "role": "challenger",
        "text": "Thanks Chris! Listened to the voice note, locked in for 13k steps this week.",
    }).get_json()
    assert reply_res["ok"] is True
    assert len(reply_res["thread"]) >= 3
    assert reply_res["thread"][-1]["role"] == "challenger"
    assert "Listened to the voice note" in reply_res["thread"][-1]["text"]

    # 6. Verify Challenger App progress/summary, Coach Portal detail, and Share Report all show the full thread + voice note
    prog = client.get("/api/challenge/progress/summary").get_json()
    wk3 = next(w for w in prog["weeks"] if w["week_num"] == 3)
    assert wk3["coach_voice_note_url"] == sample_voice_note
    assert len(wk3["thread"]) >= 3

    client.post("/api/challenge/auth/login", json={
        "email": "taylor.ewan@googlemail.com",
        "password": "csfitness",
    })
    det = client.get("/api/challenge/admin/challenger-detail?profile_id=1&week=3").get_json()
    assert det["ok"] is True
    wk3_sub = next(s for s in det["submissions"] if s["week_num"] == 3)
    assert wk3_sub["coach_voice_note_url"] == sample_voice_note
    assert len(wk3_sub["thread"]) >= 3

    share_after = client.get("/challenge/share/1/3").get_data(as_text=True)
    assert "Mega effort in Frankfurt Ewan!" in share_after
    assert "Listened to the voice note" in share_after
    assert sample_voice_note in share_after

    # 7. Verify post-Week-8 wrap-up dates (e.g. 2026-12-14) clamp to Week 8 so Week 8 photos can be uploaded without falling back to Week 0
    client.post("/api/challenge/auth/login", json={"email": "taylor.ewan@gmail.com"})
    ov_wk8 = client.get("/api/challenge/overview?date=2026-12-14").get_json()
    assert ov_wk8["week_info"]["week_num"] == 8
    assert ov_wk8["week_info"]["sheet_week_num"] == 8
    assert ov_wk8["current_week_sheet"]["week_num"] == 8


