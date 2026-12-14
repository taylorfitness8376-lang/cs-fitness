// CS Fitness 8-Week Challenge — Real Data, Week-over-Week Progress, 3-Photo Weekly Check-In & Workout Roll-Up
window.PROGRESS_SUMMARY = null;

function getActiveSheetWeek() {
  const sel = document.getElementById('ci-week-select');
  if (sel && sel.value !== '' && !isNaN(parseInt(sel.value, 10))) {
    return Math.min(8, Math.max(0, parseInt(sel.value, 10)));
  }
  const opSel = document.getElementById('op-week-select');
  if (opSel && opSel.value !== '' && !isNaN(parseInt(opSel.value, 10))) {
    return Math.min(8, Math.max(0, parseInt(opSel.value, 10)));
  }
  const sheetWk = (typeof STATE !== 'undefined' && STATE?.overview?.week_info?.sheet_week_num != null)
    ? Number(STATE.overview.week_info.sheet_week_num)
    : 8;
  return Math.min(8, Math.max(0, isNaN(sheetWk) ? 8 : sheetWk));
}

async function initRealDataAndProgress() {
  injectDataSourceClarifiers();
  injectWorkoutRollupBanner();
  injectWeekOverWeekOnCheckinTab();
  upgradeThreePhotoWeeklyVault();
  upgradeIntegrationsSaveAndImport();
  if (window._overviewLoadPromise) {
    try { await window._overviewLoadPromise; } catch (e) {}
  }
  await ensureServerRehydratedFromBrowserVault();
  if (typeof STATE !== 'undefined' && STATE && STATE.overview) {
    window.renderTodayDashboard(STATE.overview);
    if (STATE.overview.current_week_sheet) {
      window.renderWeekSheetData(STATE.overview.current_week_sheet);
    }
  }
  renderThreePhotoSlots();
  renderDataSourceBadges();
  renderSavedIntegrationStatus();
  await refreshProgressSummary();
  await pullServerBackupIntoBrowserVault();
  if (typeof window.checkFirstLoginOnboardingPrompt === 'function') {
    window.checkFirstLoginOnboardingPrompt();
  }
}

async function refreshProgressSummary() {
  try {
    const res = await fetch('/api/challenge/progress/summary');
    const data = await res.json();
    if (data.ok) {
      window.PROGRESS_SUMMARY = data;
      renderWeekOverWeekTable();
      renderWorkoutRollupBanner();
      renderThreePhotoSlots();
      renderWeeklySubmissionState();
      renderWeeklyCheckinCardCanvas();
      renderCoachWowSideBySide();
      renderCoachCheckinInbox();
      renderDailyJourneyMoments();
      renderDataSourceBadges();
      renderSavedIntegrationStatus();
      renderOnePagerWeekly();
      loadCohortBlocks();
    }
  } catch (e) {
    console.warn('Progress summary fetch error:', e);
  }
}

const DEMO_GARMIN_SOURCES = [
  'Garmin Fenix 7',
  'Garmin Connect (Fenix 7 + Index S2)',
  'Garmin Connect (Simulated)',
];

function isDemoCheckin(c) {
  return Boolean(c && DEMO_GARMIN_SOURCES.includes(c.sync_source_garmin));
}

function isDemoActivity(a) {
  const gid = String((a && a.garmin_activity_id) || '');
  return gid.startsWith('act-101') || gid.startsWith('garmin-run-') || gid.startsWith('garmin-gym-');
}

function injectDataSourceClarifiers() {
  // Demo data and Clear Demo Data buttons removed — app runs purely on real logged & synced data
  const oldBtn1 = document.getElementById('btn-hdr-clear-demo');
  if (oldBtn1) oldBtn1.remove();
  const oldBtn2 = document.getElementById('btn-clear-demo');
  if (oldBtn2) oldBtn2.remove();
}

async function clearAllFakeDataNow() {
  await fetch('/api/challenge/clear-fake-data', { method: 'POST' });
  await loadOverview(STATE.date);
  await refreshProgressSummary();
  showToast('🧹 Demo data cleared — showing only your real entries!');
}

// Wrap renderTodayDashboard so legacy demo/simulated rows show as 0/clean and null Garmin metrics show "—"
const _origRenderTodayDashboard = window.renderTodayDashboard;
window.renderTodayDashboard = function(data) {
  if (data) {
    data.daily_activities = (data.daily_activities || []).filter((a) => !isDemoActivity(a));
    if (isDemoCheckin(data.checkin)) {
      Object.assign(data.checkin, {
        _was_demo: true,
        weight_kg: null,
        weigh_time: '06:30',
        training_type: 'REST',
        class_attended: '',
        steps: 0,
        protein_g: 0,
        calories: 0,
        carbs_g: 0,
        fats_g: 0,
        fibre_g: 0,
        water_l: 0,
        sleep_mins: 0,
        sleep_str: '',
        sleep_score: null,
        body_battery: null,
        resting_hr: null,
        stick_to_plan: 'Y',
        morning_steps_banked: 0,
        checkpoint_12pm_5k: 0,
        checkpoint_5pm_10k: 0,
        caffeine_cutoff_met: 0,
        electrolytes_taken: 0,
        notes: '',
        mindset_win: '',
        sync_source_garmin: '',
        sync_source_nutrition: '',
      });
      data.win_the_day = { score: 0, checks: {} };
      data.rolling_weight = { current_7d_avg: null, points: [] };
      if (data.whatsapp_share) {
        const handle = ((data.profile && data.profile.client_name) || 'Challenger').split(' ')[0].replace(/[^A-Za-z0-9]/g, '') || 'Challenger';
        data.whatsapp_share.caption = `${data.date || STATE.date} Check-In · 0 steps · 0 kcal · 0g P · 0.0L H2O #${handle} #steps #macros #winTheDay`;
      }
    }
  }
  if (_origRenderTodayDashboard) _origRenderTodayDashboard(data);
  const c = (data && data.checkin) || {};
  const ss = document.getElementById('td-sleep-score');
  const bb = document.getElementById('td-body-battery');
  const rhr = document.getElementById('td-rhr');
  if (ss) ss.textContent = c.sleep_score != null ? `${c.sleep_score}/100` : '—';
  if (bb) bb.textContent = c.body_battery != null ? `${c.body_battery}%` : '—';
  if (rhr) rhr.textContent = c.resting_hr != null ? `${c.resting_hr} bpm` : '—';
  const sleepCardEl = document.getElementById('td-sleep-card-val');
  const sleepBadgeEl = document.getElementById('sleep-status-badge');
  const sleepDisplay = c.sleep_str || (c.sleep_mins > 0 ? `${Math.floor(c.sleep_mins / 60)}h ${c.sleep_mins % 60}m` : '—');
  if (sleepCardEl) sleepCardEl.innerHTML = `${sleepDisplay} <span style="font-size:0.78rem;color:var(--muted)">/ 8h 00m</span>`;
  if (sleepBadgeEl) {
    sleepBadgeEl.textContent = (c.sleep_mins || 0) >= 480 ? '✅ 8h+ Hit' : '8h Target';
    sleepBadgeEl.className = 'badge ' + ((c.sleep_mins || 0) >= 480 ? 'badge-green' : '');
  }
  const scSleep = document.getElementById('sc-sleep');
  const scTrain = document.getElementById('sc-training');
  if (scSleep) scSleep.textContent = sleepDisplay;
  if (scTrain) scTrain.textContent = c.training_type || 'REST';
  renderDailyJourneyMoments();
  renderDataSourceBadges();
  syncProgramStartWeightFields(data && data.profile);
};

window.syncProgramStartWeightFields = function(profArg) {
  const prof = profArg || (STATE.overview && STATE.overview.profile) || (window.PROGRESS_SUMMARY && window.PROGRESS_SUMMARY.profile) || {};
  const startWt = Number(prof.start_weight_kg || 88.6);
  const targetWt = Number(prof.target_weight_kg || 78.3);
  const cals = Number(prof.target_calories || 2173);
  const prot = Number(prof.target_protein_g || 150);

  const opStartLbl = document.getElementById('op-start-wt-lbl');
  const opTargetLbl = document.getElementById('op-target-wt-lbl');
  if (opStartLbl) opStartLbl.textContent = `${startWt.toFixed(1)} kg`;
  if (opTargetLbl) opTargetLbl.textContent = `${targetWt.toFixed(1)} kg`;

  ['op-edit-start-wt', 'td-edit-start-wt', 'ci-edit-start-wt', 'prof-edit-start-wt', 'calc-sw'].forEach((id) => {
    const el = document.getElementById(id);
    if (el && document.activeElement !== el) el.value = startWt.toFixed(1);
  });
  ['op-edit-target-wt', 'td-edit-target-wt', 'ci-edit-target-wt', 'prof-edit-target-wt', 'calc-tw'].forEach((id) => {
    const el = document.getElementById(id);
    if (el && document.activeElement !== el) el.value = targetWt.toFixed(1);
  });
  const calsEl = document.getElementById('prof-edit-cals');
  if (calsEl && document.activeElement !== calsEl) calsEl.value = cals;
  const protEl = document.getElementById('prof-edit-prot');
  if (protEl && document.activeElement !== protEl) protEl.value = prot;

  const lossBadge = document.getElementById('ci-total-loss-badge');
  if (lossBadge) {
    const rollWt = (STATE.overview && STATE.overview.rolling_7d_weight_kg) || (STATE.overview && STATE.overview.checkin && STATE.overview.checkin.weight_kg);
    if (rollWt && startWt) {
      const diff = (Number(rollWt) - startWt).toFixed(1);
      lossBadge.textContent = `Current vs Start: ${diff > 0 ? '+' : ''}${diff} kg (${startWt.toFixed(1)} → ${Number(rollWt).toFixed(1)} kg)`;
    } else {
      lossBadge.textContent = `Goal: ${(targetWt - startWt).toFixed(1)} kg`;
    }
  }
};

window.toggleStartWeightEditor = function(forceShow) {
  const box = document.getElementById('op-start-weight-editor');
  if (!box) return;
  const show = typeof forceShow === 'boolean' ? forceShow : box.style.display === 'none';
  box.style.display = show ? 'block' : 'none';
  if (show) syncProgramStartWeightFields();
};

window.saveProgramStartWeight = async function(startInputId, targetInputId, calsInputId, protInputId, recalcMacros) {
  const startVal = parseFloat(document.getElementById(startInputId)?.value);
  const targetVal = parseFloat(document.getElementById(targetInputId)?.value);
  if (!startVal || startVal < 35 || startVal > 250) {
    showToast('Please enter a valid Starting Weight in kg (e.g. 88.6)');
    return;
  }
  const prof = (STATE.overview && STATE.overview.profile) || {};
  const payload = {
    id: prof.id || 1,
    start_weight_kg: startVal,
    target_weight_kg: (!isNaN(targetVal) && targetVal > 35) ? targetVal : (prof.target_weight_kg || 78.3),
    recalculate_macros: Boolean(recalcMacros),
  };
  if (calsInputId) {
    const calVal = parseInt(document.getElementById(calsInputId)?.value, 10);
    if (calVal && calVal >= 1000) payload.target_calories = calVal;
  }
  if (protInputId) {
    const protVal = parseInt(document.getElementById(protInputId)?.value, 10);
    if (protVal && protVal >= 50) payload.target_protein_g = protVal;
  }

  try {
    const res = await fetch('/api/challenge/profile', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const updatedProf = await res.json();
    if (STATE.overview) STATE.overview.profile = updatedProf;
    if (window.PROGRESS_SUMMARY) window.PROGRESS_SUMMARY.profile = updatedProf;
    syncProgramStartWeightFields(updatedProf);
    toggleStartWeightEditor(false);
    if (typeof window.pullServerBackupIntoBrowserVault === 'function') {
      window.pullServerBackupIntoBrowserVault();
    }
    if (typeof loadOverview === 'function') {
      await loadOverview(STATE.date);
    }
    if (typeof loadProgressSummary === 'function') {
      await loadProgressSummary();
    }
    showToast(`✅ Program Start Weight updated to ${updatedProf.start_weight_kg} kg (Goal: ${updatedProf.target_weight_kg} kg)!`);
  } catch (err) {
    showToast('⚠️ Failed to update Start Weight — please try again.');
  }
};

const _origRenderWeekSheetData = window.renderWeekSheetData;
window.renderWeekSheetData = function(sheet) {
  if (sheet && Array.isArray(sheet.rows)) {
    sheet.rows.forEach((r) => {
      if (isDemoCheckin(r)) {
        Object.assign(r, {
          _was_demo: true,
          weight_kg: null,
          weigh_time: '06:30',
          training_type: 'REST',
          steps: 0,
          protein_g: 0,
          calories: 0,
          sleep_str: '',
          stick_to_plan: 'Y',
          notes: '',
          step_green: false,
          protein_green: false,
          calories_green: false,
          sync_source_garmin: '',
          sync_source_nutrition: '',
        });
      }
    });
    const real = sheet.rows.filter((r) => r.steps > 0 || r.calories > 0 || r.weight_kg != null);
    const wts = real.filter((r) => r.weight_kg != null).map((r) => Number(r.weight_kg));
    const avgWt = wts.length ? Number((wts.reduce((a, b) => a + b, 0) / wts.length).toFixed(2)) : 0;
    const startWt = Number((STATE.overview && STATE.overview.profile && STATE.overview.profile.start_weight_kg) || 88.6);
    const lossPct = (avgWt > 0 && startWt > 0) ? Number((((avgWt - startWt) / startWt) * 100).toFixed(2)) : 0;
    sheet.averages = {
      avg_calories: real.length ? Math.round(real.reduce((s, r) => s + (r.calories || 0), 0) / real.length) : 0,
      avg_protein_g: real.length ? Math.round(real.reduce((s, r) => s + (r.protein_g || 0), 0) / real.length) : 0,
      avg_steps: real.length ? Math.round(real.reduce((s, r) => s + (r.steps || 0), 0) / real.length) : 0,
      avg_weight_kg: avgWt,
      weight_loss_pct: lossPct,
      days_logged: real.length,
      days_on_plan: real.filter((r) => r.stick_to_plan === 'Y').length,
    };
  }
  if (_origRenderWeekSheetData) _origRenderWeekSheetData(sheet);
  window._lastLoadedWeekSheet = sheet;
  syncProgramStartWeightFields();
  renderWeeklyWorkoutsAndDailyNotesContext(sheet);
  const wk = getActiveSheetWeek();
  const photos = ((STATE.overview && STATE.overview.progress_photos) || []).filter((p) => Number(p.week_num) === wk);
  const posesLogged = ['Front', 'Side', 'Back'].filter((pose) => photos.some((p) => p.pose === pose));
  const box = document.getElementById('tg-summary-box');
  if (box && !box.value.includes('Progress Photos (')) {
    box.value += `\n📸 Progress Photos (${posesLogged.length}/3 Included): ${posesLogged.join(', ') || 'None recorded yet'}`;
  }
  renderWeekOverWeekTable();
  renderThreePhotoSlots();
  renderWeeklySubmissionState();
};

const _origPostCheckinUpdate = window.postCheckinUpdate;
window.postCheckinUpdate = async function(payload, toastMsg) {
  const c = STATE.overview && STATE.overview.checkin;
  if (c && c._was_demo) {
    payload = Object.assign({
      weight_kg: null,
      steps: 0,
      protein_g: 0,
      calories: 0,
      carbs_g: 0,
      fats_g: 0,
      fibre_g: 0,
      water_l: 0,
      sleep: '',
      morning_steps_banked: 0,
      checkpoint_12pm_5k: 0,
      checkpoint_5pm_10k: 0,
      caffeine_cutoff_met: 0,
      electrolytes_taken: 0,
      notes: '',
      mindset_win: '',
      sync_source_garmin: 'Manual Entry',
      sync_source_nutrition: 'Manual Entry',
    }, payload);
  } else if (!payload.sync_source_garmin) {
    payload.sync_source_garmin = 'Manual Entry';
  }
  if (typeof window.recordCheckinInBrowserVault === 'function') {
    window.recordCheckinInBrowserVault(payload);
  }
  let res;
  if (_origPostCheckinUpdate) {
    res = await _origPostCheckinUpdate(payload, toastMsg);
  }
  if (typeof window.recordCheckinInBrowserVault === 'function' && STATE.overview && STATE.overview.checkin) {
    window.recordCheckinInBrowserVault(STATE.overview.checkin);
  }
  if (typeof window.pullServerBackupIntoBrowserVault === 'function') {
    window.pullServerBackupIntoBrowserVault();
  }
  return res;
};

const _origRenderIntegrations = window.renderIntegrationsAndStaples;
window.renderIntegrationsAndStaples = function(data) {
  if (_origRenderIntegrations) _origRenderIntegrations(data);
  const integ = (data && data.integrations) || {};
  const mfpEl = document.getElementById('cfg-mfp-user');
  if (mfpEl) mfpEl.value = integ.mfp_username || '';
  renderSavedIntegrationStatus();
};

function renderDataSourceBadges() {
  const c = (STATE.overview && STATE.overview.checkin) || {};
  const integ = (STATE.overview && STATE.overview.integrations) || {};
  const gSrc = c.sync_source_garmin || (integ.garmin_email ? `Saved (${integ.garmin_email})` : 'Manual Entry');
  const nSrc = c.calories > 0 ? `Manual Entry (${c.calories} kcal · ${c.protein_g || 0}g P)` : 'Add Manually in Step 2';

  const panelToday = document.getElementById('panel-today');
  let banner = document.getElementById('live-source-explainer');
  if (panelToday && !banner) {
    banner = document.createElement('div');
    banner.id = 'live-source-explainer';
    banner.style.cssText = 'margin-bottom:10px;padding:8px 12px;border-radius:10px;background:rgba(59,130,246,0.12);border:1px solid rgba(59,130,246,0.3);font-size:12px;color:#cbd5e1;';
    panelToday.insertBefore(banner, panelToday.firstChild);
  }
  if (banner) {
    const hasData = (c.steps > 0 || c.calories > 0 || c.weight_kg != null || c.sleep_mins > 0);
    banner.innerHTML = hasData
      ? `📊 <strong>${STATE.date} Data Sources:</strong> Steps/Scale/Sleep: <strong>${gSrc}</strong> · Calories/Macros: <strong>${nSrc}</strong>`
      : `✨ <strong>${STATE.date}: Clean Slate (0 mocked metrics).</strong> Enter your numbers below, tap a Staple Meal, or click <strong>🔄 Live Sync</strong> once Garmin/MFP is saved in Tab 4.`;
  }
}

// ── WORKOUT ROLL-UP BANNER & HOOK (TAB 2 -> TAB 1 & TAB 3) ──────────────────
function injectWorkoutRollupBanner() {
  const panel = document.getElementById('panel-workouts');
  if (!panel || document.getElementById('workout-rollup-card')) return;
  const card = document.createElement('div');
  card.id = 'workout-rollup-card';
  card.className = 'card';
  card.style.cssText = 'border:1px solid rgba(61,255,79,0.35);margin-bottom:0.8rem;';
  panel.insertBefore(card, panel.firstChild);
}

function renderWorkoutRollupBanner() {
  const card = document.getElementById('workout-rollup-card');
  if (!card || !window.PROGRESS_SUMMARY) return;
  const wk = parseInt(document.getElementById('wo-week-select')?.value || '1', 10);
  const wNum = parseInt(document.getElementById('wo-num-select')?.value || '1', 10);
  const wkSummary = (PROGRESS_SUMMARY.weeks || []).find(w => w.week_num === wk) || {};
  card.innerHTML = `
    <div class="card-header">
      <div class="card-title">🔗 Where Your Workout Logs Roll Up (Week ${wk})</div>
      <span class="badge badge-green">${wkSummary.workout_exercises_logged || 0} Exercises · ${wkSummary.workout_sets_logged || 0} Sets · ${(wkSummary.workout_volume_kg || 0).toLocaleString()} kg Volume</span>
    </div>
    <div style="font-size:0.75rem;color:var(--muted);line-height:1.45">
      Every set you save below (e.g. <code>60kg x8, 8</code>) automatically rolls up into <strong>3 places</strong>:
      <strong>1) Today Tab (${STATE.date})</strong> under Today's Workouts (Workout ${wNum} sets & kg tonnage) ·
      <strong>2) Weekly Check-In Sheet</strong> (marks Training Type as <code>GYM</code> or <code>GYM & CARDIO</code>) ·
      <strong>3) Week-over-Week Progress Table</strong> (tracks weekly strength sets & volume).
    </div>
  `;
}

const _origSaveWorkoutRow = window.saveWorkoutRow;
window.saveWorkoutRow = async function(rowKey, order, exercise, sets, reps) {
  if (_origSaveWorkoutRow) {
    await _origSaveWorkoutRow(rowKey, order, exercise, sets, reps);
  }
  const track = document.getElementById('wo-track-select')?.value || 'mens';
  const workout_num = parseInt(document.getElementById('wo-num-select')?.value || '1', 10);
  const week_num = parseInt(document.getElementById('wo-week-select')?.value || '1', 10);
  const res = await fetch('/api/challenge/workouts/rollup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ track, workout_num, week_num, date: STATE.date })
  });
  const data = await res.json();
  if (data.ok) {
    await loadOverview(STATE.date);
    await refreshProgressSummary();
    if (data.rolled_up) {
      showToast(`💪 Rolled up ${data.sets} sets (${data.volume_kg.toLocaleString()} kg) → Today & Check-In Sheet!`);
    }
  }
};

// ── WEEK-OVER-WEEK PROGRESS TABLE ON CHECK-IN SHEET (TAB 3) ──────────────────
function injectWeekOverWeekOnCheckinTab() {
  const panel = document.getElementById('panel-checkin');
  if (!panel || document.getElementById('wow-progress-card')) return;
  const card = document.createElement('div');
  card.id = 'wow-progress-card';
  card.className = 'card';
  panel.appendChild(card);
}

function renderWeekOverWeekTable() {
  const card = document.getElementById('wow-progress-card');
  if (!card || !window.PROGRESS_SUMMARY) return;
  const curWk = getActiveSheetWeek();
  const prof = (STATE.overview && STATE.overview.profile) || (window.PROGRESS_SUMMARY && window.PROGRESS_SUMMARY.profile) || {};
  const startWt = Number(prof.start_weight_kg || 88.6);
  const rowsHtml = (PROGRESS_SUMMARY.weeks || []).map(w => {
    const isCur = w.week_num === curWk;
    const avgW = w.week_num === 0 ? startWt : w.avg_weight_kg;
    const wtStr = avgW !== null && avgW !== undefined ? `${Number(avgW).toFixed(2)} kg` : '—';
    const deltaVal = w.week_num === 0 ? 0.0 : w.weight_change_vs_prev_kg;
    const deltaStr = deltaVal !== null && deltaVal !== undefined
      ? `<span style="color:${deltaVal <= 0 ? '#3DFF4F' : '#f87171'};font-weight:700">${deltaVal > 0 ? '+' : ''}${Number(deltaVal).toFixed(2)} kg</span>`
      : '—';
    const totVal = w.week_num === 0 ? 0.0 : (avgW !== null && avgW !== undefined ? +(Number(avgW) - startWt).toFixed(2) : w.total_delta_kg);
    const totStr = totVal !== null && totVal !== undefined
      ? `<span style="color:${totVal <= 0 ? '#3DFF4F' : '#f87171'};font-weight:800">${totVal > 0 ? '+' : ''}${Number(totVal).toFixed(2)} kg</span>`
      : '—';
    const stepsStr = w.avg_steps > 0 ? `${w.avg_steps.toLocaleString()} / ${(w.target_steps/1000).toFixed(0)}k` : '—';
    const calStr = w.avg_calories > 0 ? `${w.avg_calories} kcal · ${w.avg_protein_g}g P` : '—';
    const pBadge = w.photos_count >= 3
      ? `✅ 3/3`
      : (w.week_num === 1 && w.photos_count === 0)
      ? `<span style="color:#38bdf8;font-weight:700">🚫 No Photos (Wk 1 Fri)</span>`
      : `${w.photos_count}/3`;
    const wkLabel = w.week_num === 0
      ? `Start (Mon Day 1)`
      : w.week_num === 1
      ? `Week 1 (Sat–Fri)`
      : `Week ${w.week_num} (Sat–Fri)`;
    return `<tr style="${isCur ? 'background:rgba(61,255,79,0.1);font-weight:700;' : ''}cursor:pointer" onclick="document.getElementById('ci-week-select').value='${w.week_num}';loadWeekSheet('${w.week_num}')">
      <td><strong>${wkLabel}</strong></td>
      <td>${w.days_logged}/7</td>
      <td><strong>${wtStr}</strong> <small style="color:var(--muted)">(T:${w.target_weight_kg})</small></td>
      <td>${deltaStr}</td>
      <td>${totStr}</td>
      <td>${stepsStr}</td>
      <td>${calStr}</td>
      <td>${w.gym_sessions} GYM / ${w.cardio_sessions} CARDIO</td>
      <td>${pBadge}</td>
    </tr>`;
  }).join('');

  card.innerHTML = `
    <div class="card-header">
      <div class="card-title">📈 3. Week-over-Week Progress (Start: ${startWt.toFixed(2)} kg → Goal: ${Number(prof.target_weight_kg || 78.3).toFixed(2)} kg)</div>
      <span class="badge badge-green">Click any week to view</span>
    </div>
    <div class="table-wrap">
      <table class="cs-table">
        <thead>
          <tr><th>Week</th><th>Days</th><th>Avg Wt (Target)</th><th>Δ vs Prev Wk</th><th>Total Δ vs Start</th><th>Avg Steps</th><th>Avg Cal &amp; Prot</th><th>Sessions</th><th>Photos</th></tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>
    </div>
  `;
}

// ── 3 PROGRESS PHOTOS (SIDE, FRONT, BACK) SIDE-BY-SIDE & CROPPED TO FRAME ───
function upgradeThreePhotoWeeklyVault() {
  const listEl = document.getElementById('photos-vault-list');
  if (!listEl) return;
  const card = listEl.closest('.card');
  if (!card || card.dataset.upgraded === '1') return;
  card.dataset.upgraded = '1';
  card.innerHTML = `
    <div class="card-header" style="flex-wrap:wrap;gap:6px">
      <div class="card-title" style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
        <span>📸 Side-by-Side Progress Pictures (Side · Front · Back)</span>
        <select id="photo-upload-wk-select" onchange="changePhotoUploadWeek(this.value)" style="width:auto;font-size:0.74rem;font-weight:800;padding:2px 8px">
          <option value="0">Start · Day 1 Mon</option>
          <option value="1">Week 1 · Fri</option>
          <option value="2">Week 2 · Fri</option>
          <option value="3">Week 3 · Fri</option>
          <option value="4">Week 4 · Fri</option>
          <option value="5">Week 5 · Fri</option>
          <option value="6">Week 6 · Fri</option>
          <option value="7">Week 7 · Fri</option>
          <option value="8">Week 8 · Fri</option>
        </select>
      </div>
      <div style="display:flex;gap:6px;align-items:center;font-size:0.74rem;flex-wrap:wrap">
        <label class="btn btn-green btn-sm" style="cursor:pointer;padding:3px 9px;font-size:0.7rem" title="Select 1, 2 or 3 photos (auto-cropped & fitted to frame)">
          📤 Upload All 3 Photos
          <input type="file" accept="image/*,.heic,.heif,.HEIC,.HEIF" multiple style="display:none" onchange="handleMultiPoseUpload(event)" />
        </label>
        <label class="btn btn-sm" style="cursor:pointer;padding:3px 9px;font-size:0.7rem" title="Auto-slice a 3-pose collage into Side, Front & Back">
          ✂️ Split 3-Pose Collage
          <input type="file" accept="image/*,.heic,.heif,.HEIC,.HEIF" style="display:none" onchange="handleThreePoseCollageUpload(event)" />
        </label>
        <span>Compare:</span>
        <select id="photo-cmp-wk-a" onchange="window._photoCompareState.userPickedWeeks=true;renderThreePhotoSlots();renderCoachWowSideBySide()" style="width:120px"><option value="0" selected>Start (Day 1)</option><option value="1">Week 1</option><option value="2">Week 2</option><option value="3">Week 3</option><option value="4">Week 4</option><option value="5">Week 5</option><option value="6">Week 6</option><option value="7">Week 7</option><option value="8">Week 8</option></select>
        <span>vs</span>
        <select id="photo-cmp-wk-b" onchange="window._photoCompareState.userPickedWeeks=true;renderThreePhotoSlots();renderCoachWowSideBySide()" style="width:120px"><option value="0">Start (Day 1)</option><option value="1">Week 1</option><option value="2">Week 2</option><option value="3" selected>Week 3</option><option value="4">Week 4</option><option value="5">Week 5</option><option value="6">Week 6</option><option value="7">Week 7</option><option value="8">Week 8</option></select>
      </div>
    </div>
    <div id="photo-schedule-rule-banner" style="display:none"></div>
    <div id="three-photo-slots" class="grid-3" style="gap:0.75rem;margin-bottom:0.75rem"></div>
    <div id="three-photo-comparison"></div>
  `;
}

window.changePhotoUploadWeek = async function(val) {
  const ciSel = document.getElementById('ci-week-select');
  if (ciSel && ciSel.value !== String(val)) {
    ciSel.value = String(val);
    if (typeof window.loadWeekSheet === 'function') {
      await window.loadWeekSheet(val);
    }
  }
  const opSel = document.getElementById('op-week-select');
  if (opSel) opSel.value = String(val);
  renderThreePhotoSlots();
  renderOnePagerWeekly();
};

function _findPhotoForWeekAndPose(photos, wk, pose) {
  const exact = photos.find(p => Number(p.week_num) === Number(wk) && p.pose === pose && p.photo_data_url);
  if (exact) return exact;
  // Week 0 (Start Mon) and Week 1 baseline photos share the same starting baseline if only one is populated
  if (Number(wk) === 0) {
    return photos.find(p => Number(p.week_num) === 1 && p.pose === pose && p.photo_data_url) || null;
  }
  if (Number(wk) === 1) {
    return photos.find(p => Number(p.week_num) === 0 && p.pose === pose && p.photo_data_url) || null;
  }
  return null;
}

function _getBestCompareWeeks(photos) {
  const validPhotos = (photos || []).filter(p => p && p.photo_data_url);
  const rawWeeks = Array.from(new Set(validPhotos.map(p => Number(p.week_num)))).sort((a, b) => a - b);
  const baselineWk = 0; // Always use Week 0 (Start) as baseline (_findPhotoForWeekAndPose resolves 0 <-> 1)
  const laterWeeks = rawWeeks.filter(w => w >= 2);
  const latestWk = laterWeeks.length ? laterWeeks[laterWeeks.length - 1] : Math.max(2, getActiveSheetWeek());
  const prevWk = laterWeeks.length >= 2 ? laterWeeks[laterWeeks.length - 2] : baselineWk;
  return { baselineWk, latestWk, prevWk, allWeeksWithPhotos: rawWeeks };
}

