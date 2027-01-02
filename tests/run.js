// Headless browser tests. Needs Playwright: node tests/run.js [filter]
// Each test gets its own browser context and a mocked native store, so they
// run in parallel. Any request to an outside host fails the test.
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert');
const ROOT = path.join(__dirname, '..', process.env.APP_DIR || 'www');
const KEY = 'ironPlanData_v3', SAFETY = 'foundryPreRebuild_v1';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png' };
const DAY = 86400000, iso = ago => new Date(Date.now() - ago).toISOString();

// A blob as the old version would have saved it, with every kind of plan edit.
function legacy(extra){
  return Object.assign({
    planKey: 'gym2', updatedAt: iso(DAY), lastDay: 0, bests: { 'Leg Press': { e1rm: 98, weight: 70, reps: 12 } },
    sessions: [
      { date: iso(3 * DAY), day: 'Gym A', plan: 'gym2', volume: 100, lifts: { 'Leg Press': { sets: [{ w: 70, r: 12, rpe: 8 }, { w: 70, r: 12 }, { w: 70, r: 12 }], note: 'felt good' }, 'Seated Cable Row': { sets: [{ w: 45, r: 12 }], note: '' } } },
      { date: iso(10 * DAY), day: 'Gym B', plan: 'gym2', lifts: { 'Leg Extension': [{ w: 50, r: 12 }] } }
    ],
    cardioSessions: [{ date: iso(4 * DAY), activity: 'Concept2 RowErg', minutes: 20, distance: 4100, calories: null, rpe: 7, notes: '' }],
    bodyweights: [{ date: iso(DAY), kg: 80 }], photos: [{ id: 'p1', data: 'abc' }],
    overrides: { 'gym2|0|1': 'Converging Chest Press' }, hiddenExercises: { 'gym2|0|3': true },
    dayOrder: { 'gym2|0': [2, 0, 1, 3, 4] }, setCounts: { 'gym2|0|b0': 4 },
    customExercises: { 'gym2|0': [{ id: 'custom-1', name: 'Inner Thigh', target: '3 x 12', muscle: 'legs' }] },
    machineSetups: { 'Leg Press': 'Seat 4' }, drafts: {}, settings: { units: 'kg', restSeconds: 60, notifyRest: true, progressionIncrement: 2, passcodeEnabled: true, passcodeHash: 'x' }
  }, extra);
}

const tests = {};
const names = s => s.plan.days[0].exercises.map(e => e.name);

tests['migration keeps everything and applies plan edits'] = async t => {
  const old = legacy(), raw = JSON.stringify(old);
  await t.open({ local: raw, native: raw });
  const s = await t.state();
  assert.deepStrictEqual(names(s), ['Seated Cable Row', 'Leg Press', 'Converging Chest Press', 'Cable Triceps Pushdown', 'Inner Thigh']);
  assert.strictEqual(s.plan.days[0].exercises[1].sets, 4);
  assert.strictEqual(s.sessions.length, 2);
  assert.strictEqual(s.sessions[0].lifts['Leg Press'].sets[0].rpe, 8);
  assert.strictEqual(s.sessions[1].lifts['Leg Extension'].sets[0].w, 50);
  for(const k of ['cardioSessions', 'bodyweights', 'photos', 'overrides', 'bests', 'machineSetups']) assert.deepStrictEqual(s[k], old[k], k);
  assert.strictEqual(t.native[SAFETY], raw);
  await t.reload();
  assert.deepStrictEqual((await t.state()).plan, s.plan);
  assert.strictEqual(t.native[SAFETY], raw);
  assert.match(await t.text(), /Gym B/);           // the day after the last Gym A
};

tests['log, reload mid-session, resume, finish: one session, every set'] = async t => {
  await t.open({ local: JSON.stringify(legacy()) });
  await t.tap('otherDay'); await t.tap('start');
  await t.log(2);
  await t.tap('step', '[data-w=r][data-d="1"]');
  await t.page.waitForTimeout(350);
  const before = (await t.state()).active;
  await t.reload();
  assert.match(await t.text(), /2 sets saved/);
  assert.deepStrictEqual((await t.state()).active.cursor, before.cursor);
  assert.deepStrictEqual((await t.state()).active.entry, before.entry);
  await t.tap('resume');
  await t.log(30);
  await t.page.waitForSelector('.finished');
  let s = await t.state();
  assert.strictEqual(s.active, null);
  assert.strictEqual(s.sessions.length, 3);
  const n = Object.values(s.sessions[0].lifts).reduce((a, l) => a + l.sets.length, 0);
  assert.strictEqual(n, 3 + 4 + 3 + 3 + 3);
  assert.match(await t.text(), /16/);
  await t.reload();
  s = await t.state();
  assert.strictEqual(s.sessions.length, 3);
  assert.strictEqual(s.active, null);
};

tests['every logged set is in both stores at once'] = async t => {
  await t.open({ local: JSON.stringify(legacy()) });
  await t.tap('start'); await t.log(1, { keepRest: true });
  const count = raw => JSON.parse(raw).active.exercises[0].sets.length;
  assert.strictEqual(count(await t.page.evaluate(k => localStorage.getItem(k), KEY)), 1);
  assert.strictEqual(count(t.native[KEY]), 1);
};

tests['evicted localStorage comes back from native, mid-session'] = async t => {
  await t.open({ local: JSON.stringify(legacy()) });
  await t.tap('start'); await t.log(2);
  await t.page.evaluate(() => localStorage.clear());
  // pagehide would rewrite localStorage, which a killed app never gets to do
  await t.reload({ evict: true });
  assert.match(await t.text(), /2 sets saved/);
  assert.strictEqual((await t.state()).sessions.length, 2);
};

tests['newest copy wins when the two differ'] = async t => {
  await t.open({ local: JSON.stringify(legacy({ updatedAt: iso(DAY), sessions: [] })), native: JSON.stringify(legacy({ updatedAt: iso(1000) })) });
  assert.strictEqual((await t.state()).sessions.length, 2);
};

tests['unreadable data is never overwritten'] = async t => {
  await t.open({ local: '{"sessions":[{"da', native: null });
  assert.match(await t.text(), /could not read your saved data/);
  assert.strictEqual(await t.page.evaluate(k => localStorage.getItem(k), KEY), '{"sessions":[{"da');
  await t.open({ local: null, native: JSON.stringify(legacy()), failGet: true });
  assert.match(await t.text(), /could not read your saved data/);
  assert.strictEqual((JSON.parse(t.native[KEY])).sessions.length, 2);
};

tests['no safety copy means no migration'] = async t => {
  const raw = JSON.stringify(legacy());
  await t.open({ local: raw, native: raw, failSet: true });
  assert.match(await t.text(), /could not read your saved data/);
  assert.strictEqual(await t.page.evaluate(k => localStorage.getItem(k), KEY), raw);
};

tests['discard asks, keeps by default, then clears for good'] = async t => {
  await t.open({ local: JSON.stringify(legacy()) });
  await t.tap('start'); await t.log(1); await t.tap('leave');
  await t.tap('discard');
  assert.match(await t.sheet(), /Discard 1 set/);
  await t.tap('confirmYes');
  assert.ok((await t.state()).active);
  await t.tap('discard'); await t.tap('closeSheet');
  const s = await t.state();
  assert.strictEqual(s.active, null);
  assert.strictEqual(s.sessions.length, 2);
  await t.reload();
  assert.match(await t.text(), /Start/);
};

tests['yesterday: save keeps the date, no resume'] = async t => {
  await t.open({ local: JSON.stringify(legacy()) });
  await t.tap('start'); await t.log(1); await t.tap('leave');
  const when = iso(30 * 3600000);
  await t.patch(s => { s.active.savedAt = s.active.startedAt = when; });
  assert.strictEqual(await t.page.locator('[data-a=resume]').count(), 0);
  await t.tap('finish');
  const s = await t.state();
  assert.strictEqual(s.sessions.length, 3);
  assert.strictEqual(s.sessions[0].date, when);
};

