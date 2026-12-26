# CS Fitness — Gym Owner Guide

---

## First-Time Setup (do once)

### 1. Copy the folder
Extract the zip and copy the `cs-fitness` folder to:
```
C:\CSFitness\cs-fitness\
```
Do **not** put it in OneDrive, Downloads, or Desktop — these cause path problems.

### 2. Run the setup script
Right-click **`SETUP TV SCHEDULE.bat`** → **Run as administrator**.

This will:
- Download NSSM and install the app as a silent Windows Service (auto-starts on boot, restarts if it crashes — no console window to accidentally close)
- Schedule the TV to turn **on at 04:00** and **off at 22:00** every day

When it finishes, the app is running. You can confirm at: **http://localhost:9090/cms**

### 3. Log in and import sessions
1. Open a browser and go to **http://localhost:9090/cms**
2. Password: **csfit2024**
3. Go to the **Library** tab → click **↑ Import**
4. Select the file `data/cs_performance_import.json` from the cs-fitness folder
5. Your sessions will appear in the Library

### 4. Assign sessions to the calendar
1. Go to the **Schedule** tab
2. Navigate to the current week using the **‹ ›** arrows
3. Under each day, click **+ Assign session** and pick the session from the dropdown
4. It saves instantly — no Save button needed

### 5. Set up the TV (once only)
1. Turn the TV on with the remote
2. Press **Home** → open the **Internet** browser app
3. Type this address: **http://192.168.3.132:9090/display**
4. In the browser settings, set this as the homepage
5. The workout screen will now load automatically every time the browser opens

---

## Daily Operation

The app runs automatically — nothing to do each day.

| Time | What happens |
|------|-------------|
| 04:00 | TV turns on, browser loads today's workout |
| Any time | If you publish a session manually it appears on TV within 10 seconds |
| 22:00 | TV turns off |

If the PC restarts overnight, the app starts itself automatically (Windows Service).

---

## Managing Sessions

### Christmas week 2026

The main gym TV has a Santa hat as wide as the logo image box, red accents and
gentle snowfall confined to the sides of the logo, from 18–31 December
(Europe/London). Snow never crosses workout text and is hidden for reduced-motion
settings. The theme automatically returns to normal on 1 January. Refresh an
already-open TV browser once after deployment.

The 21–25 December programme was updated on 21 December to Chris's supplied
workouts, replacing the provisional progression. Sets, reps and supersets follow
his screenshot, including Tuesday's four 8-minute run intervals. The previously
agreed holiday scheduling remains: Friday's deadlift/bench workout is moved to
Thursday 24 December, using lighter loads and at least 3–4 reps in reserve after
Wednesday; coaches should scale for fatigue. Friday 25 December remains a rest
day with the festive greeting.

### Boxing Day group session — 26 December 2026

The main gym's `/display` shows this workout on **two manually controlled pages**:
Phase 1's stations, then Phase 2's chipper (team totals), in two full-width columns
with compact starting-role, run/BikeErg and optional swap instructions underneath.
The number of rows follows the edited exercise list. A smaller header and a safe
screen-edge margin leave room for the workout and always-visible controls.
The existing festive logo remains. No loads, extra rest intervals or time cap
have been added.

Use the **large green Phase 2 / Phase 1 arrow buttons** at the bottom of the TV.
They stay visible; pages never cycle automatically. Remote/keyboard **Left / Right**
(or Page Up / Page Down) change phase without pointing the mouse. **Enter** or
Space changes page when no other control is focused; a focused button works
normally. Page selection survives workout polling and coach-note updates;
reloading the browser starts on Phase 1. Samsung remote key delivery depends on
the TV browser; the large pointer buttons are always available.

Only the calendar entry for **26 December** is assigned to this session; the
24 December workout and Christmas Day greeting remain unchanged. The workout's
sections remain editable through the main CMS: keep stations, station rules and
chipper as the first three sections. Starting roles, swap instructions and
run/BikeErg may follow; deleting optional instructions no longer breaks Phase 2.
Keep "Number yourselves" in the starting-role heading and "swap" in the swap
heading or instructions so the display can recognise them after CMS relabelling.
The CMS may relabel sections A–F when saving; station, chipper and partner numbers
are generated from their order. Live coach edits are not overwritten by a display
update.

### Class studio TV (separate from the main gym)

Open **`/classes`** on the same hosted site and sign in with the existing TV
coach login. The Classes link is also available from the Fitness Hub and the
main gym CMS. This is a separate mobile-friendly CMS: publishing here never
changes the main gym's `/display` or its schedule.

- **Program class:** choose the class from the dropdown, update its workout
  inline and tap **Publish to TV**. There is no card grid to scroll through on
  your phone. Templates cover the class types visible in the
  supplied timetable, plus a partner workout example. Unknown workouts start
  with an empty Main workout section, not invented programming. Add or remove
  sections for buy-ins, EMOMs, partner rules, stations and buy-outs.