function renderThreePhotoSlots() {
  const slotsEl = document.getElementById('three-photo-slots');
  if (!slotsEl) return;
  const wk = getActiveSheetWeek();
  const upSel = document.getElementById('photo-upload-wk-select');
  if (upSel && upSel.value !== String(wk)) upSel.value = String(wk);
  const photos = (STATE.overview && STATE.overview.progress_photos) || (window.PROGRESS_SUMMARY && window.PROGRESS_SUMMARY.photos) || [];
  const poses = ['Side', 'Front', 'Back'];
  const { baselineWk, latestWk } = _getBestCompareWeeks(photos);
  const selAEl = document.getElementById('photo-cmp-wk-a');
  const selBEl = document.getElementById('photo-cmp-wk-b');
  if (!window._photoCompareState.userPickedWeeks) {
    if (selAEl) selAEl.value = String(baselineWk);
    if (selBEl) selBEl.value = String(wk >= 2 ? wk : latestWk);
  }
  const wkA = Number(selAEl ? selAEl.value : baselineWk);
  const wkB = Number(selBEl ? selBEl.value : (wk >= 2 ? wk : latestWk));

  slotsEl.innerHTML = poses.map(pose => {
    const pA = _findPhotoForWeekAndPose(photos, wkA, pose);
    const pB = _findPhotoForWeekAndPose(photos, wkB, pose);
    const recActive = _findPhotoForWeekAndPose(photos, wk, pose);
    const wtA = _getWeekWeightForCompare(wkA, pA);
    const wtB = _getWeekWeightForCompare(wkB, pB);

    const renderFrame = (rec, wNum, wtVal) => {
      const lbl = wNum === 0 ? 'START' : `WEEK ${wNum}`;
      return `<div style="background:#050806;border:1px solid ${rec ? 'rgba(61,255,79,0.5)' : 'var(--border)'};border-radius:10px;padding:5px;text-align:center">
        <div style="display:flex;justify-content:space-between;align-items:center;font-size:0.66rem;font-weight:800;color:#cbd5e1;margin-bottom:4px;padding:0 2px">
          <span style="color:${wNum === wkB ? 'var(--green)' : '#cbd5e1'}">${lbl}</span>
          <span style="color:var(--green)">${wtVal ? wtVal.toFixed(1) + 'kg' : ''}</span>
        </div>
        ${rec && rec.photo_data_url
          ? `<img src="${rec.photo_data_url}" onclick="openPhotoCompareModal('${pose}')" title="Click to enlarge ${pose} comparison" style="width:100%;aspect-ratio:1/2;max-height:310px;object-fit:contain;object-position:center center;background:#040605;border-radius:7px;display:block;cursor:zoom-in"/>`
          : `<div style="width:100%;aspect-ratio:1/2;max-height:310px;border-radius:7px;border:1px dashed var(--border);display:flex;align-items:center;justify-content:center;color:var(--muted);font-size:0.7rem;padding:0.4rem">No ${pose} (${lbl})</div>`}
      </div>`;
    };

    return `<div style="padding:0.65rem;border-radius:12px;background:var(--surface-2);border:1px solid ${recActive ? 'rgba(61,255,79,0.45)' : 'var(--border)'}">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px">
        <span style="font-weight:900;font-size:0.84rem;color:var(--green)">🧍 ${pose.toUpperCase()} POSE</span>
        <button type="button" class="btn btn-sm" style="padding:2px 8px;font-size:0.66rem" onclick="openPhotoCompareModal('${pose}')">⛶ Full Screen</button>
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:0.45rem;margin-bottom:8px">
        ${renderFrame(pA, wkA, wtA)}
        ${renderFrame(pB, wkB, wtB)}
      </div>
      <div style="display:flex;gap:5px;justify-content:center;flex-wrap:wrap">
        <label class="btn btn-green btn-sm" style="cursor:pointer;font-size:0.7rem;padding:3px 9px">
          📤 ${recActive ? 'Replace' : 'Upload'} ${pose} (${wk === 0 ? 'Start' : 'Wk ' + wk})
          <input type="file" accept="image/*,.heic,.heif,.HEIC,.HEIF" style="display:none" onchange="handlePoseFileSelect(event, ${wk}, '${pose}')"/>
        </label>
        ${(wk !== wkB && wkB >= 2) ? `<label class="btn btn-blue btn-sm" style="cursor:pointer;font-size:0.7rem;padding:3px 9px">
          📤 ${pB ? 'Replace' : 'Upload'} ${pose} (Wk ${wkB})
          <input type="file" accept="image/*,.heic,.heif,.HEIC,.HEIF" style="display:none" onchange="handlePoseFileSelect(event, ${wkB}, '${pose}')"/>
        </label>` : ''}
        ${recActive ? `<button type="button" class="btn btn-sm" style="padding:3px 7px;font-size:0.66rem;color:#fca5a5" onclick="deletePosePhoto(${wk}, '${pose}')" title="Remove ${pose} photo">🗑️</button>` : ''}
      </div>
    </div>`;
  }).join('');

  renderInlineAndModalPhotoComparison();
}

window._photoCompareState = {
  pose: 'Side', // 'Side' | 'Front' | 'Back' | 'ALL'
  zoomFill: false,
  modalOpen: false,
  userPickedWeeks: false,
};

function _getWeekLabelShort(w) {
  const n = Number(w);
  if (n === 0) return 'Week 0 (Start)';
  if (n === 1) return 'Week 0/1 (Start)';
  return `Week ${n} (Fri)`;
}

function _getWeekWeightForCompare(wk, poseRec) {
  if (poseRec && poseRec.weight_kg) return Number(poseRec.weight_kg);
  const weeks = (window.PROGRESS_SUMMARY && window.PROGRESS_SUMMARY.weeks) || [];
  const wRow = weeks.find(x => Number(x.week_num) === Number(wk));
  if (wRow && wRow.avg_weight_kg) return Number(wRow.avg_weight_kg);
  if (Number(wk) === 0 || Number(wk) === 1) {
    const prof = (STATE.overview && STATE.overview.profile) || (window.PROGRESS_SUMMARY && window.PROGRESS_SUMMARY.profile) || {};
    if (prof.start_weight_kg) return Number(prof.start_weight_kg);
  }
  return null;
}

function _buildWeightDeltaBadgeHtml(wkA, wkB, pA, pB) {
  const wtA = _getWeekWeightForCompare(wkA, pA);
  const wtB = _getWeekWeightForCompare(wkB, pB);
  if (wtA && wtB) {
    const diff = +(wtB - wtA).toFixed(2);
    const sign = diff > 0 ? '+' : '';
    const color = diff <= 0 ? '#3DFF4F' : '#fbbf24';
    return `<span style="background:rgba(61,255,79,0.14);border:1px solid ${color};color:${color};padding:3px 10px;border-radius:999px;font-size:0.75rem;font-weight:900">⚖️ ${wtA.toFixed(1)} kg → ${wtB.toFixed(1)} kg (${sign}${diff} kg)</span>`;
  }
  return '';
}

window.setPhotoComparePose = function(pose) {
  window._photoCompareState.pose = pose || 'Side';
  renderInlineAndModalPhotoComparison();
};

window.stepPhotoComparePose = function(dir) {
  const order = ['Side', 'Front', 'Back', 'ALL'];
  const cur = window._photoCompareState.pose || 'Side';
  const idx = Math.max(0, order.indexOf(cur));
  const nextIdx = (idx + dir + order.length) % order.length;
  window._photoCompareState.pose = order[nextIdx];
  renderInlineAndModalPhotoComparison();
};

window.togglePhotoCompareZoom = function() {
  window._photoCompareState.zoomFill = !window._photoCompareState.zoomFill;
  renderInlineAndModalPhotoComparison();
};

window.setPhotoCompareWeeks = function(wkAVal, wkBVal) {
  window._photoCompareState.userPickedWeeks = true;
  const selA = document.getElementById('photo-cmp-wk-a');
  const selB = document.getElementById('photo-cmp-wk-b');
  if (selA && wkAVal !== undefined && wkAVal !== null) selA.value = String(wkAVal);
  if (selB && wkBVal !== undefined && wkBVal !== null) selB.value = String(wkBVal);
  renderInlineAndModalPhotoComparison();
  if (typeof renderCoachWowSideBySide === 'function') renderCoachWowSideBySide();
};

window.selectWeek1VsLatestCompare = function() {
  const photos = (STATE.overview && STATE.overview.progress_photos) || (window.PROGRESS_SUMMARY && window.PROGRESS_SUMMARY.photos) || [];
  const { baselineWk, latestWk } = _getBestCompareWeeks(photos);
  window._photoCompareState.userPickedWeeks = false;
  window.setPhotoCompareWeeks(baselineWk, latestWk);
  window._photoCompareState.userPickedWeeks = false;
};

window.selectPrevVsLatestCompare = function() {
  const photos = (STATE.overview && STATE.overview.progress_photos) || (window.PROGRESS_SUMMARY && window.PROGRESS_SUMMARY.photos) || [];
  const { prevWk, latestWk } = _getBestCompareWeeks(photos);
  window.setPhotoCompareWeeks(prevWk, latestWk);
};

window.openPhotoCompareModal = function(initialPose) {
  if (initialPose) window._photoCompareState.pose = initialPose;
  window._photoCompareState.modalOpen = true;
  _ensurePhotoCompareModalElement();
  const modal = document.getElementById('photo-compare-lightbox-modal');
  if (modal) {
    modal.style.display = 'flex';
    document.body.style.overflow = 'hidden';
  }
  renderInlineAndModalPhotoComparison();
};

window.closePhotoCompareModal = function() {
  window._photoCompareState.modalOpen = false;
  const modal = document.getElementById('photo-compare-lightbox-modal');
  if (modal) modal.style.display = 'none';
  document.body.style.overflow = '';
};

function _ensurePhotoCompareModalElement() {
  if (document.getElementById('photo-compare-lightbox-modal')) return;
  const modal = document.createElement('div');
  modal.id = 'photo-compare-lightbox-modal';
  modal.style.cssText = 'display:none;position:fixed;inset:0;z-index:99999;background:rgba(4,8,6,0.96);backdrop-filter:blur(12px);flex-direction:column;padding:0.85rem 1rem;box-sizing:border-box;user-select:none';
  modal.addEventListener('click', function(ev) {
    if (ev.target === modal) window.closePhotoCompareModal();
  });
  let touchStartX = 0;
  modal.addEventListener('touchstart', function(ev) {
    if (ev.touches && ev.touches[0]) touchStartX = ev.touches[0].clientX;
  }, { passive: true });
  modal.addEventListener('touchend', function(ev) {
    if (!ev.changedTouches || !ev.changedTouches[0]) return;
    const dx = ev.changedTouches[0].clientX - touchStartX;
    if (Math.abs(dx) > 55) {
      window.stepPhotoComparePose(dx < 0 ? 1 : -1);
    }
  }, { passive: true });
  document.body.appendChild(modal);

  if (!window._photoCompareKeyListenerAdded) {
    window._photoCompareKeyListenerAdded = true;
    document.addEventListener('keydown', function(ev) {
      if (!window._photoCompareState || !window._photoCompareState.modalOpen) return;
      if (ev.key === 'Escape') {
        window.closePhotoCompareModal();
      } else if (ev.key === 'ArrowLeft') {
        ev.preventDefault();
        window.stepPhotoComparePose(-1);
      } else if (ev.key === 'ArrowRight') {
        ev.preventDefault();
        window.stepPhotoComparePose(1);
      }
    });
  }
}