tests['a session crossing midnight can be resumed'] = async t => {
  await t.open({ local: JSON.stringify(legacy()), now: '2027-01-05T23:50:00' });
  await t.tap('start'); await t.log(1);
  await t.reload({ now: '2027-01-06T00:20:00' });
  assert.strictEqual(await t.page.locator('[data-a=resume]').count(), 1);
  await t.reload({ now: '2027-01-06T09:00:00' });
  assert.strictEqual(await t.page.locator('[data-a=resume]').count(), 0);
};

tests['double taps never log twice or finish twice'] = async t => {
  await t.open({ local: JSON.stringify(legacy()) });
  await t.tap('otherDay'); await t.tap('start'); await t.page.waitForTimeout(500);
  await t.page.evaluate(() => { for(let i = 0; i < 4; i++) document.querySelector('.foot button').click(); });
  assert.strictEqual((await t.state()).active.exercises[0].sets.length, 1);
  await t.tap('leave');
  const id = (await t.state()).active.id;
  await t.page.evaluate(() => { const b = document.querySelector('[data-a=finish]'); b.click(); b.click(); });
  await t.page.evaluate(() => { const saved = JSON.parse(JSON.stringify(state.sessions[0])); state.active = { id: saved.id, savedAt: saved.date, exercises: [{ name: 'X', sets: [{ w: 1, r: 1 }] }] }; finishSession(); saveState(); });
  const s = await t.state();
  assert.strictEqual(s.sessions.filter(x => x.id === id).length, 1);
  assert.strictEqual(s.sessions.length, 3);
};

tests['swap, skip, add, and set count keep logged sets across a reload'] = async t => {
  await t.open({ local: JSON.stringify(legacy()) });
  await t.tap('otherDay'); await t.tap('start'); await t.log(2);
  const first = (await t.state()).active.exercises[0];
  await t.tap('change'); await t.tap('swap');
  await t.page.fill('#q', 'lat pull'); await t.tap('pick');
  let a = (await t.state()).active;
  assert.strictEqual(a.exercises[0].name, first.name);
  assert.strictEqual(a.exercises[0].sets.length, 2);
  assert.strictEqual(a.exercises[1].setCount, 1);
  assert.strictEqual(a.cursor.exId, a.exercises[1].id);
  await t.tap('openEx', `[data-id="${a.exercises[2].id}"]`);
  await t.tap('sets', '[data-d="1"]'); await t.tap('skipEx');
  await t.tap('addToday'); await t.page.fill('#q', 'My odd lift'); await t.tap('pick');
  await t.reload(); await t.tap('resume');
  a = (await t.state()).active;
  assert.strictEqual(a.exercises[2].sets.length, 5);
  assert.ok(a.exercises[2].sets.every(x => x.skipped));
  assert.strictEqual(a.exercises[a.exercises.length - 1].name, 'My odd lift');
  await t.tap('change'); await t.tap('finishEarly'); await t.tap('confirmYes');
  const s = await t.state();
  assert.deepStrictEqual(Object.keys(s.sessions[0].lifts), [first.name]);
  assert.strictEqual(s.sessions[0].lifts[first.name].sets.length, 2);
  assert.ok(!names(s).includes('My odd lift'));
};

tests['correct a logged set, and keep a note'] = async t => {
  await t.open({ local: JSON.stringify(legacy()) });
  await t.tap('start'); await t.log(1);
  await t.tap('editSet'); await t.tap('pad', '[data-w=w]');
  for(const k of ['6', '2', '.', '5']) await t.tap('key', `[data-k="${k}"]`);
  await t.tap('padDone'); await t.tap('saveEdit');
  await t.tap('note'); await t.page.fill('#note', 'Elbows in'); await t.tap('closeSheet');
  await t.tap('leave'); await t.tap('finish');
  const lift = Object.values((await t.state()).sessions[0].lifts)[0];
  assert.strictEqual(lift.sets[0].w, 62.5);
  assert.strictEqual(lift.note, 'Elbows in');
};

tests['typed sets from the old list view come back'] = async t => {
  await t.open({ local: JSON.stringify(legacy({ drafts: { 'gym2|0': { date: iso(1000), lifts: { b0: { sets: [{ w: '80', r: '12', done: true }, { w: '80', r: '10' }, { w: '', r: '' }], note: '' } } } } })) });
  assert.match(await t.text(), /2 sets saved/);
  const ex = (await t.state()).active.exercises.find(e => e.name === 'Leg Press');
  assert.deepStrictEqual(ex.sets, [{ w: 80, r: 12 }, { w: 80, r: 10 }]);
};

tests['finishing with only skipped sets saves nothing'] = async t => {
  await t.open({ local: JSON.stringify(legacy()) });
  await t.tap('start');
  for(let i = 0; i < 40 && await t.page.locator('[data-a=skip]').count(); i++) await t.tap('skip');
  const s = await t.state();
  assert.strictEqual(s.sessions.length, 2);
  assert.strictEqual(s.active, null);
};

tests['rest countdown survives a reload and clears'] = async t => {
  await t.open({ local: JSON.stringify(legacy()) });
  await t.tap('start'); await t.log(1, { keepRest: true });
  assert.match(await t.text(), /Rest [01]:\d\d/);
  assert.strictEqual((await t.calls('schedule')).length, 1);
  await t.reload(); await t.tap('resume');
  assert.match(await t.text(), /Rest (1:00|0:5\d)/);
  await t.page.evaluate(() => { state.active.restEndsAt = Date.now() + 300; });
  await t.page.waitForSelector('[data-a=log]');
};

tests['time while closed is not counted'] = async t => {
  await t.open({ local: JSON.stringify(legacy()), now: '2027-01-05T18:00:00' });
  await t.tap('start');
  await t.page.clock.fastForward(300000); await t.log(1);
  await t.reload({ now: '2027-01-05T19:30:00' });
  await t.tap('finish');
  const secs = (await t.state()).sessions[0].durationSeconds;
  assert.ok(secs >= 299 && secs < 330, String(secs));
};

tests['cable stack steps match real plates'] = async t => {
  await t.open({ local: JSON.stringify(legacy()) });
  const up = await t.page.evaluate(() => { const r = []; let w = 23; while(w < 77) r.push(w = nextWeight(w, 1, 'stack')); return r; });
  assert.deepStrictEqual(up, [27, 32, 36, 41, 45, 50, 54, 59, 64, 68, 73, 77]);
  const down = await t.page.evaluate(() => { const r = []; let w = 45; while(w > 23) r.push(w = nextWeight(w, -1, 'stack')); return r.concat(nextWeight(7, 1, 'stack'), nextWeight(7, -1, 'stack'), nextWeight(5, -1, 'stack')); });
  assert.deepStrictEqual(down, [41, 36, 32, 27, 23, 9, 5, 0]);
};

