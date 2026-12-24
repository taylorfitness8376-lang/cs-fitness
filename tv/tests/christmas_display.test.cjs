const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function displayAt(instant) {
  const html = fs.readFileSync(path.join(__dirname, '../templates/display.html'), 'utf8');
  const script = html.match(/<script id="christmas-theme">([\s\S]*?)<\/script>/);
  assert.ok(script, 'The TV must load its date-controlled Christmas theme');
  let now = instant;
  let tick;
  const classes = new Set();
  const snow = {children: [], appendChild(node) { this.children.push(node); }};
  class Clock extends Date {
    constructor(...args) { super(...(args.length ? args : [now])); }
  }
  vm.runInNewContext(script[1], {
    Date: Clock,
    document: {
      body: {classList: {toggle(name, on) { on ? classes.add(name) : classes.delete(name); }}},
      getElementById() { return snow; },
      createElement() { return {style: {setProperty() {}}}; },
    },
    setInterval(callback) { tick = callback; },
  });
  return {
    active: () => classes.has('christmas-theme'),
    flakes: () => snow.children.length,
    advance(instant) { now = instant; tick(); },
  };
}

test('Christmas decoration is limited to 18–31 December 2026 in UK time', () => {
  for (const [instant, active] of [
    ['2026-12-17T23:59:59Z', false],
    ['2026-12-18T00:00:00Z', true],
    ['2026-12-25T12:00:00Z', true],
    ['2026-12-28T00:30:00+02:00', true],
    ['2026-12-28T00:00:00Z', true],
    ['2026-12-31T23:59:59Z', true],
    ['2027-01-01T00:30:00+02:00', true],
    ['2027-01-01T00:00:00Z', false],
    ['2027-12-25T12:00:00Z', false],
  ]) {
    assert.equal(displayAt(instant).active(), active, instant);
  }
});

test('a TV left running turns the theme on and off without reloading', () => {
  const display = displayAt('2026-12-17T23:59:00Z');
  assert.equal(display.flakes(), 0);
  display.advance('2026-12-18T00:00:00Z');
  assert.equal(display.active(), true);
  assert.equal(display.flakes(), 0);
  display.advance('2026-12-25T12:00:00Z');
  assert.equal(display.flakes(), 0);
  display.advance('2026-12-31T23:59:00Z');
  assert.equal(display.active(), true);
  display.advance('2027-01-01T00:00:00Z');
  assert.equal(display.active(), false);
});

test('Christmas Day renders the requested greeting instead of workout or generic recovery advice', () => {
  const html = fs.readFileSync(path.join(__dirname, '../templates/display.html'), 'utf8');
  const week = JSON.parse(fs.readFileSync(path.join(__dirname, '../../data/cs_performance_import_week_dec21.json'), 'utf8'));
  const christmas = week.find(day => day.calendar_date === '2026-12-25');
  const script = html.match(/<script>([\s\S]*?)<\/script>/)[1]
    .replace(/const INITIAL_SESSION = .*;/, `const INITIAL_SESSION = ${JSON.stringify(christmas)};`);
  const root = {innerHTML: ''};
  const badge = {classList: {remove() {}}, style: {}};
  vm.runInNewContext(script, {
    Date,
    document: {
      getElementById(id) { return id === 'root' ? root : badge; },
      addEventListener() {},
    },
    localStorage: {getItem() { return null; }, setItem() {}},
    setInterval() {}, setTimeout() {}, clearTimeout() {},
    fetch() { return new Promise(() => {}); },
    navigator: {},
  });
  assert.ok(root.innerHTML.includes('Merry Christmas ya filthy animals'));
  assert.ok(root.innerHTML.includes('class="santa-hat"'));
  assert.ok(root.innerHTML.includes('class="logo-snow" aria-hidden="true"'));
  assert.equal((root.innerHTML.match(/class="logo-flake"/g) || []).length, 8);
  assert.ok(root.innerHTML.includes('No workout today.'));
  assert.ok(!root.innerHTML.includes('3.5L'));
  assert.ok(!root.innerHTML.includes('class="exercise"'));
});