function renderInlineAndModalPhotoComparison() {
  const photos = (STATE.overview && STATE.overview.progress_photos) || (window.PROGRESS_SUMMARY && window.PROGRESS_SUMMARY.photos) || [];
  const poses = ['Side', 'Front', 'Back'];
  const { baselineWk, latestWk, prevWk } = _getBestCompareWeeks(photos);
  const selAEl = document.getElementById('photo-cmp-wk-a');
  const selBEl = document.getElementById('photo-cmp-wk-b');
  if (!window._photoCompareState.userPickedWeeks) {
    if (selAEl) selAEl.value = String(baselineWk);
    if (selBEl) selBEl.value = String(latestWk);
  }
  const wkA = Number(selAEl ? selAEl.value : baselineWk);
  const wkB = Number(selBEl ? selBEl.value : latestWk);
  const curPose = window._photoCompareState.pose || 'Side';
  const fitMode = window._photoCompareState.zoomFill ? 'cover' : 'contain';
  const isWk1VsLatest = wkA === baselineWk && wkB === latestWk;
  const isPrevVsLatest = wkA === prevWk && wkB === latestWk && prevWk !== baselineWk;

  const cmpEl = document.getElementById('three-photo-comparison');
  if (cmpEl) {
    const focusPose = curPose === 'ALL' ? 'Side' : curPose;
    const pFocusA = _findPhotoForWeekAndPose(photos, wkA, focusPose);
    const pFocusB = _findPhotoForWeekAndPose(photos, wkB, focusPose);
    const deltaHtml = _buildWeightDeltaBadgeHtml(wkA, wkB, pFocusA, pFocusB);

    const renderBigCard = (p, w, tagLabel) => {
      const wt = _getWeekWeightForCompare(w, p);
      const meta = [
        p && p.taken_date ? p.taken_date : '',
        wt ? `${wt.toFixed(1)} kg` : '',
      ].filter(Boolean).join(' · ');
      return `<div style="background:#060a07;border:1.5px solid ${p && p.photo_data_url ? 'rgba(61,255,79,0.55)' : 'var(--border)'};border-radius:12px;padding:0.55rem;display:flex;flex-direction:column">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;gap:4px;flex-wrap:wrap">
          <span style="font-size:0.76rem;font-weight:900;color:#fff">${tagLabel}: <span style="color:var(--green)">${_getWeekLabelShort(w)}</span></span>
          <span style="font-size:0.68rem;color:#94a3b8;font-weight:700">${meta || 'No date/weight'}</span>
        </div>
        ${p && p.photo_data_url
          ? `<div style="position:relative;cursor:zoom-in" onclick="openPhotoCompareModal('${focusPose}')" title="Click to open Full-Screen Comparison">
               <img src="${p.photo_data_url}" style="width:100%;height:340px;object-fit:${fitMode};background:#040605;border-radius:8px;display:block"/>
               <span style="position:absolute;bottom:8px;right:8px;background:rgba(5,8,6,0.82);border:1px solid rgba(61,255,79,0.5);color:var(--green);padding:2px 8px;border-radius:6px;font-size:0.66rem;font-weight:800">⛶ Tap for Full-Screen</span>
             </div>`
          : `<div style="height:340px;border-radius:8px;background:#040605;border:1px dashed var(--border);display:flex;align-items:center;justify-content:center;font-size:0.78rem;color:var(--muted)">No ${focusPose} photo logged for ${_getWeekLabelShort(w)}</div>`}
      </div>`;
    };

    const poseTabsHtml = ['Side', 'Front', 'Back', 'ALL'].map(pKey => {
      const isAct = curPose === pKey;
      const label = pKey === 'ALL' ? '🖼️ All 3 Poses' : `🧍 ${pKey} Pose`;
      return `<button type="button" class="btn btn-sm ${isAct ? 'btn-green' : ''}" style="padding:4px 10px;font-size:0.72rem;font-weight:800" onclick="setPhotoComparePose('${pKey}')">${label}</button>`;
    }).join('');

    cmpEl.innerHTML = `
      <div style="background:#09100b;border:1.5px solid rgba(61,255,79,0.35);border-radius:12px;padding:0.75rem;margin-top:0.25rem">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:0.65rem">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
            <span style="font-size:0.82rem;font-weight:900;color:#fff">🔍 Side-by-Side Carousel: ${_getWeekLabelShort(wkA)} vs ${_getWeekLabelShort(wkB)}</span>
            <button type="button" class="btn btn-sm ${isWk1VsLatest ? 'btn-green' : ''}" style="padding:2px 8px;font-size:0.68rem;font-weight:800" onclick="selectWeek1VsLatestCompare()" title="Compare Week 0 Starting Photos vs Latest Uploaded Week">⚡ Wk 0 (Start) vs Latest (Wk ${latestWk})</button>
            ${prevWk !== baselineWk ? `<button type="button" class="btn btn-sm ${isPrevVsLatest ? 'btn-green' : ''}" style="padding:2px 8px;font-size:0.68rem;font-weight:800" onclick="selectPrevVsLatestCompare()">📈 Wk ${prevWk} vs Wk ${latestWk}</button>` : ''}
            ${deltaHtml}
          </div>
          <div style="display:flex;gap:5px;align-items:center;flex-wrap:wrap">
            <button type="button" class="btn btn-sm" style="padding:4px 9px;font-size:0.72rem" onclick="stepPhotoComparePose(-1)" title="Previous Pose">◀ Prev</button>
            ${poseTabsHtml}
            <button type="button" class="btn btn-sm" style="padding:4px 9px;font-size:0.72rem" onclick="stepPhotoComparePose(1)" title="Next Pose">Next ▶</button>
            <button type="button" class="btn btn-sm" style="padding:4px 9px;font-size:0.72rem" onclick="togglePhotoCompareZoom()" title="Toggle Fit vs Zoom Fill">${window._photoCompareState.zoomFill ? '🔍 Fit Body' : '🔎 Zoom Fill'}</button>
            <button type="button" class="btn btn-green btn-sm" style="padding:4px 10px;font-size:0.72rem;font-weight:900" onclick="downloadWeek0VsLatestPhotosPng('${curPose}', this)" title="Download High-Res Week 0 vs Latest Side-by-Side PNG for Coach Chris">📸 Download Side-by-Side PNG</button>
            <button type="button" class="btn btn-green btn-sm" style="padding:4px 11px;font-size:0.74rem;font-weight:900" onclick="openPhotoCompareModal('${curPose}')">⛶ Full-Screen Compare</button>
          </div>
        </div>

        ${curPose !== 'ALL' ? `
          <div class="grid-2" style="gap:0.75rem;margin-bottom:0.75rem">
            ${renderBigCard(pFocusA, wkA, 'BEFORE')}
            ${renderBigCard(pFocusB, wkB, 'AFTER')}
          </div>
        ` : ''}

        <div style="font-size:0.7rem;font-weight:800;color:var(--muted);margin-bottom:5px;display:flex;justify-content:space-between;align-items:center">
          <span>ALL 3 POSES OVERVIEW (CLICK ANY POSE TO FOCUS OR EXPAND FULL-SCREEN)</span>
          <span style="color:var(--green);cursor:pointer" onclick="openPhotoCompareModal('${curPose}')">⛶ Open Full-Screen Carousel →</span>
        </div>
        <div class="grid-3" style="gap:0.6rem">${poses.map(pose => {
          const pA = _findPhotoForWeekAndPose(photos, wkA, pose);
          const pB = _findPhotoForWeekAndPose(photos, wkB, pose);
          const isSelectedPose = curPose === pose;
          const box = (p, w) => p && p.photo_data_url
            ? `<img src="${p.photo_data_url}" style="width:100%;height:${curPose === 'ALL' ? '220px' : '125px'};object-fit:${fitMode};background:#050806;border-radius:6px;display:block"/>`
            : `<div style="height:${curPose === 'ALL' ? '220px' : '125px'};border-radius:6px;background:#050806;display:flex;align-items:center;justify-content:center;font-size:0.68rem;color:var(--muted)">${w === 0 ? 'Start' : 'Wk ' + w}: Empty</div>`;
          return `<div onclick="setPhotoComparePose('${pose}')" ondblclick="openPhotoCompareModal('${pose}')" style="padding:7px;border-radius:10px;background:var(--surface-2);border:${isSelectedPose ? '2px solid var(--green)' : '1px solid var(--border)'};cursor:pointer;transition:border-color 0.15s">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:5px">
              <span style="font-size:0.74rem;font-weight:800;color:${isSelectedPose ? 'var(--green)' : '#fff'}">${pose} Pose</span>
              <button type="button" class="btn btn-sm" style="padding:1px 6px;font-size:0.64rem" onclick="event.stopPropagation();openPhotoCompareModal('${pose}')">⛶ Expand</button>
            </div>
            <div class="grid-2" style="gap:6px">${box(pA, wkA)}${box(pB, wkB)}</div>
          </div>`;
        }).join('')}</div>
      </div>`;
  }

  // Also update Full-Screen Lightbox Modal if open
  const modal = document.getElementById('photo-compare-lightbox-modal');
  if (modal && window._photoCompareState.modalOpen) {
    const focusPose = curPose === 'ALL' ? 'Side' : curPose;
    const pFocusA = _findPhotoForWeekAndPose(photos, wkA, focusPose);
    const pFocusB = _findPhotoForWeekAndPose(photos, wkB, focusPose);
    const deltaHtml = _buildWeightDeltaBadgeHtml(wkA, wkB, pFocusA, pFocusB);
    const wkOptions = [0, 1, 2, 3, 4, 5, 6, 7, 8];
    const buildOpts = (selWk) => wkOptions.map(w => `<option value="${w}" ${Number(selWk) === w ? 'selected' : ''}>${_getWeekLabelShort(w)}</option>`).join('');

    const modalStageHtml = curPose === 'ALL'
      ? `<div class="grid-3" style="gap:0.85rem;flex:1;min-height:0;align-items:stretch">
          ${poses.map(pose => {
            const pA = _findPhotoForWeekAndPose(photos, wkA, pose);
            const pB = _findPhotoForWeekAndPose(photos, wkB, pose);
            const cell = (p, w, lbl) => `<div style="display:flex;flex-direction:column;height:100%;background:#070b08;border-radius:10px;padding:0.45rem;border:1px solid rgba(61,255,79,0.3)">
              <div style="font-size:0.74rem;font-weight:800;color:var(--green);margin-bottom:4px;text-align:center">${lbl}: ${_getWeekLabelShort(w)}</div>
              ${p && p.photo_data_url
                ? `<img src="${p.photo_data_url}" onclick="setPhotoComparePose('${pose}')" style="width:100%;height:calc(74vh - 80px);object-fit:${fitMode};background:#030504;border-radius:8px;cursor:zoom-in"/>`
                : `<div style="height:calc(74vh - 80px);display:flex;align-items:center;justify-content:center;color:var(--muted);font-size:0.78rem;border:1px dashed var(--border);border-radius:8px">No ${pose} photo</div>`}
            </div>`;
            return `<div style="background:#0b120d;border:1.5px solid rgba(61,255,79,0.4);border-radius:12px;padding:0.6rem;display:flex;flex-direction:column">
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px">
                <span style="font-size:0.88rem;font-weight:900;color:#fff">🧍 ${pose.toUpperCase()} POSE</span>
                <button type="button" class="btn btn-green btn-sm" style="padding:2px 8px;font-size:0.68rem" onclick="setPhotoComparePose('${pose}')">🔍 Focus ${pose}</button>
              </div>
              <div class="grid-2" style="gap:0.5rem;flex:1">${cell(pA, wkA, 'BEFORE')}${cell(pB, wkB, 'AFTER')}</div>
            </div>`;
          }).join('')}
        </div>`
      : `<div style="position:relative;flex:1;min-height:0;display:grid;grid-template-columns:1fr 1fr;gap:1rem;align-items:stretch">
          <button type="button" onclick="stepPhotoComparePose(-1)" title="Previous Pose (Left Arrow)" style="position:absolute;left:10px;top:50%;transform:translateY(-50%);z-index:5;background:rgba(5,8,6,0.88);border:2px solid var(--green);color:var(--green);width:44px;height:44px;border-radius:999px;font-size:1.1rem;font-weight:900;cursor:pointer">◀</button>
          <button type="button" onclick="stepPhotoComparePose(1)" title="Next Pose (Right Arrow)" style="position:absolute;right:10px;top:50%;transform:translateY(-50%);z-index:5;background:rgba(5,8,6,0.88);border:2px solid var(--green);color:var(--green);width:44px;height:44px;border-radius:999px;font-size:1.1rem;font-weight:900;cursor:pointer">▶</button>
          ${[
            { p: pFocusA, w: wkA, tag: 'BEFORE' },
            { p: pFocusB, w: wkB, tag: 'AFTER' },
          ].map(({ p, w, tag }) => {
            const wt = _getWeekWeightForCompare(w, p);
            const meta = [p && p.taken_date ? p.taken_date : '', wt ? `${wt.toFixed(1)} kg` : ''].filter(Boolean).join(' · ');
            return `<div style="background:#080d0a;border:2px solid ${p && p.photo_data_url ? 'rgba(61,255,79,0.6)' : 'var(--border)'};border-radius:14px;padding:0.65rem;display:flex;flex-direction:column;min-height:0">
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:0.45rem;padding:0 0.25rem;flex-wrap:wrap;gap:6px">
                <span style="font-size:0.95rem;font-weight:900;color:#fff">${tag}: <span style="color:var(--green)">${_getWeekLabelShort(w)}</span> · ${focusPose} Pose</span>
                <span style="font-size:0.82rem;font-weight:800;color:#cbd5e1;background:rgba(255,255,255,0.06);padding:2px 10px;border-radius:999px">${meta || 'No date/weight'}</span>
              </div>
              <div style="flex:1;min-height:0;display:flex;align-items:center;justify-content:center;background:#030504;border-radius:10px;overflow:hidden">
                ${p && p.photo_data_url
                  ? `<img src="${p.photo_data_url}" onclick="togglePhotoCompareZoom()" title="Click to toggle Fit vs Zoom Fill" style="width:100%;height:calc(100vh - 190px);object-fit:${fitMode};cursor:${window._photoCompareState.zoomFill ? 'zoom-out' : 'zoom-in'};display:block"/>`
                  : `<div style="height:calc(100vh - 190px);display:flex;align-items:center;justify-content:center;color:var(--muted);font-size:0.95rem">No ${focusPose} photo uploaded for ${_getWeekLabelShort(w)}</div>`}
              </div>
            </div>`;
          }).join('')}
        </div>`;

    modal.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;padding:0.5rem 0.75rem;background:#0b130e;border:1.5px solid rgba(61,255,79,0.45);border-radius:12px;margin-bottom:0.75rem">
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
          <span style="font-size:0.95rem;font-weight:900;color:var(--green)">📸 FULL-SCREEN SIDE-BY-SIDE COMPARE</span>
          <select onchange="setPhotoCompareWeeks(this.value, null)" style="width:auto;font-size:0.78rem;font-weight:800;padding:4px 8px">${buildOpts(wkA)}</select>
          <span style="font-weight:800;color:#94a3b8">vs</span>
          <select onchange="setPhotoCompareWeeks(null, this.value)" style="width:auto;font-size:0.78rem;font-weight:800;padding:4px 8px">${buildOpts(wkB)}</select>
          <button type="button" class="btn btn-sm ${isWk1VsLatest ? 'btn-green' : ''}" onclick="selectWeek1VsLatestCompare()" style="padding:4px 9px;font-size:0.73rem;font-weight:800">⚡ Wk 0 (Start) vs Latest (Wk ${latestWk})</button>
          ${deltaHtml}
        </div>
        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
          <button type="button" class="btn btn-sm" onclick="stepPhotoComparePose(-1)" style="padding:5px 10px;font-size:0.76rem">◀ Prev</button>
          ${['Side', 'Front', 'Back', 'ALL'].map(pKey => `
            <button type="button" class="btn btn-sm ${curPose === pKey ? 'btn-green' : ''}" onclick="setPhotoComparePose('${pKey}')" style="padding:5px 12px;font-size:0.76rem;font-weight:800">
              ${pKey === 'ALL' ? '🖼️ All 3 Poses' : `🧍 ${pKey}`}
            </button>
          `).join('')}
          <button type="button" class="btn btn-sm" onclick="stepPhotoComparePose(1)" style="padding:5px 10px;font-size:0.76rem">Next ▶</button>
          <button type="button" class="btn btn-sm" onclick="togglePhotoCompareZoom()" style="padding:5px 10px;font-size:0.76rem">${window._photoCompareState.zoomFill ? '🔍 Fit Body' : '🔎 Zoom Fill'}</button>
          <button type="button" class="btn btn-green btn-sm" onclick="downloadWeek0VsLatestPhotosPng('${curPose}', this)" style="padding:5px 12px;font-size:0.76rem;font-weight:900">📸 Download PNG for Chris</button>
          <button type="button" class="btn btn-sm" onclick="closePhotoCompareModal()" style="padding:5px 12px;font-size:0.78rem;font-weight:900;background:rgba(248,113,113,0.2);border-color:#f87171;color:#fecaca">✕ Close (Esc)</button>
        </div>
      </div>
      ${modalStageHtml}
    `;
  }
}

window.handlePoseFileSelect = async function(event, weekNum, pose) {
  const file = event.target?.files?.[0];
  if (!file) return;
  const labelBtn = event.target?.closest('label');
  window.setButtonBusy(labelBtn, `⏳ Uploading ${pose}...`);
  try {
    showToast(`📸 Processing ${pose} photo (${file.name})...`);
    const jpegDataUrl = await compressImageFileToDataUrl(file, 760, 0.82);
    const c = (STATE.overview && STATE.overview.checkin) || {};
    const res = await fetch('/api/challenge/photos/upload', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        week_num: weekNum,
        pose,
        taken_date: STATE.date,
        weight_kg: c.weight_kg || null,
        photo_data_url: jpegDataUrl,
      }),
    });
    const data = await res.json();
    if (data.ok) {
      if (STATE.overview) STATE.overview.progress_photos = data.photos;
      await refreshProgressSummary();
      renderThreePhotoSlots();
      renderOnePagerWeekly();
      if (window.pullServerBackupIntoBrowserVault) await window.pullServerBackupIntoBrowserVault();
      window.clearButtonBusy(labelBtn, `✅ ${pose} Saved!`);
      showToast(`📸 Recorded ${pose} photo for ${weekNum === 0 ? 'Start Check-In' : 'Week ' + weekNum}!`);
    } else {
      window.clearButtonBusy(labelBtn);
      showToast(`⚠️ Photo upload failed: ${data.error || 'Unknown error'}`);
    }
  } catch (err) {
    window.clearButtonBusy(labelBtn);
    showToast(`⚠️ Could not process ${file.name}. Please try again.`);
  } finally {
    if (event.target) event.target.value = '';
  }
};

window.handleMultiPoseUpload = async function(event) {
  const files = event.target?.files ? Array.from(event.target.files).slice(0, 3) : [];
  if (!files.length) return;
  const wk = getActiveSheetWeek();
  const poses = ['Side', 'Front', 'Back'];
  const photos = (STATE.overview && STATE.overview.progress_photos) || (window.PROGRESS_SUMMARY && window.PROGRESS_SUMMARY.photos) || [];
  const emptyPoses = poses.filter(pose => !_findPhotoForWeekAndPose(photos, wk, pose));
  const targetPoses = files.length === 3 ? poses : [...emptyPoses, ...poses];
  const labelBtn = event.target?.closest('label');
  window.setButtonBusy(labelBtn, `⏳ Uploading ${files.length} photo(s)...`);
  try {
    const c = (STATE.overview && STATE.overview.checkin) || {};
    for (let i = 0; i < files.length; i++) {
      const pose = targetPoses[i] || poses[i % 3];
      showToast(`📸 Processing ${pose} (${i + 1}/${files.length}: ${files[i].name})...`);
      const jpegDataUrl = await compressImageFileToDataUrl(files[i], 760, 0.82);
      const res = await fetch('/api/challenge/photos/upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          week_num: wk,
          pose,
          taken_date: STATE.date,
          weight_kg: c.weight_kg || null,
          photo_data_url: jpegDataUrl,
        }),
      });
      const data = await res.json();
      if (data.ok && STATE.overview) {
        STATE.overview.progress_photos = data.photos;
      }
    }
    await refreshProgressSummary();
    renderThreePhotoSlots();
    renderOnePagerWeekly();
    if (window.pullServerBackupIntoBrowserVault) await window.pullServerBackupIntoBrowserVault();
    window.clearButtonBusy(labelBtn, `✅ Uploaded ${files.length} Photo(s)!`);
    showToast(`✅ Uploaded ${files.length} progress photo(s) for ${wk === 0 ? 'Start Check-In' : 'Week ' + wk}!`);
  } catch (err) {
    window.clearButtonBusy(labelBtn);
    showToast('⚠️ Error uploading photos — please try again.');
  } finally {
    if (event.target) event.target.value = '';
  }
};

window.deletePosePhoto = async function(weekNum, pose) {
  try {
    const res = await fetch('/api/challenge/photos/upload', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ week_num: weekNum, pose }),
    });
    const data = await res.json();
    if (data.ok) {
      if (STATE.overview) STATE.overview.progress_photos = data.photos;
      if (window._removePhotoFromIndexedDbVault) {
        const pid = Number((STATE.overview && STATE.overview.profile && STATE.overview.profile.id) || 1);
        await window._removePhotoFromIndexedDbVault(pid, weekNum, pose);
      }
      await refreshProgressSummary();
      renderThreePhotoSlots();
      renderOnePagerWeekly();
      if (window.pullServerBackupIntoBrowserVault) await window.pullServerBackupIntoBrowserVault();
      showToast(`🗑️ Cleared ${pose} photo for ${weekNum === 0 ? 'Start' : 'Week ' + weekNum}`);
    }
  } catch (e) {}
};

// ── UNIVERSAL BUTTON AFFORDANCE & LOADING FEEDBACK (DESKTOP + MOBILE) ────────
window._lastClickedActionBtn = null;

window.setButtonBusy = function(btn, busyText) {
  const el = btn || window._lastClickedActionBtn;
  if (!el) return null;
  if (!el.hasAttribute('data-orig-html')) {
    el.setAttribute('data-orig-html', el.innerHTML);
  }
  el.disabled = true;
  el.classList.remove('btn-done-flash', 'btn-pressed');
  el.classList.add('btn-loading');
  if (busyText) {
    el.textContent = busyText;
  }
  return el;
};

window.clearButtonBusy = function(btn, doneText) {
  const el = btn;
  if (!el) return;
  const origHtml = el.getAttribute('data-orig-html');
  el.disabled = false;
  el.classList.remove('btn-loading', 'btn-pressed');
  if (doneText) {
    el.classList.add('btn-done-flash');
    el.textContent = doneText;
    setTimeout(() => {
      el.classList.remove('btn-done-flash');
      if (origHtml != null) {
        el.innerHTML = origHtml;
        el.removeAttribute('data-orig-html');
      }
    }, 1500);
  } else if (origHtml != null) {
    el.innerHTML = origHtml;
    el.removeAttribute('data-orig-html');
  }
};

(function initGlobalButtonAffordance() {
  if (window._csBtnAffordanceWired) return;
  window._csBtnAffordanceWired = true;

  document.addEventListener('pointerdown', function(ev) {
    const btn = ev.target && ev.target.closest ? ev.target.closest('button, .btn, .op-train-btn') : null;
    if (!btn || btn.disabled) return;
    window._lastClickedActionBtn = btn;
    window._lastClickedActionTime = Date.now();
    btn.classList.add('btn-pressed');
    setTimeout(() => btn.classList.remove('btn-pressed'), 260);
  }, { passive: true });

  // Automatically show a tactile loading state on any button that triggers a network POST/DELETE
  if (typeof window.fetch === 'function' && !window._csFetchWrapped) {
    window._csFetchWrapped = true;
    const origFetch = window.fetch.bind(window);
    window.fetch = async function(input, init) {
      const method = ((init && init.method) || 'GET').toUpperCase();
      const recentBtn = (window._lastClickedActionBtn && (Date.now() - (window._lastClickedActionTime || 0) < 600))
        ? window._lastClickedActionBtn
        : null;
      const autoManaged = recentBtn && method !== 'GET' && !recentBtn.classList.contains('btn-loading');
      if (autoManaged) {
        recentBtn.classList.add('btn-loading');
      }
      try {
        const res = await origFetch(input, init);
        return res;
      } finally {
        if (autoManaged && recentBtn) {
          recentBtn.classList.remove('btn-loading');
          recentBtn.classList.add('btn-done-flash');
          setTimeout(() => recentBtn.classList.remove('btn-done-flash'), 900);
        }
      }
    };
  }
})();

// ── REAL GARMIN & MYFITNESSPAL SAVE + CONNECT + CSV IMPORT (TAB 4) ───────────
function upgradeIntegrationsSaveAndImport() {
  const saveBtn = document.getElementById('btn-cfg-save-main') || document.querySelector('button[onclick*="saveIntegrationsConfig"]');
  if (saveBtn && !document.getElementById('sync-connection-report')) {
    const statusBox = document.createElement('div');
    statusBox.id = 'sync-connection-report';
    statusBox.style.cssText = 'margin-top:10px;padding:10px;border-radius:10px;background:var(--surface-2);border:1px solid var(--border);font-size:0.74rem;';
    saveBtn.parentNode.insertBefore(statusBox, saveBtn.nextSibling);
  }
  const existingBox = document.getElementById('sync-connection-report');
  if (existingBox && !document.getElementById('sync-direct-import-box')) {
    const importBox = document.createElement('div');
    importBox.id = 'sync-direct-import-box';
    importBox.style.cssText = 'margin-top:10px;padding:10px;border-radius:10px;background:var(--surface-2);border:1px dashed var(--border);font-size:0.74rem;';
    importBox.innerHTML = `
      <strong>📂 Direct File Import (Garmin Connect or MyFitnessPal .csv / .json)</strong>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:6px">
        <label class="btn btn-sm" style="cursor:pointer">⌚ Import Garmin CSV/JSON<input type="file" accept=".csv,.json" style="display:none" onchange="importSyncFile(event, 'garmin')"/></label>
        <label class="btn btn-sm" style="cursor:pointer">🥗 Import MyFitnessPal CSV/JSON<input type="file" accept=".csv,.json" style="display:none" onchange="importSyncFile(event, 'mfp')"/></label>
      </div>
    `;
    existingBox.parentNode.insertBefore(importBox, existingBox.nextSibling);
  }
  renderSavedIntegrationStatus();
}

function renderSavedIntegrationStatus() {
  const box = document.getElementById('sync-connection-report');
  if (!box) return;
  const intg = (STATE.overview && STATE.overview.integrations) || {};
  box.style.display = 'block';
  box.innerHTML = `
    <div><strong>🔐 Saved Account Status in Database:</strong></div>
    <div style="margin-top:4px">• <strong>Garmin Email:</strong> ${intg.garmin_email || '<em>Not saved yet</em>'} ${intg.garmin_password_set ? '(Password/Token set)' : ''} · Last Sync: ${intg.garmin_last_sync || 'Never'}</div>
    <div>• <strong>Nutrition (Calories, Protein &amp; Water):</strong> Add manually or via MyFitnessPal / Apple Health</div>
  `;
}

window.saveIntegrationsConfig = async function(isMfaVerify, triggerBtn) {
  const box = document.getElementById('sync-connection-report');
  const mfaInput = document.getElementById('cfg-garmin-mfa-code');
  const mfaBox = document.getElementById('cfg-garmin-mfa-box');
  const mfaPrompt = document.getElementById('cfg-garmin-mfa-prompt');
  const mfaBadge = document.getElementById('cfg-garmin-mfa-badge');
  const mfaCode = (mfaInput?.value || '').trim();
  const activeBtn = window.setButtonBusy(
    triggerBtn || document.getElementById(isMfaVerify ? 'btn-cfg-verify-mfa' : 'btn-cfg-save-main'),
    isMfaVerify ? '⏳ Verifying 2FA Code...' : '⏳ Connecting to Garmin...'
  );

  if (box) {
    box.style.display = 'block';
    box.style.borderColor = 'rgba(56,189,248,0.6)';
    box.innerHTML = isMfaVerify
      ? `<div style="color:#38bdf8;font-weight:800">⏳ Verifying Garmin 2FA code &amp; completing connection...</div>`
      : `<div style="color:#38bdf8;font-weight:800">⏳ Saving account details &amp; connecting to Garmin Connect for ${STATE.date}...</div>`;
  }
  const garminVault = typeof window.getBrowserGarminVault === 'function' ? window.getBrowserGarminVault() : {};
  const rawEmail = (document.getElementById('cfg-garmin-email')?.value || garminVault.garmin_email || '').trim();
  const rawPass = document.getElementById('cfg-garmin-pass')?.value || '';
  if (rawEmail || rawPass) {
    if (typeof window.saveBrowserGarminVault === 'function') {
      window.saveBrowserGarminVault({
        garmin_email: rawEmail,
        garmin_password_b64: rawPass ? btoa(unescape(encodeURIComponent(rawPass))) : (garminVault.garmin_password_b64 || ''),
      });
    }
  }
  const payload = {
    date: STATE.date,
    garmin_email: rawEmail,
    garmin_password: rawPass,
    garmin_password_b64: rawPass ? btoa(unescape(encodeURIComponent(rawPass))) : (garminVault.garmin_password_b64 || ''),
    garmin_token_dump: garminVault.garmin_token_dump || '',
    mfa_code: mfaCode,
    nutrition_provider: document.getElementById('cfg-nutri-provider')?.value || 'myfitnesspal',
    mfp_username: document.getElementById('cfg-mfp-user')?.value || '',
    telegram_bot_token: document.getElementById('cfg-tg-token')?.value || '',
    telegram_chat_id: document.getElementById('cfg-tg-chat')?.value || '',
  };
  try {
    const res = await fetch('/api/challenge/sync/connect', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await res.json();
    if (data.integrations && typeof window.saveBrowserGarminVault === 'function') {
      window.saveBrowserGarminVault(data.integrations);
    }
    await loadOverview(STATE.date);
    await refreshProgressSummary();
    if (typeof window.pullServerBackupIntoBrowserVault === 'function') {
      window.pullServerBackupIntoBrowserVault();
    }

    if (data.needs_mfa) {
      window.clearButtonBusy(activeBtn, '🔐 Enter 2FA Code');
      if (mfaBox) {
        mfaBox.style.borderColor = '#fbbf24';
        mfaBox.style.background = 'rgba(251,191,36,0.14)';
      }
      if (mfaBadge) {
        mfaBadge.textContent = '🔐 Enter 6-Digit Code';
        mfaBadge.className = 'badge badge-amber';
      }
      if (mfaPrompt) {
        mfaPrompt.innerHTML = `<strong style="color:#fbbf24">${data.garmin_status || '🔐 Garmin sent a 6-digit verification code to your email or phone. Enter it below and click Verify 2FA Code & Connect.'}</strong>`;
      }
      if (mfaInput) mfaInput.focus();
      if (box) {
        box.style.display = 'block';
        box.style.borderColor = '#fbbf24';
        box.innerHTML = `<div style="color:#fbbf24;font-weight:800">🔐 Garmin 2-Factor Auth Required — enter the 6-digit code above and click "Verify 2FA Code &amp; Connect".</div>`;
      }
      showToast('🔐 Enter the 6-digit Garmin 2FA code sent to your email/phone!');
      return;
    }

    if (mfaInput) mfaInput.value = '';
    const isConnected = Boolean(
      (data.integrations && data.integrations.garmin_connected) ||
      (data.garmin_status && data.garmin_status.includes('✅'))
    );
    if (isConnected) {
      if (mfaBox) {
        mfaBox.style.borderColor = 'rgba(61,255,79,0.45)';
        mfaBox.style.background = 'rgba(61,255,79,0.08)';
      }
      if (mfaBadge) {
        mfaBadge.textContent = '✅ Connected (Mobile Sync Ready)';
        mfaBadge.className = 'badge badge-green';
      }
    }
    if (box) {
      box.style.display = 'block';
      box.style.borderColor = isConnected ? 'rgba(61,255,79,0.55)' : 'rgba(251,191,36,0.55)';
      box.innerHTML = `
        <div style="color:${isConnected ? 'var(--green)' : '#fbbf24'};font-weight:800;margin-bottom:4px">
          ${isConnected ? '✅ Garmin Connected &amp; Saved!' : 'ℹ️ Account Saved — Check Garmin Status Below:'}
        </div>
        <div>• <strong>Garmin:</strong> ${data.garmin_status || 'Saved'}</div>
        <div>• <strong>Nutrition:</strong> ${data.mfp_status || 'Manual / Apple Health ready'}</div>
      `;
    }
    window.clearButtonBusy(activeBtn, isConnected ? '✅ Connected!' : '✅ Saved');
    showToast(isConnected ? '✅ Garmin connected & synced!' : `ℹ️ ${data.garmin_status || 'Saved settings'}`);
  } catch (err) {
    window.clearButtonBusy(activeBtn);
    if (box) {
      box.style.display = 'block';
      box.style.borderColor = '#f87171';
      box.innerHTML = `<div style="color:#f87171;font-weight:800">⚠️ Connection request failed — please check your internet connection and try again.</div>`;
    }
    showToast('⚠️ Could not reach server to save Garmin settings.');
  }
};

window.importSyncFile = function(event, source) {
  const file = event.target.files?.[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = async function(ev) {
    const res = await fetch('/api/challenge/sync/import-data', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ source, content: ev.target.result, date: STATE.date })
    });
    const data = await res.json();
    if (data.ok) {
      await loadOverview(STATE.date);
      await refreshProgressSummary();
      showToast(`✅ Imported ${data.imported_count} real ${source.toUpperCase()} record(s)!`);
    }
  };
  reader.readAsText(file);
};

window.triggerLiveSync = async function(triggerBtn) {
  const emailEl = document.getElementById('cfg-garmin-email');
  const passEl = document.getElementById('cfg-garmin-pass');
  const mfpEl = document.getElementById('cfg-mfp-user');
  const box = document.getElementById('sync-connection-report');
  const activeBtn = window.setButtonBusy(
    triggerBtn || document.getElementById('btn-cfg-sync-live') || document.getElementById('btn-sync-now'),
    '⏳ Syncing Garmin...'
  );
  if (box) {
    box.style.display = 'block';
    box.style.borderColor = 'rgba(56,189,248,0.6)';
    box.innerHTML = `<div style="color:#38bdf8;font-weight:800">⏳ Pulling live Steps, Sleep, Scale Weight &amp; Workouts from Garmin Connect for ${STATE.date}...</div>`;
  }
  try {
    const garminVault = typeof window.getBrowserGarminVault === 'function' ? window.getBrowserGarminVault() : {};
    const rawEmail = (emailEl && emailEl.value ? emailEl.value : (garminVault.garmin_email || '')).trim();
    const rawPass = passEl && passEl.value ? passEl.value : '';
    const res = await fetch('/api/challenge/sync/live', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        date: STATE.date,
        garmin_email: rawEmail,
        garmin_password: rawPass,
        garmin_password_b64: rawPass ? btoa(unescape(encodeURIComponent(rawPass))) : (garminVault.garmin_password_b64 || ''),
        garmin_token_dump: garminVault.garmin_token_dump || '',
        mfp_username: mfpEl ? mfpEl.value : '',
      }),
    });
    const data = await res.json();
    if (data.integrations && typeof window.saveBrowserGarminVault === 'function') {
      window.saveBrowserGarminVault(data.integrations);
    }
    await loadOverview(STATE.date);
    await refreshProgressSummary();
    if (typeof window.pullServerBackupIntoBrowserVault === 'function') {
      window.pullServerBackupIntoBrowserVault();
    }
    const msg = (data.messages && data.messages.join(' · ')) || 'Sync completed';
    if (box) {
      box.style.display = 'block';
      box.style.borderColor = data.ok ? 'rgba(61,255,79,0.55)' : 'rgba(251,191,36,0.55)';
      box.innerHTML = `<div style="color:${data.ok ? 'var(--green)' : '#fbbf24'};font-weight:800">${data.ok ? '✅' : 'ℹ️'} ${msg}</div>`;
    }
    if (!data.ok && msg.toLowerCase().includes('tab 4')) {
      if (typeof switchTab === 'function') switchTab('integrations');
      if (passEl) passEl.focus();
    }
    window.clearButtonBusy(activeBtn, data.ok ? '✅ Synced!' : 'ℹ️ Check Status');
    showToast(data.ok ? `🔄 ${msg}` : `ℹ️ ${msg}`);
  } catch (err) {
    window.clearButtonBusy(activeBtn);
    if (box) {
      box.style.display = 'block';
      box.style.borderColor = '#f87171';
      box.innerHTML = `<div style="color:#f87171;font-weight:800">⚠️ Could not reach Garmin sync endpoint.</div>`;
    }
    showToast('⚠️ Could not reach Garmin sync service.');
  }
};

// ── CLEAN 9:16 INSTAGRAM SCOREBOARD PNG (STATS-ONLY, WEIGHT HIDDEN) ──────────
window.downloadInstagramScoreboardPng = async function() {
  const c = (STATE.overview && STATE.overview.checkin) || {};
  const canvas = document.createElement('canvas');
  canvas.width = 1080;
  canvas.height = 1920;
  const ctx = canvas.getContext('2d');

  const grad = ctx.createLinearGradient(0, 0, 1080, 1920);
  grad.addColorStop(0, '#050806');
  grad.addColorStop(0.5, '#0b140d');
  grad.addColorStop(1, '#050806');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1080, 1920);

  ctx.strokeStyle = 'rgba(61,255,79,0.45)';
  ctx.lineWidth = 4;
  ctx.strokeRect(48, 80, 984, 1760);

  ctx.fillStyle = '#3DFF4F';
  ctx.font = 'italic 900 62px sans-serif';
  ctx.fillText('CS FITNESS · 8-WEEK CHALLENGE', 96, 195);

  ctx.fillStyle = '#ffffff';
  ctx.font = '700 40px sans-serif';
  ctx.fillText(`DAILY SCOREBOARD · ${STATE.date}`, 96, 265);

  const sleepStr = c.sleep_str || (c.sleep_mins > 0 ? `${Math.floor(c.sleep_mins / 60)}h ${c.sleep_mins % 60}m` : '—');
  const tiles = [
    { label: '1. STEPS (GARMIN / APPLE)', val: Number(c.steps || 0).toLocaleString(), sub: `Target: ${(c.step_target || 10000).toLocaleString()}`, col: '#3DFF4F' },
    { label: '2. CALORIES (MFP / MANUAL)', val: `${c.calories || 0} kcal`, sub: 'Daily Nutrition Target', col: '#ffffff' },
    { label: '3. PROTEIN', val: `${c.protein_g || 0}g`, sub: 'Target: 150g+', col: '#3DFF4F' },
    { label: '4. WATER INTAKE', val: `${Number(c.water_l || 0).toFixed(2)}L`, sub: 'Target: 3.66L', col: '#38bdf8' },
    { label: '5. SLEEP (GARMIN / APPLE)', val: sleepStr, sub: 'Target: 8h 00m', col: '#ffffff' },
    { label: '6. TRAINING', val: c.training_type || 'REST', sub: c.class_attended || 'Daily Session', col: '#3DFF4F' },
  ];

  tiles.forEach((t, i) => {
    const colIdx = i % 2;
    const rowIdx = Math.floor(i / 2);
    const x = 96 + colIdx * 456;
    const y = 320 + rowIdx * 320;
    ctx.fillStyle = 'rgba(255,255,255,0.04)';
    ctx.fillRect(x, y, 432, 290);
    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.lineWidth = 2;
    ctx.strokeRect(x, y, 432, 290);

    ctx.fillStyle = '#9ca3af';
    ctx.font = '700 24px sans-serif';
    ctx.fillText(t.label, x + 28, y + 58);

    ctx.fillStyle = t.col;
    ctx.font = '900 58px sans-serif';
    ctx.fillText(String(t.val), x + 28, y + 165);

    ctx.fillStyle = '#94a3b8';
    ctx.font = '600 24px sans-serif';
    ctx.fillText(String(t.sub).slice(0, 26), x + 28, y + 240);
  });

  const moments = ((window.PROGRESS_SUMMARY && window.PROGRESS_SUMMARY.daily_moments) || []).filter(m => m.date === STATE.date && m.photo_data_url).slice(0, 4);
  for (let i = 0; i < moments.length; i++) {
    const m = moments[i];
    const img = await new Promise(r => { const im = new Image(); im.onload = () => r(im); im.onerror = () => r(null); im.src = m.photo_data_url; });
    if (img) {
      const mx = 96 + i * 226;
      ctx.drawImage(img, mx, 1310, 210, 210);
      ctx.strokeStyle = '#3DFF4F'; ctx.lineWidth = 2; ctx.strokeRect(mx, 1310, 210, 210);
      ctx.fillStyle = '#3DFF4F'; ctx.font = '700 20px sans-serif'; ctx.fillText(m.slot, mx + 8, 1550);
    }
  }

  ctx.fillStyle = '#3DFF4F';
  ctx.font = '700 34px sans-serif';
  ctx.fillText('#CSFitness  #8WeekChallenge  #WinTheDay', 96, 1690);
  ctx.fillStyle = '#64748b';
  ctx.font = '600 26px sans-serif';
  ctx.fillText('Garmin / Apple Health + MFP / Manual Nutrition · Scale weight kept private', 96, 1750);

  const a = document.createElement('a');
  a.download = `cs-fitness-daily-snapshot-${STATE.date}.png`;
  a.href = canvas.toDataURL('image/png');
  a.click();
  showToast('📸 Downloaded End-of-Day Daily Snapshot PNG!');
};

// ── IN-APP WEEKLY CHECK-IN SUBMISSION & COACH CHRIS REVIEW INBOX ─────────────
function _escThreadHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderWeeklySubmissionState() {
  if (!window.PROGRESS_SUMMARY) return;
  const wk = getActiveSheetWeek();
  const wkObj = (PROGRESS_SUMMARY.weeks || []).find(w => Number(w.week_num) === wk) || {};
  const subRow = (PROGRESS_SUMMARY.weekly_submissions || []).find(s => Number(s.week_num) === wk) || {};
  const savedComments = wkObj.challenger_comments || subRow.challenger_comments || '';
  const savedFeedback = wkObj.coach_feedback || subRow.coach_feedback || '';
  const savedVoiceNote = wkObj.coach_voice_note_url || subRow.coach_voice_note_url || '';
  const savedThread = Array.isArray(wkObj.thread) && wkObj.thread.length
    ? wkObj.thread
    : (Array.isArray(subRow.thread) ? subRow.thread : []);
  const reviewedAt = wkObj.reviewed_at || subRow.reviewed_at || '';

  const badge = document.getElementById('wk-submission-status-badge');
  const commentsEl = document.getElementById('wk-challenger-comments');
  const opCommentsEl = document.getElementById('op-wk-comments');
  const feedbackEl = document.getElementById('wk-coach-feedback-text');
  const reviewedEl = document.getElementById('wk-coach-reviewed-time');
  const vnWrap = document.getElementById('wk-coach-voice-note-wrap');
  const vnPlayer = document.getElementById('wk-coach-voice-note-player');
  const threadList = document.getElementById('wk-checkin-thread-list');
  const opThreadBox = document.getElementById('op-wk-thread-box');

  if (badge) {
    const st = wkObj.submission_status || subRow.status || 'Not Submitted';
    badge.textContent = st === 'Reviewed' ? '✅ Reviewed by Coach Chris' : (st === 'Submitted' ? '📤 Submitted to Coach' : 'Not Submitted');
    badge.className = 'badge ' + (st === 'Not Submitted' ? '' : 'badge-green');
  }
  if (reviewedEl) {
    reviewedEl.textContent = reviewedAt ? `Reviewed ${reviewedAt}` : '';
  }
  if (commentsEl && document.activeElement !== commentsEl) {
    commentsEl.value = savedComments;
  }
  if (opCommentsEl && document.activeElement !== opCommentsEl) {
    opCommentsEl.value = savedComments;
  }
  if (vnWrap && vnPlayer) {
    if (savedVoiceNote) {
      vnWrap.style.display = 'block';
      if (vnPlayer.getAttribute('src') !== savedVoiceNote) {
        vnPlayer.src = savedVoiceNote;
      }
    } else {
      vnWrap.style.display = 'none';
      vnPlayer.removeAttribute('src');
    }
  }
  if (feedbackEl) {
    if (savedThread.length > 0) {
      feedbackEl.style.display = 'none';
    } else {
      feedbackEl.style.display = 'block';
      feedbackEl.textContent = savedFeedback
        ? savedFeedback
        : 'No coach feedback yet for this week. Save your check-in so Coach Chris can review it, leave comments, or record a voice note.';
      feedbackEl.style.color = savedFeedback ? '#fff' : 'var(--muted)';
    }
  }
  if (threadList) {
    if (!savedThread.length) {
      threadList.innerHTML = '';
    } else {
      threadList.innerHTML = savedThread.map(item => {
        const isCoach = item.role === 'coach';
        const author = isCoach ? ('🛡️ ' + _escThreadHtml(item.author || 'Coach Chris')) : ('🏋️ ' + _escThreadHtml(item.author || 'You'));
        const borderCol = isCoach ? 'rgba(245,166,35,0.45)' : 'rgba(61,255,79,0.35)';
        const bgCol = isCoach ? 'rgba(245,166,35,0.09)' : 'rgba(61,255,79,0.07)';
        const nameCol = isCoach ? '#F5A623' : 'var(--green)';
        const vnHtml = item.voice_note_url
          ? `<div style="margin-top:5px"><div style="font-size:0.68rem;color:#F5A623;font-weight:700;margin-bottom:2px">🎙️ Voice Note:</div><audio controls src="${item.voice_note_url}" style="width:100%;max-width:400px;height:34px"></audio></div>`
          : '';
        return `<div style="padding:8px 10px;border-radius:8px;background:${bgCol};border:1px solid ${borderCol}">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:3px;font-size:0.72rem">
            <strong style="color:${nameCol}">${author}</strong>
            <span style="color:var(--muted);font-size:0.66rem">${_escThreadHtml(item.created_at || '')}</span>
          </div>
          ${item.text ? `<div style="font-size:0.81rem;color:#fff;white-space:pre-wrap;line-height:1.45">${_escThreadHtml(item.text)}</div>` : ''}
          ${vnHtml}
        </div>`;
      }).join('');
    }
  }
  if (opThreadBox) {
    if (savedFeedback || savedVoiceNote || savedThread.length > 0) {
      opThreadBox.style.display = 'block';
      const latestCoach = [...savedThread].reverse().find(m => m.role === 'coach');
      const fbText = (latestCoach && latestCoach.text) || savedFeedback || '';
      const vnSrc = (latestCoach && latestCoach.voice_note_url) || savedVoiceNote || '';
      opThreadBox.innerHTML = `
        <div style="font-weight:800;color:#F5A623;margin-bottom:4px">💬 Coach Chris Feedback &amp; Thread (${savedThread.length} msg${savedThread.length === 1 ? '' : 's'})</div>
        ${fbText ? `<div style="color:#fff;margin-bottom:5px;white-space:pre-wrap">${_escThreadHtml(fbText)}</div>` : ''}
        ${vnSrc ? `<audio controls src="${vnSrc}" style="width:100%;height:34px;margin-bottom:4px"></audio>` : ''}
      `;
    } else {
      opThreadBox.style.display = 'none';
    }
  }
}

window.sendChallengerThreadReply = async function() {
  const input = document.getElementById('wk-thread-reply-input');
  const text = (input?.value || '').trim();
  if (!text) {
    showToast('Write a reply message first.');
    return;
  }
  const wk = getActiveSheetWeek();
  const res = await fetch('/api/challenge/weekly-checkin/thread', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      week_num: wk,
      role: 'challenger',
      text,
    }),
  });
  const data = await res.json();
  if (data.ok) {
    if (input) input.value = '';
    await refreshProgressSummary();
    showToast(`💬 Reply posted to Week ${wk} thread!`);
  }
};

window.submitWeeklyCheckinInApp = async function() {
  const wk = getActiveSheetWeek();
  const opEl = document.getElementById('op-wk-comments');
  const deskEl = document.getElementById('wk-challenger-comments');
  let comments = '';
  if (document.activeElement === opEl && opEl?.value) {
    comments = opEl.value;
  } else if (document.activeElement === deskEl && deskEl?.value) {
    comments = deskEl.value;
  } else {
    comments = (opEl?.value || deskEl?.value || '').trim();
  }
  if (opEl) opEl.value = comments;
  if (deskEl) deskEl.value = comments;
  if (window.renderWeeklyCheckinCardCanvas) await window.renderWeeklyCheckinCardCanvas();
  const canvas = document.getElementById('weekly-checkin-card-canvas');
  const card_data_url = canvas ? canvas.toDataURL('image/jpeg', 0.85) : '';
  const res = await fetch('/api/challenge/weekly-checkin/submit', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ week_num: wk, challenger_comments: comments, card_data_url }),
  });
  const data = await res.json();
  if (data.ok) {
    await refreshProgressSummary();
    if (window.pullServerBackupIntoBrowserVault) await window.pullServerBackupIntoBrowserVault();
    showToast(`✅ Week ${wk} Stylised Card & Write-Up saved for Coach Chris!`);
  }
};

function renderCoachCheckinInbox() {
  const box = document.getElementById('coach-checkin-inbox-list');
  if (!box || !window.PROGRESS_SUMMARY) return;
  const subs = PROGRESS_SUMMARY.weekly_submissions || [];
  const badge = document.getElementById('coach-inbox-badge');
  if (badge) badge.textContent = `${subs.length} Check-In(s) in Inbox`;
  if (!subs.length) {
    box.innerHTML = `<div style="padding:0.75rem;color:var(--muted);font-size:0.76rem">No weekly check-ins submitted yet. On Tab 3 (Weekly Check-In), click <strong>✅ Submit Weekly Check-In (In-App)</strong> to send a week here for Coach Chris to review.</div>`;
    return;
  }
  box.innerHTML = subs.map(s => `
    <div style="padding:0.75rem;border-radius:10px;background:var(--surface-2);border:1px solid ${s.status === 'Reviewed' ? 'var(--green)' : 'var(--border)'};margin-bottom:0.65rem">
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:0.4rem;margin-bottom:0.45rem">
        <div>
          <strong style="color:#fff;font-size:0.86rem">👤 ${s.client_name} — Week ${s.week_num} Check-In</strong>
          <span class="badge ${s.status === 'Reviewed' ? 'badge-green' : 'badge-blue'}" style="margin-left:0.4rem">${s.status}</span>
        </div>
        <div style="font-size:0.72rem;color:var(--muted)">
          Avg Weight: <strong style="color:#fff">${s.avg_weight_kg ?? '—'} kg</strong> ·
          Avg Steps: <strong style="color:var(--green)">${(s.avg_steps || 0).toLocaleString()}</strong> ·
          Avg Cal/Prot: <strong style="color:#fff">${s.avg_calories || 0} kcal / ${s.avg_protein_g || 0}g P</strong> ·
          Photos: <strong>${s.photos_count || 0}/3</strong>
        </div>
      </div>
      <div style="font-size:0.75rem;color:#cbd5e1;margin-bottom:0.5rem;padding:0.45rem 0.6rem;background:#080b09;border-radius:6px">
        <strong>Challenger Write-Up:</strong> ${s.challenger_comments || '<em>No comments added</em>'}
      </div>
      ${s.card_data_url ? `<div style="margin-bottom:0.55rem"><img src="${s.card_data_url}" alt="Week ${s.week_num} Card" style="max-height:220px;border-radius:8px;border:1px solid var(--green);cursor:pointer" onclick="window.open(this.src,'_blank')" title="Click to view full Stylised Weekly PNG Card"/></div>` : ''}
      <div style="display:grid;grid-template-columns:1fr 130px 120px auto;gap:0.45rem;align-items:center">
        <input type="text" id="coach-fb-${s.profile_id}-${s.week_num}" value="${(s.coach_feedback || '').replace(/"/g, '&quot;')}" placeholder="Coach Chris feedback & next week focus..." style="font-size:0.75rem" />
        <input type="number" id="coach-cal-${s.profile_id}-${s.week_num}" value="${s.target_calories || 2173}" title="Adjust Daily Calorie Target" style="font-size:0.75rem" />
        <input type="number" id="coach-prot-${s.profile_id}-${s.week_num}" value="${s.target_protein_g || 150}" title="Adjust Protein Target (g)" style="font-size:0.75rem" />
        <button class="btn btn-green btn-sm" onclick="saveCoachWeeklyReview(${s.profile_id}, ${s.week_num})">💬 Save Coach Review</button>
      </div>
    </div>
  `).join('');
}

window.saveCoachWeeklyReview = async function(profileId, weekNum) {
  const fb = document.getElementById(`coach-fb-${profileId}-${weekNum}`)?.value || '';
  const cal = document.getElementById(`coach-cal-${profileId}-${weekNum}`)?.value;
  const prot = document.getElementById(`coach-prot-${profileId}-${weekNum}`)?.value;
  const res = await fetch('/api/challenge/weekly-checkin/review', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      profile_id: profileId,
      week_num: weekNum,
      coach_feedback: fb,
      new_target_calories: cal ? Number(cal) : null,
      new_target_protein_g: prot ? Number(prot) : null,
    }),
  });
  const data = await res.json();
  if (data.ok) {
    await loadOverview(STATE.date);
    await refreshProgressSummary();
    showToast(`✅ Coach Chris review saved for Week ${weekNum}!`);
  }
};

function loadImageAsync(src) {
  return new Promise((resolve) => {
    if (!src) return resolve(null);
    const im = new Image();
    im.crossOrigin = 'anonymous';
    im.onload = () => resolve(im);
    im.onerror = () => resolve(null);
    im.src = src;
  });
}

function knockOutWhiteBgToCanvas(img, removeWhite) {
  const off = document.createElement('canvas');
  off.width = img.width || 400;
  off.height = img.height || 600;
  const octx = off.getContext('2d');
  octx.drawImage(img, 0, 0);
  if (!removeWhite) return off;
  try {
    const idata = octx.getImageData(0, 0, off.width, off.height);
    const d = idata.data;
    for (let i = 0; i < d.length; i += 4) {
      const r = d[i], g = d[i + 1], b = d[i + 2];
      const maxC = Math.max(r, g, b), minC = Math.min(r, g, b);
      if (minC > 236 && (maxC - minC) < 16) {
        d[i + 3] = 0;
      } else if (minC > 220 && (maxC - minC) < 18) {
        d[i + 3] = Math.round(((236 - minC) / 16) * 255);
      }
    }
    octx.putImageData(idata, 0, 0);
  } catch (e) {}
  return off;
}

function _resolveTargetLatestPhotoWeek(wk, photos) {
  const { latestWk } = _getBestCompareWeeks(photos);
  const nWk = Number(wk);
  if (nWk >= 2) {
    const hasExactForSelected = (photos || []).some(p => Number(p.week_num) === nWk && p.photo_data_url);
    if (hasExactForSelected) return nWk;
  }
  return latestWk || Math.max(2, nWk || 2);
}

window.renderWeeklyCheckinCardCanvas = async function() {
  const canvas = document.getElementById('weekly-checkin-card-canvas');
  if (!canvas) return;
  if (canvas.width !== 1440) canvas.width = 1440;
  if (canvas.height !== 1400) canvas.height = 1400;
  const ctx = canvas.getContext('2d');
  const wk = getActiveSheetWeek();
  const prof = (STATE.overview && STATE.overview.profile) || (window.PROGRESS_SUMMARY && window.PROGRESS_SUMMARY.profile) || { client_name: 'Challenger', start_weight_kg: 88.6, target_weight_kg: 78.3, target_calories: 2173, target_protein_g: 150 };
  const photos = (STATE.overview && STATE.overview.progress_photos) || (window.PROGRESS_SUMMARY && window.PROGRESS_SUMMARY.photos) || [];
  const targetPhotoWk = _resolveTargetLatestPhotoWeek(wk, photos);
  const effectiveReportWk = (wk >= 2) ? wk : targetPhotoWk;
  const wkObj = ((window.PROGRESS_SUMMARY && window.PROGRESS_SUMMARY.weeks) || []).find(w => Number(w.week_num) === effectiveReportWk)
    || ((window.PROGRESS_SUMMARY && window.PROGRESS_SUMMARY.weeks) || []).find(w => Number(w.week_num) === wk)
    || {};
  const removeWhite = Boolean(document.getElementById('wk-card-cutout-toggle')?.checked);

  const pStartSide = _findPhotoForWeekAndPose(photos, 0, 'Side');
  const pLatestSide = _findPhotoForWeekAndPose(photos, targetPhotoWk, 'Side');
  const startWt = _getWeekWeightForCompare(0, pStartSide) || Number(prof.start_weight_kg || 88.6);
  const latestWt = _getWeekWeightForCompare(targetPhotoWk, pLatestSide) || Number(wkObj.avg_weight_kg || startWt);
  const wtDelta = +(latestWt - startWt).toFixed(2);
  const wtDeltaStr = `${wtDelta > 0 ? '+' : ''}${wtDelta} kg`;

  ctx.fillStyle = '#070A08';
  ctx.fillRect(0, 0, 1440, 1400);
  ctx.fillStyle = '#3DFF4F';
  ctx.fillRect(0, 0, 1440, 10);

  // Header
  ctx.fillStyle = '#3DFF4F';
  ctx.font = '800 22px Inter, -apple-system, sans-serif';
  ctx.fillText(`CS FITNESS · 8-WEEK CHALLENGE WEEKLY REPORT (WEEK 0 START VS WEEK ${targetPhotoWk})`, 48, 56);
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '900 42px Inter, -apple-system, sans-serif';
  const wkTitle = `WEEK ${effectiveReportWk} CHECK-IN · WEEK 0 (START) vs WEEK ${targetPhotoWk} PHOTOS`;
  ctx.fillText(wkTitle, 48, 106);
  ctx.fillStyle = '#94A3B8';
  ctx.font = '700 21px Inter, -apple-system, sans-serif';
  ctx.fillText(
    `Challenger: ${prof.client_name || 'Challenger'}   ·   Week 0 Start: ${startWt.toFixed(1)} kg → Week ${targetPhotoWk}: ${latestWt.toFixed(1)} kg (${wtDeltaStr})   ·   Goal: ${prof.target_weight_kg || 78.3} kg`,
    48,
    144
  );

  // 5-Stat Strip across 1440px
  const stats = [
    ['START → LATEST WT', `${startWt.toFixed(1)} → ${latestWt.toFixed(1)} kg`, `Change: ${wtDeltaStr} (Goal ${prof.target_weight_kg || 78.3} kg)`],
    ['AVG STEPS', wkObj.avg_steps ? wkObj.avg_steps.toLocaleString() : '—', `Min ${(wkObj.target_steps || 10000).toLocaleString()}`],
    ['AVG CALORIES', wkObj.avg_calories ? `${wkObj.avg_calories} kcal` : '—', `Target ${prof.target_calories || 2173}`],
    ['AVG PROTEIN', wkObj.avg_protein_g ? `${wkObj.avg_protein_g} g` : '—', `Target ${prof.target_protein_g || 150}g`],
    ['SESSIONS', `${wkObj.gym_sessions || 0} GYM / ${wkObj.cardio_sessions || 0} CARDIO`, `${wkObj.days_logged || 0}/7 days logged`],
  ];
  stats.forEach((st, idx) => {
    const sx = 48 + idx * 272;
    ctx.fillStyle = '#0F1712';
    ctx.strokeStyle = '#1E2E23';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.roundRect(sx, 166, 256, 88, 12); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#94A3B8'; ctx.font = '700 14px Inter, sans-serif'; ctx.fillText(st[0], sx + 16, 192);
    ctx.fillStyle = '#3DFF4F'; ctx.font = '800 23px Inter, sans-serif'; ctx.fillText(st[1], sx + 16, 222);
    ctx.fillStyle = '#64748B'; ctx.font = '600 13px Inter, sans-serif'; ctx.fillText(st[2], sx + 16, 242);
  });
  await _drawThreePosesAndWriteupOnCard(ctx, effectiveReportWk, targetPhotoWk, photos, removeWhite, wkObj, startWt, latestWt);
};

async function _drawThreePosesAndWriteupOnCard(ctx, wk, targetPhotoWk, photos, removeWhite, wkObj, startWt, latestWt) {
  const poses = ['Side', 'Front', 'Back'];
  for (let i = 0; i < poses.length; i++) {
    const pose = poses[i];
    const px = 48 + i * 456, py = 272, pw = 432, ph = 656;
    const grad = ctx.createRadialGradient(px + pw / 2, py + ph * 0.55, 20, px + pw / 2, py + ph * 0.55, 290);
    grad.addColorStop(0, 'rgba(61, 255, 79, 0.14)');
    grad.addColorStop(1, 'rgba(12, 18, 14, 0.96)');
    ctx.fillStyle = grad;
    ctx.strokeStyle = 'rgba(61, 255, 79, 0.5)';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.roundRect(px, py, pw, ph, 18); ctx.fill(); ctx.stroke();

    // Pose Header Bar
    ctx.fillStyle = 'rgba(7, 10, 8, 0.92)';
    ctx.beginPath(); ctx.roundRect(px + 12, py + 10, pw - 24, 36, 10); ctx.fill();
    ctx.fillStyle = '#3DFF4F';
    ctx.font = '900 16px Inter, sans-serif';
    ctx.fillText(`🧍 ${pose.toUpperCase()} POSE · WK 0 START vs WK ${targetPhotoWk}`, px + 22, py + 34);

    const recStart = _findPhotoForWeekAndPose(photos, 0, pose);
    const recLatest = _findPhotoForWeekAndPose(photos, targetPhotoWk, pose);

    const subPanels = [
      {
        label: 'WEEK 0 (START)',
        rec: recStart,
        wt: (recStart && recStart.weight_kg) ? Number(recStart.weight_kg) : startWt,
        sx: px + 10,
        sy: py + 54,
        sw: 201,
        sh: ph - 66,
        isLatest: false,
      },
      {
        label: `WEEK ${targetPhotoWk} (LATEST)`,
        rec: recLatest,
        wt: (recLatest && recLatest.weight_kg) ? Number(recLatest.weight_kg) : latestWt,
        sx: px + 221,
        sy: py + 54,
        sw: 201,
        sh: ph - 66,
        isLatest: true,
      },
    ];

    for (const sp of subPanels) {
      ctx.fillStyle = '#060A07';
      ctx.strokeStyle = sp.isLatest ? 'rgba(61, 255, 79, 0.65)' : 'rgba(148, 163, 184, 0.35)';
      ctx.lineWidth = sp.isLatest ? 2 : 1.5;
      ctx.beginPath(); ctx.roundRect(sp.sx, sp.sy, sp.sw, sp.sh, 12); ctx.fill(); ctx.stroke();

      // Sub-panel top badge (Week + Weight + Date)
      ctx.fillStyle = sp.isLatest ? 'rgba(61, 255, 79, 0.16)' : 'rgba(30, 41, 59, 0.75)';
      ctx.beginPath(); ctx.roundRect(sp.sx + 6, sp.sy + 6, sp.sw - 12, 44, 8); ctx.fill();

      ctx.fillStyle = sp.isLatest ? '#3DFF4F' : '#E2E8F0';
      ctx.font = '900 13px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(sp.label, sp.sx + sp.sw / 2, sp.sy + 24);

      const dateStr = sp.rec && sp.rec.taken_date ? String(sp.rec.taken_date).slice(5) : '';
      const wtStr = sp.wt ? `${Number(sp.wt).toFixed(1)} kg` : '';
      const metaLine = [wtStr, dateStr].filter(Boolean).join(' · ');
      ctx.fillStyle = '#94A3B8';
      ctx.font = '700 12px Inter, sans-serif';
      ctx.fillText(metaLine || pose, sp.sx + sp.sw / 2, sp.sy + 42);
      ctx.textAlign = 'left';

      const img = sp.rec && sp.rec.photo_data_url ? await loadImageAsync(sp.rec.photo_data_url) : null;
      const imgBoxY = sp.sy + 56;
      const imgBoxH = sp.sh - 64;
      const imgBoxW = sp.sw - 12;
      if (img) {
        const processed = knockOutWhiteBgToCanvas(img, removeWhite);
        const targetH = Math.min(imgBoxH - 8, Math.round(imgBoxW * 2.14));
        const scale = Math.min(imgBoxW / processed.width, targetH / processed.height);
        const dw = processed.width * scale, dh = processed.height * scale;
        ctx.drawImage(processed, sp.sx + 6 + (imgBoxW - dw) / 2, imgBoxY + (imgBoxH - dh) / 2, dw, dh);
      } else {
        ctx.fillStyle = '#475569';
        ctx.font = '700 14px Inter, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(`No ${sp.label}`, sp.sx + sp.sw / 2, imgBoxY + imgBoxH / 2 - 6);
        ctx.font = '500 12px Inter, sans-serif';
        ctx.fillText(`${pose} Photo`, sp.sx + sp.sw / 2, imgBoxY + imgBoxH / 2 + 14);
        ctx.textAlign = 'left';
      }
    }
  }
  _drawWriteupBoxOnCard(ctx, wk, wkObj);
}

function _drawWriteupBoxOnCard(ctx, wk, wkObj) {
  const bx = 48, by = 948, bw = 1344, bh = 412;
  ctx.fillStyle = '#0D1410';
  ctx.strokeStyle = '#3DFF4F';
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.roundRect(bx, by, bw, bh, 18); ctx.fill(); ctx.stroke();

  ctx.fillStyle = '#3DFF4F';
  ctx.font = '800 20px Inter, sans-serif';
  ctx.fillText(`📝 WEEKLY CHECK-IN WRITE-UP & DAILY NOTES (WEEK ${wk})`, bx + 28, by + 40);

  const rawText = (
    document.getElementById('wk-challenger-comments')?.value ||
    document.getElementById('op-wk-comments')?.value ||
    wkObj.challenger_comments ||
    'Consistent training & nutrition all week. Week 0 (Start) vs Latest Progress Photos shown side-by-side above!'
  ).trim();
  ctx.fillStyle = '#F8FAFC';
  ctx.font = '500 22px Inter, -apple-system, sans-serif';
  const lines = rawText.split(/\r?\n/);
  let y = by + 80;
  for (const paragraph of lines) {
    const words = paragraph.split(/\s+/).filter(Boolean);
    if (!words.length) {
      y += 18;
      continue;
    }
    let line = '';
    for (let i = 0; i < words.length; i++) {
      const test = line + words[i] + ' ';
      if (ctx.measureText(test).width > bw - 56 && i > 0) {
        ctx.fillText(line.trim(), bx + 28, y);
        line = words[i] + ' ';
        y += 32;
        if (y > by + bh - 68) break;
      } else {
        line = test;
      }
    }
    if (line.trim() && y <= by + bh - 60) {
      ctx.fillText(line.trim(), bx + 28, y);
      y += 34;
    }
    if (y > by + bh - 68) break;
  }

  ctx.fillStyle = '#94A3B8';
  ctx.font = '700 17px Inter, sans-serif';
  const fb = wkObj.coach_feedback ? `💬 Coach Chris: ${wkObj.coach_feedback}` : '📲 Shared via CS Fitness 8-Week Challenge App · Week 0 (Start) vs Latest Side-by-Side Report';
  ctx.fillText(fb.slice(0, 125), bx + 28, by + bh - 22);
}

window.downloadWeeklyCheckinPng = async function() {
  await window.renderWeeklyCheckinCardCanvas();
  const canvas = document.getElementById('weekly-checkin-card-canvas');
  if (!canvas) return;
  const wk = getActiveSheetWeek();
  const photos = (STATE.overview && STATE.overview.progress_photos) || (window.PROGRESS_SUMMARY && window.PROGRESS_SUMMARY.photos) || [];
  const targetPhotoWk = _resolveTargetLatestPhotoWeek(wk, photos);
  const a = document.createElement('a');
  a.download = `cs-fitness-wk0-vs-wk${targetPhotoWk}-weekly-report.png`;
  a.href = canvas.toDataURL('image/png');
  a.click();
  showToast(`🖼️ Downloaded Week 0 vs Week ${targetPhotoWk} Side-by-Side Weekly Report PNG!`);
};

window.downloadWeek0VsLatestPhotosPng = async function(poseOrAll, triggerBtn) {
  const btn = window.setButtonBusy(triggerBtn, '⏳ Rendering Side-by-Side PNG...');
  try {
    const photos = (STATE.overview && STATE.overview.progress_photos) || (window.PROGRESS_SUMMARY && window.PROGRESS_SUMMARY.photos) || [];
    const wk = getActiveSheetWeek();
    const targetPhotoWk = _resolveTargetLatestPhotoWeek(wk, photos);
    const prof = (STATE.overview && STATE.overview.profile) || (window.PROGRESS_SUMMARY && window.PROGRESS_SUMMARY.profile) || { client_name: 'Challenger', start_weight_kg: 88.6, target_weight_kg: 78.3 };

    const mode = (!poseOrAll || poseOrAll === 'ALL') ? 'ALL' : poseOrAll;
    const poses = mode === 'ALL' ? ['Side', 'Front', 'Back'] : [mode];

    const pStartRef = _findPhotoForWeekAndPose(photos, 0, poses[0]);
    const pLatestRef = _findPhotoForWeekAndPose(photos, targetPhotoWk, poses[0]);
    const startWt = _getWeekWeightForCompare(0, pStartRef) || Number(prof.start_weight_kg || 88.6);
    const latestWt = _getWeekWeightForCompare(targetPhotoWk, pLatestRef) || startWt;
    const wtDelta = +(latestWt - startWt).toFixed(2);
    const wtDeltaStr = `${wtDelta > 0 ? '+' : ''}${wtDelta} kg`;

    const off = document.createElement('canvas');
    off.width = mode === 'ALL' ? 1800 : 1100;
    off.height = 1160;
    const ctx = off.getContext('2d');

    ctx.fillStyle = '#070A08';
    ctx.fillRect(0, 0, off.width, off.height);
    ctx.fillStyle = '#3DFF4F';
    ctx.fillRect(0, 0, off.width, 10);

    ctx.fillStyle = '#3DFF4F';
    ctx.font = '800 22px Inter, -apple-system, sans-serif';
    ctx.fillText('CS FITNESS · 8-WEEK CHALLENGE PROGRESS PHOTOS FOR COACH CHRIS', 44, 54);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '900 40px Inter, -apple-system, sans-serif';
    ctx.fillText(`WEEK 0 (START) vs WEEK ${targetPhotoWk} (LATEST) · SIDE-BY-SIDE`, 44, 102);
    ctx.fillStyle = '#94A3B8';
    ctx.font = '700 22px Inter, -apple-system, sans-serif';
    ctx.fillText(
      `${prof.client_name || 'Challenger'}   ·   Week 0 Start: ${startWt.toFixed(1)} kg → Week ${targetPhotoWk}: ${latestWt.toFixed(1)} kg (${wtDeltaStr})   ·   Goal: ${prof.target_weight_kg || 78.3} kg`,
      44,
      140
    );

    const topY = 166;
    const boxH = 946;
    const gap = 24;
    const totalW = off.width - 88;
    const poseBoxW = mode === 'ALL' ? Math.floor((totalW - gap * 2) / 3) : totalW;

    for (let i = 0; i < poses.length; i++) {
      const pose = poses[i];
      const px = 44 + i * (poseBoxW + gap);
      ctx.fillStyle = '#0C130E';
      ctx.strokeStyle = 'rgba(61, 255, 79, 0.55)';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.roundRect(px, topY, poseBoxW, boxH, 18); ctx.fill(); ctx.stroke();

      ctx.fillStyle = '#060A07';
      ctx.beginPath(); ctx.roundRect(px + 14, topY + 12, poseBoxW - 28, 42, 10); ctx.fill();
      ctx.fillStyle = '#3DFF4F';
      ctx.font = '900 20px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`🧍 ${pose.toUpperCase()} POSE — WEEK 0 (START) vs WEEK ${targetPhotoWk}`, px + poseBoxW / 2, topY + 40);
      ctx.textAlign = 'left';

      const recStart = _findPhotoForWeekAndPose(photos, 0, pose);
      const recLatest = _findPhotoForWeekAndPose(photos, targetPhotoWk, pose);
      const subW = Math.floor((poseBoxW - 36) / 2);
      const subH = boxH - 78;
      const subY = topY + 64;

      const cols = [
        { label: 'WEEK 0 (START)', rec: recStart, wt: (recStart && recStart.weight_kg) ? Number(recStart.weight_kg) : startWt, sx: px + 12, isLatest: false },
        { label: `WEEK ${targetPhotoWk} (LATEST)`, rec: recLatest, wt: (recLatest && recLatest.weight_kg) ? Number(recLatest.weight_kg) : latestWt, sx: px + 24 + subW, isLatest: true },
      ];

      for (const col of cols) {
        ctx.fillStyle = '#050806';
        ctx.strokeStyle = col.isLatest ? '#3DFF4F' : 'rgba(148, 163, 184, 0.4)';
        ctx.lineWidth = col.isLatest ? 2.5 : 1.5;
        ctx.beginPath(); ctx.roundRect(col.sx, subY, subW, subH, 14); ctx.fill(); ctx.stroke();

        ctx.fillStyle = col.isLatest ? 'rgba(61, 255, 79, 0.16)' : 'rgba(30, 41, 59, 0.8)';
        ctx.beginPath(); ctx.roundRect(col.sx + 8, subY + 8, subW - 16, 52, 10); ctx.fill();

        ctx.fillStyle = col.isLatest ? '#3DFF4F' : '#F8FAFC';
        ctx.font = '900 16px Inter, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(col.label, col.sx + subW / 2, subY + 30);

        const dateStr = col.rec && col.rec.taken_date ? String(col.rec.taken_date) : '';
        const wtStr = col.wt ? `${Number(col.wt).toFixed(1)} kg` : '';
        ctx.fillStyle = '#94A3B8';
        ctx.font = '700 14px Inter, sans-serif';
        ctx.fillText([wtStr, dateStr].filter(Boolean).join(' · ') || pose, col.sx + subW / 2, subY + 50);
        ctx.textAlign = 'left';

        const img = col.rec && col.rec.photo_data_url ? await loadImageAsync(col.rec.photo_data_url) : null;
        const iy = subY + 68;
        const ih = subH - 78;
        const iw = subW - 16;
        if (img) {
          const targetH = Math.min(ih - 8, Math.round(iw * 2.14));
          const scale = Math.min(iw / img.width, targetH / img.height);
          const dw = img.width * scale, dh = img.height * scale;
          ctx.drawImage(img, col.sx + 8 + (iw - dw) / 2, iy + (ih - dh) / 2, dw, dh);
        } else {
          ctx.fillStyle = '#475569';
          ctx.font = '700 16px Inter, sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText(`No ${col.label} ${pose}`, col.sx + subW / 2, iy + ih / 2);
          ctx.textAlign = 'left';
        }
      }
    }

    const safeName = String(prof.client_name || 'Challenger').trim().replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'Challenger';
    const fileName = `${safeName}_Week0_vs_Week${targetPhotoWk}_${mode === 'ALL' ? 'All_3_Poses' : mode}_SideBySide.png`;
    const dataUrl = off.toDataURL('image/png');
    const a = document.createElement('a');
    a.download = fileName;
    a.href = dataUrl;
    document.body.appendChild(a);
    a.click();
    a.remove();

    window.clearButtonBusy(btn, '✅ Side-by-Side PNG Ready!');
    showToast(`📸 Downloaded ${fileName} (Week 0 Start vs Week ${targetPhotoWk} Side-by-Side) for Coach Chris!`);
  } catch (err) {
    window.clearButtonBusy(btn);
    showToast('⚠️ Could not generate Side-by-Side PNG');
  }
};

window.handleThreePoseCollageUpload = async function(event) {
  const file = event.target?.files?.[0];
  if (!file) return;
  const wk = getActiveSheetWeek();
  const labelBtn = event.target?.closest('label');
  window.setButtonBusy(labelBtn, '⏳ Splitting 3-Pose Collage...');
  try {
    showToast(`✂️ Splitting 3-pose collage (${file.name})...`);
    const baseDataUrl = await compressImageFileToDataUrl(file, 1600, 0.88);
    const img = await loadImageAsync(baseDataUrl);
    if (!img) throw new Error('Could not decode collage image');
    const poses = ['Side', 'Front', 'Back'];
    const hasBottomCaption = img.height > img.width * 0.72;
    const topSkip = hasBottomCaption ? Math.round(img.height * 0.08) : 0;
    const cropH = hasBottomCaption ? Math.round(img.height * 0.56) : img.height;
    const sliceW = Math.floor(img.width / 3);
    const c = (STATE.overview && STATE.overview.checkin) || {};
    for (let i = 0; i < 3; i++) {
      const sc = document.createElement('canvas');
      sc.width = 420;
      sc.height = Math.round(420 * (cropH / sliceW));
      sc.getContext('2d').drawImage(img, i * sliceW, topSkip, sliceW, cropH, 0, 0, sc.width, sc.height);
      const res = await fetch('/api/challenge/photos/upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ week_num: wk, pose: poses[i], taken_date: STATE.date, weight_kg: c.weight_kg || null, photo_data_url: sc.toDataURL('image/jpeg', 0.84) })
      });
      const data = await res.json();
      if (data.ok && STATE.overview) STATE.overview.progress_photos = data.photos;
    }
    await refreshProgressSummary();
    renderThreePhotoSlots();
    renderOnePagerWeekly();
    if (window.pullServerBackupIntoBrowserVault) await window.pullServerBackupIntoBrowserVault();
    window.clearButtonBusy(labelBtn, '✅ Collage Split!');
    showToast(`✂️ Auto-split 3-pose collage into Side, Front & Back for Week ${wk}!`);
  } catch (err) {
    window.clearButtonBusy(labelBtn);
    showToast('⚠️ Could not split collage image — please try uploading photos individually.');
  } finally {
    if (event.target) event.target.value = '';
  }
};

window.promptQuickCoachNote = async function() {
  const wk = getActiveSheetWeek();
  const wkObj = ((window.PROGRESS_SUMMARY && window.PROGRESS_SUMMARY.weeks) || []).find(w => Number(w.week_num) === wk) || {};
  const fb = window.prompt(`Paste or log Coach Chris's feedback (from Telegram / voice note) for Week ${wk}:`, wkObj.coach_feedback || '');
  if (fb === null) return;
  await fetch('/api/challenge/weekly-checkin/review', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ week_num: wk, coach_feedback: fb })
  });
  await refreshProgressSummary();
  showToast(`💬 Saved Coach Chris's feedback for Week ${wk}!`);
};