tests['a plan file changes the plan only'] = async t => {
  await t.open({ local: JSON.stringify(legacy()) });
  const file = { type: 'foundry-plan', days: [{ name: 'One', exercises: [{ name: 'Cable Fly', muscle: 'chest', sets: 3, reps: 10, repsMax: 15, step: 'stack', start: { w: 50, r: 12 } }] }, { name: 'Two', exercises: [] }] };
  await t.page.setInputFiles('#restoreFile', { name: 'plan.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(file)) });
  await t.tap('confirmYes');
  assert.strictEqual((await t.state()).sessions.length, 2);
  await t.tap('go', '[data-v=today]'); await t.tap('start');
  assert.match(await t.text(), /Target 10 to 15 reps/);
  assert.deepStrictEqual((await t.state()).active.entry, { w: 50, r: 12 });
};

tests['plan edits save, reorder, remove, and undo'] = async t => {
  await t.open({ local: JSON.stringify(legacy()) });
  await t.tap('go', '[data-v=plan]');
  const before = names(await t.state());
  const grip = await t.page.locator('.grip').nth(0).boundingBox();
  await t.page.mouse.move(grip.x + 20, grip.y + 20); await t.page.mouse.down();
  await t.page.mouse.move(grip.x + 20, grip.y + 90); await t.page.mouse.move(grip.x + 20, grip.y + 160); await t.page.mouse.up();
  const moved = names(await t.state());
  assert.deepStrictEqual(moved, [before[1], before[2], before[0], ...before.slice(3)]);
  await t.tap('editEx'); await t.tap('exNum', '[data-k=sets][data-d="1"]'); await t.tap('exNum', '[data-k=repsMax][data-d="1"]');
  await t.page.fill('#setup', 'Seat 6'); await t.tap('removeEx');
  assert.strictEqual(names(await t.state()).length, before.length - 1);
  await t.tap('undo');
  await t.reload();
  const s = await t.state();
  assert.deepStrictEqual(names(s), moved);
  assert.strictEqual(s.plan.days[0].exercises[0].sets, 5);
  assert.strictEqual(s.machineSetups[moved[0]], 'Seat 6');
};

tests['cardio saves once, prefilled, with pace'] = async t => {
  await t.open({ local: JSON.stringify(legacy()) });
  await t.tap('cardio');
  assert.match(await t.text(), /4,100/);
  await t.tap('step', '[data-w=dist][data-d="1"]');
  assert.match(await t.text(), /2:23\/500m/);
  await t.page.evaluate(() => { const b = document.querySelector('[data-a=saveCardio]'); b.click(); b.click(); });
  const s = await t.state();
  assert.strictEqual(s.cardioSessions.length, 2);
  assert.strictEqual(s.cardioSessions[0].distance, 4200);
};

tests['backup round trip, old backup, and bad file'] = async t => {
  await t.open({ local: JSON.stringify(legacy()) });
  await t.tap('go', '[data-v=plan]'); await t.tap('settings'); await t.tap('backup');
  await t.page.waitForFunction(() => window.__calls.some(c => c[0] === 'share'));
  const written = (await t.calls('writeFile'))[0];
  const load = async text => t.page.setInputFiles('#restoreFile', { name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(text) });
  await t.tap('closeSheet');
  await load('{"hello":1}'); await t.page.waitForFunction(() => /not a Foundry file/.test(document.getElementById('toast').textContent));
  await load(JSON.stringify(legacy({ sessions: [] }))); await t.tap('confirmYes');
  assert.strictEqual((await t.state()).sessions.length, 0);
  await load(written.data); await t.tap('confirmYes');
  assert.strictEqual((await t.state()).sessions.length, 2);
};

tests['data from before the rebuild can be put back, and undone'] = async t => {
  await t.open({ local: JSON.stringify(legacy()) });
  await t.tap('start'); await t.log(1); await t.tap('leave');
  await t.tap('go', '[data-v=plan]'); await t.tap('settings'); await t.tap('oldData');
  assert.ok((await t.state()).active);                      // refused mid-workout
  await t.tap('closeSheet'); await t.tap('go', '[data-v=today]'); await t.tap('finish');
  assert.strictEqual((await t.state()).sessions.length, 3);
  await t.tap('go', '[data-v=today]'); await t.tap('go', '[data-v=plan]'); await t.tap('settings'); await t.tap('oldData'); await t.tap('confirmYes');
  assert.strictEqual((await t.state()).sessions.length, 2);
  await t.tap('undo');
  assert.strictEqual((await t.state()).sessions.length, 3);
};

tests['full storage: warns, and native still has the set'] = async t => {
  await t.open({ local: JSON.stringify(legacy()) });
  await t.tap('otherDay'); await t.tap('start');
  await t.page.evaluate(() => { Storage.prototype.setItem = () => { throw new Error('quota'); }; });
  await t.tap('log');
  assert.strictEqual(JSON.parse(t.native[KEY]).active.exercises[0].sets.length, 1);
  await t.page.evaluate(() => { window.Capacitor.Plugins.Preferences.set = () => Promise.reject(new Error('no')); });
  await t.tap('endRest');
  await t.page.waitForFunction(() => /Not saved/.test(document.getElementById('toast').textContent));
};

tests['brand new phone starts clean'] = async t => {
  await t.open({});
  assert.match(await t.text(), /Gym A/);
  await t.tap('start'); await t.tap('log');
  assert.strictEqual((await t.state()).active.exercises[0].sets.length, 0);   // asks before logging 0 kg
  await t.tap('log');
  assert.strictEqual((await t.state()).active.exercises[0].sets.length, 1);
};

tests['build expiry reminder'] = async t => {
  await t.open({ local: JSON.stringify(legacy()), built: iso(80 * DAY) });
  assert.match(await t.text(), /expires in 10 days/);
  await t.open({ local: JSON.stringify(legacy()), built: iso(10 * DAY) });
  assert.doesNotMatch(await t.text(), /expires/);
};

tests['edit a saved set, and undo it'] = async t => {
  await t.open({ local: JSON.stringify(legacy()) });
  const before = (await t.state()).sessions;
  await t.tap('go', '[data-v=history]'); await t.tap('lift', '[data-n="Leg Press"]'); await t.tap('day'); await t.tap('editSaved');
  await t.tap('savedSet', '[data-n="Leg Press"][data-i="1"]');
  await t.tap('pad', '[data-w=w]'); for(const k of ['7', '5']) await t.tap('key', `[data-k="${k}"]`);
  await t.tap('padDone');
  assert.deepStrictEqual((await t.state()).sessions, before);          // nothing changes until Update
  await t.tap('step', '[data-w=r][data-d="-1"]'); await t.tap('updateSaved');
  let s = (await t.state()).sessions;
  assert.deepStrictEqual(s[0].lifts['Leg Press'].sets, [{ w: 70, r: 12, rpe: 8 }, { w: 75, r: 11 }, { w: 70, r: 12 }]);
  assert.deepStrictEqual(s[1], before[1]);
  assert.strictEqual(s[0].volume, 70 * 24 + 75 * 11 + 45 * 12);
  assert.strictEqual(JSON.parse(t.native[KEY]).sessions[0].lifts['Leg Press'].sets[1].w, 75);
  await t.tap('undo');
  assert.deepStrictEqual((await t.state()).sessions, before);
  await t.reload();
  assert.deepStrictEqual((await t.state()).sessions, before);
};

tests['delete a saved set, then the workout, with undo'] = async t => {
  await t.open({ local: JSON.stringify(legacy()) });
  const before = (await t.state()).sessions;
  await t.tap('go', '[data-v=history]'); await t.tap('lift', '[data-n="Seated Cable Row"]'); await t.tap('day'); await t.tap('editSaved');
  await t.tap('savedSet', '[data-n="Seated Cable Row"]'); await t.tap('deleteSavedSet');
  assert.deepStrictEqual(Object.keys((await t.state()).sessions[0].lifts), ['Leg Press']);
  await t.tap('undo');
  assert.deepStrictEqual((await t.state()).sessions, before);
  await t.page.evaluate(() => { const b = document.querySelector('[data-a=deleteSaved]'); b.click(); b.click(); });
  assert.deepStrictEqual((await t.state()).sessions, [before[1]]);
  await t.tap('undo');
  assert.deepStrictEqual((await t.state()).sessions, before);
};

tests['deleting the last set removes the workout'] = async t => {
  await t.open({ local: JSON.stringify(legacy()) });
  const before = (await t.state()).sessions;
  await t.tap('go', '[data-v=history]'); await t.tap('lift', '[data-n="Leg Extension"]'); await t.tap('day'); await t.tap('editSaved');
  await t.tap('savedSet'); await t.tap('deleteSavedSet');
  assert.deepStrictEqual((await t.state()).sessions, [before[0]]);
  assert.strictEqual(await t.page.locator('#sheet .sheet').count(), 0);
  await t.tap('undo');
  assert.deepStrictEqual((await t.state()).sessions, before);
};

tests['edit and delete saved cardio, with undo'] = async t => {
  await t.open({ local: JSON.stringify(legacy()) });
  const before = (await t.state()).cardioSessions;
  await t.tap('go', '[data-v=history]'); await t.tap('act'); await t.tap('day'); await t.tap('editSaved', '[data-k=cardioSessions]');
  await t.tap('step', '[data-w=min][data-d="1"]'); await t.tap('updateSaved');
  assert.deepStrictEqual((await t.state()).cardioSessions, [Object.assign({}, before[0], { minutes: 21 })]);
  await t.tap('undo');
  assert.deepStrictEqual((await t.state()).cardioSessions, before);
  await t.tap('editSaved', '[data-k=cardioSessions]'); await t.tap('deleteSaved');
  assert.strictEqual((await t.state()).cardioSessions.length, 0);
  await t.tap('undo');
  assert.deepStrictEqual((await t.state()).cardioSessions, before);
};

tests['editing history leaves a workout in progress alone'] = async t => {
  await t.open({ local: JSON.stringify(legacy()) });
  await t.tap('otherDay'); await t.tap('start'); await t.log(2); await t.tap('leave');
  const active = (await t.state()).active;
  await t.tap('go', '[data-v=history]'); await t.tap('lift', '[data-n="Leg Press"]'); await t.tap('day'); await t.tap('editSaved');
  await t.tap('savedSet'); await t.tap('step', '[data-w=w][data-d="1"]'); await t.tap('updateSaved'); await t.tap('deleteSaved');
  assert.deepStrictEqual((await t.state()).active, active);
};

tests['calendar tells lifting and cardio apart'] = async t => {
  const noon = (d, h = 12) => `2027-01-${d}T${h}:00:00.000Z`, base = legacy();
  await t.open({ now: '2027-01-20T12:00:00', local: JSON.stringify(legacy({ updatedAt: noon(19), sessions: [Object.assign({}, base.sessions[0], { date: noon('05') }), Object.assign({}, base.sessions[1], { date: noon('07') })],
    cardioSessions: [Object.assign({}, base.cardioSessions[0], { date: noon('06') }), Object.assign({}, base.cardioSessions[0], { date: noon('07') })] })) });
  await t.tap('go', '[data-v=history]');
  const days = await t.page.locator('.cal button').evaluateAll(l => l.map(e => [e.textContent, e.getAttribute('aria-label').split(', ')[1], getComputedStyle(e, '::after').content !== 'none']));
  assert.deepStrictEqual(days, [['5', 'workout', false], ['6', 'cardio', true], ['7', 'workout and cardio', true]]);
};

tests['text size follows the iPhone, within limits'] = async t => {
  await t.open({ local: JSON.stringify(legacy()) });
  const at = n => t.page.evaluate(n => { systemTextSize = () => n; fitText(); return parseFloat(getComputedStyle(document.documentElement).fontSize); }, n);
  assert.deepStrictEqual([await at(17), await at(14), await at(19).then(Math.round), await at(53)], [16, 16, 18, 20.8]);
  await t.page.evaluate(() => { systemTextSize = () => 17; document.dispatchEvent(new Event('visibilitychange')); });
  assert.strictEqual(await t.page.evaluate(() => getComputedStyle(document.documentElement).fontSize), '16px');
};

tests['gym PIN: hidden until set, keeps leading zeros, survives a reload'] = async t => {
  await t.open({ local: JSON.stringify(legacy()) });
  assert.doesNotMatch(await t.text(), /Gym PIN/);
  await t.tap('go', '[data-v=plan]'); await t.tap('settings'); await t.tap('editPin');
  await t.page.fill('#gymPin', '0123 4567'); await t.tap('closeSheet'); await t.tap('closeSheet');
  await t.page.waitForTimeout(350);
  assert.strictEqual(JSON.parse(t.native[KEY]).settings.gymPin, '01234567');
  await t.reload();
  assert.doesNotMatch(await t.text(), /0123/);                 // only after a tap
  await t.tap('pin'); assert.match(await t.sheet(), /0123 4567/); await t.tap('closeSheet');
  await t.tap('start'); await t.log(1); await t.tap('leave'); await t.tap('finish');
  await t.tap('pin'); assert.match(await t.sheet(), /0123 4567/); await t.tap('closeSheet');
  await t.reload(); await t.tap('go', '[data-v=plan]'); await t.tap('settings'); await t.tap('editPin');
  await t.page.fill('#gymPin', ''); await t.tap('closeSheet'); await t.tap('closeSheet'); await t.tap('go', '[data-v=today]');
  assert.doesNotMatch(await t.text(), /Gym PIN/);
};

// A three week block on Push and Pull, built through the same records the app saves.
function blockData(){
  const on = (day, name, lifts) => ({ id: 's' + day, date: `2027-${day}T18:00:00.000Z`, day: name, plan: 'personal', lifts: Object.fromEntries(Object.entries(lifts).map(([n, [w, r, note]]) => [n, { sets: [{ w, r }, { w, r: r - 1 }], note: note || '' }])) });
  return legacy({ updatedAt: '2027-01-20T00:00:00.000Z', blocks: [{ id: 'b1', start: '2027-01-04' }], sessions: [
    on('01-20', 'Gym A', { 'Leg Press': [80, 10, 'Knees fine'], 'Seated Cable Row': [45, 12] }),
    on('01-13', 'Gym A', { 'Leg Press': [75, 10], 'Seated Cable Row': [45, 12] }),
    on('01-10', 'Gym B', { 'Leg Extension': [50, 12] }),                       // the Sunday of week 1
    on('01-04', 'Gym A', { 'Leg Press': [70, 12], 'Seated Cable Row': [50, 10] }),
    on('01-03', 'Gym A', { 'Leg Press': [200, 1] })                            // the day before it starts
  ] });
}
const bestOf = s => s.map(x => x && `${x.w}x${x.r}`);

tests['block: weeks, best sets, and changes'] = async t => {
  await t.open({ now: '2027-01-20T12:00:00', local: JSON.stringify(blockData()) });
  assert.match(await t.text(), /Week 3 of 5/);
  const days = await t.page.evaluate(() => blockTable(currentBlock()));
  const row = (day, n) => days.find(d => d.name === day).rows.find(r => r.name === n);
  assert.deepStrictEqual(bestOf(row('Gym A', 'Leg Press').weeks), ['70x12', '75x10', '80x10', null, null]);
  assert.deepStrictEqual(bestOf(row('Gym B', 'Leg Extension').weeks), ['50x12', null, null, null, null]);
  assert.deepStrictEqual(row('Gym A', 'Leg Press').notes, [{ week: 3, text: 'Knees fine' }]);
  assert.ok(row('Gym A', 'Converging Chest Press').weeks.every(x => x === null));   // planned, not logged yet
  await t.tap('block');
  assert.match(await t.text(), /\+10 kg/);
  assert.doesNotMatch(await t.text(), /Went up/);
};

tests['block: summary when it finishes, then start the next'] = async t => {
  await t.open({ now: '2027-02-08T12:00:00', local: JSON.stringify(blockData()) });
  assert.match(await t.text(), /Block finished/);
  await t.tap('block');
  const text = await t.text();
  assert.match(text, /Went up\s+Leg Press\s+Week 3: Knees fine\s+\+10 kg/);
  assert.match(text, /Went down\s+Seated Cable Row/);
  assert.match(text, /Logged in one week only\s+Leg Extension/);
  assert.doesNotMatch(text, /Converging/);
  await t.tap('newBlock'); await t.tap('startBlock', '[data-w="0"]');
  assert.deepStrictEqual((await t.state()).blocks.map(b => b.start), ['2027-01-04', '2027-02-08']);
  assert.match(await t.text(), /Week 1 of 5/);
  await t.tap('blockAt', '[data-i="0"]'); assert.match(await t.text(), /Went up/);
  await t.reload(); assert.match(await t.text(), /Week 1 of 5/);
};

tests['block: start, move, delete, and undo never touch workouts'] = async t => {
  await t.open({ now: '2027-01-20T12:00:00', local: JSON.stringify(Object.assign(blockData(), { blocks: [] })) });
  assert.doesNotMatch(await t.text(), /block|Week \d/i);
  const sessions = (await t.state()).sessions;
  await t.tap('go', '[data-v=history]'); await t.tap('block'); await t.tap('newBlock'); await t.tap('startBlock', '[data-w="1"]');
  assert.match(await t.text(), /Starts 25 January/);
  await t.tap('editBlock'); await t.tap('moveBlock', '[data-d="1"]');          // no later than next week
  for(let i = 0; i < 3; i++) await t.tap('moveBlock', '[data-d="-1"]');
  await t.tap('closeSheet');
  assert.strictEqual((await t.state()).blocks[0].start, '2027-01-04');
  assert.match(await t.text(), /Week 3 of 5/);
  await t.tap('editBlock'); await t.tap('deleteBlock');
  assert.strictEqual((await t.state()).blocks.length, 0);
  await t.tap('undo');
  assert.strictEqual((await t.state()).blocks.length, 1);
  assert.deepStrictEqual((await t.state()).sessions, sessions);
};

tests['block: weeks hold across a clock change'] = async t => {
  await t.open({ zone: 'Europe/London', now: '2027-04-20T12:00:00', local: JSON.stringify(blockData()) });
  const weeks = await t.page.evaluate(() => ['2027-03-22T00:05', '2027-03-28T23:55', '2027-03-29T00:05', '2027-04-25T23:55', '2027-04-26T00:05'].map(d => blockWeek({ start: '2027-03-22' }, new Date(d))));
  assert.deepStrictEqual(weeks, [1, 1, 2, 5, 6]);
};

tests['add a forgotten set and a forgotten exercise'] = async t => {
  await t.open({ local: JSON.stringify(legacy()) });
  const before = (await t.state()).sessions;
  await t.tap('go', '[data-v=history]'); await t.tap('lift', '[data-n="Seated Cable Row"]'); await t.tap('day'); await t.tap('editSaved');
  await t.tap('addSavedSet', '[data-n="Seated Cable Row"]'); await t.tap('step', '[data-w=r][data-d="-1"]'); await t.tap('updateSaved');
  assert.deepStrictEqual((await t.state()).sessions[0].lifts['Seated Cable Row'].sets, [{ w: 45, r: 12 }, { w: 45, r: 11 }]);
  await t.tap('addSavedSet', '[data-n="Seated Cable Row"]'); await t.tap('closeSheet');      // cancel adds nothing
  assert.strictEqual((await t.state()).sessions[0].lifts['Seated Cable Row'].sets.length, 2);
  await t.tap('undo');
  assert.deepStrictEqual((await t.state()).sessions, before);
  await t.tap('addSavedLift'); await t.page.fill('#q', 'Leg Ext'); await t.tap('pick'); await t.tap('updateSaved');
  assert.deepStrictEqual((await t.state()).sessions[0].lifts['Leg Extension'].sets, [{ w: 50, r: 12 }]);
  await t.tap('undo');
  assert.deepStrictEqual((await t.state()).sessions, before);
};

tests['join two lifts, use the shared history, and separate them'] = async t => {
  const data = legacy();
  data.sessions[1].lifts = { 'Chest Press Machine': [{ w: 32, r: 12 }] };
  await t.open({ local: JSON.stringify(data) });
  const sessions = (await t.state()).sessions;
  await t.tap('otherDay'); assert.match(await t.text(), /Converging Chest Press\n3 sets of 12\n+New/);
  await t.tap('go', '[data-v=history]'); await t.tap('lift', '[data-n="Chest Press Machine"]');
  await t.tap('join'); assert.doesNotMatch((await t.sheet()).replace(/^Join with.*/, ''), /Chest Press Machine/);
  await t.page.fill('#q', 'nothing like this'); assert.strictEqual(await t.page.locator('#sheet [data-a=pick]').count(), 0);
  await t.page.fill('#q', 'Converging'); await t.tap('pick');                     // planned, never logged
  assert.match(await t.text(), /Includes Chest Press Machine/);
  assert.deepStrictEqual((await t.state()).sessions, sessions);                 // names in saved workouts do not change
  await t.reload(); await t.tap('otherDay'); assert.match(await t.text(), /Converging Chest Press\n3 sets of 12\n+32 kg/);
  await t.tap('start'); await t.page.evaluate(() => { goToExercise(state.active.exercises.find(e => e.name === 'Converging Chest Press').id); render(); });
  assert.strictEqual((await t.state()).active !== null, true);
  assert.deepStrictEqual(await t.page.evaluate(() => state.active.entry), { w: 32, r: 12 });
  await t.tap('leave'); await t.tap('go', '[data-v=history]'); await t.tap('lift', '[data-n="Converging Chest Press"]');
  await t.tap('join'); await t.page.fill('#q', 'Leg Press'); await t.tap('pick'); await t.tap('undo');
  assert.deepStrictEqual((await t.state()).joined, { 'Chest Press Machine': 'Converging Chest Press' });
  await t.tap('separate'); await t.tap('undo');
  assert.deepStrictEqual((await t.state()).joined, { 'Chest Press Machine': 'Converging Chest Press' });
  await t.tap('lift', '[data-n="Converging Chest Press"]'); await t.tap('separate');
  assert.deepStrictEqual((await t.state()).joined, {});
  assert.match(await t.text(), /Chest Press Machine/);
};

tests['colours: dark unless chosen, light is saved, auto follows the phone'] = async t => {
  const look = () => t.page.evaluate(() => document.documentElement.dataset.look), data = legacy();
  data.settings.theme = 'light';                                                 // the old app's setting
  await t.open({ local: JSON.stringify(data) });
  await t.page.emulateMedia({ colorScheme: 'light' });
  assert.strictEqual(await look(), 'dark');
  await t.tap('go', '[data-v=plan]'); await t.tap('settings'); await t.tap('look', '[data-v=light]');
  assert.strictEqual(await look(), 'light');
  assert.deepStrictEqual((await t.calls('setStyle')).map(c => c.style), ['DARK', 'LIGHT']);
  await t.reload(); assert.strictEqual(await look(), 'light');
  await t.tap('go', '[data-v=plan]'); await t.tap('settings'); await t.tap('look', '[data-v=auto]');
  assert.strictEqual(await look(), 'light');
  await t.page.emulateMedia({ colorScheme: 'dark' }); await t.page.waitForTimeout(50);
  assert.strictEqual(await look(), 'dark');
};

tests['colours: readable in both looks'] = async t => {
  await t.open({ local: JSON.stringify(legacy()) });
  for(const look of ['dark', 'light']){
    const c = await t.page.evaluate(l => { document.documentElement.dataset.look = l; const s = getComputedStyle(document.documentElement), ember = s.getPropertyValue('--ember').trim(); return Object.fromEntries(['bg', 'up', 'line', 'text', 'muted', 'ember', 'on-ember', 'ember-dim', 'ember-mid', 'ember-ink'].map(n => [n, s.getPropertyValue('--' + n).trim() || ember])); }, look);
    const lum = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(v => v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4).reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0);
    for(const [a, b, min] of [['text', 'bg', 7], ['text', 'up', 7], ['text', 'line', 7], ['muted', 'bg', 4.5], ['muted', 'up', 4.5], ['muted', 'line', 4.5], ['ember-ink', 'bg', 4.5], ['ember-ink', 'up', 4.5], ['on-ember', 'ember', 4.5], ['text', 'ember-dim', 4.5], ['text', 'ember-mid', 4.5]]){
      const [x, y] = [lum(c[a]), lum(c[b])].sort((m, n) => n - m), ratio = (x + 0.05) / (y + 0.05);
      assert.ok(ratio >= min, `${look}: ${a} on ${b} is ${ratio.toFixed(2)}, needs ${min}`);
    }
  }
};

tests['notes: the latest one shows during the workout, and only for that lift'] = async t => {
  const data = legacy();
  data.sessions.push({ date: iso(20 * DAY), day: 'Gym A', plan: 'gym2', lifts: { 'Leg Press': { sets: [{ w: 60, r: 12 }], note: 'older note' } } });
  data.sessions.unshift({ date: iso(2 * DAY), day: 'Gym A', plan: 'gym2', lifts: { 'Leg Press': { sets: [{ w: 70, r: 12 }], note: '' } } });
  await t.open({ local: JSON.stringify(data) });
  const at = n => t.page.evaluate(n => { goToExercise(state.active.exercises.find(e => e.name === n).id); render(); }, n);
  const noted = async () => (await t.page.locator('.noted').allInnerTexts()).join('|');
  await t.page.evaluate(() => { ui.dayPick = state.plan.days.findIndex(d => d.exercises.some(e => e.name === 'Leg Press')); render(); });
  await t.tap('start'); await at('Leg Press');
  assert.strictEqual(await noted(), 'felt good');                                // skips the newer session with no note
  await t.page.evaluate(() => { currentExercise().note = '<b>Feet higher</b>'; render(); });
  assert.strictEqual(await noted(), '<b>Feet higher</b>');
  await at('Seated Cable Row'); assert.strictEqual(await noted(), '');
};

tests['finish screen: change since last time, and new bests'] = async t => {
  const on = (d, day, lifts) => ({ id: 's' + d, date: iso(d * DAY), day, plan: 'personal', lifts: Object.fromEntries(Object.entries(lifts).map(([n, sets]) => [n, { sets: sets.map(([w, r]) => ({ w, r })), note: '' }])) });
  await t.open({ local: JSON.stringify(legacy({ sessions: [
    on(2, 'Gym B', { 'Leg Press': [[90, 5]], Curl: [[20, 10]] }),               // newer, but another workout
    on(7, 'Gym A', { 'Leg Press': [[70, 12], [70, 10]], 'Seated Cable Row': [[45, 12]], 'Cable Fly': [[40, 12]], 'Old Press': [[30, 10]] }),
    on(30, 'Gym A', { 'Seated Cable Row': [[60, 8]] })
  ] })) });
  const report = lifts => t.page.evaluate(l => {
    const s = { id: 'now', date: new Date().toISOString(), day: 'Gym A', lifts: Object.fromEntries(Object.entries(l).map(([n, sets]) => [n, { sets: sets.map(([w, r]) => ({ w, r })), note: '' }])) };
    return Object.fromEntries(sessionReport(s).lifts.map(x => [x.name, [x.change && x.change.text, x.best]]));
  }, lifts);
  assert.deepStrictEqual(await report({ 'Leg Press': [[80, 8]], 'Seated Cable Row': [[45, 12], [45, 11]], 'Cable Fly': [[40, 12]], 'Curl': [[20, 11]], 'Brand New': [[10, 10]] }), {
    'Leg Press': ['+10 kg', false],                                              // 90 was lifted on another day
    'Seated Cable Row': ['+11 reps', false], 'Cable Fly': ['Level', false],
    'Curl': [null, true], 'Brand New': [null, false]                             // nothing to beat is not a best
  });
  assert.deepStrictEqual(await report({ 'Leg Press': [[95, 3]], 'Seated Cable Row': [[41, 12]] }), { 'Leg Press': ['+25 kg', true], 'Seated Cable Row': ['\u22124 kg', false] });
  await t.page.evaluate(() => joinLifts('New Press', 'Old Press'));
  assert.deepStrictEqual(await report({ 'New Press': [[32, 10]] }), { 'New Press': ['+2 kg', true] });
};

tests['finish screen: shown after a real workout, and on a first one'] = async t => {
  await t.open({ local: JSON.stringify(legacy()) });
  await t.page.evaluate(() => { ui.dayPick = state.plan.days.findIndex(d => d.name === 'Gym A'); render(); });
  await t.tap('start'); await t.page.evaluate(() => { goToExercise(state.active.exercises.find(e => e.name === 'Leg Press').id); render(); });
  await t.tap('step', '[data-w=w][data-d="1"]'); await t.log(1); await t.tap('leave'); await t.tap('finish');
  const text = await t.text();
  assert.match(text, /1 new best/); assert.match(text, /Since /); assert.match(text, /Leg Press[^+]*New best\s+\+\d+ kg/);
  await t.open({ local: JSON.stringify(legacy({ sessions: [] })) });
  await t.tap('start'); await t.log(1); await t.tap('leave'); await t.tap('finish');
  assert.match(await t.text(), /What you did/); assert.doesNotMatch(await t.text(), /New best/i);
};

const hide = t => t.page.evaluate(() => { Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true }); document.dispatchEvent(new Event('visibilitychange')); delete document.visibilityState; });
const copies = t => Object.keys(t.cloud.files).sort();
const settled = t => t.page.evaluate(async () => { while(cloudRun) await cloudRun; await new Promise(r => setTimeout(r, 30)); });

