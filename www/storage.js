// State, durable storage, and migration from the previous version of Foundry.
//
// iOS can evict localStorage without warning, so it is only the working copy.
// Every save also goes straight to Capacitor Preferences (native UserDefaults),
// and on launch the newest readable copy wins. On the web there is no plugin
// and localStorage is all there is.
//
// STORE_KEY is from an old app name. Renaming it would orphan saved data.
const STORE_KEY = 'ironPlanData_v3';

// The untouched blob from before the rebuild. Written once, native side only
// when there is one, so it never competes with live data for localStorage space.
const SAFETY_KEY = 'foundryPreRebuild_v1';

let state = null;

function prefsPlugin(){
  return (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.Preferences) || null;
}

// Includes fields for retired features, so old data and old builds still work.
function defaultState(){
  return {
    planKey: "3x20",
    updatedAt: null,
    plan: null,           // the live plan
    active: null,         // unfinished session, see session.js
    cardioDraft: null,
    sessions: [],
    cardioSessions: [],
    blocks: [],           // 5-week blocks, oldest first: { id, start: 'YYYY-MM-DD', a Monday }
    backupId: null,       // marks this phone's iCloud copies, see backup.js
    dailyShown: null,     // the last date the daily summary was shown
    joined: {},           // lifts that share one history: { otherName: shownName }
    bests: {},
    lastDay: 0,
    bodyweights: [],
    measurements: [],
    photos: [],
    unlockedBadges: [],
    overrides: {},
    dayOrder: {},
    customExercises: {},
    customPlans: {},
    tierLadder: [],
    phases: [],
    intake: [],
    healthChecks: [],
    machineSetups: {},
    drafts: {},
    setCounts: {},
    hiddenExercises: {},
    program: null,
    lastRecapWeek: null,
    soreFlags: {},
    circuitMode: {},
    settings: {
      look:'dark',        // dark, light, or auto. `theme` is from the old app and is ignored
      theme:'system', coachTone:'standard', weeklySessionTarget:3, weeklySessionFloor:2, travelMode:false,
      loadCeiling:0, priorityMuscles:[], rotationWeeks:7, lastRotation:null,
      budgetsOn:false, fibreRampStart:null, budgetSetAtWeight:null, targetWeight:null,
      healthOn:false, healthSteps:true, healthWeight:false, healthBp:false, healthLastSync:null,
      budgets:{ kcal:0, protein:0, fat:0, carbs:0, fibre:0, alcoholUnits:0, waterMl:0, steps:0, creatineG:0 },
      restSeconds:60, weeklyGoal:0, handleWeight:2.5, notifyRest:false,
      progressionIncrement: 2, passcodeEnabled:false, passcodeHash: null, goalFocus:'muscle',
      units:'kg', displayName:'', shareStats:false, firstName:'', trainingDays:null
    }
  };
}

function migrateSession(s){
  const lifts = {};
  Object.entries(s.lifts || {}).forEach(([name, val])=>{
    if(Array.isArray(val)) lifts[name] = { sets: val, note: '' };
    else lifts[name] = { sets: val.sets || [], note: val.note || '' };
  });
  return Object.assign({}, s, { lifts });
}

// Reads both copies and returns the newest one that parses. Never writes.
// Throws when data exists but cannot be read, because carrying on with an
// empty state would overwrite it at the next save.
async function readNewestBlob(){
  const P = prefsPlugin();
  const copies = [localStorage.getItem(STORE_KEY)];
  let readFailed = false;
  if(P){
    try{ copies.push((await P.get({ key: STORE_KEY })).value); }
    catch(e){ readFailed = true; }
  }
  const present = copies.filter(c => c !== null && c !== undefined);
  const good = [];
  present.forEach(raw => {
    try{
      const data = JSON.parse(raw);
      if(data && typeof data === 'object') good.push({ raw, data });
    }catch(e){}
  });
  if(!good.length){
    if(present.length || readFailed) throw new Error('unreadable');
    return null;
  }
  return good.reduce((a, b) => (b.data.updatedAt || '') > (a.data.updatedAt || '') ? b : a);
}

