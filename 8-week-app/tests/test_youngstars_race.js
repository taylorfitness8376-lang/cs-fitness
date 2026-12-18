// Run with: node 8-week-app/tests/test_youngstars_race.js
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

class Element {
  constructor(tag = 'div') {
    this.tagName = tag;
    this.children = [];
    this.dataset = {};
    this.value = '';
    this.hidden = false;
    this.disabled = false;
    this.textContent = '';
  }
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.children = children; }
}

const source = fs.readFileSync('8-week-app/static/youngstars_race.js', 'utf8');
const tick = () => new Promise(resolve => setImmediate(resolve));
function racer(status = 'scheduled', count = 11) {
  return {
    id: 1, name: 'Test Racer', age_group: '8-9', category: 'girls', status,
    started_ms: status === 'scheduled' ? null : 1000, total_ms: status === 'finished' ? 11000 : null,
    completed: status === 'finished' ? count : 0,
    stages: Array.from({length: count}, (_, i) => ({
      kind: i === 0 ? 'run' : 'station', label: `Stage ${i + 1}`,
      duration_ms: status === 'finished' ? 1000 : null,
      completed_ms: status === 'finished' ? 2000 + i * 1000 : null
    }))
  };
}
async function screen(page, athlete) {
  const elements = {};
  const intervals = [];
  const requests = [];
  const document = {
    body: {dataset: {page}},
    getElementById(id) { return elements[id] ||= new Element(); },
    createElement(tag) { return new Element(tag); },
    querySelectorAll() { return []; }
  };
  const state = {athlete};
  async function fetch(url, options = {}) {
    requests.push({url, options});
    let data;
    if (url.endsWith('/events')) data = [{id: 5, name: 'Event', event_date: '2027-01-15'}];
    else if (url.endsWith('/events/5')) data = {server_time_ms: Date.now(), entries: [state.athlete]};
    else if (url.endsWith('/start')) { state.athlete = racer('racing', athlete.stages.length); data = state.athlete; }
    else if (url.endsWith('/advance')) {
      state.athlete.completed++;
      state.athlete.stages[0].duration_ms = 1000;
      state.athlete.stages[0].completed_ms = 2000;
      data = state.athlete;
    } else throw new Error(`Unexpected request: ${url}`);
    return {ok: true, headers: {get: () => 'application/json'}, json: async () => data};
  }
  // Select elements set their value when their first option is appended.
  const select = document.getElementById('event');
  select.append = function (...options) {
    Element.prototype.append.call(this, ...options);
    if (!this.value && options.length) this.value = String(options[0].value);
  };
  const context = {document, fetch, window: {confirm: () => true}, location: {search: ''},
    URLSearchParams, Date, setInterval: fn => intervals.push(fn)};
  vm.runInNewContext(source, context);
  await tick(); await tick();
  return {elements, intervals, requests, state};
}

async function main() {
  const timing = await screen('timing', racer());
  timing.elements.roster.children[0].onclick();
  assert.equal(timing.elements['timer-name'].textContent, 'Test Racer');
  assert.equal(timing.elements['timer-progress'].textContent, '0 / 11 STAGES COMPLETE');
  timing.elements['timer-action'].onclick();
  await tick(); await tick();
  assert.equal(timing.elements['timer-action'].textContent, '✓ COMPLETE STAGE');
  timing.elements['timer-action'].onclick();
  await tick(); await tick();
  const request = timing.requests.find(r => r.url.endsWith('/advance'));
  assert.equal(JSON.parse(request.options.body).expected_stage, 0);
  assert.equal(timing.elements['timer-current'].textContent, 'Stage 2');
  timing.intervals[1]();
  await tick(); await tick();
  assert.equal(timing.elements['timer-name'].textContent, 'Test Racer');
  assert.equal(timing.elements['selector-view'].hidden, true);

  const live = await screen('live', racer('racing', 10));
  assert.equal(live.elements['live-count'].textContent, '1 LIVE');
  assert.equal(live.elements['live-racers'].children[0].children.at(-1).children.length, 10);

  const results = await screen('finishers', racer('finished', 16));
  results.elements['result-list'].children[0].onclick();
  assert.equal(results.elements['certificate-name'].textContent, 'Test Racer');
  assert.equal(results.elements['certificate-time'].textContent, '00:11');
  assert.equal(results.elements['certificate-totals'].textContent, 'RUN 00:01  ·  STATIONS 00:15');
  assert.equal(results.elements['finisher-certificate'].hidden, false);
  console.log('Youngstars screen behavior passed');
}
main().catch(error => { console.error(error); process.exitCode = 1; });