tests['icloud: backs up by itself, one file a day, with the workout in progress'] = async t => {
  await t.open({ now: '2027-01-20T12:00:00', cloud: {}, local: JSON.stringify(legacy()) });
  await settled(t); assert.strictEqual(copies(t).length, 1); assert.match(copies(t)[0], /^Foundry 2027-01-20 b-\w+\.json$/);
  const file = () => JSON.parse(t.cloud.files[copies(t).pop()].data);
  await t.tap('start'); await t.log(2); await hide(t); await settled(t);
  assert.strictEqual(file().active.exercises[0].sets.length, 2);
  await t.tap('leave'); await t.tap('finish'); await settled(t);
  assert.strictEqual(copies(t).length, 1); assert.strictEqual(file().active, null);
  assert.deepStrictEqual(file().sessions, (await t.state()).sessions);
  const writes = () => t.cloud.log.filter(x => x === 'write').length, n = writes();
  await hide(t); await settled(t); assert.strictEqual(writes(), n);              // nothing changed
  await t.reload({ now: '2027-01-21T12:00:00' }); await settled(t);
  assert.strictEqual(copies(t).length, 2);
  await t.tap('go', '[data-v=plan]'); await t.tap('settings'); await t.page.waitForTimeout(100);
  assert.match(await t.sheet(), /iCloud backup\s+Saved 21 Jan/);
};