// Fills in missing fields. Unknown and retired fields are kept as they are.
function normaliseState(data){
  const base = defaultState();
  const merged = Object.assign({}, base, data);
  Object.keys(base).forEach(k => {
    if(merged[k] === null || merged[k] === undefined) merged[k] = base[k];
  });
  merged.settings = Object.assign(base.settings, data.settings || {});
  merged.sessions = (Array.isArray(merged.sessions) ? merged.sessions : []).map(migrateSession);
  return merged;
}

async function readSafetyCopy(){
  const P = prefsPlugin();
  if(P) return (await P.get({ key: SAFETY_KEY })).value || null;
  return localStorage.getItem(SAFETY_KEY);
}

// Keeps the first copy ever made. Throws unless it reads back identical.
async function ensureSafetyCopy(raw){
  if(await readSafetyCopy()) return;
  const P = prefsPlugin();
  if(P) await P.set({ key: SAFETY_KEY, value: raw });
  else localStorage.setItem(SAFETY_KEY, raw);
  if(await readSafetyCopy() !== raw) throw new Error('safety copy did not verify');
}

async function bootState(){
  const found = await readNewestBlob();
  if(!found){
    state = normaliseState({});
    migrate(state);
    return;
  }
  if(!found.data.plan) await ensureSafetyCopy(found.raw);
  const next = normaliseState(found.data);
  const changed = migrate(next);
  state = next;
  if(changed) saveState();
  else if(localStorage.getItem(STORE_KEY) !== found.raw){
    try{ localStorage.setItem(STORE_KEY, found.raw); }catch(e){}
  }
}

// Writes both copies now. localStorage is synchronous; if it is full, the
// native copy still counts, and only a failure of both is reported.
function saveState(){
  state.updatedAt = new Date().toISOString();
  const raw = JSON.stringify(state);
  let local = true;
  try{ localStorage.setItem(STORE_KEY, raw); }catch(e){ local = false; }
  const P = prefsPlugin();
  if(P){
    try{
      P.set({ key: STORE_KEY, value: raw }).catch(()=>{ if(!local) saveFailed(); });
      return true;
    }catch(e){}
  }
  if(!local) saveFailed();
  return local;
}

function saveFailed(){
  if(typeof showToast === 'function') showToast('Not saved. Your phone storage may be full.', { long: true });
}

// ---------- Migration ----------

// "3 x 12", "3X12", and "3 x AMRAP" all parse.
function parseTarget(target){
  const m = String(target || '').match(/(\d+)\s*x\s*(\d+|amrap|max)/i);
  if(!m) return { sets: 3, reps: 10, amrap: false };
  const reps = parseInt(m[2]);
  return { sets: parseInt(m[1]), reps: reps || 10, amrap: !reps };
}