window.sendWeeklyTelegram = async function() {
  const week_num = getActiveSheetWeek();
  await window.renderWeeklyCheckinCardCanvas();
  const canvas = document.getElementById('weekly-checkin-card-canvas');
  const photo_data_url = canvas ? canvas.toDataURL('image/png') : '';
  const writeup = document.getElementById('wk-challenger-comments')?.value || '';
  const baseSummary = document.getElementById('tg-summary-box')?.value || '';
  const custom_message = writeup ? `${baseSummary}\n\n📝 Weekly Write-Up:\n${writeup}` : baseSummary;

  await window.submitWeeklyCheckinInApp();
  const res = await fetch('/api/challenge/telegram/send', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ week_num, custom_message, photo_data_url }),
  });
  const data = await res.json();
  if (data.sent_via_api) {
    showToast(`✈️ Sent Week ${week_num} PNG Card & Summary directly to Telegram!`);
  } else {
    await window.downloadWeeklyCheckinPng();
    try { await navigator.clipboard.writeText(custom_message); } catch (e) {}
    if (data.deep_link_url) {
      const linkBtn = document.getElementById('tg-direct-link');
      if (linkBtn) { linkBtn.href = data.deep_link_url; linkBtn.style.display = 'inline-flex'; }
    }
    showToast(`🖼️ Downloaded Week ${week_num} PNG & copied Telegram summary — ready to drop into Telegram!`);
  }
};