tests['icloud: a change during a slow write is still backed up'] = async t => {
  await t.open({ cloud: { slow: 150 }, local: JSON.stringify(legacy()) });
  await settled(t);
  await t.page.evaluate(() => { state.settings.restSeconds = 75; save(); autoBackup(); state.settings.restSeconds = 90; save(); autoBackup(); });
  await settled(t);
  assert.strictEqual(JSON.parse(t.cloud.files[copies(t)[0]].data).settings.restSeconds, 90);
};

tests['icloud: reinstalled and empty, never overwrites, offers the copy back'] = async t => {
  await t.open({ now: '2027-01-20T12:00:00', cloud: {}, local: JSON.stringify(legacy()) });
  await settled(t); const [old] = copies(t), data = t.cloud.files[old].data, files = t.cloud.files;
  await t.open({ now: '2027-01-20T13:00:00', cloud: { files } });                 // same day, no data
  await t.page.waitForSelector('[data-a=cloud]');
  assert.deepStrictEqual(copies(t), [old]);
  assert.match(await t.text(), /Backup found in iCloud/);
  await t.tap('start'); await t.log(1); await t.tap('leave'); await t.tap('finish'); await settled(t);
  assert.strictEqual(copies(t).length, 2); assert.strictEqual(t.cloud.files[old].data, data);
  await t.tap('go', '[data-v=history]'); await t.tap('go', '[data-v=plan]'); await t.tap('settings'); await t.tap('cloud'); await t.tap('cloudPick', `[data-n="${old}"]`);
  await t.page.waitForSelector('[data-a=confirmYes]'); assert.match(await t.sheet(), /2 workouts and 1 cardio/);
  await t.tap('confirmYes');
  assert.deepStrictEqual((await t.state()).sessions, JSON.parse(data).sessions);
  await hide(t); await settled(t); assert.strictEqual(t.cloud.files[old].data, data);   // the source stays as it was
  await t.tap('undo'); assert.strictEqual((await t.state()).sessions.length, 1);
};