function newId(prefix){
  return prefix + '-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

// One day of an old plan with the saved order, swaps, removals, additions, and
// set counts applied, which is what the old Log screen showed.
function legacyDay(s, planKey, dayIdx){
  const plan = (s.customPlans || {})[planKey] || PLANS[planKey];
  const day = plan && plan.days[dayIdx];
  if(!day) return null;
  const key = planKey + '|' + dayIdx;
  const stored = (s.dayOrder || {})[key];
  const order = stored && stored.length === day.exercises.length ? stored : day.exercises.map((_, i) => i);
  const make = (ref, name, ex) => {
    const t = parseTarget(ex.target);
    return {
      ref, id: `${planKey}-${dayIdx}-${ref}`, name, muscle: ex.muscle || 'core',
      sets: Math.min(10, (s.setCounts || {})[key + '|' + ref] || t.sets), reps: t.reps, repsMax: t.reps, amrap: t.amrap, step: null
    };
  };
  const list = order
    .filter(i => !(s.hiddenExercises || {})[key + '|' + i])
    .map(i => make('b' + i, (s.overrides || {})[key + '|' + i] || day.exercises[i].name, day.exercises[i]));
  ((s.customExercises || {})[key] || []).forEach(ex => list.push(make('c' + ex.id, ex.name, ex)));
  return { id: `${planKey}-${dayIdx}`, name: day.name, exercises: list };
}

// Sets typed into the old list view but never logged become an unfinished
// session, so they come back as Resume or Save rather than vanishing.
function activeFromDraft(s){
  const drafts = Object.entries(s.drafts || {})
    .filter(([, d]) => d && d.lifts)
    .sort((a, b) => String(b[1].date).localeCompare(String(a[1].date)));
  for(const [key, draft] of drafts){
    const cutAt = key.lastIndexOf('|');
    const day = legacyDay(s, key.slice(0, cutAt), parseInt(key.slice(cutAt + 1)));
    if(!day) continue;
    let logged = 0;
    const exercises = day.exercises.map(ex => {
      const sets = ((draft.lifts[ex.ref] || {}).sets || [])
        .map(x => ({ w: parseFloat(x.w) || 0, r: parseFloat(x.r) || 0 }))
        .filter(x => x.r && (x.w || BODYWEIGHT_EXERCISES.has(ex.name)));
      logged += sets.length;
      return sessionExercise(ex, sets);
    });
    if(!logged) continue;
    delete s.drafts[key];
    const active = {
      v: 1, id: newId('s'), dayId: day.id, dayName: day.name,
      startedAt: draft.date, savedAt: draft.date, elapsedSec: 0, restEndsAt: null,
      cursor: null, entry: null, exercises
    };
    return active;
  }
  return null;
}

// Safe to run any number of times: it only acts while state.plan is missing.
function migrate(s){
  if(s.plan && Array.isArray(s.plan.days) && s.plan.days.length) return false;
  s.active = s.active || activeFromDraft(s);
  s.plan = {
    v: 1,
    days: PLANS.gym2.days.map((_, i) => {
      const day = legacyDay(Object.assign({}, s, { customPlans: {} }), 'gym2', i);
      day.exercises.forEach(ex => { delete ex.ref; });
      return day;
    })
  };
  return true;
}

// ---------- History ----------

const DAY_MS = 86400000;
function sameDay(a, b){ return new Date(a).toDateString() === new Date(b).toDateString(); }
function WU(){ return state.settings.units === 'lb' ? 'lb' : 'kg'; }
function defaultStep(){ return state.settings.progressionIncrement || 2; }

// Cable stacks marked in kg are usually 10 lb plates, so they run 27, 32, 36,
// 41. A step of 'stack' moves to the next real plate instead of adding a number.
function nextWeight(w, dir, step){
  if(step !== 'stack') return Math.max(0, Math.round((w + dir * (step || defaultStep())) * 100) / 100);
  const plate = WU() === 'lb' ? 10 : 4.536;
  let k = Math.floor(w / plate) + (dir > 0 ? 0 : 1);
  const at = n => Math.round(n * plate);
  if(dir > 0){ while(at(k) < w + 0.6) k++; }
  else { while(k > 0 && at(k) > w - 0.6) k--; }
  return at(Math.max(0, k));
}

function sessionVolume(lifts){
  return Math.round(Object.values(lifts).reduce((a, l) => a + l.sets.reduce((b, x) => b + x.w * x.r, 0), 0));
}

// The name a lift is shown under. Saved workouts always keep the original name,
// so joining can be undone at any time.
function liftName(name){ return state.joined[name] || name; }
function joinedTo(name){ return Object.keys(state.joined).filter(n => state.joined[n] === name); }
function joinLifts(name, other){
  const keep = liftName(name), drop = liftName(other);
  if(keep === drop) return;
  joinedTo(drop).concat(drop).forEach(n => { state.joined[n] = keep; });
}

// Every time this lift was logged, under any joined name, newest first.
function liftHistory(name){
  const shown = liftName(name);
  return state.sessions.map(s => {
    const found = Object.keys(s.lifts).filter(n => liftName(n) === shown).map(n => s.lifts[n]);
    return { date: s.date, sets: found.flatMap(l => l.sets), note: found.map(l => l.note).filter(Boolean).join('. ') };
  }).filter(x => x.sets.length);
}

function topSet(sets){
  return sets.reduce((best, x) => x.w > best.w || (x.w === best.w && x.r > best.r) ? x : best);
}

function planExercise(name){
  for(const day of state.plan.days){
    const ex = day.exercises.find(e => e.name === name);
    if(ex) return ex;
  }
  return null;
}

// As planExercise, but also finds a lift planned under a joined name.
function plannedLift(name){
  if(planExercise(name)) return planExercise(name);
  for(const day of state.plan.days){
    const ex = day.exercises.find(e => liftName(e.name) === liftName(name));
    if(ex) return ex;
  }
  return null;
}

// True when the last session hit the top of the rep range on every planned set.
function readyToGoUp(ex, sets, count){
  const top = topSet(sets);
  return !ex.amrap && top.w > 0 && sets.length >= count && sets.every(x => x.w === top.w && x.r >= (ex.repsMax || ex.reps));
}

// The workout after the last one logged. Older sessions only carry a name.
function nextDayIndex(){
  const days = state.plan.days;
  for(const s of state.sessions){
    const i = days.findIndex(d => s.dayId ? d.id === s.dayId : d.name === s.day);
    if(i !== -1) return (i + 1) % days.length;
  }
  return 0;
}

// ---------- Finished workout ----------

function liftSets(session, name){
  return Object.keys(session.lifts).filter(n => liftName(n) === liftName(name)).flatMap(n => session.lifts[n].sets);
}
// Top weight counts first, then every rep done at that weight.
function setsChange(now, before){
  const a = topSet(before), b = topSet(now), w = Math.round((b.w - a.w) * 100) / 100;
  const reps = sets => sets.filter(x => x.w === b.w).reduce((n, x) => n + x.r, 0);
  const diff = w || reps(now) - reps(before), size = Math.abs(diff), unit = w ? WU() : size === 1 ? 'rep' : 'reps';
  return { dir: Math.sign(diff), text: diff ? `${diff > 0 ? '+' : '\u2212'}${size} ${unit}` : 'Level' };
}
// Each lift against the last time this workout was done. A best is a heavier set
// than ever, or more reps than ever at the heaviest weight, and needs a past
// session to beat.
function sessionReport(session){
  const older = state.sessions.filter(s => s.id !== session.id && new Date(s.date) < new Date(session.date));
  const last = older.find(s => s.dayId && session.dayId ? s.dayId === session.dayId : s.day === session.day) || null;
  const names = [...new Set(Object.keys(session.lifts).map(liftName))];
  const lifts = names.map(name => {
    const sets = liftSets(session, name), past = older.flatMap(s => liftSets(s, name)), before = last ? liftSets(last, name) : [];
    const top = topSet(sets), best = past.length ? topSet(past) : null;
    return { name, sets, change: before.length ? setsChange(sets, before) : null, best: !!best && (top.w > best.w || (top.w === best.w && top.r > best.r)) };
  }).filter(l => l.sets.length);
  return { last, lifts };
}

// ---------- Blocks ----------

const BLOCK_WEEKS = 5;

// Blocks start on a Monday, kept as a plain local date so a time zone or clock
// change never moves a workout into another week.
function mondayOf(date, addWeeks){
  const d = new Date(date);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - (d.getDay() + 6) % 7 + 7 * (addWeeks || 0));
}
function dateKey(d){ return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }
function blockStart(block){ const [y, m, d] = block.start.split('-').map(Number); return new Date(y, m - 1, d); }
// 1 to 5 inside the block, 0 or less before it, and 6 or more once it has finished.
function blockWeek(block, date){ return Math.round((mondayOf(date) - blockStart(block)) / (7 * DAY_MS)) + 1; }
function currentBlock(){ return state.blocks[state.blocks.length - 1] || null; }