function renderCoachWowSideBySide() {
  const panel = document.getElementById('coach-wow-side-by-side-panel');
  if (!panel || !window.PROGRESS_SUMMARY) return;
  const weeks = window.PROGRESS_SUMMARY.weeks || [];
  const photos = (STATE.overview && STATE.overview.progress_photos) || window.PROGRESS_SUMMARY.photos || [];
  const { baselineWk, latestWk } = _getBestCompareWeeks(photos);
  const wkA = Number(document.getElementById('photo-cmp-wk-a')?.value ?? baselineWk);
  const wkB = Number(document.getElementById('photo-cmp-wk-b')?.value ?? latestWk);
  const wA = weeks.find(w => Number(w.week_num) === wkA) || { week_num: wkA };
  const wB = weeks.find(w => Number(w.week_num) === wkB) || { week_num: wkB };
  const poses = ['Side', 'Front', 'Back'];

  const poseRows = poses.map(pose => {
    const pA = _findPhotoForWeekAndPose(photos, wkA, pose);
    const pB = _findPhotoForWeekAndPose(photos, wkB, pose);
    const cell = (p, w) => p && p.photo_data_url
      ? `<img src="${p.photo_data_url}" onclick="openPhotoCompareModal('${pose}')" title="Click for Full-Screen Comparison" style="width:100%;height:140px;object-fit:contain;background:#070a08;border-radius:6px;border:1px solid rgba(61,255,79,0.4);cursor:zoom-in"/>`
      : `<div style="height:140px;border-radius:6px;background:#070a08;border:1px dashed var(--border);display:flex;align-items:center;justify-content:center;font-size:0.68rem;color:var(--muted)">${w === 0 ? 'Start Mon' : 'Wk ' + w}: No ${pose}</div>`;
    return `<div onclick="openPhotoCompareModal('${pose}')" style="padding:6px;border-radius:8px;background:#0b110d;border:1px solid var(--border);cursor:pointer">
      <div style="font-size:0.7rem;font-weight:800;color:var(--green);text-align:center;margin-bottom:4px">${pose.toUpperCase()} POSE · ⛶ EXPAND</div>
      <div class="grid-2" style="gap:6px">${cell(pA, wkA)}${cell(pB, wkB)}</div>
    </div>`;
  }).join('');

  panel.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;flex-wrap:wrap;gap:6px">
      <div style="font-size:0.78rem;font-weight:800;color:#fff">👁️ COACH VIEW: WEEK-OVER-WEEK SIDE-BY-SIDE (${_getWeekLabelShort(wkA)} vs ${_getWeekLabelShort(wkB)})</div>
      <div style="display:flex;gap:6px;align-items:center">
        <button type="button" class="btn btn-green btn-sm" style="padding:2px 9px;font-size:0.68rem" onclick="openPhotoCompareModal('Side')">⛶ Full-Screen Compare</button>
        <span class="badge badge-green">Coach &amp; Challenger View</span>
      </div>
    </div>
    <div class="grid-2" style="gap:8px;margin-bottom:8px;font-size:0.72rem">
      <div style="padding:8px;border-radius:8px;background:#0b110d;border:1px solid var(--border)">
        <strong style="color:var(--green)">Week ${wkA} Summary</strong>
        <div>Wt: <strong>${wA.avg_weight_kg ?? '—'} kg</strong> · Steps: <strong>${(wA.avg_steps || 0).toLocaleString()}</strong> · Cal: <strong>${wA.avg_calories || 0}</strong></div>
        <div style="color:#cbd5e1;margin-top:4px;font-size:0.69rem">${wA.challenger_comments || '<em>No write-up saved yet</em>'}</div>
      </div>
      <div style="padding:8px;border-radius:8px;background:#0b110d;border:1px solid var(--border)">
        <strong style="color:var(--green)">Week ${wkB} Summary</strong>
        <div>Wt: <strong>${wB.avg_weight_kg ?? '—'} kg</strong> · Steps: <strong>${(wB.avg_steps || 0).toLocaleString()}</strong> · Cal: <strong>${wB.avg_calories || 0}</strong></div>
        <div style="color:#cbd5e1;margin-top:4px;font-size:0.69rem">${wB.challenger_comments || '<em>No write-up saved yet</em>'}</div>
      </div>
    </div>
    <div class="grid-3" style="gap:8px">${poseRows}</div>
  `;
}

const _origLoadWeekSheet = window.loadWeekSheet;
if (typeof _origLoadWeekSheet === 'function') {
  window.loadWeekSheet = async function(weekNum, isUserSelect = true) {
    await _origLoadWeekSheet(weekNum, isUserSelect);
    renderThreePhotoSlots();
    renderWeeklySubmissionState();
    renderOnePagerWeekly();
    renderWeekOverWeekTable();
    await renderWeeklyCheckinCardCanvas();
    renderCoachWowSideBySide();
  };
}

window.autoDetectTelegramChatId = async function() {
  const bot_token = document.getElementById('cfg-tg-token')?.value || '';
  const box = document.getElementById('sync-connection-report');
  if (box) box.innerHTML = '🔍 Checking your Telegram Bot for your personal Chat ID...';
  const res = await fetch('/api/challenge/telegram/detect-chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ bot_token }),
  });
  const data = await res.json();
  if (data.ok) {
    const chatInput = document.getElementById('cfg-tg-chat');
    if (chatInput) chatInput.value = data.chat_id;
    if (box) box.innerHTML = `✅ Found your Telegram Chat ID: <strong>${data.chat_id}</strong> (${data.chat_name}). Click <strong>🧪 Test Send Weekly PNG to Me</strong>!`;
    showToast(`✅ Detected Telegram Chat ID: ${data.chat_id}`);
  } else {
    if (box) box.innerHTML = `<span style="color:#f87171">⚠️ ${data.error}</span>`;
    showToast(`⚠️ ${data.error}`);
  }
};

window.testTelegramToSelf = async function() {
  const bot_token = document.getElementById('cfg-tg-token')?.value || '';
  const chat_id = document.getElementById('cfg-tg-chat')?.value || '';
  if (window.renderWeeklyCheckinCardCanvas) await window.renderWeeklyCheckinCardCanvas();
  const canvas = document.getElementById('weekly-checkin-card-canvas');
  const photo_data_url = canvas ? canvas.toDataURL('image/png') : '';
  const res = await fetch('/api/challenge/telegram/send', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ week_num: getActiveSheetWeek(), bot_token, chat_id, photo_data_url }),
  });
  const data = await res.json();
  const box = document.getElementById('sync-connection-report');
  if (data.sent_via_api) {
    if (box) box.innerHTML = `<span style="color:#3DFF4F">✅ Sent Stylised Weekly PNG (${data.photo_sent ? 'Image + Text' : 'Text'}) to your Telegram (Chat ID: ${chat_id})!</span>`;
    showToast('✈️ Sent Weekly PNG + Summary to your Telegram!');
  } else {
    await window.downloadWeeklyCheckinPng();
    if (box) box.innerHTML = `🖼️ Downloaded Weekly PNG & copied caption! (To send automatically via Bot API, add a @BotFather token & Chat ID above.)`;
  }
};

window.triggerAppleHealthSyncModal = function() {
  if (typeof switchTab === 'function') switchTab('integrations');
  const el = document.getElementById('apple-health-bridge-panel');
  if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  showToast('🍎 Opened Apple Health + MyFitnessPal HealthKit setup');
};

window.copyAppleHealthShortcutConfig = async function() {
  const urlInput = document.getElementById('cfg-apple-health-url');
  const endpointUrl = (urlInput && urlInput.value) || `${window.location.origin}/api/challenge/sync/apple-health`;
  const samplePayload = JSON.stringify({
    date: STATE.date,
    steps: 11500,
    sleep_hours: 7.8,
    weight_kg: 83.2,
    calories: 2150,
    protein_g: 152,
    water_l: 3.7,
    workouts: [{ type: 'TraditionalStrengthTraining', name: 'Gym Session', duration_mins: 45 }]
  }, null, 2);
  const info = `POST ${endpointUrl}\nContent-Type: application/json\n\n${samplePayload}`;
  try { await navigator.clipboard.writeText(info); } catch (e) {}
  const box = document.getElementById('sync-connection-report');
  if (box) {
    box.style.display = 'block';
    box.innerHTML = `<span style="color:#3DFF4F">📋 Copied your personal iOS Shortcut URL (<code>${endpointUrl}</code>) &amp; JSON template to clipboard!</span>`;
  }
  showToast('📋 Copied personal Apple Health iOS Shortcut URL & JSON!');
};

window.testAppleHealthSync = async function() {
  const box = document.getElementById('sync-connection-report');
  if (box) {
    box.style.display = 'block';
    box.innerHTML = '🍎 Testing Apple Health + MyFitnessPal HealthKit sync workflow...';
  }
  const res = await fetch('/api/challenge/sync/apple-health', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ simulate: true, date: STATE.date }),
  });
  const data = await res.json();
  if (data.ok) {
    await loadOverview(STATE.date);
    await refreshProgressSummary();
    const c = data.checkin || {};
    if (box) {
      box.style.display = 'block';
      box.innerHTML = `
        <div style="color:var(--green);font-weight:800;margin-bottom:4px">🍎 Apple Health + MFP Workflow Verified (${data.date})!</div>
        <div>• <strong>Steps:</strong> ${(c.steps || 0).toLocaleString()} · <strong>Sleep:</strong> ${c.sleep_str || '7h 48m'} · <strong>Weight:</strong> ${c.weight_kg || '—'} kg</div>
        <div>• <strong>Nutrition (MFP HealthKit):</strong> ${c.calories || 0} kcal · ${c.protein_g || 0}g Protein · ${c.water_l || 0}L Water · <strong>Training:</strong> ${c.training_type || 'GYM'}</div>
      `;
    }
    showToast(`🍎 Apple Health + MFP test synced for ${data.date}!`);
  }
};

// ── SHAREABLE WEB PAGE REPORT FOR COACH CHRIS (/challenge/share/<pid>/<week>) ─
window.openCoachChrisWebReport = async function(copyToClipboard) {
  const prof = (STATE.overview && STATE.overview.profile) || (window.PROGRESS_SUMMARY && window.PROGRESS_SUMMARY.profile) || {};
  const pid = Number(prof.id || 1);
  const wk = Math.max(0, Number(getActiveSheetWeek() ?? 3));
  // Auto-save any typed write-up in #op-wk-comments or #wk-challenger-comments before opening/copying share link
  try {
    const opEl = document.getElementById('op-wk-comments');
    const deskEl = document.getElementById('wk-challenger-comments');
    const typedText = (
      (document.activeElement === opEl && opEl?.value) ||
      (document.activeElement === deskEl && deskEl?.value) ||
      opEl?.value ||
      deskEl?.value ||
      ''
    ).trim();
    const subRow = ((window.PROGRESS_SUMMARY && window.PROGRESS_SUMMARY.weekly_submissions) || []).find(s => Number(s.week_num) === wk) || {};
    const savedText = String(subRow.challenger_comments || '').trim();
    if (typedText && typedText !== savedText) {
      await fetch('/api/challenge/weekly-checkin/submit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ week_num: wk, challenger_comments: typedText }),
      });
      await refreshProgressSummary();
      if (window.pullServerBackupIntoBrowserVault) await window.pullServerBackupIntoBrowserVault();
    }
  } catch (e) {}
  const sharePath = `/challenge/share/${pid}/${wk}`;
  const fullUrl = `${window.location.origin}${sharePath}`;
  if (copyToClipboard) {
    try {
      await navigator.clipboard.writeText(fullUrl);
      showToast(`🔗 Saved & Copied Coach Chris Web Report Link: ${fullUrl}`);
    } catch (e) {
      window.prompt('Copy this Web Report URL for Coach Chris:', fullUrl);
    }
    return;
  }
  try {
    await navigator.clipboard.writeText(fullUrl);
  } catch (e) {}
  window.open(sharePath, '_blank');
  showToast(`🌐 Opened Week ${wk} Web Report for Coach Chris (& copied link to clipboard)!`);
};

// ── 1ST-LOGIN BLOCK SETUP WIZARD (START PHOTOS + PROFILE + INITIAL NOTES) ────
window.checkFirstLoginOnboardingPrompt = function() {
  const params = new URLSearchParams(window.location.search || '');
  const forceSetup = params.get('setup') === '1';
  const prof = (STATE.overview && STATE.overview.profile) || {};
  if (!prof || !prof.id) return;
  if (forceSetup) {
    window.openFirstLoginOnboardingModal();
  }
};

window.openFirstLoginOnboardingModal = function() {
  const modal = document.getElementById('first-login-onboarding-modal');
  if (!modal) return;
  const prof = (STATE.overview && STATE.overview.profile) || {};
  const parts = String(prof.client_name || '').trim().split(/\s+/);
  const fName = prof.first_name || parts[0] || '';
  const lName = prof.last_name || parts.slice(1).join(' ') || '';

  const setVal = (id, val) => {
    const el = document.getElementById(id);
    if (el && val !== undefined && val !== null) el.value = val;
  };
  setVal('ob-first-name', fName);
  setVal('ob-last-name', lName);
  setVal('ob-age', prof.age || '');
  setVal('ob-start-weight', prof.start_weight_kg || 88.6);
  setVal('ob-target-weight', prof.target_weight_kg || 78.3);
  setVal('ob-start-bf', prof.start_body_fat_pct || 16);
  setVal('ob-initial-notes', prof.initial_checkin_notes || '');

  window.renderOnboardingStartingPhotos();
  modal.style.display = 'block';
};

window.closeFirstLoginOnboardingModal = function() {
  const modal = document.getElementById('first-login-onboarding-modal');
  if (modal) modal.style.display = 'none';
};

window.renderOnboardingStartingPhotos = function() {
  const grid = document.getElementById('ob-starting-photos-grid');
  if (!grid) return;
  const photos = (STATE.overview && STATE.overview.progress_photos) || (window.PROGRESS_SUMMARY && window.PROGRESS_SUMMARY.photos) || [];
  const poses = ['Side', 'Front', 'Back'];
  grid.innerHTML = poses.map(pose => {
    const rec = _findPhotoForWeekAndPose(photos, 0, pose);
    return `<div style="padding:0.55rem;border-radius:10px;background:#070b08;border:1px solid ${rec ? 'var(--green)' : 'var(--border)'};text-align:center">
      <div style="font-size:0.74rem;font-weight:800;color:${rec ? 'var(--green)' : '#cbd5e1'};margin-bottom:4px">${rec ? '✅' : '📷'} ${pose} Pose (Start)</div>
      ${rec && rec.photo_data_url
        ? `<img src="${rec.photo_data_url}" style="width:100%;aspect-ratio:1/2;max-height:220px;object-fit:cover;object-position:center top;border-radius:7px;margin-bottom:6px;display:block"/>`
        : `<div style="width:100%;aspect-ratio:1/2;max-height:220px;border-radius:7px;border:1px dashed var(--border);display:flex;align-items:center;justify-content:center;color:var(--muted);font-size:0.68rem;margin-bottom:6px">No Start ${pose}</div>`}
      <label class="btn btn-green btn-sm" style="cursor:pointer;font-size:0.68rem;padding:3px 9px">
        📤 ${rec ? 'Replace' : 'Upload'} ${pose}
        <input type="file" accept="image/*,.heic,.heif,.HEIC,.HEIF" style="display:none" onchange="handleOnboardingPoseUpload(event, '${pose}')"/>
      </label>
    </div>`;
  }).join('');
};

window.handleOnboardingPoseUpload = async function(event, pose) {
  await window.handlePoseFileSelect(event, 0, pose);
  window.renderOnboardingStartingPhotos();
};

window.handleOnboardingMultiPhotoUpload = async function(event) {
  const files = Array.from((event.target && event.target.files) || []).slice(0, 3);
  if (!files.length) return;
  const poses = ['Side', 'Front', 'Back'];
  const sw = Number(document.getElementById('ob-start-weight')?.value || (STATE.overview?.profile?.start_weight_kg) || 88.6);
  showToast(`📸 Uploading & auto-cropping ${files.length} Starting Photo(s)...`);
  for (let i = 0; i < files.length; i++) {
    const dataUrl = await compressImageFileToDataUrl(files[i], 960, 0.86);
    const res = await fetch('/api/challenge/photos/upload', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        week_num: 0,
        pose: poses[i],
        taken_date: STATE.date,
        weight_kg: sw,
        photo_data_url: dataUrl,
      }),
    });
    const data = await res.json();
    if (data.ok && STATE.overview) STATE.overview.progress_photos = data.photos;
  }
  await refreshProgressSummary();
  renderThreePhotoSlots();
  window.renderOnboardingStartingPhotos();
  showToast('✅ Starting Photos uploaded, cropped & fitted to frame!');
};

window.saveFirstLoginOnboarding = async function() {
  const statusEl = document.getElementById('ob-save-status');
  if (statusEl) {
    statusEl.style.color = '#38bdf8';
    statusEl.textContent = '⏳ Saving Block Setup...';
  }
  const payload = {
    first_name: (document.getElementById('ob-first-name')?.value || '').trim(),
    last_name: (document.getElementById('ob-last-name')?.value || '').trim(),
    age: document.getElementById('ob-age')?.value || null,
    start_weight_kg: Number(document.getElementById('ob-start-weight')?.value || 88.6),
    target_weight_kg: Number(document.getElementById('ob-target-weight')?.value || 78.3),
    start_body_fat_pct: Number(document.getElementById('ob-start-bf')?.value || 16),
    initial_checkin_notes: (document.getElementById('ob-initial-notes')?.value || '').trim(),
  };
  const res = await fetch('/api/challenge/onboarding', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (data.ok) {
    await loadOverview(STATE.date);
    await refreshProgressSummary();
    const curWk = document.getElementById('ci-week-select')?.value || 3;
    if (typeof loadWeekSheet === 'function') await loadWeekSheet(curWk);
    window.closeFirstLoginOnboardingModal();
    showToast('✅ Day 1 Block Setup saved (Start Weight, Starting Photos & Initial Notes)!');
  } else if (statusEl) {
    statusEl.style.color = '#f87171';
    statusEl.textContent = data.error || 'Could not save setup';
  }
};


const DAILY_MOMENT_SLOTS = [
  { key: 'Breakfast', label: 'Photo 1 · Breakfast / Meal 1', icon: '🍳', tag: '#breakfast' },
  { key: 'Lunch', label: 'Photo 2 · Lunch / Meal 2', icon: '🥗', tag: '#lunch' },
  { key: 'Dinner', label: 'Photo 3 · Dinner / Snack', icon: '🍽️', tag: '#dinner' },
  { key: 'Snack', label: 'Snack', icon: '🍎', tag: '#snack' },
  { key: 'Workout / Event', label: 'Photo 4 · Workout / Steps', icon: '🏋️', tag: '#workout' },
];

const DAILY_4_PHOTO_SLOTS = [
  { key: 'Breakfast', label: 'Photo 1 · Breakfast', icon: '🍳', tag: '#breakfast' },
  { key: 'Lunch', label: 'Photo 2 · Lunch', icon: '🥗', tag: '#lunch' },
  { key: 'Dinner', label: 'Photo 3 · Dinner', icon: '🍽️', tag: '#dinner' },
  { key: 'Workout / Event', label: 'Photo 4 · Workout / Steps', icon: '🏋️', tag: '#workout' },
];

async function _convertFileViaServer(file, maxDim = 760) {
  const fd = new FormData();
  fd.append('file', file, file.name || 'photo.heic');
  fd.append('max_dim', String(maxDim));
  const res = await fetch('/api/challenge/photos/convert', {
    method: 'POST',
    body: fd,
  });
  const data = await res.json();
  if (data && data.ok && data.photo_data_url) {
    return data.photo_data_url;
  }
  throw new Error((data && data.error) || 'Server photo conversion failed');
}

async function compressImageFileToDataUrl(file, maxDim = 760, quality = 0.82) {
  const name = (file && file.name) || '';
  const type = (file && file.type) || '';
  const isHeic = /\.(heic|heif)$/i.test(name) || /heic|heif/i.test(type);

  // For iPhone .HEIC / .HEIF files, convert on the server first (pillow-heif on Render / sips on macOS)
  // because Chrome and Firefox do not decode HEIC in new Image().
  if (isHeic) {
    try {
      return await _convertFileViaServer(file, maxDim);
    } catch (serverErr) {
      // Fall through and try native browser decode (e.g. Safari)
    }
  }

  try {
    return await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = reject;
      reader.onload = function(ev) {
        const img = new Image();
        img.onerror = reject;
        img.onload = function() {
          const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(img.width * scale));
          canvas.height = Math.max(1, Math.round(img.height * scale));
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          resolve(canvas.toDataURL('image/jpeg', quality));
        };
        img.src = ev.target.result;
      };
      reader.readAsDataURL(file);
    });
  } catch (clientDecodeErr) {
    // Fallback to server conversion if browser failed to decode the image
    return await _convertFileViaServer(file, maxDim);
  }
}
window.compressImageFileToDataUrl = compressImageFileToDataUrl;

window.uploadDailyMomentPhoto = async function(slotKey, event) {
  const file = event && event.target && event.target.files ? event.target.files[0] : null;
  if (!file) return;
  const curDate = (typeof STATE !== 'undefined' && STATE.date) || new Date().toISOString().slice(0, 10);
  try {
    showToast(`📸 Uploading ${slotKey} photo...`);
    const dataUrl = await compressImageFileToDataUrl(file);
    const res = await fetch('/api/challenge/daily-moments', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        date: curDate,
        slot: slotKey,
        photo_data_url: dataUrl,
      }),
    });
    const data = await res.json();
    if (data.ok) {
      if (!window.PROGRESS_SUMMARY) window.PROGRESS_SUMMARY = {};
      const others = (window.PROGRESS_SUMMARY.daily_moments || []).filter(m => m.date !== curDate);
      window.PROGRESS_SUMMARY.daily_moments = [...(data.moments || []), ...others];
      renderDailyJourneyMoments();
      await window.renderDailyCollageCanvas(true);
      showToast(`✅ Added ${slotKey} photo to today's 4-photo collage!`);
    }
  } catch (err) {
    showToast('⚠️ Could not upload photo — please try again.');
  }
};

window.uploadMultipleDailyPhotos = async function(event) {
  const files = event && event.target && event.target.files ? Array.from(event.target.files).slice(0, 4) : [];
  if (!files.length) return;
  const curDate = (typeof STATE !== 'undefined' && STATE.date) || new Date().toISOString().slice(0, 10);
  const allMoments = (window.PROGRESS_SUMMARY && window.PROGRESS_SUMMARY.daily_moments) || [];
  const dayMoments = allMoments.filter(m => m.date === curDate && m.photo_data_url);
  const usedSlots = new Set(dayMoments.map(m => m.slot));
  // Fill empty slots first, then overwrite in order 1..4
  const orderedSlots = [
    ...DAILY_4_PHOTO_SLOTS.map(s => s.key).filter(k => !usedSlots.has(k)),
    ...DAILY_4_PHOTO_SLOTS.map(s => s.key),
  ];

  showToast(`📸 Adding ${files.length} photo(s) to today's 4-photo collage...`);
  let latestMoments = null;
  for (let i = 0; i < files.length; i++) {
    const slotKey = orderedSlots[i] || DAILY_4_PHOTO_SLOTS[i % 4].key;
    try {
      const dataUrl = await compressImageFileToDataUrl(files[i]);
      const res = await fetch('/api/challenge/daily-moments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          date: curDate,
          slot: slotKey,
          photo_data_url: dataUrl,
        }),
      });
      const data = await res.json();
      if (data.ok) {
        latestMoments = data.moments || [];
      }
    } catch (e) {}
  }
  if (latestMoments) {
    if (!window.PROGRESS_SUMMARY) window.PROGRESS_SUMMARY = {};
    const others = (window.PROGRESS_SUMMARY.daily_moments || []).filter(m => m.date !== curDate);
    window.PROGRESS_SUMMARY.daily_moments = [...latestMoments, ...others];
  }
  if (event && event.target) event.target.value = '';
  renderDailyJourneyMoments();
  await window.renderDailyCollageCanvas(true);
  showToast(`✅ Loaded ${files.length} photo(s) into your 4-photo collage!`);
};

window.deleteDailyMomentPhoto = async function(slotKey) {
  const curDate = (typeof STATE !== 'undefined' && STATE.date) || new Date().toISOString().slice(0, 10);
  try {
    const res = await fetch('/api/challenge/daily-moments', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ date: curDate, slot: slotKey }),
    });
    const data = await res.json();
    if (data.ok) {
      if (window.PROGRESS_SUMMARY && window.PROGRESS_SUMMARY.daily_moments) {
        window.PROGRESS_SUMMARY.daily_moments = window.PROGRESS_SUMMARY.daily_moments.filter(
          m => !(m.date === curDate && m.slot === slotKey)
        );
      }
      renderDailyJourneyMoments();
      await window.renderDailyCollageCanvas(false);
      showToast(`🗑️ Removed ${slotKey} photo`);
    }
  } catch (e) {}
};

window.saveDailyMomentCaption = async function(slotKey, caption) {
  const curDate = (typeof STATE !== 'undefined' && STATE.date) || new Date().toISOString().slice(0, 10);
  const allMoments = (window.PROGRESS_SUMMARY && window.PROGRESS_SUMMARY.daily_moments) || [];
  const existing = allMoments.find(m => m.date === curDate && m.slot === slotKey) || {};
  try {
    const res = await fetch('/api/challenge/daily-moments', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        date: curDate,
        slot: slotKey,
        caption: caption || '',
        photo_data_url: existing.photo_data_url || '',
      }),
    });
    const data = await res.json();
    if (data.ok) {
      if (!window.PROGRESS_SUMMARY) window.PROGRESS_SUMMARY = {};
      const others = (window.PROGRESS_SUMMARY.daily_moments || []).filter(m => m.date !== curDate);
      window.PROGRESS_SUMMARY.daily_moments = [...(data.moments || []), ...others];
      renderOnePagerDailyPhotosAndWhatsApp();
    }
  } catch (e) {}
};

function renderDailyJourneyMoments() {
  const grid = document.getElementById('daily-journey-moments-grid');
  const curDate = (typeof STATE !== 'undefined' && STATE.date) || new Date().toISOString().slice(0, 10);
  const allMoments = (window.PROGRESS_SUMMARY && window.PROGRESS_SUMMARY.daily_moments) || [];
  const dayMoments = allMoments.filter(m => m.date === curDate);

  if (grid) {
    grid.innerHTML = DAILY_MOMENT_SLOTS.map(s => {
      const m = dayMoments.find(x => x.slot === s.key) || {};
      const hasPhoto = Boolean(m.photo_data_url);
      return `<div style="background:var(--surface-2);border:1px ${hasPhoto ? 'solid var(--green)' : 'dashed var(--border)'};border-radius:10px;padding:0.5rem;text-align:center">
        <div style="font-size:0.72rem;font-weight:800;color:#fff;margin-bottom:4px">${s.icon} ${s.key}</div>
        <label style="cursor:pointer;display:block">
          ${hasPhoto
            ? `<img src="${m.photo_data_url}" style="width:100%;height:96px;object-fit:cover;border-radius:7px;border:1px solid rgba(61,255,79,0.35)"/>`
            : `<div style="height:96px;border-radius:7px;background:#070a08;display:flex;align-items:center;justify-content:center;font-size:0.7rem;color:var(--muted)">+ Tap to Add Pic</div>`}
          <input type="file" accept="image/*,.heic,.heif,.HEIC,.HEIF" style="display:none" onchange="uploadDailyMomentPhoto('${s.key}', event)"/>
        </label>
        <input type="text" value="${(m.caption || '').replace(/"/g, '&quot;')}" placeholder="Note (${s.tag})" style="margin-top:5px;font-size:0.68rem;padding:0.3rem 0.45rem" onchange="saveDailyMomentCaption('${s.key}', this.value)"/>
      </div>`;
    }).join('');
  }

  const strip = document.getElementById('sc-moments-strip');
  if (strip) {
    const withPics = dayMoments.filter(m => m.photo_data_url);
    strip.style.display = withPics.length ? 'grid' : 'none';
    strip.style.gridTemplateColumns = `repeat(${Math.min(5, Math.max(1, withPics.length))}, 1fr)`;
    strip.innerHTML = withPics.map(m => `<div style="text-align:center">
      <img src="${m.photo_data_url}" style="width:100%;height:68px;object-fit:cover;border-radius:6px;border:1px solid rgba(61,255,79,0.4)"/>
      <div style="font-size:0.6rem;color:var(--green);font-weight:700;margin-top:2px">${m.slot}</div>
    </div>`).join('');
  }
  renderOnePagerViews();
}

function getCurrentDailyValuesForSummary() {
  const ov = (typeof STATE !== 'undefined' && STATE.overview) || {};
  const c = ov.checkin || {};
  const prof = ov.profile || {};
  const wkInfo = ov.week_info || {};
  const curDate = (typeof STATE !== 'undefined' && STATE.date) || new Date().toISOString().slice(0, 10);
  const dayName = getWeekdayNameForDate(curDate);
  const shortDate = getFormattedShortDate(curDate);

  const getFieldOrCheckin = (id, fallbackVal) => {
    const el = document.getElementById(id);
    if (el && el.value !== undefined && String(el.value).trim() !== '') {
      return String(el.value).trim();
    }
    return fallbackVal != null && fallbackVal !== '' && fallbackVal !== 0 ? String(fallbackVal) : '';
  };

  const stepsRaw = getFieldOrCheckin('op-steps', c.steps);
  const stepsNum = parseInt(stepsRaw || '0', 10) || 0;
  const stepTarget = Number(wkInfo.step_target || prof.step_target_wk1 || 10000);
  const calsRaw = getFieldOrCheckin('op-cals', c.calories);
  const protRaw = getFieldOrCheckin('op-prot', c.protein_g);
  const waterRaw = getFieldOrCheckin('op-water', c.water_l);
  const sleepRaw = getFieldOrCheckin(
    'op-sleep',
    c.sleep_mins && Number(c.sleep_mins) > 0
      ? (c.sleep_str || `${Math.floor(c.sleep_mins / 60)}h ${c.sleep_mins % 60}m`)
      : (c.sleep_str || '')
  );
  const trainingVal = (document.getElementById('op-training')?.value || c.training_type || 'REST').toUpperCase();
  const notesVal = (document.getElementById('op-notes')?.value ?? c.notes ?? c.class_attended ?? '').trim();
  const dailyNoteVal = (document.getElementById('op-daily-note')?.value ?? c.mindset_win ?? '').trim();
  const firstName = ((prof.client_name || 'Challenger').split(' ')[0] || 'Challenger').replace(/[^A-Za-z0-9]/g, '');

  return {
    curDate,
    dayName,
    shortDate,
    firstName,
    clientName: prof.client_name || 'Challenger',
    phaseLabel: wkInfo.phase_label || '8-Week Challenge',
    stepsNum,
    stepTarget,
    stepsDisplay: stepsNum > 0 ? stepsNum.toLocaleString() : '—',
    calsDisplay: calsRaw ? `${calsRaw} kcal` : '—',
    protDisplay: protRaw ? `${protRaw}g` : '—',
    waterDisplay: waterRaw ? `${Number(waterRaw).toFixed(2)}L` : '—',
    sleepDisplay: sleepRaw || '—',
    trainingVal,
    notesVal,
    dailyNoteVal,
  };
}

window.buildLiveWhatsAppSummaryText = function() {
  const s = getCurrentDailyValuesForSummary();
  const stepCheck = s.stepsNum >= s.stepTarget && s.stepsNum > 0 ? '✅' : '👟';
  const trainLine = s.notesVal
    ? `🏋️ Training: ${s.trainingVal} (${s.notesVal})`
    : `🏋️ Training: ${s.trainingVal}`;

  const lines = [
    `📅 *${s.dayName} (${s.shortDate}) · CS Fitness Daily Summary*`,
    `${stepCheck} Steps: *${s.stepsDisplay}* / ${s.stepTarget.toLocaleString()}`,
    `🔥 Calories: *${s.calsDisplay}* · 💪 Protein: *${s.protDisplay}*`,
    `💧 Water: *${s.waterDisplay}* · 😴 Sleep: *${s.sleepDisplay}*`,
    trainLine,
  ];
  if (s.dailyNoteVal) {
    lines.push(`📝 Notes: ${s.dailyNoteVal}`);
  }
  lines.push(`#${s.firstName} #steps #macros #winTheDay #CSFitness`);
  return lines.join('\n');
};

