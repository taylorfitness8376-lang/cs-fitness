// Run with: node 8-week-app/tests/test_hyrox_tv_days.js
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const source = fs.readFileSync('8-week-app/templates/hyrox_tv.html', 'utf8');
const start = source.indexOf('    function getEntryDayNumber(');
const end = source.indexOf('    function setDayFilter(', start);
assert(start >= 0 && end > start);
class FixedDate extends Date {
  constructor(...args) { super(...(args.length ? args : ['2026-12-20T12:00:00Z'])); }
}
const ctx = {Date: FixedDate, selectedDayFilter: 'auto', tvState: null};
vm.runInNewContext(source.slice(start, end), ctx);
assert.equal(ctx.getEntryDayNumber({heat_id: 1, heat_day_number: 1, division: 'women_open'}), 1);
assert.equal(ctx.getEntryDayNumber({heat_id: 2, heat_day_number: 2, division: 'men_open'}), 2);
ctx.tvState = {racing_entries: [], event: {num_days: 1, end_date: '2026-12-20'}};
assert.equal(ctx.getEffectiveDayNumber(), 1);
ctx.tvState.event.num_days = 2;
assert.equal(ctx.getEffectiveDayNumber(), 2);
console.log('HYROX TV day selection passed');