// [{ name, rows: [{ name, weeks: [best set or null, ...], notes: [{ week, text }] }] }]
// in plan order. An unfinished block also lists planned exercises not logged yet.
function blockTable(block){
  const days = [];
  const dayRow = name => days.find(d => d.name === name) || days[days.push({ name, rows: [] }) - 1];
  const liftRow = (day, name) => day.rows.find(r => r.name === name) || day.rows[day.rows.push({ name, weeks: Array(BLOCK_WEEKS).fill(null), notes: [] }) - 1];
  if(blockWeek(block, Date.now()) <= BLOCK_WEEKS) state.plan.days.forEach(d => d.exercises.forEach(e => liftRow(dayRow(d.name), liftName(e.name))));
  state.sessions.slice().reverse().forEach(s => {
    const week = blockWeek(block, s.date);
    if(week < 1 || week > BLOCK_WEEKS) return;
    const planned = state.plan.days.find(d => d.id === s.dayId);
    Object.entries(s.lifts).forEach(([name, l]) => {
      if(!l.sets.length) return;
      const row = liftRow(dayRow(planned ? planned.name : s.day), liftName(name)), best = row.weeks[week - 1];
      row.weeks[week - 1] = topSet(best ? [best, ...l.sets] : l.sets);
      if(l.note) row.notes.push({ week, text: l.note });
    });
  });
  return days;
}