function renderOnePagerDailyPhotosAndWhatsApp() {
  const curDate = (typeof STATE !== 'undefined' && STATE.date) || new Date().toISOString().slice(0, 10);
  const allMoments = (window.PROGRESS_SUMMARY && window.PROGRESS_SUMMARY.daily_moments) || [];
  const dayMoments = allMoments.filter(m => m.date === curDate);

  const grid4 = document.getElementById('op-daily-4photos-grid');
  const countBadge = document.getElementById('op-4photos-count-badge');
  let uploadedCount = 0;

  if (grid4) {
    grid4.innerHTML = DAILY_4_PHOTO_SLOTS.map((slot, idx) => {
      const m = dayMoments.find(x => x.slot === slot.key) || {};
      const hasPhoto = Boolean(m.photo_data_url);
      if (hasPhoto) uploadedCount++;
      return `
        <div style="background:#080c09;border:1.5px ${hasPhoto ? 'solid var(--green)' : 'dashed rgba(148,163,184,0.35)'};border-radius:12px;padding:0.45rem;position:relative">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:0.3rem">
            <span style="font-size:0.72rem;font-weight:800;color:${hasPhoto ? 'var(--green)' : '#cbd5e1'}">${slot.icon} ${slot.label}</span>
            ${hasPhoto ? `<button type="button" onclick="deleteDailyMomentPhoto('${slot.key}')" title="Remove photo" style="background:rgba(248,113,113,0.18);border:1px solid rgba(248,113,113,0.45);color:#fca5a5;border-radius:6px;padding:0.05rem 0.35rem;font-size:0.65rem;cursor:pointer;font-weight:800">✕</button>` : `<span style="font-size:0.64rem;color:var(--muted)">#${idx + 1}</span>`}
          </div>
          <label style="cursor:pointer;display:block">
            ${hasPhoto
              ? `<img src="${m.photo_data_url}" alt="${slot.key}" style="width:100%;height:110px;object-fit:cover;border-radius:8px;border:1px solid rgba(61,255,79,0.4);display:block"/>`
              : `<div style="height:110px;border-radius:8px;background:rgba(255,255,255,0.02);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;color:#94a3b8;font-size:0.74rem;font-weight:700">
                   <span style="font-size:1.3rem">${slot.icon}</span>
                   <span>+ Tap to Add Photo ${idx + 1}</span>
                 </div>`}
            <input type="file" accept="image/*,.heic,.heif,.HEIC,.HEIF" style="display:none" onchange="uploadDailyMomentPhoto('${slot.key}', event)"/>
          </label>
          <input type="text" value="${(m.caption || '').replace(/"/g, '&quot;')}" placeholder="Optional caption (${slot.tag})"
                 style="margin-top:0.35rem;font-size:0.72rem;padding:0.3rem 0.45rem;border-radius:7px"
                 onchange="saveDailyMomentCaption('${slot.key}', this.value)"/>
        </div>
      `;
    }).join('');
  }

  if (countBadge) {
    countBadge.textContent = `${uploadedCount} / 4 Photos Added`;
    countBadge.className = 'badge ' + (uploadedCount === 4 ? 'badge-green' : uploadedCount > 0 ? 'badge-blue' : 'badge-amber');
  }

  const captionText = window.buildLiveWhatsAppSummaryText();
  const waBox = document.getElementById('op-wa-caption-box');
  if (waBox && document.activeElement !== waBox) {
    waBox.value = captionText;
  }
  const desktopWaBox = document.getElementById('wa-caption-box');
  if (desktopWaBox && document.activeElement !== desktopWaBox) {
    desktopWaBox.value = captionText;
  }
  const waLink = document.getElementById('op-wa-direct-link');
  if (waLink) {
    waLink.href = `https://wa.me/?text=${encodeURIComponent(captionText)}`;
  }
}

window.copyOnePagerWhatsAppSummary = async function(triggerBtn) {
  const waBox = document.getElementById('op-wa-caption-box');
  const text = (waBox && waBox.value) ? waBox.value : window.buildLiveWhatsAppSummaryText();
  const btn = window.setButtonBusy(triggerBtn || document.getElementById('op-btn-copy-wa'), '⏳ Copying...');
  try {
    await navigator.clipboard.writeText(text);
  } catch (e) {
    if (waBox) {
      waBox.select();
      try { document.execCommand('copy'); } catch (err) {}
    }
  }
  window.clearButtonBusy(btn, '✅ Copied for WhatsApp!');
  showToast('📋 Daily WhatsApp summary copied! Paste directly into your WhatsApp group.');
};

function loadImageElement(src) {
  return new Promise((resolve) => {
    if (!src) return resolve(null);
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function drawCoverImage(ctx, img, x, y, w, h, radius = 16) {
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, radius);
  ctx.clip();
  const imgRatio = (img.width || 1) / (img.height || 1);
  const boxRatio = w / h;
  let drawW = w;
  let drawH = h;
  let offsetX = x;
  let offsetY = y;
  if (imgRatio > boxRatio) {
    drawW = h * imgRatio;
    offsetX = x - (drawW - w) / 2;
  } else {
    drawH = w / imgRatio;
    offsetY = y - (drawH - h) / 2;
  }
  ctx.drawImage(img, offsetX, offsetY, drawW, drawH);
  ctx.restore();
}

window.renderDailyCollageCanvas = async function(showPreview = true) {
  const canvas = document.getElementById('op-daily-collage-canvas');
  if (!canvas) return null;
  const ctx = canvas.getContext('2d');
  const s = getCurrentDailyValuesForSummary();
  const curDate = s.curDate;
  const allMoments = (window.PROGRESS_SUMMARY && window.PROGRESS_SUMMARY.daily_moments) || [];
  const dayMoments = allMoments.filter(m => m.date === curDate);

  // Canvas dimensions: 1080 x 1350 (4:5 Instagram / WhatsApp portrait collage)
  canvas.width = 1080;
  canvas.height = 1350;

  const bg = ctx.createLinearGradient(0, 0, 1080, 1350);
  bg.addColorStop(0, '#050806');
  bg.addColorStop(0.55, '#0b150e');
  bg.addColorStop(1, '#050806');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 1080, 1350);

  // Outer neon border
  ctx.strokeStyle = '#3DFF4F';
  ctx.lineWidth = 5;
  ctx.strokeRect(24, 24, 1032, 1302);

  // Top Header Bar
  ctx.fillStyle = '#3DFF4F';
  ctx.font = '900 28px Inter, -apple-system, sans-serif';
  ctx.fillText('CS FITNESS · 8-WEEK CHALLENGE', 56, 78);

  ctx.fillStyle = '#ffffff';
  ctx.font = '900 44px Inter, -apple-system, sans-serif';
  ctx.fillText(`${s.dayName.toUpperCase()} · ${s.shortDate.toUpperCase()}`, 56, 132);

  ctx.fillStyle = '#94a3b8';
  ctx.font = '700 24px Inter, -apple-system, sans-serif';
  ctx.fillText(`${s.clientName} · ${s.phaseLabel} · Daily 4-Photo & Stats Summary`, 56, 168);

  // 2x2 Photo Collage Grid (Y: 196 -> 846, Height: 650)
  const gridX = 56;
  const gridY = 194;
  const gap = 18;
  const cellW = Math.floor((1080 - 112 - gap) / 2); // 475
  const cellH = 312;

  for (let i = 0; i < DAILY_4_PHOTO_SLOTS.length; i++) {
    const slot = DAILY_4_PHOTO_SLOTS[i];
    const col = i % 2;
    const row = Math.floor(i / 2);
    const x = gridX + col * (cellW + gap);
    const y = gridY + row * (cellH + gap);
    const m = dayMoments.find(d => d.slot === slot.key) || {};
    const img = await loadImageElement(m.photo_data_url);

    ctx.fillStyle = '#0d1410';
    ctx.beginPath();
    ctx.roundRect(x, y, cellW, cellH, 18);
    ctx.fill();

    if (img) {
      drawCoverImage(ctx, img, x, y, cellW, cellH, 18);
    } else {
      ctx.fillStyle = '#475569';
      ctx.font = '800 28px Inter, -apple-system, sans-serif';
      ctx.fillText(`${slot.icon} ${slot.key}`, x + 32, y + cellH / 2 - 6);
      ctx.fillStyle = '#64748b';
      ctx.font = '600 20px Inter, -apple-system, sans-serif';
      ctx.fillText('No photo added for this slot', x + 32, y + cellH / 2 + 28);
    }

    ctx.strokeStyle = img ? 'rgba(61,255,79,0.75)' : 'rgba(148,163,184,0.28)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(x, y, cellW, cellH, 18);
    ctx.stroke();

    // Label pill at bottom of each photo
    ctx.fillStyle = 'rgba(5, 8, 6, 0.82)';
    ctx.beginPath();
    ctx.roundRect(x + 12, y + cellH - 48, cellW - 24, 36, 10);
    ctx.fill();

    ctx.fillStyle = '#3DFF4F';
    ctx.font = '800 19px Inter, -apple-system, sans-serif';
    const capText = m.caption ? `${slot.key}: ${m.caption}` : slot.key;
    ctx.fillText(capText.slice(0, 38), x + 24, y + cellH - 23);
  }

  // Bottom Scoreboard Strip (Y: 856 -> 1230)
  const statsY = 856;
  const statBoxes = [
    { label: 'DAILY STEPS', value: s.stepsDisplay, sub: `Target ${s.stepTarget.toLocaleString()}`, accent: '#3DFF4F' },
    { label: 'CALORIES', value: s.calsDisplay, sub: 'Daily Nutrition', accent: '#38bdf8' },
    { label: 'PROTEIN', value: s.protDisplay, sub: 'Daily Target', accent: '#3DFF4F' },
    { label: 'WATER INTAKE', value: s.waterDisplay, sub: 'Hydration', accent: '#38bdf8' },
    { label: 'SLEEP', value: s.sleepDisplay, sub: 'Recovery', accent: '#a855f7' },
    { label: 'TRAINING', value: s.trainingVal, sub: (s.notesVal || 'Daily Session').slice(0, 24), accent: '#fbbf24' },
  ];

  const sColW = Math.floor((1080 - 112 - 32) / 3); // 3 cols x 2 rows
  const sRowH = 165;
  statBoxes.forEach((b, idx) => {
    const col = idx % 3;
    const row = Math.floor(idx / 3);
    const bx = 56 + col * (sColW + 16);
    const by = statsY + row * (sRowH + 14);

    ctx.fillStyle = '#0c130e';
    ctx.beginPath();
    ctx.roundRect(bx, by, sColW, sRowH, 16);
    ctx.fill();
    ctx.strokeStyle = 'rgba(61,255,79,0.32)';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = '#94a3b8';
    ctx.font = '800 18px Inter, -apple-system, sans-serif';
    ctx.fillText(b.label, bx + 20, by + 36);

    ctx.fillStyle = b.accent;
    ctx.font = '900 38px Inter, -apple-system, sans-serif';
    ctx.fillText(String(b.value).slice(0, 14), bx + 20, by + 94);

    ctx.fillStyle = '#cbd5e1';
    ctx.font = '600 18px Inter, -apple-system, sans-serif';
    ctx.fillText(String(b.sub), bx + 20, by + 136);
  });

  // Footer Hashtags
  ctx.fillStyle = '#3DFF4F';
  ctx.font = '800 22px Inter, -apple-system, sans-serif';
  ctx.fillText(`#${s.firstName}  #steps  #macros  #winTheDay  #CSFitness`, 56, 1288);

  const wrap = document.getElementById('op-collage-preview-wrap');
  if (wrap && showPreview) {
    wrap.style.display = 'block';
  }
  return canvas;
};

window.toggleDailyCollagePreview = async function(triggerBtn) {
  const wrap = document.getElementById('op-collage-preview-wrap');
  if (!wrap) return;
  const isHidden = wrap.style.display === 'none' || !wrap.style.display;
  if (isHidden) {
    const btn = window.setButtonBusy(triggerBtn, '⏳ Building Preview...');
    await window.renderDailyCollageCanvas(true);
    window.clearButtonBusy(btn, '👁️ Preview Shown');
  } else {
    wrap.style.display = 'none';
  }
};

window.downloadOrShareDailyCollagePng = async function(triggerBtn) {
  const btn = window.setButtonBusy(
    triggerBtn || document.getElementById('op-btn-collage-wa'),
    '⏳ Generating 4-Photo Collage...'
  );
  try {
    const canvas = await window.renderDailyCollageCanvas(true);
    const captionText = window.buildLiveWhatsAppSummaryText();
    try { await navigator.clipboard.writeText(captionText); } catch (e) {}

    if (!canvas) {
      window.clearButtonBusy(btn);
      return;
    }

    const curDate = (typeof STATE !== 'undefined' && STATE.date) || new Date().toISOString().slice(0, 10);
    const fileName = `cs-fitness-daily-${curDate}.png`;

    // Try native Web Share API with image file on mobile devices if supported
    if (navigator.canShare && canvas.toBlob) {
      const blob = await new Promise(res => canvas.toBlob(res, 'image/png'));
      if (blob) {
        const file = new File([blob], fileName, { type: 'image/png' });
        if (navigator.canShare({ files: [file] })) {
          try {
            await navigator.share({
              files: [file],
              title: `CS Fitness Daily Summary (${curDate})`,
              text: captionText,
            });
            window.clearButtonBusy(btn, '✅ Shared!');
            showToast('✅ Shared 4-Photo Collage & copied WhatsApp text!');
            return;
          } catch (shareErr) {
            // Fall through to standard PNG download if user cancels share sheet
          }
        }
      }
    }

    const link = document.createElement('a');
    link.download = fileName;
    link.href = canvas.toDataURL('image/png');
    link.click();
    window.clearButtonBusy(btn, '✅ Collage Saved!');
    showToast('🖼️ Saved 4-Photo Collage PNG + copied WhatsApp summary text to clipboard!');
  } catch (err) {
    window.clearButtonBusy(btn);
    showToast('⚠️ Could not generate collage image.');
  }
};

function wireOnePagerLiveSummaryInputs() {
  if (window._opLiveInputsWired) return;
  const ids = ['op-steps', 'op-cals', 'op-prot', 'op-water', 'op-sleep', 'op-notes', 'op-daily-note'];
  let foundAny = false;
  ids.forEach(id => {
    const el = document.getElementById(id);
    if (el && !el.hasAttribute('data-wa-wired')) {
      foundAny = true;
      el.setAttribute('data-wa-wired', '1');
      el.addEventListener('input', () => {
        const txt = window.buildLiveWhatsAppSummaryText();
        const waBox = document.getElementById('op-wa-caption-box');
        if (waBox && document.activeElement !== waBox) waBox.value = txt;
        const waLink = document.getElementById('op-wa-direct-link');
        if (waLink) waLink.href = `https://wa.me/?text=${encodeURIComponent(txt)}`;
      });
    }
  });
  if (foundAny) window._opLiveInputsWired = true;
}

function getWeekdayNameForDate(dateStr) {
  try {
    const dt = new Date((dateStr || new Date().toISOString().slice(0, 10)) + 'T12:00:00');
    return dt.toLocaleDateString('en-GB', { weekday: 'long' });
  } catch (e) {
    return 'Today';
  }
}

function getFormattedShortDate(dateStr) {
  try {
    const dt = new Date((dateStr || new Date().toISOString().slice(0, 10)) + 'T12:00:00');
    return dt.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  } catch (e) {
    return dateStr || '';
  }
}

// ── MULTI-LAYER PERSISTENCE VAULT (Survives Ephemeral Container Restarts) ──
function getActiveVaultProfileId() {
  const ov = (typeof STATE !== 'undefined' && STATE.overview) || {};
  return Number((ov.profile && ov.profile.id) || window._authedProfileId || 0);
}

function getCheckinsVaultKey(pid) {
  return `cs_fitness_checkins_vault_p${pid || getActiveVaultProfileId()}`;
}

function getGarminVaultKey(pid) {
  return `cs_fitness_garmin_auth_p${pid || getActiveVaultProfileId()}`;
}

function getDraftVaultKey(dateStr, pid) {
  return `cs_fitness_draft_p${pid || getActiveVaultProfileId()}_${dateStr}`;
}

window.getBrowserGarminVault = function(pid) {
  try {
    const targetPid = Number(pid || getActiveVaultProfileId() || 0);
    if (targetPid <= 0) return {};
    const raw = localStorage.getItem(getGarminVaultKey(targetPid));
    const parsed = raw ? JSON.parse(raw) : {};
    const ovIntg = (typeof STATE !== 'undefined' && STATE.overview && STATE.overview.integrations) || {};
    return {
      garmin_email: parsed.garmin_email || ovIntg.garmin_email || '',
      garmin_password_b64: parsed.garmin_password_b64 || ovIntg.garmin_password_b64 || '',
      garmin_token_dump: parsed.garmin_token_dump || ovIntg.garmin_token_dump || '',
      garmin_last_sync: parsed.garmin_last_sync || ovIntg.garmin_last_sync || '',
      garmin_connected: parsed.garmin_connected || ovIntg.garmin_connected || 0,
    };
  } catch (e) {
    return {};
  }
};

window.saveBrowserGarminVault = function(data, pid) {
  if (!data || typeof data !== 'object') return;
  try {
    const targetPid = Number(pid || getActiveVaultProfileId() || 0);
    if (targetPid <= 0) return;
    const curr = window.getBrowserGarminVault(targetPid);
    const merged = {
      garmin_email: data.garmin_email || curr.garmin_email || '',
      garmin_password_b64: data.garmin_password_b64 || curr.garmin_password_b64 || '',
      garmin_token_dump: data.garmin_token_dump || curr.garmin_token_dump || '',
      garmin_last_sync: data.garmin_last_sync || curr.garmin_last_sync || '',
      garmin_connected: data.garmin_connected != null ? data.garmin_connected : (curr.garmin_connected || 0),
      updated_at: new Date().toISOString(),
    };
    localStorage.setItem(getGarminVaultKey(targetPid), JSON.stringify(merged));
  } catch (e) {}
};

window.getBrowserCheckinsVault = function(pid) {
  try {
    const targetPid = Number(pid || getActiveVaultProfileId() || 0);
    if (targetPid <= 0) {
      return { profile_id: 0, daily_checkins: [], workout_logs: [], weekly_submissions: [] };
    }
    const raw = localStorage.getItem(getCheckinsVaultKey(targetPid));
    return raw ? JSON.parse(raw) : { profile_id: targetPid, daily_checkins: [], workout_logs: [], weekly_submissions: [] };
  } catch (e) {
    return { profile_id: 0, daily_checkins: [], workout_logs: [], weekly_submissions: [] };
  }
};

function hasMeaningfulCheckinData(c) {
  if (!c) return false;
  return Boolean(
    (c.weight_kg != null && Number(c.weight_kg) > 0) ||
    Number(c.steps || 0) > 0 ||
    Number(c.calories || 0) > 0 ||
    Number(c.protein_g || 0) > 0 ||
    Number(c.water_l || 0) > 0 ||
    Number(c.sleep_mins || 0) > 0 ||
    (c.sleep_str && String(c.sleep_str).trim()) ||
    (c.sleep && String(c.sleep).trim()) ||
    (c.notes && String(c.notes).trim()) ||
    (c.mindset_win && String(c.mindset_win).trim())
  );
}

window.recordCheckinInBrowserVault = function(row, pid) {
  if (!row || !row.date) return;
  try {
    const targetPid = Number(pid || getActiveVaultProfileId() || 0);
    if (targetPid <= 0) return;
    const vault = window.getBrowserCheckinsVault(targetPid);
    const list = Array.isArray(vault.daily_checkins) ? vault.daily_checkins : [];
    const dStr = String(row.date).slice(0, 10);
    const idx = list.findIndex(x => String(x.date).slice(0, 10) === dStr);
    const existing = idx >= 0 ? list[idx] : { date: dStr, profile_id: targetPid };
    const merged = Object.assign({}, existing);
    Object.keys(row).forEach(k => {
      const v = row[k];
      if (v !== undefined && v !== null && (v !== '' || k === 'notes' || k === 'mindset_win')) {
        merged[k] = v;
      }
    });
    if (row.sleep && !merged.sleep_str) {
      merged.sleep_str = String(row.sleep);
    }
    if (idx >= 0) {
      list[idx] = merged;
    } else {
      list.push(merged);
    }
    vault.daily_checkins = list;
    vault.updated_at = new Date().toISOString();
    localStorage.setItem(getCheckinsVaultKey(targetPid), JSON.stringify(vault));
    const badge = document.getElementById('op-persistence-badge');
    if (badge) {
      badge.style.color = 'var(--green)';
      badge.textContent = '🔒 Saved to Device & Cloud ✓';
    }
  } catch (e) {}
};

function _openVaultIndexedDb() {
  return new Promise((resolve) => {
    try {
      if (typeof indexedDB === 'undefined') return resolve(null);
      const req = indexedDB.open('cs_fitness_vault_idb', 1);
      req.onupgradeneeded = (ev) => {
        const db = ev.target.result;
        if (!db.objectStoreNames.contains('photos_by_profile')) {
          db.createObjectStore('photos_by_profile', { keyPath: 'profile_id' });
        }
      };
      req.onsuccess = (ev) => resolve(ev.target.result);
      req.onerror = () => resolve(null);
    } catch (e) {
      resolve(null);
    }
  });
}

window._savePhotosToIndexedDbVault = async function(pid, photosList) {
  try {
    const db = await _openVaultIndexedDb();
    if (!db) return;
    await new Promise((resolve) => {
      const tx = db.transaction('photos_by_profile', 'readwrite');
      tx.objectStore('photos_by_profile').put({
        profile_id: Number(pid || 1),
        updated_at: new Date().toISOString(),
        progress_photos: Array.isArray(photosList) ? photosList : [],
      });
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    });
  } catch (e) {}
};

window._loadPhotosFromIndexedDbVault = async function(pid) {
  try {
    const db = await _openVaultIndexedDb();
    if (!db) return [];
    return await new Promise((resolve) => {
      const tx = db.transaction('photos_by_profile', 'readonly');
      const req = tx.objectStore('photos_by_profile').get(Number(pid || 1));
      req.onsuccess = () => resolve((req.result && req.result.progress_photos) || []);
      req.onerror = () => resolve([]);
    });
  } catch (e) {
    return [];
  }
};

window._removePhotoFromIndexedDbVault = async function(pid, weekNum, pose) {
  try {
    const existing = await window._loadPhotosFromIndexedDbVault(pid);
    const filtered = (existing || []).filter(
      (p) => !(Number(p.week_num) === Number(weekNum) && String(p.pose || '').toLowerCase() === String(pose || '').toLowerCase())
    );
    await window._savePhotosToIndexedDbVault(pid, filtered);
  } catch (e) {}
};

window.pullServerBackupIntoBrowserVault = async function() {
  try {
    const res = await fetch('/api/challenge/backup/export');
    const data = await res.json();
    if (!data || !data.ok) return;
    const pid = Number(data.profile_id || getActiveVaultProfileId());
    if (data.integrations) {
      window.saveBrowserGarminVault(data.integrations, pid);
    }
    const localVault = window.getBrowserCheckinsVault(pid);
    const byDate = {};
    (localVault.daily_checkins || []).forEach(c => {
      if (c && c.date) byDate[String(c.date).slice(0, 10)] = Object.assign({}, c);
    });
    (data.daily_checkins || []).forEach(sc => {
      if (!sc || !sc.date) return;
      const d = String(sc.date).slice(0, 10);
      const prev = byDate[d] || {};
      const merged = Object.assign({}, prev);
      Object.keys(sc).forEach(k => {
        const sv = sc[k];
        if (sv !== null && sv !== undefined && sv !== '' && sv !== 0) {
          merged[k] = sv;
        } else if (merged[k] === undefined) {
          merged[k] = sv;
        }
      });
      byDate[d] = merged;
    });
    const bySubWeek = {};
    (localVault.weekly_submissions || []).forEach(s => {
      if (s && s.week_num !== undefined && s.week_num !== null) {
        bySubWeek[Number(s.week_num)] = Object.assign({}, s);
      }
    });
    (data.weekly_submissions || []).forEach(ss => {
      if (!ss || ss.week_num === undefined || ss.week_num === null) return;
      const wKey = Number(ss.week_num);
      const prev = bySubWeek[wKey] || {};
      const merged = Object.assign({}, prev);
      Object.keys(ss).forEach(k => {
        const sv = ss[k];
        if (sv !== null && sv !== undefined && sv !== '' && sv !== 0) {
          merged[k] = sv;
        } else if (merged[k] === undefined) {
          merged[k] = sv;
        }
      });
      // Preserve longer/newer local write-up if server returned an empty or older write-up
      if ((prev.challenger_comments || '').trim() && !(ss.challenger_comments || '').trim()) {
        merged.challenger_comments = prev.challenger_comments;
      }
      bySubWeek[wKey] = merged;
    });

    // Merge progress_photos by (week_num, pose) into IndexedDB + localVault fallback
    const idbPhotos = await window._loadPhotosFromIndexedDbVault(pid);
    const byPhotoKey = {};
    [...(localVault.progress_photos || []), ...(idbPhotos || [])].forEach(p => {
      if (p && p.week_num !== undefined && p.pose && p.photo_data_url) {
        byPhotoKey[`${Number(p.week_num)}:${String(p.pose).trim()}`] = Object.assign({}, p);
      }
    });
    (data.progress_photos || []).forEach(sp => {
      if (sp && sp.week_num !== undefined && sp.pose && sp.photo_data_url) {
        byPhotoKey[`${Number(sp.week_num)}:${String(sp.pose).trim()}`] = Object.assign({}, sp);
      }
    });
    const mergedPhotos = Object.values(byPhotoKey);
    await window._savePhotosToIndexedDbVault(pid, mergedPhotos);

    const nextVault = {
      profile_id: pid,
      updated_at: new Date().toISOString(),
      profile: data.profile || localVault.profile || {},
      user_account: data.user_account || localVault.user_account || {},
      daily_checkins: Object.values(byDate).sort((a, b) => String(a.date).localeCompare(String(b.date))),
      workout_logs: (data.workout_logs && data.workout_logs.length) ? data.workout_logs : (localVault.workout_logs || []),
      weekly_submissions: Object.values(bySubWeek).sort((a, b) => Number(a.week_num || 0) - Number(b.week_num || 0)),
      daily_activities: (data.daily_activities && data.daily_activities.length) ? data.daily_activities : (localVault.daily_activities || []),
      progress_photos: mergedPhotos,
    };
    try {
      localStorage.setItem(getCheckinsVaultKey(pid), JSON.stringify(nextVault));
    } catch (quotaErr) {
      // If progress_photos exceed localStorage quota, keep them in IndexedDB and store metadata in localStorage
      const slimVault = Object.assign({}, nextVault, { progress_photos: [] });
      try { localStorage.setItem(getCheckinsVaultKey(pid), JSON.stringify(slimVault)); } catch (e2) {}
    }
  } catch (e) {}
};

async function ensureServerRehydratedFromBrowserVault() {
  try {
    if (window._overviewLoadPromise && (!STATE || !STATE.overview)) {
      try { await window._overviewLoadPromise; } catch (e) {}
    }
    const pid = getActiveVaultProfileId();
    if (!pid || pid <= 0) return;
    const localVault = window.getBrowserCheckinsVault(pid);
    const garminVault = window.getBrowserGarminVault(pid);
    const idbPhotos = await window._loadPhotosFromIndexedDbVault(pid);
    const localPhotoMap = {};
    [...(localVault.progress_photos || []), ...(idbPhotos || [])].forEach(p => {
      if (p && p.week_num !== undefined && p.pose && p.photo_data_url) {
        localPhotoMap[`${Number(p.week_num)}:${String(p.pose).trim()}`] = p;
      }
    });
    const localPhotos = Object.values(localPhotoMap);

    const ov = (typeof STATE !== 'undefined' && STATE.overview) || {};
    const localName = String((localVault && localVault.profile && localVault.profile.client_name) || '').trim().toLowerCase();
    const serverName = String((ov.profile && ov.profile.client_name) || '').trim().toLowerCase();
    const bothEwan = (pid === 1) && ['ewan t', 'ewan taylor', 'ewan'].includes(localName) && ['ewan t', 'ewan taylor', 'ewan'].includes(serverName);
    if (localName && serverName && localName !== serverName && !bothEwan) {
      return;
    }
    if (bothEwan && localVault && localVault.profile) {
      localVault.profile.client_name = 'Ewan Taylor';
    }
    const serverIntg = ov.integrations || {};

    // Check if localVault has check-ins, photos, weekly write-ups, or Garmin auth that the server lost after a container restart
    const localMeaningful = (localVault.daily_checkins || []).filter(hasMeaningfulCheckinData);
    const needsGarminRestore = Boolean(
      (garminVault.garmin_email && !serverIntg.garmin_email) ||
      (garminVault.garmin_password_b64 && !serverIntg.garmin_password_set) ||
      (garminVault.garmin_token_dump && !serverIntg.garmin_connected)
    );

    let needsPhotosRestore = false;
    if (localPhotos.length > 0) {
      const serverPhotoKeys = new Set(
        ((ov.progress_photos || [])).map(p => `${Number(p.week_num)}:${String(p.pose || '').trim()}`)
      );
      for (const lp of localPhotos) {
        if (!serverPhotoKeys.has(`${Number(lp.week_num)}:${String(lp.pose || '').trim()}`)) {
          needsPhotosRestore = true;
          break;
        }
      }
    }

    let needsSubmissionsRestore = false;
    const localSubs = (localVault.weekly_submissions || []).filter(s => s && (s.challenger_comments || '').trim());
    if (localSubs.length > 0) {
      try {
        const serverBackupRes = await fetch('/api/challenge/backup/export');
        const serverBackup = await serverBackupRes.json();
        const serverSubMap = {};
        ((serverBackup && serverBackup.weekly_submissions) || []).forEach(s => {
          if (s && s.week_num !== undefined) serverSubMap[Number(s.week_num)] = s;
        });
        for (const ls of localSubs) {
          const ss = serverSubMap[Number(ls.week_num)];
          if (!ss || !(ss.challenger_comments || '').trim()) {
            needsSubmissionsRestore = true;
            break;
          }
        }
      } catch (e) {}
    }

    let needsCheckinRestore = false;
    if (localMeaningful.length > 0) {
      try {
        const cRes = await fetch('/api/challenge/checkins');
        const serverRows = await cRes.json();
        const serverMap = {};
        (Array.isArray(serverRows) ? serverRows : []).forEach(r => {
          if (r && r.date) serverMap[String(r.date).slice(0, 10)] = r;
        });
        for (const lc of localMeaningful) {
          const d = String(lc.date).slice(0, 10);
          const sc = serverMap[d];
          if (!sc || !hasMeaningfulCheckinData(sc)) {
            needsCheckinRestore = true;
            break;
          }
          if (Number(sc.steps || 0) > Number(lc.steps || 0)) {
            lc.steps = Number(sc.steps);
          }
          if (
            (lc.weight_kg && !sc.weight_kg) ||
            (Number(lc.steps || 0) > Number(sc.steps || 0)) ||
            (Number(lc.calories || 0) > Number(sc.calories || 0)) ||
            (Number(lc.protein_g || 0) > Number(sc.protein_g || 0)) ||
            (Number(lc.water_l || 0) > Number(sc.water_l || 0))
          ) {
            needsCheckinRestore = true;
            break;
          }
        }
      } catch (e) {}
    }

    if (needsGarminRestore || needsCheckinRestore || needsPhotosRestore || needsSubmissionsRestore) {
      const importPayload = {
        profile_id: pid,
        profile: localVault.profile || ov.profile || {},
        user_account: localVault.user_account || {},
        integrations: garminVault,
        daily_checkins: localMeaningful,
        workout_logs: localVault.workout_logs || [],
        weekly_submissions: localVault.weekly_submissions || [],
        daily_activities: localVault.daily_activities || [],
        progress_photos: localPhotos,
      };
      await fetch('/api/challenge/backup/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(importPayload),
      });
      if (typeof loadOverview === 'function') {
        await loadOverview(STATE.date);
      }
    } else if (serverIntg.garmin_email || serverIntg.garmin_password_b64 || serverIntg.garmin_token_dump) {
      window.saveBrowserGarminVault(serverIntg, pid);
    }
  } catch (e) {
    console.warn('Vault rehydration check error:', e);
  }
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    ensureServerRehydratedFromBrowserVault().then(() => {
      renderOnePagerViews();
    });
  }
});