tests['icloud: keeps 10 and the first of each month, and only tidies its own'] = async t => {
  const files = {}, add = (d, id) => { files[`Foundry ${d} ${id}.json`] = { data: '{}', modified: Date.parse(d) }; };
  for(let d = 3; d <= 28; d++) add(`2026-12-${String(d).padStart(2, '0')}`, 'b-mine');
  add('2026-11-05', 'b-mine'); add('2026-11-09', 'b-mine'); add('2026-11-01', 'b-other'); add('2026-11-02', 'b-other');
  files['notes.json'] = { data: 'x', modified: 1 };
  await t.open({ now: '2027-01-02T12:00:00', cloud: { files }, local: JSON.stringify(legacy({ backupId: 'b-mine' })) });
  await settled(t);
  const mine = copies(t).filter(n => n.includes('b-mine')).map(n => n.slice(8, 18));
  assert.deepStrictEqual(mine, ['2026-11-05', '2026-12-03', ...Array.from({ length: 9 }, (_, i) => `2026-12-${20 + i}`), '2027-01-02']);
  assert.strictEqual(copies(t).filter(n => n.includes('b-other') || n === 'notes.json').length, 3);
};

tests['icloud: says when it is off or failing, and never blocks training'] = async t => {
  await t.open({ cloud: { off: true }, local: JSON.stringify(legacy()) });
  await settled(t); assert.match(await t.text(), /iCloud backup is off/);
  await t.tap('start'); await t.log(1); await t.tap('leave'); await t.tap('finish');
  assert.strictEqual((await t.state()).sessions.length, 3);
  t.cloud.off = false; await t.reload(); await settled(t);
  assert.doesNotMatch(await t.text(), /iCloud/); assert.strictEqual(copies(t).length, 1);
  await t.open({ cloud: { fail: true }, local: JSON.stringify(legacy()) });
  await settled(t); assert.match(await t.text(), /iCloud backup is not working/);
  await t.open({ local: JSON.stringify(legacy()) });                             // a build without iCloud
  await t.tap('go', '[data-v=plan]'); await t.tap('settings'); assert.doesNotMatch(await t.sheet(), /iCloud/);
};