// First week logged against the last. Weight counts first, then reps.
function blockChange(weeks){
  const done = weeks.filter(Boolean);
  if(done.length < 2) return null;
  const a = done[0], b = done[done.length - 1], w = Math.round((b.w - a.w) * 100) / 100, diff = w || b.r - a.r;
  const size = Math.abs(diff), unit = w ? WU() : size === 1 ? 'rep' : 'reps';
  return { dir: Math.sign(diff), text: diff ? `${diff > 0 ? '+' : '\u2212'}${size} ${unit}` : 'Level' };
}

// One entry for each lift across every day of the block.
function blockSummary(block){
  const lifts = [];
  blockTable(block).forEach(d => d.rows.forEach(r => {
    const same = lifts.find(l => l.name === r.name);
    if(!same){ lifts.push({ name: r.name, weeks: r.weeks.slice(), notes: r.notes.slice() }); return; }
    same.weeks = same.weeks.map((x, i) => x && r.weeks[i] ? topSet([x, r.weeks[i]]) : x || r.weeks[i]);
    same.notes = same.notes.concat(r.notes).sort((x, y) => x.week - y.week);
  }));
  return lifts.map(l => Object.assign(l, { change: blockChange(l.weeks) }));
}

// ---------- Cardio pace ----------

// How each activity's pace is expressed. 'split500': time per 500m, lower is
// better (Concept2 convention). 'minkm': minutes per km, lower is better.
// 'kmh': speed, higher is better. 'calmin': calories per minute, higher is better.
const CARDIO_PACE_MODES = {
  "Concept2 RowErg": "split500",
  "Concept2 SkiErg": "split500",
  "Concept2 BikeErg": "kmh",
  "Running": "minkm",
  "Cycling": "kmh",
  "Spinning Bike": "kmh",
  "Assault Bike": "calmin",
  "Stair Climber": "calmin",
};

function fmtSplit(seconds){
  const m = Math.floor(seconds / 60);
  const s = Math.round(seconds % 60);
  return `${m}:${String(s).padStart(2,'0')}`;
}

// Computes the pace of one logged session, or null when the needed fields are
// missing. Returns { value: display string, metric: number, higherIsBetter }.
function cardioPace(session){
  const mode = CARDIO_PACE_MODES[session.activity];
  if(!mode || !session.minutes) return null;
  if(mode === 'split500'){
    if(!session.distance) return null;
    const secPer500 = (session.minutes * 60) / (session.distance / 500);
    return { value: fmtSplit(secPer500) + '/500m', metric: secPer500, higherIsBetter: false };
  }
  if(mode === 'minkm'){
    if(!session.distance) return null;
    const minPerKm = session.minutes / (session.distance / 1000);
    return { value: fmtSplit(minPerKm * 60) + '/km', metric: minPerKm * 60, higherIsBetter: false };
  }
  if(mode === 'kmh'){
    if(!session.distance) return null;
    const kmh = (session.distance / 1000) / (session.minutes / 60);
    return { value: kmh.toFixed(1) + ' km/h', metric: kmh, higherIsBetter: true };
  }
  if(mode === 'calmin'){
    if(!session.calories) return null;
    const cm = session.calories / session.minutes;
    return { value: cm.toFixed(1) + ' cal/min', metric: cm, higherIsBetter: true };
  }
  return null;
}

// All paced sessions for an activity, oldest first: [{date, pace, minutes, rpe}]
function cardioPaceSeries(state, activity){
  return [...(state.cardioSessions || [])]
    .filter(s => s.activity === activity)
    .reverse()
    .map(s => ({ date: s.date, pace: cardioPace(s), minutes: s.minutes, rpe: s.rpe }))
    .filter(x => x.pace);
}

function bestCardioPace(series){
  if(series.length === 0) return null;
  return series.reduce((best, cur) =>
    (cur.pace.higherIsBetter ? cur.pace.metric > best.pace.metric : cur.pace.metric < best.pace.metric) ? cur : best
  );
}