let _onePagerAutoSaveTimer = null;
window.scheduleOnePagerAutoSave = function() {
  const curDate = window._onePagerInputDate || (typeof STATE !== 'undefined' && STATE.date) || new Date().toISOString().slice(0, 10);
  const wtVal = document.getElementById('op-weight')?.value?.trim() || '';
  const stepsVal = document.getElementById('op-steps')?.value?.trim() || '';
  const calsVal = document.getElementById('op-cals')?.value?.trim() || '';
  const protVal = document.getElementById('op-prot')?.value?.trim() || '';
  const waterVal = document.getElementById('op-water')?.value?.trim() || '';
  const sleepVal = document.getElementById('op-sleep')?.value?.trim() || '';
  const trainVal = document.getElementById('op-training')?.value || 'REST';
  const notesVal = document.getElementById('op-notes')?.value || '';
  const dailyNoteVal = document.getElementById('op-daily-note')?.value || '';

  const draft = {
    date: curDate,
    training_type: trainVal,
    notes: notesVal,
    mindset_win: dailyNoteVal,
  };
  if (wtVal !== '') draft.weight_kg = parseFloat(wtVal);
  if (stepsVal !== '') draft.steps = parseInt(stepsVal, 10);
  if (calsVal !== '') draft.calories = parseInt(calsVal, 10);
  if (protVal !== '') draft.protein_g = parseInt(protVal, 10);
  if (waterVal !== '') draft.water_l = parseFloat(waterVal);
  if (sleepVal !== '') draft.sleep = sleepVal;

  // Save immediately to Browser Vault so closing the phone tab never loses typed numbers
  window.recordCheckinInBrowserVault(draft);
  try {
    localStorage.setItem(getDraftVaultKey(curDate), JSON.stringify(draft));
  } catch (e) {}

  const badge = document.getElementById('op-persistence-badge');
  if (badge) {
    badge.style.color = '#38bdf8';
    badge.textContent = '💾 Auto-saving...';
  }

  if (_onePagerAutoSaveTimer) clearTimeout(_onePagerAutoSaveTimer);
  _onePagerAutoSaveTimer = setTimeout(async () => {
    try {
      await fetch('/api/challenge/checkins', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(draft),
      });
      try {
        localStorage.removeItem(getDraftVaultKey(curDate));
      } catch (e) {}
      if (badge) {
        badge.style.color = 'var(--green)';
        badge.textContent = '🔒 Auto-Saved ✓';
      }
      renderMobileDailyWeekStrip();
    } catch (e) {
      if (badge) {
        badge.style.color = '#fbbf24';
        badge.textContent = '📱 Saved on Device (Offline)';
      }
    }
  }, 900);
};

window.selectOnePagerTraining = function(val, triggerSave) {
  const trainVal = val || 'REST';
  const hidden = document.getElementById('op-training');
  const prevVal = hidden ? hidden.value : 'REST';
  if (hidden) hidden.value = trainVal;
  document.querySelectorAll('#op-training-btns .op-train-btn').forEach(btn => {
    const bVal = btn.getAttribute('data-train');
    if (bVal === trainVal) {
      btn.classList.add('active');
    } else {
      btn.classList.remove('active');
    }
  });
  if (typeof window.buildLiveWhatsAppSummaryText === 'function') {
    const txt = window.buildLiveWhatsAppSummaryText();
    const waBox = document.getElementById('op-wa-caption-box');
    if (waBox && document.activeElement !== waBox) waBox.value = txt;
    const waLink = document.getElementById('op-wa-direct-link');
    if (waLink) waLink.href = `https://wa.me/?text=${encodeURIComponent(txt)}`;
  }
  if (triggerSave && prevVal !== trainVal && typeof window.scheduleOnePagerAutoSave === 'function') {
    window.scheduleOnePagerAutoSave();
  }
};

window.toggleMobileGarminDrawer = function(forceOpen) {
  const drawer = document.getElementById('op-garmin-connect-drawer');
  if (!drawer) return;
  const shouldOpen = forceOpen !== undefined ? Boolean(forceOpen) : (drawer.style.display === 'none' || !drawer.style.display);
  drawer.style.display = shouldOpen ? 'block' : 'none';
  if (shouldOpen) {
    const gv = window.getBrowserGarminVault();
    const emailInput = document.getElementById('op-garmin-email');
    if (emailInput && !emailInput.value) {
      emailInput.value = gv.garmin_email || '';
    }
  }
};

window.saveAndSyncMobileGarmin = async function() {
  const emailEl = document.getElementById('op-garmin-email');
  const passEl = document.getElementById('op-garmin-password');
  const email = (emailEl?.value || '').trim();
  const password = passEl?.value || '';
  if (!email) {
    showToast('⚠️ Enter your Garmin Connect email first.');
    if (emailEl) emailEl.focus();
    return;
  }
  const gv = window.getBrowserGarminVault();
  const passB64 = password ? btoa(unescape(encodeURIComponent(password))) : (gv.garmin_password_b64 || '');
  window.saveBrowserGarminVault({
    garmin_email: email,
    garmin_password_b64: passB64,
  });

  const btn = window.setButtonBusy(document.getElementById('op-garmin-save-sync-btn'), '⏳ Saving & Syncing Garmin...');
  try {
    const res = await fetch('/api/challenge/sync/connect', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        date: STATE.date,
        garmin_email: email,
        garmin_password: password,
        garmin_password_b64: passB64,
        garmin_token_dump: gv.garmin_token_dump || '',
      }),
    });
    let data = {};
    try {
      data = await res.json();
    } catch (parseErr) {
      throw new Error(`Garmin sync returned HTTP ${res.status}`);
    }
    if (data.integrations) {
      window.saveBrowserGarminVault(data.integrations);
    }
    await loadOverview(STATE.date);
    await refreshProgressSummary();
    renderOnePagerViews(true);
    window.clearButtonBusy(btn, '✅ Garmin Saved & Synced!');
    window.toggleMobileGarminDrawer(false);
    showToast(data.garmin_status || '✅ Garmin login saved & synced!');
  } catch (e) {
    window.clearButtonBusy(btn);
    showToast('⚠️ Could not reach Garmin sync service.');
  }
};

window.triggerMobileGarminSync = async function() {
  const btn = window.setButtonBusy(document.getElementById('op-btn-sync-garmin'), '⏳ Syncing with Garmin...');
  const statusEl = document.getElementById('op-sync-status');
  if (statusEl) {
    statusEl.style.color = '#38bdf8';
    statusEl.textContent = 'Connecting to Garmin Connect...';
  }
  try {
    const gv = window.getBrowserGarminVault();
    const drawerEmail = (document.getElementById('op-garmin-email')?.value || '').trim();
    const drawerPass = document.getElementById('op-garmin-password')?.value || '';
    const res = await fetch('/api/challenge/sync/live', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        date: STATE.date,
        garmin_email: drawerEmail || gv.garmin_email || '',
        garmin_password: drawerPass || '',
        garmin_password_b64: drawerPass ? btoa(unescape(encodeURIComponent(drawerPass))) : (gv.garmin_password_b64 || ''),
        garmin_token_dump: gv.garmin_token_dump || '',
      }),
    });
    let data = {};
    try {
      data = await res.json();
    } catch (parseErr) {
      throw new Error(`Garmin sync returned HTTP ${res.status}`);
    }
    if (data.integrations) {
      window.saveBrowserGarminVault(data.integrations);
    }
    if (data.checkin) {
      window.recordCheckinInBrowserVault(data.checkin);
    }
    await loadOverview(STATE.date);
    await refreshProgressSummary();
    renderOnePagerViews(true);
    const msg = (data.messages && data.messages.join(' · ')) || 'Garmin sync completed';
    if (data.ok) {
      if (statusEl) {
        statusEl.style.color = 'var(--green)';
        statusEl.textContent = `✅ ${msg}`;
      }
      window.clearButtonBusy(btn, '✅ Garmin Synced!');
      showToast(`⌚ ${msg}`);
    } else {
      if (data.needs_password || data.needs_setup) {
        window.toggleMobileGarminDrawer(true);
      }
      if (statusEl) {
        statusEl.style.color = '#fbbf24';
        statusEl.innerHTML = `ℹ️ ${msg} · <a href="#" onclick="toggleMobileGarminDrawer(true);return false;" style="color:var(--green);font-weight:800">Enter Garmin Login Below</a>`;
      }
      window.clearButtonBusy(btn);
      showToast(`ℹ️ ${msg}`);
    }
  } catch (err) {
    if (statusEl) {
      statusEl.style.color = '#f87171';
      statusEl.textContent = 'Could not reach Garmin sync service.';
    }
    window.clearButtonBusy(btn);
  }
};

function renderMobileDailyWeekStrip() {
  const stripEl = document.getElementById('op-daily-week-strip');
  if (!stripEl) return;
  const ov = (typeof STATE !== 'undefined' && STATE.overview) || {};
  const sheet = ov.current_week_sheet || {};
  const activeDate = (typeof STATE !== 'undefined' && STATE.date) || new Date().toISOString().slice(0, 10);
  let rows = Array.isArray(sheet.rows) ? sheet.rows.slice() : [];
  const vault = window.getBrowserCheckinsVault();
  const vaultByDate = {};
  (vault.daily_checkins || []).forEach(c => {
    if (c && c.date) vaultByDate[String(c.date).slice(0, 10)] = c;
  });

  const activeInRows = rows.some(r => String(r.date || '').slice(0, 10) === activeDate);
  if (!rows.length || !activeInRows) {
    const dt = new Date(activeDate + 'T12:00:00');
    if (!isNaN(dt.getTime())) {
      const dow = dt.getDay();
      const diffToMon = dow === 0 ? -6 : 1 - dow;
      const mon = new Date(dt);
      mon.setDate(dt.getDate() + diffToMon);
      const shortNames = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
      rows = shortNames.map((sn, idx) => {
        const d = new Date(mon);
        d.setDate(mon.getDate() + idx);
        const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        return Object.assign({ date: iso, day_short: sn }, vaultByDate[iso] || {});
      });
    }
  }

  if (!rows.length) {
    stripEl.innerHTML = '';
    return;
  }
  const titleEl = document.getElementById('op-week-strip-title');
  const loggedCnt = rows.filter(r => hasMeaningfulCheckinData(r) || hasMeaningfulCheckinData(vaultByDate[r.date])).length;
  if (titleEl) {
    titleEl.textContent = `${(activeInRows && sheet.label) ? sheet.label : 'SELECTED WEEK'} · ${loggedCnt}/7 DAYS SAVED`;
  }

  stripEl.innerHTML = rows.map(r => {
    const rDate = String(r.date || '').slice(0, 10);
    const vc = vaultByDate[rDate] || {};
    const wt = r.weight_kg || vc.weight_kg;
    const st = r.steps || vc.steps;
    const hasData = hasMeaningfulCheckinData(r) || hasMeaningfulCheckinData(vc);
    const isSelected = rDate === activeDate;
    const shortDay = r.day_short || (r.day_name || '').slice(0, 3) || rDate.slice(8, 10);
    const subTxt = wt ? `${Number(wt).toFixed(1)}k` : (st ? `${Math.round(Number(st) / 1000)}k` : (hasData ? '✓' : '·'));
    return `<button type="button" onclick="loadOverview('${rDate}')" style="padding:0.32rem 0.1rem;border-radius:8px;cursor:pointer;background:${isSelected ? 'rgba(61,255,79,0.22)' : (hasData ? 'rgba(61,255,79,0.08)' : 'var(--surface-2)')};border:1.5px solid ${isSelected ? 'var(--green)' : (hasData ? 'rgba(61,255,79,0.42)' : 'var(--border)')};color:#fff;text-align:center">
      <div style="font-size:0.62rem;font-weight:800;color:${isSelected || hasData ? 'var(--green)' : '#94a3b8'}">${shortDay}</div>
      <div style="font-size:0.68rem;font-weight:900;margin-top:1px;color:${hasData ? '#fff' : 'var(--muted)'}">${hasData ? '✓ ' + subTxt : '·'}</div>
    </button>`;
  }).join('');
  renderWeeklyWorkoutsAndDailyNotesContext(sheet);
}

function renderOnePagerViews(forceUpdateInputs) {
  const ov = (typeof STATE !== 'undefined' && STATE.overview) || {};
  const rawServerC = ov.checkin || {};
  const prof = ov.profile || {};
  const intg = Object.assign({}, window.getBrowserGarminVault(), ov.integrations || {});
  const wkInfo = ov.week_info || {};
  const curDate = (typeof STATE !== 'undefined' && STATE.date) || new Date().toISOString().slice(0, 10);
  const dayName = getWeekdayNameForDate(curDate);
  const dayChanged = Boolean(forceUpdateInputs) || (window._lastRenderedOnePagerDate !== curDate);
  window._lastRenderedOnePagerDate = curDate;
  window._onePagerInputDate = curDate;

  // Only merge ov.checkin if its date matches curDate; otherwise check current_week_sheet.rows for curDate
  const serverCDate = String(rawServerC.date || ov.date || '').slice(0, 10);
  let serverC = {};
  if (serverCDate === curDate) {
    serverC = rawServerC;
  } else if (ov.current_week_sheet && Array.isArray(ov.current_week_sheet.rows)) {
    serverC = ov.current_week_sheet.rows.find(r => String(r.date || '').slice(0, 10) === curDate) || {};
  }

  // Merge server check-in with local browser vault + any unsaved draft for curDate so data never blanks out
  const vault = window.getBrowserCheckinsVault();
  const vaultRow = (vault.daily_checkins || []).find(x => String(x.date).slice(0, 10) === curDate) || {};
  let draftRow = {};
  try {
    const rawDraft = localStorage.getItem(getDraftVaultKey(curDate));
    if (rawDraft) draftRow = JSON.parse(rawDraft);
  } catch (e) {}
  const c = Object.assign({}, vaultRow, serverC);
  Object.keys(vaultRow).forEach(k => {
    if ((c[k] === null || c[k] === undefined || c[k] === '' || c[k] === 0) && vaultRow[k]) {
      c[k] = vaultRow[k];
    }
  });
  Object.keys(draftRow).forEach(k => {
    if (draftRow[k] !== undefined && draftRow[k] !== null && draftRow[k] !== '') {
      c[k] = draftRow[k];
    }
  });
  if (serverCDate === curDate && hasMeaningfulCheckinData(serverC)) {
    window.recordCheckinInBrowserVault(serverC);
  }

  const clientNameEl = document.getElementById('op-client-name');
  if (clientNameEl && prof.client_name) {
    clientNameEl.textContent = `${prof.client_name.toUpperCase()} · DAILY`;
  }
  const wkBadgeEl = document.getElementById('op-week-badge');
  if (wkBadgeEl) {
    wkBadgeEl.textContent = wkInfo.phase_label || '8-Week Challenge';
  }
  const adminBtn = document.getElementById('op-admin-btn');
  if (adminBtn) {
    adminBtn.style.display = ov.is_admin ? 'inline-flex' : 'none';
  }
  const hdrAdminBtn = document.getElementById('hdr-admin-btn');
  if (hdrAdminBtn) {
    hdrAdminBtn.style.display = ov.is_admin ? 'inline-flex' : 'none';
  }

  const dayHeading = document.getElementById('op-weekday-heading');
  if (dayHeading) dayHeading.textContent = dayName;
  const dLbl = document.getElementById('op-date-lbl');
  if (dLbl) dLbl.textContent = getFormattedShortDate(curDate);

  const submitBtn = document.getElementById('op-submit-btn');
  if (submitBtn && !submitBtn.classList.contains('btn-loading')) {
    submitBtn.textContent = `✅ Submit ${dayName}`;
  }

  const saveBanner = document.getElementById('op-save-banner');
  if (saveBanner && saveBanner.getAttribute('data-saved-date') !== curDate) {
    saveBanner.style.display = 'none';
  }

  const emailEl = document.getElementById('op-garmin-email');
  if (emailEl && !emailEl.value && intg.garmin_email) {
    emailEl.value = intg.garmin_email;
  }

  const syncStatus = document.getElementById('op-sync-status');
  if (syncStatus && !syncStatus.textContent.startsWith('⏳')) {
    if (intg.garmin_last_sync) {
      syncStatus.style.color = '#94a3b8';
      syncStatus.textContent = `✅ Garmin linked (${intg.garmin_email || 'Connected'}) · Last sync: ${intg.garmin_last_sync}`;
    } else if (intg.garmin_email) {
      syncStatus.style.color = '#94a3b8';
      syncStatus.textContent = `⌚ Garmin linked (${intg.garmin_email}) · Tap above to pull today's stats`;
    } else {
      syncStatus.style.color = 'var(--muted)';
      syncStatus.innerHTML = `Tap <a href="#" onclick="toggleMobileGarminDrawer(true);return false;" style="color:var(--green);font-weight:700">🔑 Garmin Login</a> once to save your Garmin account on this device`;
    }
  }

  const setVal = (id, v) => {
    const el = document.getElementById(id);
    if (el && (dayChanged || document.activeElement !== el)) {
      el.value = v ?? '';
      el.placeholder = '';
    }
  };
  const hasMorningWt = c.weight_kg != null && Number(c.weight_kg) > 0;
  setVal('op-weight', hasMorningWt ? c.weight_kg : '');
  setVal('op-steps', c.steps && Number(c.steps) > 0 ? c.steps : '');
  setVal('op-cals', c.calories && Number(c.calories) > 0 ? c.calories : '');
  setVal('op-prot', c.protein_g && Number(c.protein_g) > 0 ? c.protein_g : '');
  setVal('op-water', c.water_l && Number(c.water_l) > 0 ? c.water_l : '');
  setVal('op-sleep', c.sleep_mins && Number(c.sleep_mins) > 0 ? (c.sleep_str || `${Math.floor(c.sleep_mins / 60)}h ${c.sleep_mins % 60}m`) : (c.sleep_str || c.sleep || ''));
  window.selectOnePagerTraining(c.training_type || 'REST', false);
  setVal('op-notes', c.notes || c.class_attended || '');
  setVal('op-daily-note', c.mindset_win || '');

  const wtBadge = document.getElementById('op-morning-weight-badge');
  const wtSub = document.getElementById('op-morning-weight-sub');
  const rollPill = document.getElementById('op-rolling-wt-pill');
  const rollWt = ov.rolling_7d_weight_kg || prof.start_weight_kg;
  if (rollPill && rollWt) {
    rollPill.textContent = `7-Day Avg: ${Number(rollWt).toFixed(1)} kg`;
  }
  if (wtBadge) {
    wtBadge.textContent = hasMorningWt ? `✅ Logged ${Number(c.weight_kg).toFixed(1)} kg` : 'Fasted AM';
    wtBadge.className = 'badge ' + (hasMorningWt ? 'badge-green' : 'badge-blue');
  }
  if (wtSub) {
    wtSub.textContent = hasMorningWt
      ? `✅ Morning weight saved (${Number(c.weight_kg).toFixed(1)} kg${c.weigh_time ? ' · ' + c.weigh_time : ''}). End-of-day stats can be synced & submitted tonight.`
      : 'Log your scale weight first thing in the morning — End-of-Day stats can be synced & submitted tonight.';
    wtSub.style.color = hasMorningWt ? 'var(--green)' : '#94a3b8';
  }

  renderMobileDailyWeekStrip();
  wireOnePagerLiveSummaryInputs();
  renderOnePagerDailyPhotosAndWhatsApp();
  renderOnePagerWeekly();
}

function getActiveWeekRowsWithNotes(sheetOverride) {
  const ov = (typeof STATE !== 'undefined' && STATE.overview) || {};
  const sheet = sheetOverride || window._lastLoadedWeekSheet || ov.current_week_sheet || {};
  const rows = Array.isArray(sheet.rows) ? sheet.rows : [];
  const vault = typeof window.getBrowserCheckinsVault === 'function' ? window.getBrowserCheckinsVault() : {};
  const vaultMap = {};
  (vault.daily_checkins || []).forEach(v => {
    if (v && v.date) vaultMap[String(v.date).slice(0, 10)] = v;
  });

  return rows.map(r => {
    const dStr = String(r.date || '').slice(0, 10);
    const v = vaultMap[dStr] || {};
    const isToday = dStr === ((typeof STATE !== 'undefined' && STATE.date) || '');
    const liveWorkout = isToday ? (document.getElementById('op-notes')?.value ?? '') : '';
    const liveDaily = isToday ? (document.getElementById('op-daily-note')?.value ?? '') : '';

    let workoutNote = String(
      (isToday && liveWorkout !== '' ? liveWorkout : '') ||
      r.workout_note ||
      v.notes ||
      v.class_attended ||
      r.class_attended ||
      ''
    ).trim();
    if (!workoutNote && r.notes && !String(r.notes).includes(' · 📝 ') && !String(r.notes).startsWith('📝 ')) {
      workoutNote = String(r.notes).trim();
    } else if (!workoutNote && r.notes && String(r.notes).includes(' · 📝 ')) {
      workoutNote = String(r.notes).split(' · 📝 ')[0].trim();
    }

    let dailyNote = String(
      (isToday && liveDaily !== '' ? liveDaily : '') ||
      r.daily_note ||
      r.mindset_win ||
      v.mindset_win ||
      ''
    ).trim();
    if (!dailyNote && r.notes && String(r.notes).includes(' · 📝 ')) {
      dailyNote = String(r.notes).split(' · 📝 ').slice(1).join(' · 📝 ').trim();
    } else if (!dailyNote && r.notes && String(r.notes).startsWith('📝 ')) {
      dailyNote = String(r.notes).slice(2).trim();
    }

    const trainingType = String(
      (isToday && document.getElementById('op-training')?.value) ||
      r.training_type ||
      v.training_type ||
      'REST'
    ).toUpperCase();

    return {
      date: dStr,
      day_name: r.day_name || getWeekdayNameForDate(dStr),
      day_short: r.day_short || (r.day_name || getWeekdayNameForDate(dStr)).slice(0, 3),
      training_type: trainingType,
      workout_note: workoutNote,
      daily_note: dailyNote,
      steps: r.steps || v.steps || 0,
      weight_kg: r.weight_kg ?? v.weight_kg ?? null,
    };
  });
}

function renderWeeklyWorkoutsAndDailyNotesContext(sheetOverride) {
  const enrichedRows = getActiveWeekRowsWithNotes(sheetOverride);
  const activeRows = enrichedRows.filter(
    r => (r.training_type && r.training_type !== 'REST') || r.workout_note || r.daily_note
  );

  const buildFeedHtml = (compact) => {
    if (!activeRows.length) {
      return `<div style="background:rgba(15,22,18,0.7);border:1px dashed var(--border);border-radius:10px;padding:0.5rem 0.65rem;font-size:0.74rem;color:#94a3b8;text-align:left">
        📝 <strong>Workouts &amp; Daily Notes Context:</strong> No daily notes or workouts logged for this week yet. Add a note on the daily screen and it will appear here next to your workouts for easy weekly review.
      </div>`;
    }
    const itemsHtml = activeRows.map(r => {
      const tBadgeBg = r.training_type === 'REST' ? 'rgba(148,163,184,0.15)' : 'rgba(61,255,79,0.16)';
      const tBadgeColor = r.training_type === 'REST' ? '#cbd5e1' : 'var(--green)';
      const workoutLabel = r.workout_note
        ? `<span style="color:#e2e8f0;font-weight:700">${r.workout_note}</span>`
        : `<span style="color:#64748b;font-style:italic">${r.training_type === 'REST' ? 'Rest day' : r.training_type}</span>`;
      const dailyNoteHtml = r.daily_note
        ? `<span style="color:#fde68a;background:rgba(251,191,36,0.12);border:1px solid rgba(251,191,36,0.3);border-radius:6px;padding:1px 6px;font-weight:600">📝 ${r.daily_note}</span>`
        : '';
      return `<div onclick="loadOverview('${r.date}')" style="display:flex;align-items:baseline;justify-content:space-between;gap:8px;flex-wrap:wrap;padding:0.32rem 0.45rem;border-radius:7px;background:rgba(255,255,255,0.02);border:1px solid rgba(255,255,255,0.05);cursor:pointer;text-align:left" title="Tap to view/edit ${r.day_name} (${r.date})">
        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;min-width:0;flex:1">
          <span style="font-size:0.7rem;font-weight:900;color:#fff;min-width:32px">${r.day_short}</span>
          <span style="font-size:0.63rem;font-weight:800;padding:1px 6px;border-radius:99px;background:${tBadgeBg};color:${tBadgeColor}">${r.training_type}</span>
          <span style="font-size:0.74rem">${workoutLabel}</span>
          ${dailyNoteHtml}
        </div>
      </div>`;
    }).join('');

    return `<div style="background:#08100b;border:1px solid rgba(61,255,79,0.3);border-radius:10px;padding:${compact ? '0.5rem 0.6rem' : '0.6rem 0.75rem'};text-align:left">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:0.35rem">
        <span style="font-size:0.72rem;font-weight:900;color:var(--green);letter-spacing:0.03em">🏋️ WORKOUTS &amp; 📝 DAILY NOTES THIS WEEK (${activeRows.length}d)</span>
        <span style="font-size:0.64rem;color:#94a3b8">Tap any day to edit</span>
      </div>
      <div style="display:flex;flex-direction:column;gap:4px">${itemsHtml}</div>
    </div>`;
  };

  const mobileRollupEl = document.getElementById('op-weekly-notes-rollup');
  if (mobileRollupEl) mobileRollupEl.innerHTML = buildFeedHtml(true);

  const mobileWeeklyReviewEl = document.getElementById('op-wk-daily-notes-review');
  if (mobileWeeklyReviewEl) mobileWeeklyReviewEl.innerHTML = buildFeedHtml(false);

  const desktopWeeklyReviewEl = document.getElementById('desktop-wk-daily-notes-review');
  if (desktopWeeklyReviewEl) desktopWeeklyReviewEl.innerHTML = buildFeedHtml(false);
}

window.appendDailyNotesToWeeklyWriteup = function(targetTextareaId) {
  const rows = getActiveWeekRowsWithNotes().filter(
    r => (r.training_type && r.training_type !== 'REST') || r.workout_note || r.daily_note
  );
  if (!rows.length) {
    showToast('ℹ️ No daily workouts or notes logged for this week yet.');
    return;
  }
  const summaryLines = rows.map(r => {
    const parts = [];
    if (r.workout_note) {
      parts.push(`${r.training_type}: ${r.workout_note}`);
    } else if (r.training_type && r.training_type !== 'REST') {
      parts.push(r.training_type);
    }
    if (r.daily_note) {
      parts.push(`📝 ${r.daily_note}`);
    }
    return `${r.day_short}: ${parts.join(' · ')}`;
  });
  const block = summaryLines.join('\n');

  const ids = targetTextareaId ? [targetTextareaId] : ['op-wk-comments', 'wk-challenger-comments'];
  ids.forEach(id => {
    const el = document.getElementById(id);
    if (!el) return;
    const curr = el.value.trim();
    el.value = curr ? `${curr}\n\n${block}` : block;
  });
  if (typeof window.renderWeeklyCheckinCardCanvas === 'function') {
    window.renderWeeklyCheckinCardCanvas();
  }
  showToast('📝 Inserted this week\'s workouts & daily notes into your weekly write-up!');
};

window.saveMorningWeightOnly = async function(weightInputId, timeInputId) {
  const curDate = (typeof STATE !== 'undefined' && STATE.date) || new Date().toISOString().slice(0, 10);
  const wEl = document.getElementById(weightInputId || 'op-weight') || document.getElementById('in-weight');
  const tEl = timeInputId ? document.getElementById(timeInputId) : document.getElementById('in-weigh-time');
  const rawVal = wEl ? wEl.value.trim() : '';
  const numVal = parseFloat(rawVal);
  if (!rawVal || isNaN(numVal) || numVal <= 0) {
    showToast('⚠️ Enter your morning weight (kg) first.');
    if (wEl) wEl.focus();
    return;
  }
  const now = new Date();
  const defaultTime = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  const weighTime = (tEl && tEl.value) ? tEl.value : defaultTime;
  const saveBtn = window.setButtonBusy(document.getElementById('op-save-weight-btn'), '⏳ Saving...');
  try {
    await window.postCheckinUpdate(
      { date: curDate, weight_kg: numVal, weigh_time: weighTime },
      `⚖️ Morning weight saved (${numVal.toFixed(1)} kg)`
    );
    await refreshProgressSummary();
    renderOnePagerViews();
    window.clearButtonBusy(saveBtn, `✅ Saved ${numVal.toFixed(1)} kg`);
  } catch (e) {
    window.clearButtonBusy(saveBtn);
  }
};