const wake = t => t.page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));

tests['daily summary: PIN and plan, once a day, also when left open overnight'] = async t => {
  const data = legacy(); data.settings.gymPin = '01234567';
  await t.open({ daily: true, now: '2027-01-20T07:00:00', local: JSON.stringify(Object.assign(data, { blocks: [{ id: 'b', start: '2027-01-18' }] })) });
  const day = await t.page.evaluate(() => state.plan.days[todayIndex()].name), first = await t.sheet();
  assert.match(first, /0123 4567/); assert.ok(first.includes('Today: ' + day)); assert.match(first, /Week 1 of 5/);
  await t.tap('closeSheet');
  await wake(t); assert.strictEqual(await t.sheet(), '');
  await t.reload(); assert.strictEqual(await t.sheet(), '');
  await t.tap('go', '[data-v=history]');
  await t.page.clock.setSystemTime(new Date('2027-01-21T07:00:00'));
  await wake(t); assert.match(await t.sheet(), /0123 4567/);
  await t.tap('start'); assert.strictEqual((await t.state()).active.dayName, day);
};

tests['daily summary: shows what goes up, and offers to add a PIN'] = async t => {
  await t.open({ daily: true, local: JSON.stringify(legacy()) });
  await t.page.evaluate(() => {
    const e = state.plan.days[todayIndex()].exercises[0];
    state.sessions[0].lifts[e.name] = { sets: Array.from({ length: e.sets }, () => ({ w: 40, r: e.repsMax || e.reps })), note: '' };
    window.__next = `${nextWeight(40, 1, e.step)} kg`; renderSheet();
  });
  const text = await t.sheet(); assert.match(text, /Up from 40 kg/); assert.ok(text.includes(await t.page.evaluate(() => window.__next)));
  await t.tap('editPin'); await t.page.fill('#gymPin', '12345678'); await t.tap('closeSheet');
  assert.match(await t.sheet(), /1234 5678/);
};

tests['daily summary: never covers a workout, or shows after training'] = async t => {
  await t.open({ daily: true, now: '2027-01-20T12:00:00', local: JSON.stringify(legacy()) });
  await t.tap('start'); await t.log(1);
  await t.page.clock.setSystemTime(new Date('2027-01-21T00:30:00'));
  await wake(t); assert.strictEqual(await t.sheet(), '');
  await t.reload(); assert.strictEqual(await t.sheet(), '');
  await t.tap('resume'); await t.tap('leave'); await t.tap('finish');
  assert.strictEqual((await t.state()).sessions.length, 3);
  await t.page.evaluate(() => { state.sessions[0].date = new Date().toISOString(); state.dailyShown = null; save(); });
  await t.reload(); assert.strictEqual(await t.sheet(), '');
};

