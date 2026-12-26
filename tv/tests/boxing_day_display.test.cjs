const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const workout = JSON.parse(fs.readFileSync(
  path.join(__dirname, '../../data/cs_performance_import_boxing_day.json'), 'utf8'))[0];

function display(initial = workout) {
  const html = fs.readFileSync(path.join(__dirname, '../templates/display.html'), 'utf8');
  const script = html.match(/<script>([\s\S]*?)<\/script>/)[1]
    .replace(/const INITIAL_SESSION = .*;/, `const INITIAL_SESSION = ${JSON.stringify(initial)};`);
  const root = {innerHTML: ''};
  const listeners = {};
  const context = vm.createContext({
    Date,
    document: {
      getElementById(id) { return id === 'root' ? root : {classList: {remove() {}}, style: {}}; },
      addEventListener(type, handler) { listeners[type] = handler; },
    },
    localStorage: {getItem() { return null; }, setItem() {}},
    setInterval() {}, setTimeout() {}, clearTimeout() {},
    fetch() { return new Promise(() => {}); },
    navigator: {},
  });
  vm.runInContext(script, context);
  return {
    html: () => root.innerHTML,
    render(data) { context.render(data); },
    key(key, keyCode) {
      let prevented = false;
      listeners.keydown?.({key, keyCode, preventDefault() { prevented = true; }});
      return prevented;
    },
    click(step) {
      listeners.click?.({target: {closest() {
        return {disabled: false, dataset: {phaseStep: String(step)}};
      }}});
    },
  };
}

test('Boxing Day opens on a six-station page, highlighting shared burpees and calories', () => {
  const screen = display();
  assert.match(screen.html(), /PHASE 1/);
  assert.equal((screen.html().match(/class="station-card/g) || []).length, 6);
  assert.match(screen.html(), /48 minutes of work/);
  assert.match(screen.html(), /all three do the burpees together/);
  assert.match(screen.html(), /Total calories across all 6 stations/);
  assert.doesNotMatch(screen.html(), /Barbell Shoulder Press/);
  assert.match(screen.html(), /data-phase-step="1"/);
});

test('large page arrows show the ordered chipper, team totals and exact swap sequence', () => {
  const screen = display();
  screen.click(1);
  assert.match(screen.html(), /PHASE 2/);
  assert.match(screen.html(), /TEAM TOTALS/);
  const positions = workout.blocks.find(b => b.label === 'Phase 2').exercises.map(e => {
    return screen.html().indexOf(`>${e.name}<`);
  });
  assert.ok(positions.every(p => p >= 0));
  assert.deepEqual([...positions].sort((a, b) => a - b), positions);
  assert.match(screen.html(), /200 m/);
  assert.match(screen.html(), /200 cal/);
  assert.match(screen.html(), /1 km/);
  assert.match(screen.html(), /1,400 m/);
  for (const step of workout.blocks.find(b => b.label === 'Swap sequence').exercises) {
    assert.ok(screen.html().includes(step.name));
  }
  screen.click(-1);
  assert.match(screen.html(), /PHASE 1/);
});

test('remote arrows and legacy key codes work without mouse focus; polls keep the selected phase', () => {
  const screen = display();
  assert.equal(screen.key('ArrowRight'), true);
  assert.match(screen.html(), /PHASE 2/);
  screen.render({...workout, coach_notes: 'Updated coach notes'});
  assert.match(screen.html(), /PHASE 2/);
  assert.match(screen.html(), /Updated coach notes/);
  screen.key(undefined, 37);
  assert.match(screen.html(), /PHASE 1/);
  screen.key('Enter');
  assert.match(screen.html(), /PHASE 2/);
  screen.key('ArrowRight');
  assert.match(screen.html(), /PHASE 2/);
});

test('normal sessions keep their original grid and key behavior, and reset Boxing Day to page 1', () => {
  const screen = display();
  screen.click(1);
  const normal = {
    name: 'Regular strength session', session_type: 'strength',
    blocks: [{label: 'A', focus: 'Strength', exercises: [{name: 'Squat', sets_reps: '5x5'}]}],
  };
  screen.render(normal);
  assert.match(screen.html(), /class="blocks"/);
  assert.doesNotMatch(screen.html(), /data-phase-step/);
  assert.equal(screen.key('ArrowRight'), false);
  screen.render(workout);
  assert.match(screen.html(), /PHASE 1/);
});

test('workout names and instructions are escaped on both pages', () => {
  const changed = JSON.parse(JSON.stringify(workout));
  changed.coach_notes = '<img src=x onerror=alert(1)>';
  changed.blocks[2].exercises[0].name = '<script>alert(1)</script>';
  const screen = display(changed);
  assert.match(screen.html(), /&lt;img/);
  screen.click(1);
  assert.match(screen.html(), /&lt;script&gt;/);
  assert.doesNotMatch(screen.html(), /<script>/);
});

test('a standard cardio CMS save can relabel blocks and clear hidden codes without breaking the pages', () => {
  const saved = JSON.parse(JSON.stringify(workout));
  saved.blocks.forEach((block, i) => {
    block.label = String.fromCharCode(65 + i);
    block.exercises.forEach(ex => { ex.code = ''; });
  });
  const screen = display(saved);
  assert.match(screen.html(), /PHASE 1/);
  assert.match(screen.html(), /class="station-number">6</);
  assert.match(screen.html(), /<strong>Score<\/strong>/);
  screen.click(1);
  assert.match(screen.html(), /class="chipper-number">12</);
  assert.match(screen.html(), /<strong>3<\/strong>Rest/);
});

test('removing swap instructions in the CMS still allows both page arrows to work', () => {
  const edited = JSON.parse(JSON.stringify(workout));
  edited.coach_notes = 'Teams of 2';
  edited.blocks[0].exercises.splice(4);
  edited.blocks[1].focus = '4 stations x 8 minutes = 32 minutes of work';
  edited.blocks[1].exercises = [];
  edited.blocks[2].exercises.pop();
  edited.blocks[2].exercises.forEach(ex => { ex.sets_reps = '100'; });
  edited.blocks.splice(4, 1);
  edited.blocks.forEach((block, i) => { block.label = String.fromCharCode(65 + i); });
  const screen = display(edited);
  assert.match(screen.html(), /Teams of 2/);
  assert.equal((screen.html().match(/class="station-card/g) || []).length, 4);
  assert.doesNotThrow(() => screen.click(1));
  assert.match(screen.html(), /PHASE 2/);
  assert.equal((screen.html().match(/class="chipper-item"/g) || []).length, 11);
  assert.match(screen.html(), /1,400 m/);
  assert.doesNotMatch(screen.html(), /Partner 2 finishes/);
  screen.click(-1);
  assert.match(screen.html(), /PHASE 1/);
});

test('key codes still work when Samsung reports an unidentified remote key', () => {
  const screen = display();
  assert.equal(screen.key('Unidentified', 39), true);
  assert.match(screen.html(), /PHASE 2/);
  assert.equal(screen.key('Unidentified', 37), true);
  assert.match(screen.html(), /PHASE 1/);
  assert.equal(screen.key('Unidentified', 13), true);
  assert.match(screen.html(), /PHASE 2/);
});