function renderOnePagerWeekly() {
  const ov = (typeof STATE !== 'undefined' && STATE.overview) || {};
  const sheet = ov.current_week_sheet || {};
  const avgs = sheet.averages || {};
  const rows = sheet.rows || [];
  const wk = getActiveSheetWeek();
  const sel = document.getElementById('op-week-select');
  if (sel) sel.value = String(wk);
  const wkObj = ((window.PROGRESS_SUMMARY && window.PROGRESS_SUMMARY.weeks) || []).find(w => Number(w.week_num) === wk) || {};
  const subRow = ((window.PROGRESS_SUMMARY && window.PROGRESS_SUMMARY.weekly_submissions) || []).find(s => Number(s.week_num) === wk) || {};
  const savedComments = wkObj.challenger_comments || subRow.challenger_comments || '';
  const opCommentsEl = document.getElementById('op-wk-comments');
  if (opCommentsEl && document.activeElement !== opCommentsEl) {
    opCommentsEl.value = savedComments;
  }
  const deskCommentsEl = document.getElementById('wk-challenger-comments');
  if (deskCommentsEl && document.activeElement !== deskCommentsEl) {
    deskCommentsEl.value = savedComments;
  }

  const avgWt = avgs.avg_weight_kg || wkObj.avg_weight_kg;
  const avgSteps = avgs.avg_steps ?? wkObj.avg_steps ?? 0;
  const avgCals = avgs.avg_calories ?? wkObj.avg_calories ?? 0;
  const avgProt = avgs.avg_protein_g ?? wkObj.avg_protein_g ?? 0;
  const daysLogged = avgs.days_logged ?? wkObj.days_logged ?? 0;

  const setTxt = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
  setTxt('op-wk-wt', avgWt ? `${Number(avgWt).toFixed(1)}kg` : '—');
  setTxt('op-wk-steps', Number(avgSteps).toLocaleString());
  setTxt('op-wk-cals', String(avgCals));
  setTxt('op-wk-prot', `${avgProt}g`);
  setTxt('op-rollup-days-badge', `${daysLogged} / 7 Days Logged`);
  renderWeeklyWorkoutsAndDailyNotesContext(sheet);

  const stripEl = document.getElementById('op-weekly-days-strip');
  if (stripEl && rows.length) {
    stripEl.innerHTML = rows.map(r => {
      const hasData = Boolean(r.weight_kg || r.steps || r.calories || r.protein_g || (r.notes && r.notes.trim()) || (r.mindset_win && r.mindset_win.trim()));
      const isSelected = r.date === STATE.date;
      const shortDay = r.day_short || (r.day_name || '').slice(0, 3);
      return `<button type="button" onclick="loadOverview('${r.date}')" style="padding:0.35rem 0.15rem;border-radius:8px;cursor:pointer;background:${isSelected ? 'rgba(61,255,79,0.22)' : (hasData ? 'rgba(61,255,79,0.08)' : 'var(--surface-2)')};border:1.5px solid ${isSelected ? 'var(--green)' : (hasData ? 'rgba(61,255,79,0.4)' : 'var(--border)')};color:#fff;text-align:center">
        <div style="font-size:0.65rem;font-weight:800;color:${hasData ? 'var(--green)' : 'var(--muted)'}">${shortDay}</div>
        <div style="font-size:0.75rem;font-weight:900;margin-top:1px">${hasData ? '✓' : '·'}</div>
      </button>`;
    }).join('');
  }

  const opPhotosEl = document.getElementById('op-wk-photos');
  if (opPhotosEl) {
    const photos = (ov && ov.progress_photos) || (window.PROGRESS_SUMMARY && window.PROGRESS_SUMMARY.photos) || [];
    const poses = ['Side', 'Front', 'Back'];
    const { baselineWk, latestWk } = _getBestCompareWeeks(photos);
    const slotsHtml = poses.map(pose => {
      const rec = _findPhotoForWeekAndPose(photos, wk, pose);
      return `<div style="background:var(--surface-2);border:1px solid ${rec ? 'var(--green)' : 'var(--border)'};border-radius:10px;padding:0.45rem;text-align:center">
        <div style="font-size:0.72rem;font-weight:800;margin-bottom:4px">${rec ? '✅' : '📷'} ${pose}</div>
        ${rec && rec.photo_data_url
          ? `<img src="${rec.photo_data_url}" onclick="openPhotoCompareModal('${pose}')" style="width:100%;height:110px;object-fit:contain;background:#070a08;border-radius:7px;margin-bottom:5px;border:1px solid var(--green);cursor:zoom-in"/>`
          : `<div style="height:110px;border-radius:7px;border:1px dashed var(--border);display:flex;align-items:center;justify-content:center;font-size:0.68rem;color:var(--muted);margin-bottom:5px">No ${pose}</div>`}
        <div style="display:flex;gap:4px;justify-content:center">
          <label class="btn btn-green btn-sm" style="cursor:pointer;padding:0.25rem 0.5rem;font-size:0.68rem">
            📤 ${rec ? 'Replace' : 'Upload'} (${wk === 0 ? 'Start' : 'Wk ' + wk})
            <input type="file" accept="image/*,.heic,.heif,.HEIC,.HEIF" style="display:none" onchange="handlePoseFileSelect(event, ${wk}, '${pose}')"/>
          </label>
          ${rec ? `<button type="button" class="btn btn-sm" style="padding:0.2rem 0.4rem;font-size:0.65rem" onclick="openPhotoCompareModal('${pose}')">⛶</button>` : ''}
          ${rec ? `<button type="button" class="btn btn-sm" style="padding:0.2rem 0.4rem;font-size:0.65rem;color:#fca5a5" onclick="deletePosePhoto(${wk}, '${pose}')">🗑️</button>` : ''}
        </div>
      </div>`;
    }).join('');

    const cmpPose = window._photoCompareState?.pose === 'ALL' ? 'Side' : (window._photoCompareState?.pose || 'Side');
    const pBase = _findPhotoForWeekAndPose(photos, baselineWk, cmpPose);
    const pLatest = _findPhotoForWeekAndPose(photos, latestWk, cmpPose);
    const deltaBadge = _buildWeightDeltaBadgeHtml(baselineWk, latestWk, pBase, pLatest);

    opPhotosEl.innerHTML = slotsHtml + `
      <div style="grid-column:1 / -1;background:#08100b;border:1.5px solid rgba(61,255,79,0.4);border-radius:12px;padding:0.6rem;margin-top:0.25rem">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:0.45rem">
          <span style="font-size:0.76rem;font-weight:900;color:#fff">🔍 Week 0 (Start) vs Latest (Week ${latestWk}) · ${cmpPose}</span>
          ${deltaBadge}
          <div style="display:flex;gap:5px;flex-wrap:wrap">
            <button type="button" class="btn btn-green btn-sm" style="padding:0.25rem 0.6rem;font-size:0.68rem;font-weight:900" onclick="downloadWeek0VsLatestPhotosPng('ALL', this)">📸 Download Wk 0 vs Latest PNG</button>
            <button type="button" class="btn btn-sm" style="padding:0.25rem 0.6rem;font-size:0.68rem;font-weight:900" onclick="selectWeek1VsLatestCompare();openPhotoCompareModal('${cmpPose}')">⛶ Full-Screen</button>
          </div>
        </div>
        <div style="display:flex;gap:5px;margin-bottom:0.45rem;flex-wrap:wrap">
          ${poses.map(pKey => `<button type="button" class="btn btn-sm ${cmpPose === pKey ? 'btn-green' : ''}" style="padding:2px 8px;font-size:0.68rem" onclick="setPhotoComparePose('${pKey}');renderOnePagerWeekly()">🧍 ${pKey}</button>`).join('')}
        </div>
        <div class="grid-2" style="gap:0.5rem">
          <div onclick="selectWeek1VsLatestCompare();openPhotoCompareModal('${cmpPose}')" style="background:#050806;border:1px solid rgba(61,255,79,0.35);border-radius:8px;padding:0.35rem;text-align:center;cursor:zoom-in">
            <div style="font-size:0.68rem;font-weight:800;color:var(--green);margin-bottom:3px">Week 0 (Start) · ${cmpPose}</div>
            ${pBase && pBase.photo_data_url
              ? `<img src="${pBase.photo_data_url}" style="width:100%;height:175px;object-fit:contain;border-radius:6px;background:#030504"/>`
              : `<div style="height:175px;display:flex;align-items:center;justify-content:center;font-size:0.68rem;color:var(--muted)">No Wk 0 ${cmpPose}</div>`}
          </div>
          <div onclick="selectWeek1VsLatestCompare();openPhotoCompareModal('${cmpPose}')" style="background:#050806;border:1px solid rgba(61,255,79,0.35);border-radius:8px;padding:0.35rem;text-align:center;cursor:zoom-in">
            <div style="font-size:0.68rem;font-weight:800;color:var(--green);margin-bottom:3px">Latest (Week ${latestWk}) · ${cmpPose}</div>
            ${pLatest && pLatest.photo_data_url
              ? `<img src="${pLatest.photo_data_url}" style="width:100%;height:175px;object-fit:contain;border-radius:6px;background:#030504"/>`
              : `<div style="height:175px;display:flex;align-items:center;justify-content:center;font-size:0.68rem;color:var(--muted)">No Wk ${latestWk} ${cmpPose}</div>`}
          </div>
        </div>
      </div>
    `;
  }
}

window.downloadCoachChrisExcel = async function(triggerBtn) {
  const wk = getActiveSheetWeek();
  const btn = window.setButtonBusy(triggerBtn, '⏳ Building Coach Chris Excel...');
  try {
    showToast('📊 Generating Coach Chris Excel (.xlsx) with your daily check-ins, weekly averages & workouts...');
    const url = `/api/challenge/export/excel?week_num=${encodeURIComponent(wk)}`;
    const res = await fetch(url);
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const blob = await res.blob();
    const disp = res.headers.get('Content-Disposition') || '';
    const match = disp.match(/filename="?([^";]+)"?/i);
    const profName = ((STATE.overview && STATE.overview.profile && STATE.overview.profile.client_name) || 'Challenger').replace(/\s+/g, '_');
    const filename = (match && match[1]) || `${profName}_CS_Fitness_Week_${wk || 1}_CheckIn.xlsx`;

    const blobUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = blobUrl;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(blobUrl), 5000);

    window.clearButtonBusy(btn, '✅ Excel Downloaded!');
    showToast(`📊 Downloaded ${filename} — ready to send to Coach Chris!`);
  } catch (err) {
    window.clearButtonBusy(btn);
    // Fallback direct navigation download for mobile browsers
    window.location.href = `/api/challenge/export/excel?week_num=${encodeURIComponent(wk)}`;
  }
};

window.importCoachChrisExcel = async function(event) {
  const file = event.target?.files?.[0];
  if (!file) return;
  const labelBtn = event.target?.closest('label');
  window.setButtonBusy(labelBtn, '⏳ Importing Excel...');
  try {
    showToast(`📥 Importing ${file.name}...`);
    const fd = new FormData();
    fd.append('file', file, file.name);
    const res = await fetch('/api/challenge/import/excel', {
      method: 'POST',
      body: fd,
    });
    const data = await res.json();
    if (data.ok) {
      await loadOverview(STATE.date);
      await refreshProgressSummary();
      if (typeof window.loadWeekSheet === 'function') {
        await window.loadWeekSheet(getActiveSheetWeek());
      }
      window.clearButtonBusy(labelBtn, '✅ Excel Imported!');
      showToast(`📥 Imported ${data.imported_days || 0} day(s) & ${data.imported_workouts || 0} workout(s) from ${file.name}!`);
    } else {
      window.clearButtonBusy(labelBtn);
      showToast(`⚠️ Import failed: ${data.error || 'Invalid Excel file'}`);
    }
  } catch (err) {
    window.clearButtonBusy(labelBtn);
    showToast('⚠️ Failed to import Excel file.');
  } finally {
    if (event.target) event.target.value = '';
  }
};

window.saveOnePagerDaily = async function(withPng) {
  if (_onePagerAutoSaveTimer) {
    clearTimeout(_onePagerAutoSaveTimer);
    _onePagerAutoSaveTimer = null;
  }
  const curDate = (typeof STATE !== 'undefined' && STATE.date) || new Date().toISOString().slice(0, 10);
  const dayName = getWeekdayNameForDate(curDate);
  const submitBtn = window.setButtonBusy(document.getElementById('op-submit-btn'), `⏳ Saving ${dayName}...`);
  try {
    try { localStorage.removeItem(getDraftVaultKey(curDate)); } catch (e) {}
    const wtVal = document.getElementById('op-weight')?.value?.trim() || '';
    const stepsVal = document.getElementById('op-steps')?.value?.trim() || '';
    const calsVal = document.getElementById('op-cals')?.value?.trim() || '';
    const protVal = document.getElementById('op-prot')?.value?.trim() || '';
    const waterVal = document.getElementById('op-water')?.value?.trim() || '';
    const sleepVal = document.getElementById('op-sleep')?.value?.trim() || '';
    const payload = {
      date: curDate,
      training_type: document.getElementById('op-training')?.value || 'REST',
      notes: document.getElementById('op-notes')?.value || '',
      mindset_win: document.getElementById('op-daily-note')?.value || '',
    };
    if (wtVal !== '') payload.weight_kg = parseFloat(wtVal);
    if (stepsVal !== '') payload.steps = parseInt(stepsVal, 10);
    if (calsVal !== '') payload.calories = parseInt(calsVal, 10);
    if (protVal !== '') payload.protein_g = parseInt(protVal, 10);
    if (waterVal !== '') payload.water_l = parseFloat(waterVal);
    if (sleepVal !== '') payload.sleep = sleepVal;
    await window.postCheckinUpdate(payload, `${dayName} saved`);
    await refreshProgressSummary();
    renderOnePagerViews();

    const banner = document.getElementById('op-save-banner');
    const bannerTitle = document.getElementById('op-save-banner-title');
    const bannerSub = document.getElementById('op-save-banner-sub');
    if (banner) {
      banner.setAttribute('data-saved-date', curDate);
      banner.style.display = 'block';
    }
    if (bannerTitle) {
      bannerTitle.textContent = `✅ ${dayName} saved`;
    }
    const sheet = (STATE.overview && STATE.overview.current_week_sheet) || {};
    const daysLogged = (sheet.averages && sheet.averages.days_logged) || 1;
    if (bannerSub) {
      bannerSub.textContent = `Your ${dayName} stats are saved and collated into your Weekly Round-Up below (${daysLogged}/7 days logged this week).`;
    }
    window.clearButtonBusy(submitBtn, `✅ ${dayName} saved!`);
    if (withPng) await window.downloadInstagramScoreboardPng();
  } catch (err) {
    window.clearButtonBusy(submitBtn);
  }
};

window.changeOnePagerWeek = async function(val) {
  const ciSel = document.getElementById('ci-week-select');
  if (ciSel) ciSel.value = String(val);
  if (typeof window.loadWeekSheet === 'function') await window.loadWeekSheet(val);
  renderOnePagerWeekly();
};

window.saveOnePagerWeekly = async function(action) {
  const cm = document.getElementById('op-wk-comments')?.value || '';
  const wkCm = document.getElementById('wk-challenger-comments');
  if (wkCm) wkCm.value = cm;
  await window.submitWeeklyCheckinInApp();
  if (action === 'png') await window.downloadWeeklyCheckinPng();
  if (action === 'tg') await window.sendWeeklyTelegram();
};

window.updateChallengerTopNav = function(activeKey) {
  const pillMap = {
    daily: 'nav-pill-daily',
    checkin: 'nav-pill-checkin',
    workouts: 'nav-pill-workouts',
    integrations: 'nav-pill-settings'
  };
  Object.entries(pillMap).forEach(([k, id]) => {
    const el = document.getElementById(id);
    if (el) el.className = (k === activeKey) ? 'btn btn-green btn-sm' : 'btn btn-sm';
  });
};

window.openDesktopTab = function(tabName) {
  const target = tabName || 'checkin';
  window.setOnePagerMode('full');
  if (typeof window.switchTab === 'function') {
    window.switchTab(target);
  }
  window.updateChallengerTopNav(target);
};

window.setOnePagerMode = function(mode) {
  const dView = document.getElementById('onepager-daily-view');
  const wView = document.getElementById('onepager-weekly-view');
  const topHeader = document.querySelector('.top-header');
  const weekStrip = document.getElementById('hdr-week-strip');
  const modeBar = document.getElementById('mobile-onepager-bar');
  const tabs = document.getElementById('main-tabs');
  const panels = document.querySelectorAll('.tab-panel');

  // Always keep legacy stacked desktop headers hidden so the Challenger app stays clean & mobile-first
  if (topHeader) topHeader.style.display = 'none';
  if (weekStrip) weekStrip.style.display = 'none';
  if (modeBar) modeBar.style.display = 'none';
  if (tabs) tabs.style.display = 'none';

  if (mode === 'daily') {
    panels.forEach(p => { p.style.display = 'none'; });
    if (wView) wView.style.display = 'none';
    if (dView) dView.style.display = 'block';
    window.updateChallengerTopNav('daily');
    renderOnePagerViews();
  } else if (mode === 'weekly') {
    panels.forEach(p => { p.style.display = 'none'; });
    if (dView) dView.style.display = 'none';
    if (wView) wView.style.display = 'block';
    window.updateChallengerTopNav('checkin');
    renderOnePagerViews();
  } else {
    if (dView) dView.style.display = 'none';
    if (wView) wView.style.display = 'none';
    panels.forEach(p => { p.style.display = ''; });
  }
};

if (window.location.search.includes('mode=desktop') || window.location.search.includes('mode=full') || window.location.search.includes('mode=checkin')) {
  setTimeout(() => window.openDesktopTab('checkin'), 120);
} else if (window.location.search.includes('mode=settings')) {
  setTimeout(() => window.openDesktopTab('integrations'), 120);
} else if (window.location.search.includes('mode=weekly')) {
  setTimeout(() => window.setOnePagerMode('weekly'), 120);
} else {
  // Mobile-first default: open the clean, cleared-screen Daily Update view (with 1-click switch to Desktop Weekly Check-In & Settings)
  setTimeout(() => window.setOnePagerMode('daily'), 120);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => {
    setTimeout(initRealDataAndProgress, 100);
  });
} else {
  initRealDataAndProgress();
}

window.loadCohortBlocks = async function() {
  try {
    const res = await fetch('/api/challenge/blocks');
    const data = await res.json();
    if (!data.ok) return;
    const authBtn = document.getElementById('hdr-auth-btn');
    if (authBtn && data.active_profile) {
      authBtn.textContent = `👤 ${data.active_profile.client_name} · Sign In / Block`;
    }
    const box = document.getElementById('cohort-blocks-manager-box');
    if (!box) return;
    const blocks = data.blocks || [];
    const activeBlock = blocks.find(b => b.status === 'Active') || blocks[0];
    const upcomingBlock = blocks.find(b => b.status === 'Upcoming') || blocks[blocks.length - 1];
    box.innerHTML = `
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:0.6rem;margin-bottom:0.85rem">
        ${blocks.map(b => `
          <div style="padding:0.65rem;border-radius:10px;background:var(--surface-2);border:1px solid ${b.status === 'Active' ? 'var(--green)' : 'var(--border)'}">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:0.35rem;margin-bottom:0.3rem">
              <strong style="font-size:0.8rem;color:#fff">${b.name}</strong>
              <span class="badge ${b.status === 'Active' ? 'badge-green' : b.status === 'Upcoming' ? 'badge-blue' : 'badge-amber'}">${b.status}</span>
            </div>
            <div style="font-size:0.71rem;color:#cbd5e1;margin-bottom:0.25rem">
              🗓️ Pre-Coach: <strong>${b.pre_coaching_date}</strong> · Wk 1–8: <strong>${b.start_date} → ${b.end_date}</strong>
            </div>
            <div style="font-size:0.68rem;color:var(--muted);margin-bottom:0.4rem">
              ⏸️ Gap / Break: ${b.gap_weeks_after || 2} wk(s) · ${b.notes || ''}
            </div>
            <div style="display:flex;justify-content:space-between;align-items:center;gap:0.35rem;flex-wrap:wrap">
              <span class="badge badge-green">🎟️ Code: ${b.invite_code} (${b.member_count || 0}/${b.max_members || 40})</span>
              <button class="btn btn-sm" onclick="copyBlockInvite('${b.invite_code}')">📋 Copy Invite URL</button>
            </div>
            ${(b.members && b.members.length) ? `
              <div style="margin-top:0.45rem;padding-top:0.4rem;border-top:1px solid var(--border);font-size:0.7rem;color:#cbd5e1">
                ${b.members.map(m => `
                  <span style="display:inline-flex;align-items:center;gap:0.25rem;background:#080b09;border:1px solid var(--border);border-radius:6px;padding:0.15rem 0.4rem;margin:0.1rem">
                    <strong>${m.client_name}</strong> ${m.is_returning_block ? '🔁14k' : '🆕10k'}
                    <button class="btn btn-sm" style="padding:0.05rem 0.3rem;font-size:0.62rem" onclick="quickSwitchChallenger(${m.profile_id})">View</button>
                  </span>
                `).join('')}
              </div>
            ` : ''}
          </div>
        `).join('')}
      </div>

      <div class="grid-2" style="margin-bottom:0.5rem">
        <div style="padding:0.65rem;border-radius:10px;background:#080b09;border:1px solid var(--border)">
          <div style="font-size:0.78rem;font-weight:800;color:var(--green);margin-bottom:0.45rem">➕ Create New 8-Week Cohort Block</div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:0.4rem;margin-bottom:0.45rem">
            <input type="text" id="new-block-name" placeholder="e.g. Block 4 · Autumn 2027" style="font-size:0.74rem" />
            <input type="date" id="new-block-start" value="2027-08-16" title="Week 1 Monday Start Date" style="font-size:0.74rem" />
            <input type="text" id="new-block-code" placeholder="Invite Code (e.g. CS-AUG2027)" style="font-size:0.74rem" />
            <select id="new-block-status" style="font-size:0.74rem">
              <option value="Upcoming">Upcoming</option>
              <option value="Active">Active</option>
            </select>
          </div>
          <button class="btn btn-green btn-sm" onclick="createNewCohortBlock()">🗓️ Create 8-Week Block</button>
        </div>

        <div style="padding:0.65rem;border-radius:10px;background:#080b09;border:1px solid var(--border)">
          <div style="font-size:0.78rem;font-weight:800;color:var(--blue);margin-bottom:0.45rem">🔁 Rollover Returning Members to Next Block</div>
          <p style="font-size:0.7rem;color:var(--muted);margin-bottom:0.45rem">
            Carries continuing members into the next 8-week cohort block and automatically upgrades their step target to <strong>14,000 steps/day</strong>.
          </p>
          <div style="display:grid;grid-template-columns:1fr 1fr auto;gap:0.35rem;align-items:center">
            <select id="roll-from-block" style="font-size:0.72rem">
              ${blocks.map(b => `<option value="${b.id}" ${activeBlock && b.id === activeBlock.id ? 'selected' : ''}>From: ${b.name}</option>`).join('')}
            </select>
            <select id="roll-to-block" style="font-size:0.72rem">
              ${blocks.map(b => `<option value="${b.id}" ${upcomingBlock && b.id === upcomingBlock.id ? 'selected' : ''}>To: ${b.name}</option>`).join('')}
            </select>
            <button class="btn btn-green btn-sm" onclick="rolloverBlockMembers()">🔁 Rollover</button>
          </div>
          <div style="margin-top:0.45rem;font-size:0.68rem;color:var(--muted)">
            💳 <strong>Signup / Payment Form Webhook:</strong> <code>POST /api/challenge/blocks/webhook/enroll</code> (auto-creates challenger + sets invite code).
          </div>
        </div>
      </div>
    `;
  } catch (e) {
    console.warn('loadCohortBlocks error:', e);
  }
};

window.copyBlockInvite = function(code) {
  const url = `${window.location.origin}/challenge/login?code=${encodeURIComponent(code)}`;
  if (navigator.clipboard) navigator.clipboard.writeText(url);
  showToast(`📋 Copied Invite Link: ${url}`);
};

window.createNewCohortBlock = async function() {
  const name = document.getElementById('new-block-name')?.value || 'New 8-Week Block';
  const start_date = document.getElementById('new-block-start')?.value || '2027-08-16';
  const invite_code = document.getElementById('new-block-code')?.value || '';
  const status = document.getElementById('new-block-status')?.value || 'Upcoming';
  const res = await fetch('/api/challenge/blocks', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, start_date, invite_code, status })
  });
  const data = await res.json();
  if (data.ok) {
    showToast(`✅ Created ${data.block.name} (${data.block.invite_code})`);
    loadCohortBlocks();
  }
};

window.rolloverBlockMembers = async function() {
  const from_block_id = Number(document.getElementById('roll-from-block')?.value || 0);
  const to_block_id = Number(document.getElementById('roll-to-block')?.value || 0);
  const res = await fetch('/api/challenge/blocks/rollover', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ from_block_id, to_block_id })
  });
  const data = await res.json();
  if (data.ok) {
    showToast(`🔁 Rolled over ${data.rolled_over_count} member(s) into next block (14k steps/day)!`);
    loadCohortBlocks();
    if (typeof loadCohortBoard === 'function') loadCohortBoard();
  }
};

window.quickSwitchChallenger = async function(profileId) {
  const res = await fetch('/api/challenge/auth/switch-user', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ profile_id: profileId })
  });
  const data = await res.json();
  if (data.ok) {
    showToast(`👤 Switched active challenger to ${data.client_name}`);
    if (typeof loadOverview === 'function') await loadOverview(STATE.date);
    await refreshProgressSummary();
  }
};

window.exportChallengerBackupJson = async function() {
  const res = await fetch('/api/challenge/backup/export');
  const data = await res.json();
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `cs-fitness-backup-${(data.client_name || 'user').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.json`;
  a.click();
  showToast('💾 Downloaded full challenger backup JSON!');
};

window.importChallengerBackupJson = async function(event) {
  const file = event.target?.files?.[0];
  if (!file) return;
  const text = await file.text();
  const payload = JSON.parse(text);
  const res = await fetch('/api/challenge/backup/import', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const data = await res.json();
  if (data.ok) {
    showToast(`✅ Restored ${data.restored.daily_checkins} check-ins & ${data.restored.daily_activities} activities!`);
    if (typeof loadOverview === 'function') await loadOverview(STATE.date);
    await refreshProgressSummary();
  }
};

window.syncMyAccountStatus = async function() {
  try {
    const res = await fetch('/api/challenge/auth/status');
    const data = await res.json();
    if (!data.ok) return;
    const authBtn = document.getElementById('hdr-auth-btn');
    if (authBtn && data.client_name) {
      authBtn.textContent = `👤 ${data.client_name}${data.username ? ' (@' + data.username + ')' : ''}`;
    }
    const emailInput = document.getElementById('my-acct-email');
    if (emailInput && data.email && document.activeElement !== emailInput) {
      emailInput.value = data.email;
    }
    const acctEmailEl = document.getElementById('acct-email-input');
    if (acctEmailEl && document.activeElement !== acctEmailEl) {
      acctEmailEl.value = data.email || '';
    }
    const acctUserEl = document.getElementById('acct-username-input');
    if (acctUserEl && document.activeElement !== acctUserEl) {
      acctUserEl.value = data.username || '';
    }
    const verBadge = document.getElementById('acct-email-verified-badge');
    const resendBtn = document.getElementById('btn-resend-verify-email');
    if (verBadge) {
      if (data.email_verified) {
        verBadge.textContent = '✅ Email Verified';
        verBadge.className = 'badge badge-green';
        if (resendBtn) resendBtn.style.display = 'none';
      } else if (data.email) {
        verBadge.textContent = '📧 Pending Email Verification';
        verBadge.className = 'badge badge-amber';
        if (resendBtn) resendBtn.style.display = 'inline-flex';
      } else {
        verBadge.textContent = 'Add Email to Verify';
        verBadge.className = 'badge badge-blue';
        if (resendBtn) resendBtn.style.display = 'none';
      }
    }
    const roleBadge = document.getElementById('my-acct-role-badge');
    const isAdmin = data.role === 'admin';
    if (roleBadge) {
      roleBadge.textContent = isAdmin ? '🛡️ Admin / Coach' : 'Challenger';
      roleBadge.className = isAdmin ? 'badge badge-green' : 'badge badge-blue';
    }
    const hdrAdminBtn = document.getElementById('hdr-admin-btn');
    if (hdrAdminBtn) hdrAdminBtn.style.display = isAdmin ? 'inline-flex' : 'none';
    const callout = document.getElementById('admin-portal-callout');
    if (callout) callout.style.display = isAdmin ? 'block' : 'none';
  } catch (e) {}
};

window.saveMyAccountDetails = async function() {
  const email = document.getElementById('acct-email-input')?.value?.trim() || '';
  const username = document.getElementById('acct-username-input')?.value?.trim() || '';
  const statusMsg = document.getElementById('acct-verify-status-msg');
  const res = await fetch('/api/challenge/auth/update-account', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, username })
  });
  const data = await res.json();
  if (!data.ok) {
    showToast(`⚠️ ${data.error || 'Could not update account'}`);
    return;
  }
  showToast('✅ Updated Email & Username!');
  if (statusMsg && data.verification_url && !data.email_verified) {
    statusMsg.innerHTML = `📧 Verification link ready: <a href="${data.verification_url}" style="color:var(--green);font-weight:800">Click to verify ${data.email}</a>`;
  }
  await window.syncMyAccountStatus();
};

window.resendMyVerificationEmail = async function() {
  const email = document.getElementById('acct-email-input')?.value?.trim() || '';
  const statusMsg = document.getElementById('acct-verify-status-msg');
  const res = await fetch('/api/challenge/auth/resend-verification', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email })
  });
  const data = await res.json();
  if (!data.ok) {
    showToast(`⚠️ ${data.error || 'Could not send verification email'}`);
    return;
  }
  if (statusMsg && data.verification_url) {
    statusMsg.innerHTML = `${data.email_sent ? '📧 Sent to inbox! Or click: ' : '📧 Click to verify now: '}<a href="${data.verification_url}" style="color:var(--green);font-weight:800">✅ Verify ${data.email}</a>`;
  }
  showToast('📧 Verification link sent & ready!');
};

window.saveMyAccountSettings = async function() {
  const email = document.getElementById('my-acct-email')?.value?.trim() || '';
  const new_password = document.getElementById('my-acct-new-pw')?.value || '';
  if (!email && !new_password) {
    showToast('Enter an email address or new password to save');
    return;
  }
  if (new_password && new_password.length >= 4) {
    const res = await fetch('/api/challenge/auth/set-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, new_password })
    });
    const d = await res.json();
    if (!d.ok) {
      showToast(`⚠️ ${d.error || 'Could not update password'}`);
      return;
    }
    document.getElementById('my-acct-new-pw').value = '';
    showToast('✅ Saved email & password!');
  } else if (email) {
    const st = await (await fetch('/api/challenge/auth/status')).json();
    await fetch('/api/challenge/admin/update-admin-account', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ profile_id: st.profile_id, email, role: st.role || 'challenger' })
    });
    showToast('✅ Saved email address!');
  }
  await window.syncMyAccountStatus();
};

setTimeout(() => { window.syncMyAccountStatus(); }, 300);



