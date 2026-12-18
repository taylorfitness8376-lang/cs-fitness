'use strict';

const page = document.body.dataset.page;
const $ = id => document.getElementById(id);
const eventSelect = $('event');
const errorBox = $('error');
let entries = [];
let selectedId = null;
let certificateId = null;
let serverOffset = 0;
let busy = false;
let refreshSequence = 0;

async function api(url, data) {
  const response = await fetch(url, data === undefined ? {} : {
    method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(data)
  });
  if (!response.ok) {
    let message = `Request failed (${response.status}).`;
    if (response.headers.get('content-type')?.includes('application/json')) {
      const body = await response.json();
      message = body.error || message;
    }
    throw new Error(message);
  }
  if (!response.headers.get('content-type')?.includes('application/json')) {
    throw new Error('Your session may have expired. Please sign in again.');
  }
  return response.json();
}

function showError(error) { errorBox.textContent = error.message || String(error); }
function node(tag, text, cls) {
  const el = document.createElement(tag);
  if (text !== null) el.textContent = text;
  if (cls) el.className = cls;
  return el;
}
function clock(ms) {
  const seconds = Math.floor(Math.max(0, ms) / 1000);
  const hours = Math.floor(seconds / 3600);
  const mins = Math.floor(seconds / 60) % 60;
  return `${hours ? `${hours}:` : ''}${String(mins).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
}
function category(e) { return `${e.age_group} years · ${e.category}`; }
function elapsed(e) {
  return e.status === 'finished' ? e.total_ms : e.started_ms === null ? 0 : Date.now() + serverOffset - e.started_ms;
}
function stageElapsed(e) {
  if (e.status !== 'racing') return 0;
  const last = e.completed ? e.stages[e.completed - 1].completed_ms : e.started_ms;
  return Date.now() + serverOffset - last;
}
function totals(e) {
  return e.stages.reduce((sum, stage) => {
    if (stage.duration_ms !== null) sum[stage.kind] += stage.duration_ms;
    return sum;
  }, {run: 0, station: 0});
}
function totalsText(e) {
  const sum = totals(e);
  return `RUN ${clock(sum.run)}  ·  STATIONS ${clock(sum.station)}`;
}
function links() {
  document.querySelectorAll('[data-screen]').forEach(link => {
    link.href = `/hyrox/youngstars/${link.dataset.screen}${eventSelect.value ? `?event=${encodeURIComponent(eventSelect.value)}` : ''}`;
  });
}
function stageRows(container, e) {
  container.replaceChildren();
  e.stages.forEach((stage, index) => {
    const row = node('div', null, `stage-row${index === e.completed && e.status === 'racing' ? ' current' : ''}`);
    row.append(node('span', stage.label), node('span', stage.duration_ms === null ? (index === e.completed && e.status === 'racing' ? 'LIVE' : '—') : clock(stage.duration_ms)));
    container.append(row);
  });
}
function makeRow(e, click) {
  const button = node('button', null, page === 'finishers' ? 'result-row' : 'roster-row');
  button.type = 'button';
  const detail = node('span', null);
  detail.append(node('strong', e.name), node('span', `${category(e)} · ${e.status}`, 'row-meta'));
  button.append(detail, node('span', e.status === 'finished' ? clock(e.total_ms) : '›', 'row-time'));
  button.onclick = click;
  return button;
}
function renderRoster() {
  const search = $('athlete-search').value.trim().toLowerCase();
  const matches = entries.filter(e => e.name.toLowerCase().includes(search));
  $('roster').replaceChildren();
  if (!matches.length) $('roster').append(node('p', 'No athletes found for this event.', 'empty'));
  matches.forEach(e => $('roster').append(makeRow(e, () => { selectedId = e.id; renderTimer(); })));
}
function renderTimer() {
  const e = entries.find(entry => entry.id === selectedId);
  $('selector-view').hidden = !!e;
  $('timer-view').hidden = !e;
  if (!e) { renderRoster(); return; }
  $('timer-name').textContent = e.name;
  $('timer-category').textContent = category(e);
  $('timer-status').textContent = e.status.toUpperCase();
  $('timer-progress').textContent = `${e.completed} / ${e.stages.length} STAGES COMPLETE`;
  $('timer-current').textContent = e.status === 'finished' ? 'Race complete!' : e.stages[e.completed].label;
  $('timer-next').textContent = e.status === 'scheduled' ? 'Ready to start' :
    e.status === 'finished' ? totalsText(e) :
    e.stages[e.completed + 1] ? `UP NEXT: ${e.stages[e.completed + 1].label}` : 'Final stage · finish after this';
  const action = $('timer-action');
  action.textContent = e.status === 'scheduled' ? '▶ START RACE' :
    e.status === 'finished' ? '✓ FINISHED' :
    e.completed === e.stages.length - 1 ? '🏁 FINISH RACE' : '✓ COMPLETE STAGE';
  action.disabled = busy || e.status === 'finished';
  $('timer-undo').disabled = busy || e.completed === 0;
  stageRows($('timer-stages'), e);
  updateClocks();
}
function renderLive() {
  const racing = entries.filter(e => e.status === 'racing');
  const other = entries.filter(e => e.status !== 'racing');
  $('live-count').textContent = `${racing.length} LIVE`;
  $('live-racers').replaceChildren();
  if (!racing.length) $('live-racers').append(node('p', 'No athletes racing right now.', 'empty'));
  racing.forEach(e => {
    const card = node('article', null, 'race-card');
    const clocks = node('div', null, 'live-clocks');
    [['RACE TIME', 'race'], ['CURRENT STAGE', 'stage']].forEach(([label, type]) => {
      const box = node('div', null);
      const value = node('strong', '00:00');
      value.dataset.clock = type;
      value.dataset.entry = e.id;
      box.append(node('small', label), value);
      clocks.append(box);
    });
    const stages = node('div', null);
    stageRows(stages, e);
    card.append(node('span', category(e).toUpperCase(), 'eyebrow'), node('h3', e.name),
      node('div', `LIVE · STAGE ${e.completed + 1} / ${e.stages.length}`, 'pill'), clocks,
      node('p', e.stages[e.completed].label, 'current-callout'),
      node('p', `Completed splits · ${totalsText(e)}`, 'totals'), stages);
    $('live-racers').append(card);
  });
  $('start-list').replaceChildren();
  if (!other.length) $('start-list').append(node('p', 'No scheduled or finished athletes.', 'empty'));
  other.forEach(e => {
    const row = node('div', null, 'stage-row');
    row.append(node('span', `${e.name} · ${category(e)}`),
      node('span', e.status === 'finished' ? `FINISHED · ${clock(e.total_ms)}` : 'SCHEDULED'));
    $('start-list').append(row);
  });
  updateClocks();
}
function renderFinishers() {
  const finished = entries.filter(e => e.status === 'finished').sort((a, b) => a.total_ms - b.total_ms);
  $('result-list').replaceChildren();
  if (!finished.length) $('result-list').append(node('p', 'No finished athletes yet.', 'empty'));
  finished.forEach(e => $('result-list').append(makeRow(e, () => { certificateId = e.id; renderFinishers(); })));
  const chosen = finished.find(e => e.id === certificateId);
  $('finisher-results').hidden = !!chosen;
  $('finisher-certificate').hidden = !chosen;
  if (chosen) {
    $('certificate-name').textContent = chosen.name;
    $('certificate-category').textContent = category(chosen).toUpperCase();
    $('certificate-time').textContent = clock(chosen.total_ms);
    $('certificate-totals').textContent = totalsText(chosen);
  }
}
function render() {
  if (page === 'timing') renderTimer();
  else if (page === 'live') renderLive();
  else renderFinishers();
}
function updateClocks() {
  if (page === 'timing') {
    const e = entries.find(entry => entry.id === selectedId);
    if (e) {
      $('clock-total').textContent = clock(elapsed(e));
      $('clock-stage').textContent = clock(stageElapsed(e));
    }
  } else if (page === 'live') {
    document.querySelectorAll('[data-clock]').forEach(el => {
      const e = entries.find(entry => entry.id === Number(el.dataset.entry));
      if (e) el.textContent = clock(el.dataset.clock === 'race' ? elapsed(e) : stageElapsed(e));
    });
  }
}
async function refresh() {
  const eventId = eventSelect.value;
  const sequence = ++refreshSequence;
  if (!eventId) { entries = []; render(); return; }
  const sent = Date.now();
  const state = await api(`/api/hyrox/youngstars/events/${eventId}`);
  const received = Date.now();
  if (sequence !== refreshSequence || eventSelect.value !== eventId || busy) return;
  serverOffset = state.server_time_ms - (sent + received) / 2;
  entries = state.entries;
  render();
}
async function timingAction(command) {
  const e = entries.find(entry => entry.id === selectedId);
  if (!e || busy) return;
  if (command === 'undo' && !window.confirm('Undo the most recently completed stage?')) return;
  busy = true;
  ++refreshSequence;
  renderTimer();
  let actionError;
  try {
    await api(`/api/hyrox/youngstars/entries/${e.id}/${command}`, {expected_stage: e.completed});
    errorBox.textContent = '';
  } catch (error) { actionError = error; }
  finally {
    busy = false;
    try { await refresh(); } catch (error) { showError(error); }
    if (actionError) showError(actionError);
  }
}
eventSelect.onchange = () => {
  selectedId = null; certificateId = null; entries = [];
  links(); render();
  refresh().catch(showError);
};
if (page === 'timing') {
  $('athlete-search').oninput = renderRoster;
  $('switch-athlete').onclick = () => { selectedId = null; renderTimer(); };
  $('timer-action').onclick = () => {
    const e = entries.find(entry => entry.id === selectedId);
    if (e) timingAction(e.status === 'scheduled' ? 'start' : 'advance');
  };
  $('timer-undo').onclick = () => timingAction('undo');
} else if (page === 'finishers') {
  $('back-results').onclick = () => { certificateId = null; renderFinishers(); };
}
async function init() {
  const events = await api('/api/hyrox/youngstars/events');
  eventSelect.replaceChildren();
  if (!events.length) {
    const option = node('option', 'Create an event in the console first');
    option.value = '';
    eventSelect.append(option);
  }
  events.forEach(event => {
    const option = node('option', `${event.name} · ${event.event_date}`);
    option.value = event.id;
    eventSelect.append(option);
  });
  const requested = new URLSearchParams(location.search).get('event');
  if (events.some(event => String(event.id) === requested)) eventSelect.value = requested;
  links();
  await refresh();
}
init().catch(showError);
setInterval(updateClocks, 250);
setInterval(() => { if (!busy) refresh().catch(showError); }, 2000);
