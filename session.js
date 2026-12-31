// The unfinished session, state.active. Every function here changes it in
// place; callers save straight afterwards. Nothing about a workout may live
// only in the DOM or a variable.
//
// { v, id, dayId, dayName, startedAt, savedAt, elapsedSec, restEndsAt,
//   cursor: { exId, setIdx }, entry: { w, r },
//   exercises: [{ id, name, muscle, target: { reps, repsMax, amrap }, step,
//                 start, note, setCount, sets: [{ w, r } | { skipped: true }] }] }
//
// The cursor points at an exercise id, not a position, so swapping or adding
// exercises never moves your place.

const RESUME_WINDOW_MS = 4 * 3600000;
const MAX_SETS = 10;

function sessionExercise(ex, sets){
  return {
    id: newId('e'), name: ex.name, muscle: ex.muscle,
    target: { reps: ex.reps, repsMax: ex.repsMax || ex.reps, amrap: !!ex.amrap },
    step: ex.step || null, start: ex.start || null, note: '',
    setCount: Math.max(ex.sets, (sets || []).length), sets: sets || []
  };
}

function startSession(day){
  const now = new Date().toISOString();
  state.active = {
    v: 1, id: newId('s'), dayId: day.id, dayName: day.name,
    startedAt: now, savedAt: now, elapsedSec: 0, restEndsAt: null,
    cursor: null, entry: null, exercises: day.exercises.map(ex => sessionExercise(ex))
  };
  moveOn();
}

function loggedSets(ex){ return ex.sets.filter(x => !x.skipped); }
function loggedCount(a){ return a.exercises.reduce((n, ex) => n + loggedSets(ex).length, 0); }
function isExerciseDone(ex){ return ex.sets.length >= ex.setCount; }
function currentExercise(){
  const a = state.active;
  return (a && a.cursor && a.exercises.find(e => e.id === a.cursor.exId)) || null;
}

function lastTimeSet(name, idx){
  const h = liftHistory(name)[0];
  return h ? h.sets[Math.min(idx, h.sets.length - 1)] : null;
}

// Weight carries on from the previous set today; reps from the same set last time.
function prefill(ex){
  const last = lastTimeSet(ex.name, ex.sets.length) || ex.start;
  const prev = loggedSets(ex).pop();
  return { w: prev ? prev.w : last ? last.w : 0, r: last ? last.r : ex.target.reps };
}

// Stays on the current exercise until it is done, then takes the next with sets
// left, wrapping round to any that were added or reopened earlier in the list.
// Leaves the cursor empty when nothing is left.
function moveOn(){
  const a = state.active;
  const at = a.cursor ? a.exercises.findIndex(e => e.id === a.cursor.exId) : -1;
  const from = Math.max(0, at);
  const ex = a.exercises.slice(from).concat(a.exercises.slice(0, from)).find(e => !isExerciseDone(e));
  if(!ex){ a.cursor = null; a.entry = null; return; }
  const same = a.cursor && a.cursor.exId === ex.id && a.cursor.setIdx === ex.sets.length && a.entry;
  a.cursor = { exId: ex.id, setIdx: ex.sets.length };
  if(!same) a.entry = prefill(ex);
}

function logSet(){
  const a = state.active, ex = currentExercise();
  if(!ex || isExerciseDone(ex)) return;
  ex.sets.push({ w: a.entry.w, r: a.entry.r });
  moveOn();
  a.restEndsAt = a.cursor ? Date.now() + (state.settings.restSeconds || 60) * 1000 : null;
}

function skipSet(){
  const ex = currentExercise();
  if(!ex || isExerciseDone(ex)) return;
  ex.sets.push({ skipped: true });
  state.active.restEndsAt = null;
  moveOn();
}

function skipExercise(id){
  const ex = state.active.exercises.find(e => e.id === id);
  while(ex.sets.length < ex.setCount) ex.sets.push({ skipped: true });
  moveOn();
}

function changeSetCount(id, delta){
  const ex = state.active.exercises.find(e => e.id === id);
  ex.setCount = Math.min(MAX_SETS, Math.max(1, ex.sets.length, ex.setCount + delta));
  moveOn();
}

// Jump to an exercise out of order, for when a machine is taken.
function goToExercise(id){
  const ex = state.active.exercises.find(e => e.id === id);
  if(isExerciseDone(ex)) return;
  state.active.cursor = { exId: id, setIdx: ex.sets.length };
  state.active.entry = prefill(ex);
}

// Logged sets stay under the old name; the new exercise takes the sets left.
function swapExercise(id, pick){
  const a = state.active;
  const i = a.exercises.findIndex(e => e.id === id);
  const old = a.exercises[i];
  const fresh = sessionExercise({
    name: pick.name, muscle: pick.muscle, reps: old.target.reps, repsMax: old.target.repsMax, amrap: old.target.amrap, step: null,
    sets: Math.max(1, old.setCount - old.sets.length)
  });
  const wasCurrent = a.cursor && a.cursor.exId === id;
  if(old.sets.length){
    old.setCount = old.sets.length;
    a.exercises.splice(i + 1, 0, fresh);
  } else a.exercises[i] = fresh;
  if(wasCurrent) a.cursor = { exId: fresh.id, setIdx: -1 };
  moveOn();
}

function addToSession(pick){
  const known = planExercise(pick.name);
  state.active.exercises.push(sessionExercise(known || { name: pick.name, muscle: pick.muscle, sets: 3, reps: 12 }));
  moveOn();
}

// Same day, or within four hours for a session that crosses midnight.
function canResume(a){
  return sameDay(a.savedAt, Date.now()) || Date.now() - new Date(a.savedAt).getTime() < RESUME_WINDOW_MS;
}

// Adds the session and clears the progress together, so one save covers both.
// Returns the record, or null when nothing was logged. An id that is already in
// history is never added again.
function finishSession(){
  const a = state.active;
  if(!a) return null;
  const lifts = {};
  a.exercises.forEach(ex => {
    const sets = loggedSets(ex);
    if(!sets.length) return;
    const lift = lifts[ex.name] = lifts[ex.name] || { sets: [], note: '' };
    lift.sets.push(...sets);
    lift.note = [lift.note, ex.note].filter(Boolean).join('. ');
  });
  state.active = null;
  if(!Object.keys(lifts).length) return null;
  const existing = state.sessions.find(s => s.id === a.id);
  if(existing) return existing;
  const record = {
    id: a.id, date: canResume(a) ? new Date().toISOString() : a.savedAt,
    day: a.dayName, dayId: a.dayId, plan: 'personal', lifts,
    volume: sessionVolume(lifts), durationSeconds: Math.round(a.elapsedSec)
  };
  state.sessions.push(record);
  state.sessions.sort((x, y) => new Date(y.date) - new Date(x.date));
  return record;
}