- **Coach notes / team rules:** always visible when a class is selected. Enter
  any shared instructions here; these notes appear on the class TV.
- **Workout instructions:** type or paste exercises, reps, calories, timings,
  loads and partner rules directly into each section's text box. There is no
  exercise picker or template-management panel; the selected class keeps its
  existing title and type.
- **Save draft:** keeps a reusable draft without changing the TV. Incomplete
  drafts can be saved but cannot be published. The three supplied workout
  examples need coach review for timings, missing quantities and abbreviations.
  Switching classes with unsaved edits asks before discarding them.
  If the session token changes, saving refreshes it and retries once without
  reloading or clearing your edits. A real sign-out still requires coach login.
- **Publish to TV:** displays a snapshot of the saved workout for **90 minutes**
  by default. Change the duration in **TV Board** (45, 60, 90 or 120 minutes).
  Later template edits do not change the TV until you publish again. Previews
  do not publish. **Clear class TV** returns the display to standby immediately;
  otherwise it clears when the duration ends.
- There are **no class calendar assignments or automatic timetable publishing**.
  The timetable informs class template names only; the coach chooses what goes
  on the board. The main gym's separate schedule is unchanged.
- **TV Board:** bookmark **`/classes/display`** on the class TV. For a sideways
  mounted TV whose browser still renders landscape, try
  **`/classes/display?rotate=cw`** or **`/classes/display?rotate=ccw`** and keep
  whichever is upright. Check the Samsung model's browser, fullscreen support
  and mounting guidance on the actual device; do not assume native rotation.

The class board uses the existing CS logo, neon green, black background and
condensed headings. Long workouts use numbered pages every 15 seconds instead
of shrinking all the text. Updates are fetched every 10 seconds. A connection
failure leaves the last loaded workout visible with a warning; a fresh page
load still requires a network connection. Add `/classes` to your phone's home
screen for quick access; this is a web app, not a native app or offline PWA.

### Creating a new session
1. Go to **Library** → click **+ New Session**
2. Give it a name (e.g. "Monday S&C")
3. Choose a format: **Strength** (sets × reps) or **Cardio / Class** (distances / times)
4. Add a **Coach's Notes** line — shown as a banner on the TV
5. Add blocks and exercises
6. Click **Save Session**

### Editing a session
Library → find the session → click **Edit** → make changes → **Save Session**

### Deleting a session
Library → click **Delete** on the session card. Cannot be undone.

### Importing sessions from a JSON file
Library → **↑ Import** → select a `.json` file. Sessions already in the library (same name) are skipped.

### Exporting all sessions
Library → **↓ Export** — downloads a JSON file you can import on another machine.

---

## Schedule (Calendar)

The Schedule tab shows a weekly calendar view — one session per day.

- **Navigate weeks:** use the **‹ ›** arrows in the header
- **Assign a session:** click **+ Assign session** under an empty day and pick from the dropdown
- **Change a session:** click the **Change...** dropdown on an assigned day
- **Remove a session:** click **Remove** on an assigned day
- Changes save instantly

Today's date is highlighted in green. The TV always shows the session assigned to today's date.

---

## Now Playing

Use the **Now Playing** tab to:
- See what is currently showing on the TV
- **Manually override** — push any session to the TV immediately, regardless of the schedule
- **Clear override** — return to the scheduled session for today

---

## TV Control

The TV turns on and off automatically via the scheduled tasks set up during installation.

To control it manually:
- **Turn TV on:** double-click `tv_on.bat`
- **Turn TV off:** double-click `tv_off.bat`

The TV must have **Quick Start+** enabled (Settings → General → System Manager → Quick Start+) so it stays on standby and can be woken over the network.

---

## Managing the Windows Service

The app runs as a Windows Service called **"CS Fitness Display Server"**. To manage it:

1. Press **Win + R** → type `services.msc` → press Enter
2. Find **CS Fitness Display Server** in the list
3. Right-click to Start / Stop / Restart

Logs are saved to `cs-fitness\logs\service.log` if you need to diagnose a problem.

---

## Troubleshooting

| Problem | Fix |
|---------|-----|
| TV shows blank page | Open `services.msc` and check CS Fitness Display Server is Running |
| Can't reach CMS | Go to http://localhost:9090/cms — check the service is running |
| TV can't load the page | Make sure TV and PC are on the same WiFi network |
| Wrong session on TV | Check the Schedule tab — make sure today's date has the right session assigned |
| TV not turning on at 04:00 | Check Quick Start+ is enabled on the TV; check Task Scheduler for CSFitness_TV_On |

---

## Quick Reference

| What | Where |
|------|-------|
| CMS | http://localhost:9090/cms |
| TV Display | http://192.168.3.132:9090/display |
| Password | csfit2024 |
| Service logs | cs-fitness\logs\service.log |
| Setup script | SETUP TV SCHEDULE.bat (run as Administrator) |