// 17 is the iPhone's standard text size, 14 the smallest, and 53 the largest.
for(const [width, height, text] of [[320, 568, 17], [375, 667, 17], [393, 852, 17], [440, 956, 17], [393, 852, 14], [320, 568, 53], [375, 667, 53], [393, 852, 53], [440, 956, 53]]){
  tests[`layout at ${width}x${height}, text size ${text}`] = async t => {
    const problems = [];
    await t.open({ local: JSON.stringify(legacy({ machineSetups: { 'Leg Press': 'Seat 4', 'Seated Cable Row': 'Long handle, seat 6' } })), size: { width, height }, text, cloud: {} });
    const check = async where => {
      const bad = await t.page.evaluate(() => {
        const out = [], w = innerWidth;
        if(document.documentElement.scrollWidth > w) out.push('page scrolls sideways');
        document.querySelectorAll('button,h1,h2,p,b,small').forEach(e => {
          const r = e.getBoundingClientRect();
          if(r.width && (r.left < -1 || r.right > w + 1)) out.push('off screen: ' + e.textContent.slice(0, 30));
          if(e.matches('button') && r.width && (r.height < 40)) out.push(`small target ${Math.round(r.height)}: ` + e.textContent.slice(0, 30));
        });
        document.querySelectorAll('button,h1.month,.nowrap,.count,.field,.pin,.cell').forEach(e => { if(e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline') out.push('cut off: ' + e.textContent.slice(0, 30)); });
        document.querySelectorAll('.foot button, nav button, .sheet > button').forEach(e => { const r = e.getBoundingClientRect(); if(r.width && r.bottom > innerHeight + 1) out.push('below screen: ' + e.textContent); });
        return out;
      });
      bad.forEach(b => problems.push(`${width}x${height} ${where}: ${b}`));
    };
    await t.page.evaluate(() => { state.settings.gymPin = '12345678'; render(); });
    await t.page.evaluate(() => state.sessions.forEach(s => Object.values(s.lifts).forEach(l => { l.note = 'Finally felt the lat work, keep the elbow close and pull to the hip, slower on the way down'; })));
    await t.page.evaluate(() => { state.dailyShown = null; dailySummary(); }); await check('daily'); await t.tap('closeSheet');
    await check('today'); await t.tap('pin'); await check('pin'); await t.tap('closeSheet'); await t.tap('otherDay'); await t.tap('start'); await t.log(1, { keepRest: true }); await check('workout');
    const spill = await t.page.evaluate(() => { const p = document.querySelector('.page'); return p.scrollHeight - p.clientHeight; });
    if(spill > 1 && height > 600 && (text === 17 || height > 700)) problems.push(`${width}x${height} workout needs scrolling by ${spill}px`);
    await t.tap('change'); await check('change'); await t.tap('swap'); await check('picker'); await t.tap('closeSheet'); await t.tap('closeSheet');
    await t.tap('pad', '[data-w=w]'); await check('pad'); await t.tap('closeSheet'); await t.tap('leave'); await check('unfinished');
    for(const v of ['history', 'plan']){ await t.tap('go', `[data-v=${v}]`); await check(v); }
    await t.tap('editEx'); await check('editEx'); await t.tap('closeSheet'); await t.tap('settings'); await check('settings'); await t.tap('cloud'); await check('cloud'); await t.tap('closeSheet'); await t.tap('closeSheet');
    await t.tap('go', '[data-v=history]'); await t.tap('lift'); await check('lift');
    await t.tap('day'); await check('day'); await t.tap('editSaved'); await check('savedWorkout'); await t.tap('savedSet'); await check('savedSet');
    await t.tap('closeSheet'); await t.tap('closeSheet'); await t.tap('closeSheet'); await t.tap('go', '[data-v=history]');
    await t.page.evaluate(() => { state.blocks = [{ id: 'b', start: dateKey(mondayOf(Date.now(), -2)) }]; joinLifts('Leg Press', 'Leg Extension'); render(); });
    await check('history with block'); await t.tap('block'); await check('block'); await t.tap('editBlock'); await check('editBlock'); await t.tap('closeSheet');
    await t.tap('lift'); await check('joined lift'); await t.tap('join'); await check('join'); await t.tap('closeSheet'); await t.tap('go', '[data-v=block]');
    await t.page.evaluate(() => { state.blocks.unshift({ id: 'a', start: dateKey(mondayOf(Date.now(), -7)) }); render(); }); await t.tap('blockAt'); await check('finished block');
    await t.tap('go', '[data-v=history]');
    await t.page.evaluate(() => { const d = state.sessions[0]; d.durationSeconds = 2040; state.sessions.push({ id: 'old', day: d.day, dayId: d.dayId, date: new Date(Date.now() - 40 * 864e5).toISOString(), lifts: Object.fromEntries(Object.keys(d.lifts).map(n => [n, { sets: [{ w: 5, r: 5 }], note: '' }])) }); ui.done = d; go('done'); }); await check('done');
    if(!/New best/.test(await t.text())) problems.push('no best shown'); await t.tap('go', '[data-v=history]');
    await t.tap('act'); await check('activity'); await t.tap('day'); await t.tap('editSaved'); await check('savedCardio');
    await t.tap('closeSheet'); await t.tap('closeSheet'); await t.tap('go', '[data-v=today]'); await t.tap('discard'); await check('confirm');
    await t.tap('closeSheet'); await t.tap('cardio'); await check('cardio');
    assert.deepStrictEqual(problems, []);
  };
}


// ---------- Harness ----------

class T {
  constructor(browser, base){ this.browser = browser; this.base = base; this.errors = []; this.native = {}; }
  async open(o){
    if(this.ctx) await this.ctx.close();
    this.o = o;
    this.native = {};
    if(o.native !== undefined && o.native !== null) this.native[KEY] = o.native;
    this.ctx = await this.browser.newContext({ viewport: o.size || { width: 393, height: 852 }, hasTouch: true, serviceWorkers: 'block', reducedMotion: 'reduce', timezoneId: o.zone });
    await this.ctx.route(u => u.origin !== this.base, r => { this.errors.push('outside request: ' + r.request().url()); return r.abort(); });
    if(o.text) await this.ctx.route('**/app.js', r => r.fulfill({ contentType: 'text/javascript', body: fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8').replace('function systemTextSize(){', `function systemTextSize(){ return ${o.text};`) }));
    this.cloud = o.cloud ? Object.assign({ files: {} }, o.cloud) : null;
    if(o.cloud) await this.ctx.route('**/build-info.js', r => r.fulfill({ contentType: 'text/javascript', body: 'const BUILD_DATE = null; const CLOUD_BUILD = true;' }));
    await this.ctx.exposeFunction('__cloud', async (op, a, now) => {
      const c = this.cloud; c.log = (c.log || []).concat(op);
      if(c.off) return { code: 'UNAVAILABLE' };
      if(c.fail) return { code: 'FAILED' };
      if(op === 'write'){ if(c.slow) await new Promise(r => setTimeout(r, c.slow)); c.files[a.name] = { data: a.data, modified: now }; }
      if(op === 'remove') delete c.files[a.name];
      if(op === 'read') return { ok: { data: c.files[a.name].data } };
      if(op === 'list') return { ok: { files: Object.entries(c.files).map(([name, f]) => ({ name, modified: f.modified, uploaded: true })) } };
      return { ok: {} };
    });
    if(o.built) await this.ctx.route('**/build-info.js', r => r.fulfill({ contentType: 'text/javascript', body: `const BUILD_DATE = '${o.built}';` }));
    await this.ctx.exposeFunction('__prefs', (op, key, value) => {
      if((op === 'get' && this.o.failGet) || (op === 'set' && this.o.failSet)) throw new Error('native store failed');
      if(op === 'get') return key in this.native ? this.native[key] : null;
      this.native[key] = value;
    });
    await this.ctx.addInitScript(() => {
      window.__calls = [];
      const rec = (name, ret) => async a => { window.__calls.push([name, a]); return ret; };
      window.Capacitor = { isNativePlatform: () => true, Plugins: {
        Preferences: { get: async ({ key }) => ({ value: await window.__prefs('get', key) }), set: ({ key, value }) => window.__prefs('set', key, value) },
        CloudBackup: Object.fromEntries(['write', 'list', 'read', 'remove'].map(op => [op, async a => { const r = await window.__cloud(op, a, Date.now()); if(r.ok) return r.ok; throw Object.assign(new Error('icloud'), r); }])),
        SystemBars: { setStyle: rec('setStyle') }, Haptics: { impact: async () => {} },
        LocalNotifications: { schedule: rec('schedule'), cancel: rec('cancel'), checkPermissions: async () => ({ display: 'granted' }), requestPermissions: async () => ({ display: 'granted' }) },
        Filesystem: { writeFile: rec('writeFile', { uri: 'file:///b.json' }) }, Share: { share: rec('share', {}) }
      } };
    });
    this.page = await this.ctx.newPage();
    this.page.on('pageerror', e => this.errors.push(e.message));
    this.page.setDefaultTimeout(5000);
    await this.page.goto(this.base + '/manifest.json');
    if(o.local) await this.page.evaluate(([k, v]) => localStorage.setItem(k, v), [KEY, o.local]);
    if(o.now) await this.page.clock.install({ time: new Date(o.now) });
    await this.load();
  }
  async load(){ await this.page.goto(this.base + '/index.html'); await this.page.waitForSelector('#app .foot'); if(!this.o.daily) await this.page.evaluate(() => { if(ui.sheet && ui.sheet.type === 'daily') closeSheet(); }); }
  async reload(o = {}){
    // Leave through a blank page of the same origin, like a killed and reopened app.
    if(o.evict) await this.page.evaluate(() => { Storage.prototype.setItem = () => {}; saveState = () => true; });
    await this.page.goto(this.base + '/manifest.json');
    if(o.now) await this.page.clock.setSystemTime(new Date(o.now));
    await this.load();
  }
  state(){ return this.page.evaluate(k => JSON.parse(localStorage.getItem(k)), KEY); }
  calls(n){ return this.page.evaluate(n => window.__calls.filter(c => c[0] === n).map(c => c[1]), n); }
  text(){ return this.page.locator('#app').innerText(); }
  sheet(){ return this.page.locator('#sheet').innerText(); }
  async patch(fn){
    const s = await this.state(); fn(s); s.updatedAt = new Date(Date.now() + 1000).toISOString();
    const raw = JSON.stringify(s);
    await this.page.goto(this.base + '/manifest.json');
    this.native[KEY] = raw;
    await this.page.evaluate(([k, v]) => localStorage.setItem(k, v), [KEY, raw]);
    await this.load();
  }
  async tap(a, more = ''){
    await this.page.evaluate(() => { primaryAt = 0; });   // people pause between taps; the double tap test does not use this
    const scope = await this.page.locator('#sheet .sheet').count() && a !== 'undo' ? '#sheet .sheet ' : '';
    await this.page.locator(`${scope}[data-a=${a}]${more}`).first().click();
  }
  async log(times, o = {}){
    for(let i = 0; i < times; i++){
      if(await this.page.locator('[data-a=endRest]').count()) await this.tap('endRest');
      if(!await this.page.locator('[data-a=log]').count()) return;
      const before = await this.page.evaluate(() => state.active && loggedCount(state.active));
      await this.tap('log');
      if(await this.page.evaluate(() => state.active && loggedCount(state.active)) === before) await this.tap('log');
    }
    if(!o.keepRest && await this.page.locator('[data-a=endRest]').count()) await this.tap('endRest');
  }
}

(async () => {
  const server = http.createServer((q, r) => {
    const f = path.join(ROOT, decodeURIComponent(new URL(q.url, 'http://x').pathname));
    if(!f.startsWith(ROOT) || !fs.existsSync(f)){ r.writeHead(404); return r.end(); }
    r.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r);
  }).listen(0, '127.0.0.1');
  await new Promise(r => server.on('listening', r));
  const base = `http://127.0.0.1:${server.address().port}`, browser = await chromium.launch();
  const queue = Object.entries(tests).filter(([n]) => n.includes(process.argv[2] || '')), total = queue.length;
  let failed = 0;
  await Promise.all(Array.from({ length: 4 }, async () => {
    while(queue.length){
      const [name, fn] = queue.shift(), t = new T(browser, base);
      try{ await fn(t); assert.deepStrictEqual(t.errors, []); console.log('PASS  ' + name); }
      catch(e){ failed++; console.log('FAIL  ' + name + '\n      ' + String(e.stack).split('\n').slice(0, 14).join('\n      ')); }
      if(t.ctx) await t.ctx.close();
    }
  }));
  await browser.close(); server.close();
  console.log(`\n${total - failed} of ${total} passed`);
  process.exit(failed ? 1 : 0);
})();
