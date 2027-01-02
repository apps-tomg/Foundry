// Screens and input. Data lives in storage.js, workout logic in session.js.
// Each screen is a function returning HTML. Taps are handled in one place:
// data-a names an entry in ACTIONS and receives the element's dataset.

const app = document.getElementById('app');
const sheetEl = document.getElementById('sheet');

// Screen state only. Anything worth keeping belongs in `state`.
const ui = { view: 'today', dayPick: null, planDay: 0, month: null, lift: null, liftBack: 'history', blockAt: null, activity: null, allLifts: false, sheet: null, editSet: null, done: null };

const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
const round2 = n => Math.round(n * 100) / 100;
const infoFor = name => EXERCISE_INFO[name] || EXERCISE_INFO[INFO_ALIASES[name]];
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const dateText = (d, opts) => new Date(d).toLocaleDateString('en-GB', opts || { day: 'numeric', month: 'long' });

const ICONS = {
  today: '<path d="M4 9v6M7 6v12M17 6v12M20 9v6M7 12h10"/>',
  history: '<path d="M4 18l5-6 4 3 7-9"/><path d="M15 6h5v5"/>',
  plan: '<path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01"/>',
  down: '<path d="M5 9l7 7 7-7"/>', back: '<path d="M15 5l-7 7 7 7"/>', next: '<path d="M9 5l7 7-7 7"/>',
  grip: '<path d="M5 9h14M5 15h14"/>',
  settings: '<path d="M4 8h9M19 8h1M4 16h1M11 16h9"/><circle cx="16" cy="8" r="2.6"/><circle cx="8" cy="16" r="2.6"/>'
};
const icon = (n, size) => `<svg style="width:${(size || 22) / 16}rem;height:${(size || 22) / 16}rem" viewBox="0 0 24 24" aria-hidden="true">${ICONS[n]}</svg>`;

function haptic(){
  try{ window.Capacitor.Plugins.Haptics.impact({ style: 'LIGHT' }).catch(() => {}); }catch(e){}
}

// Scales every size in style.css with the iPhone's text size setting. Capped so
// the layout never gets narrower than 280 points, and never below standard size,
// which would make the buttons too small to tap.
function systemTextSize(){
  if(!navigator.maxTouchPoints || !CSS.supports('font', '-apple-system-body')) return 17;
  const probe = document.createElement('span');
  probe.style.cssText = 'font:-apple-system-body;position:absolute;visibility:hidden';
  probe.textContent = 'x';
  document.body.appendChild(probe);
  const size = parseFloat(getComputedStyle(probe).fontSize);
  probe.remove();
  return size || 17;
}
function fitText(){
  const root = document.documentElement, most = Math.min(1.3, Math.max(1, innerWidth / 280));
  const scale = Math.max(1, Math.min(most, systemTextSize() / 17));
  root.style.fontSize = 16 * scale + 'px';
  root.classList.toggle('short', innerHeight / scale <= 740);
  root.classList.toggle('narrow', innerWidth / scale <= 360);
}
window.addEventListener('resize', fitText);

let toastTimer = null, toastUndo = null;
function showToast(msg, opts){
  const t = document.getElementById('toast');
  toastUndo = (opts && opts.undo) || null;
  t.innerHTML = `<div><span>${esc(msg)}</span>${toastUndo ? '<button type="button" data-a="undo">Undo</button>' : ''}</div>`;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), opts && (opts.undo || opts.long) ? 7000 : 2200);
}

// ---------- Session timer ----------
// Runs only while the workout screen is open, counted from timestamps so a
// locked phone loses nothing. Banked into state.active at every save.
let tickFrom = null;

function save(){
  const a = state.active;
  if(a){
    const now = Date.now();
    if(tickFrom !== null){ a.elapsedSec += (now - tickFrom) / 1000; tickFrom = now; a.savedAt = new Date(now).toISOString(); }
  }
  clearTimeout(entryTimer);
  entryTimer = null;
  return saveState();
}

// Steppers can be tapped quickly, so their saves are grouped.
let entryTimer = null;
function saveSoon(){
  clearTimeout(entryTimer);
  entryTimer = setTimeout(save, 250);
}

// ---------- Rest ----------

const REST_NOTIF_ID = 424243;
let restTimer = null, audio = null;

function restLeft(){
  const a = state.active;
  return a && a.restEndsAt ? Math.max(0, Math.ceil((a.restEndsAt - Date.now()) / 1000)) : 0;
}
function restText(s){ return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; }
function restPct(){ return Math.min(100, restLeft() / (state.settings.restSeconds || 60) * 100); }

function beginRest(){
  const a = state.active;
  if(a && a.restEndsAt && state.settings.notifyRest) window.FoundryNotify.scheduleAt(REST_NOTIF_ID, 'Rest over', 'Time for your next set.', new Date(a.restEndsAt));
}
function cancelRest(){
  if(state.active) state.active.restEndsAt = null;
  window.FoundryNotify.cancel(REST_NOTIF_ID);
}
function tickRest(){
  if(!state.active || !state.active.restEndsAt || ui.view !== 'workout') return;
  const left = restLeft();
  if(!left){
    const late = Date.now() - state.active.restEndsAt > 3000;
    state.active.restEndsAt = null;
    save();
    if(!late){ beep(); haptic(); }
    render();
    return;
  }
  const text = document.querySelector('.rest b'), fill = document.querySelector('.rest i');
  if(text) text.textContent = 'Rest ' + restText(left);
  if(fill) fill.style.width = restPct() + '%';
}
function beep(){
  try{
    if(!audio) return;
    const osc = audio.createOscillator(), gain = audio.createGain();
    osc.frequency.value = 880;
    osc.connect(gain); gain.connect(audio.destination);
    gain.gain.setValueAtTime(0.2, audio.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + 0.4);
    osc.start(); osc.stop(audio.currentTime + 0.4);
  }catch(e){}
}
// iOS only allows sound that was set up during a tap.
function wakeAudio(){
  try{
    audio = audio || new (window.AudioContext || window.webkitAudioContext)();
    if(audio.state === 'suspended') audio.resume();
  }catch(e){}
}

// ---------- Shared pieces ----------

function nav(){
  const on = { lift: 'history', activity: 'history', block: 'history' }[ui.view] || ui.view;
  return `<nav aria-label="Main">${[['today', 'Today'], ['history', 'History'], ['plan', 'Plan']].map(([v, t]) =>
    `<button type="button" data-a="go" data-v="${v}"${on === v ? ' aria-current="page"' : ''}>${icon(v, 26)}${t}</button>`).join('')}</nav>`;
}

function stepper(what, value, unit, name){
  const text = value === null ? '-' : value.toLocaleString('en-GB');
  return `<div class="step">
    <button type="button" data-a="step" data-w="${what}" data-d="-1" aria-label="Less ${name}">&minus;</button>
    <button type="button" class="num${text.length > 4 ? ' long' : ''}" data-a="pad" data-w="${what}" aria-label="${name}, ${text} ${unit}. Tap to type"><b>${text}</b><span>${unit}</span></button>
    <button type="button" data-a="step" data-w="${what}" data-d="1" aria-label="More ${name}">+</button>
  </div>`;
}

function setText(x, name){
  if(x.skipped) return 'Skipped';
  return x.w || !BODYWEIGHT_EXERCISES.has(name) ? `${x.w} &times; ${x.r}` : plural(x.r, 'rep');
}
function setsText(sets){
  const same = sets.every(x => x.w === sets[0].w);
  if(!same) return sets.map(x => `${x.w} × ${x.r}`).join(', ');
  return (sets[0].w ? `${sets[0].w} ${WU()}: ` : 'Reps: ') + sets.map(x => x.r).join(', ');
}
function repsText(ex){ return ex.amrap ? 'max' : ex.repsMax > ex.reps ? `${ex.reps}-${ex.repsMax}` : ex.reps; }
function targetText(ex){ return ex.amrap ? 'as many as you can' : `${ex.repsMax > ex.reps ? `${ex.reps} to ${ex.repsMax}` : ex.reps} reps`; }
function stepText(step){ return step === 'stack' ? 'Next plate' : `${step || defaultStep()} ${WU()}`; }
function topText(sets){ const t = topSet(sets); return t.w ? `${t.w} ${WU()}` : plural(t.r, 'rep'); }

// Shown only once a PIN is saved. It lives in state.settings, never in the code.
function withPin(button){
  return state.settings.gymPin ? `<div class="split">${button}<button type="button" class="quiet" data-a="pin">Gym PIN</button></div>` : button;
}
function pinText(){ const p = state.settings.gymPin; return p.length === 8 ? p.slice(0, 4) + ' ' + p.slice(4) : p; }

// ---------- Today ----------

function trainedKind(day){
  if(state.sessions.some(s => sameDay(s.date, day))) return 'lift';
  return state.cardioSessions.some(s => sameDay(s.date, day)) ? 'cardio' : '';
}

function weekStrip(){
  const now = new Date(), monday = new Date(now);
  monday.setDate(now.getDate() - (now.getDay() + 6) % 7);
  return `<div class="week">${'MTWTFSS'.split('').map((l, i) => {
    const d = new Date(monday); d.setDate(monday.getDate() + i);
    const done = trainedKind(d);
    return `<span class="${sameDay(d, now) ? 'today ' : ''}${done ? 'done' : ''}" role="img" aria-label="${dateText(d, { weekday: 'long' })}${done ? ', trained' : ''}">${l}</span>`;
  }).join('')}</div>`;
}

function buildDaysLeft(){
  if(!BUILD_DATE) return null;
  return Math.ceil((new Date(BUILD_DATE).getTime() + 90 * DAY_MS - Date.now()) / DAY_MS);
}

function todayIndex(){
  const n = state.plan.days.length;
  return ui.dayPick !== null && ui.dayPick < n ? ui.dayPick : nextDayIndex();
}

function dayMinutes(day){
  const sets = day.exercises.reduce((n, e) => n + e.sets, 0);
  return sets ? Math.max(5, Math.round(sets * ((state.settings.restSeconds || 60) + 45) / 300) * 5) : 0;
}

// The PIN and today's plan, on the first open of each day. It stays out of the
// way once training has started or is done, and never covers a screen in use.
function dailySummary(){
  const today = dateKey(new Date());
  if(state.dailyShown === today || state.active || ui.sheet || ui.view === 'cardio') return;
  if(state.sessions.some(s => dateKey(new Date(s.date)) === today)) return;
  state.dailyShown = today;
  ui.dayPick = null;
  save();
  if(ui.view !== 'today') go('today'); else render();
  openSheet('daily');
}
function dailyRow(ex){
  const last = liftHistory(ex.name)[0], top = last && topSet(last.sets), up = last && readyToGoUp(ex, last.sets, ex.sets);
  const weight = up ? `${nextWeight(top.w, 1, ex.step)} ${WU()}` : top ? (top.w ? `${top.w} ${WU()}` : '') : ex.start && ex.start.w ? `${ex.start.w} ${WU()}` : 'New';
  return `<div class="row"><span><b>${esc(ex.name)}</b><small>${up ? `Up from ${top.w} ${WU()}` : `${plural(ex.sets, 'set')}${ex.amrap ? ', ' : ' of '}${ex.amrap ? targetText(ex) : repsText(ex)}`}</small></span><strong${up ? ' class="up"' : ''}>${weight}</strong></div>`;
}

// ---------- iCloud backup ----------

function copyTime(c){ return new Date(c.modified).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }); }
function cloudStatus(){
  if(cloud.problem === 'off') return 'Off. Turn on iCloud Drive for Foundry in iPhone Settings';
  const own = ownCopies()[0];
  if(cloud.problem) return `Last try failed${own ? `. Saved ${copyTime(own)}` : ''}`;
  if(!own) return hasHistory(state) ? 'Checking' : 'Starts after your first workout';
  return `Saved ${copyTime(own)}${own.uploaded ? '' : ', waiting to upload'}`;
}
// Quiet while it works. Speaks up when it is off, or has failed for a week, or
// when an empty app could be filled from a copy.
function cloudNote(){
  if(!cloudPlugin()) return '';
  if(!hasHistory(state)) return cloud.copies.length ? `<button type="button" class="row block" data-a="cloud"><span><b>Backup found in iCloud</b><small>Saved ${copyTime(cloud.copies[0])}. Tap to restore</small></span>${icon('next', 20)}</button>` : '';
  const own = ownCopies()[0], stale = cloud.problem === 'failed' && (!own || Date.now() - own.modified > 7 * DAY_MS);
  return cloud.problem === 'off' || stale ? `<p class="note">${cloud.problem === 'off' ? 'iCloud backup is off. Turn on iCloud Drive for Foundry in iPhone Settings.' : 'iCloud backup is not working. Save a copy in Plan, Settings.'}</p>` : '';
}
function cloudChanged(){
  if(ui.sheet && ['settings', 'cloud'].includes(ui.sheet.type)) renderSheet();
  else if(ui.view === 'today' && !ui.sheet) render();
}

function viewToday(){
  if(state.active) return viewUnfinished();
  const days = state.plan.days, i = todayIndex(), day = days[i], other = days[(i + 1) % days.length];
  const left = buildDaysLeft(), mins = dayMinutes(day);
  return `<main class="page">
    <header class="top"><div><span class="muted">${dateText(Date.now(), { weekday: 'long', day: 'numeric', month: 'long' })}</span><h1>${esc(day.name)}</h1></div>
      ${days.length > 1 ? `<button type="button" class="pill" data-a="otherDay">${esc(other.name)} instead</button>` : ''}</header>
    ${weekStrip()}
    ${blockRow(false)}
    ${cloudNote()}
    ${left !== null && left <= 14 ? `<p class="note">${left > 0 ? `This TestFlight build expires in ${plural(left, 'day')}.` : 'This TestFlight build has expired.'} Run a new build to keep using Foundry.</p>` : ''}
    <section>
      <div class="bar small muted"><span>${plural(day.exercises.length, 'exercise')}${mins ? `, about ${mins} min` : ''}</span><span>Last time</span></div>
      <div class="rows lead">${day.exercises.map(ex => {
        const h = liftHistory(ex.name)[0];
        return `<div class="row"><span><b>${esc(ex.name)}</b><small>${plural(ex.sets, 'set')}${ex.amrap ? ', ' + targetText(ex) : ' of ' + repsText(ex)}</small></span><strong>${h ? topText(h.sets) : `<span class="muted">${ex.start && ex.start.w ? `${ex.start.w} ${WU()}` : 'New'}</span>`}</strong></div>`;
      }).join('') || '<p class="muted" style="padding:1.125rem 0">Nothing on this day yet. Add exercises in Plan.</p>'}</div>
    </section>
  </main>
  <div class="foot">${day.exercises.length ? '<button type="button" class="main" data-a="start">Start</button>' : '<button type="button" class="main" data-a="go" data-v="plan">Open Plan</button>'}
    ${withPin('<button type="button" class="quiet" data-a="cardio">Log cardio</button>')}</div>${nav()}`;
}

function viewUnfinished(){
  const a = state.active, n = loggedCount(a), ex = currentExercise(), fresh = canResume(a);
  const when = fresh ? `Started ${new Date(a.startedAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}, not finished` : `${dateText(a.savedAt, { weekday: 'long', day: 'numeric', month: 'long' })}, not finished`;
  return `<main class="page">
    <header class="top"><div><span class="muted">${when}</span><h1>${esc(a.dayName)}</h1></div></header>
    <p style="font-size:1.125rem">${plural(n, 'set')} saved.${fresh && ex ? ` Next: ${esc(ex.name)}.` : ''}</p>
    <div class="rows lead">${a.exercises.map(e => {
      const sets = loggedSets(e);
      return `<div class="row"><span><b>${esc(e.name)}</b><small>${sets.length ? esc(setsText(sets)) : e.sets.length ? 'Skipped' : 'Not started'}</small></span><span class="dots" role="img" aria-label="${sets.length} of ${e.setCount} sets logged">${Array.from({ length: e.setCount }, (_, i) => `<i class="${i < sets.length ? 'on' : ''}"></i>`).join('')}</span></div>`;
    }).join('')}</div>
  </main>
  <div class="foot">${fresh
    ? `<button type="button" class="main" data-a="resume">${ex ? `Resume at set ${ex.sets.length + 1}` : 'Finish and log'}</button>
       <div class="split"><button type="button" class="quiet" data-a="finish"${n ? '' : ' disabled hidden'}>Finish and log</button><button type="button" class="quiet muted" data-a="discard">Discard</button></div>`
    : `${n ? '<button type="button" class="main" data-a="finish">Save session</button>' : ''}<button type="button" class="quiet muted" data-a="discard">Discard</button>`}
  </div>${nav()}`;
}

// ---------- Workout ----------

function viewWorkout(){
  const a = state.active, edit = ui.editSet;
  const ex = edit ? a.exercises.find(e => e.id === edit.exId) : currentExercise();
  if(!ex) return viewToday();
  const entry = edit || a.entry, at = a.exercises.indexOf(ex);
  const last = liftHistory(ex.name)[0], setup = state.machineSetups[ex.name];
  const noted = ex.note || (liftHistory(ex.name).find(x => x.note) || {}).note;
  const bw = BODYWEIGHT_EXERCISES.has(ex.name);
  const goUp = last && readyToGoUp(ex.target, last.sets, ex.setCount);
  const track = Array.from({ length: ex.setCount }, (_, i) => {
    const x = ex.sets[i], now = edit ? i === edit.idx : i === ex.sets.length;
    if(x) return `<button type="button" class="${x.skipped ? '' : 'on'}${now ? ' now' : ''}" data-a="editSet" data-i="${i}" aria-label="Set ${i + 1}, ${setText(x, ex.name)}. Tap to correct"><b>${setText(x, ex.name)}</b>Set ${i + 1}</button>`;
    const l = last && last.sets[i];
    return `<div class="${now ? 'now' : ''}"><b>${l ? setText(l, ex.name) : `Set ${i + 1}`}</b>${l ? 'Last time' : ''}</div>`;
  }).join('');
  const resting = !edit && restLeft() > 0;
  return `<main class="page work">
    <div class="bar"><button type="button" class="round" data-a="leave" aria-label="Leave workout. Progress is saved">${icon('down', 20)}</button>
      <span class="muted count"><span class="word">Exercise </span>${at + 1} of ${a.exercises.length}</span>
      <button type="button" class="pill" data-a="change">Change</button></div>
    <button type="button" class="name" data-a="how" data-n="${esc(ex.name)}" aria-label="${esc(ex.name)}. Tap for instructions"><h1 class="sm">${esc(ex.name)}</h1></button>
    <p class="muted">Target ${targetText(ex.target)}${setup ? `. ${esc(setup)}` : ''}</p>
    ${noted ? `<p class="noted">${esc(noted)}</p>` : ''}
    ${goUp && !ex.sets.length ? `<p class="note">You hit every set last time. Try ${nextWeight(topSet(last.sets).w, 1, ex.step)} ${WU()}.</p>` : ''}
    <div class="track${ex.setCount > 4 ? ' many' : ''}" style="--n:${ex.setCount > 5 ? 5 : ex.setCount}">${track}</div>
    <div class="steps">${stepper('w', entry.w, bw ? WU() + ' added' : WU(), 'weight')}${stepper('r', entry.r, 'reps', 'reps')}</div>
  </main>
  <div class="foot last">${edit
    ? `<button type="button" class="main" data-a="saveEdit">Update set ${edit.idx + 1}</button><button type="button" class="quiet muted" data-a="cancelEdit">Cancel</button>`
    : `${resting
      ? `<button type="button" class="rest" data-a="endRest"><i style="width:${restPct()}%"></i><span><b>Rest ${restText(restLeft())}</b>Skip</span></button>`
      : `<button type="button" class="main" data-a="log">Log set ${ex.sets.length + 1}</button>`}
      <div class="split"><button type="button" class="quiet muted" data-a="skip">Skip this set</button><button type="button" class="quiet muted" data-a="note">${ex.note ? 'Edit note' : 'Add note'}</button></div>`}</div>`;
}

function viewDone(){
  const n = Object.values(ui.done.lifts).reduce((c, l) => c + l.sets.length, 0), { last, lifts } = sessionReport(ui.done), bests = lifts.filter(l => l.best).length;
  const mins = Math.round((ui.done.durationSeconds || 0) / 60);
  return `<main class="page"><div class="finished"><b>${n}</b><h1 class="sm">${n === 1 ? 'set' : 'sets'} done. Session saved.</h1><p class="muted">${[mins && `${mins} min`, bests && plural(bests, 'new best')].filter(Boolean).join(', ')}</p></div>
    <section><h2>${last ? `Since ${dateText(last.date, { weekday: 'long', day: 'numeric', month: 'long' })}` : 'What you did'}</h2><div class="rows lead">${lifts.map(l =>
      `<div class="row"><span><b>${esc(l.name)}</b><small>${esc(setsText(l.sets))}</small>${l.best ? '<small class="best">New best</small>' : ''}</span>${l.change ? `<strong class="${l.change.dir > 0 ? 'up' : 'muted'}">${l.change.text}</strong>` : ''}</div>`).join('')}</div></section></main>
    <div class="foot last"><button type="button" class="main" data-a="go" data-v="history">See history</button>${withPin('<button type="button" class="quiet" data-a="go" data-v="today">Done</button>')}</div>`;
}

// ---------- Cardio ----------

const usesCalories = activity => CARDIO_PACE_MODES[activity] === 'calmin';

function cardioFrom(activity){
  const last = state.cardioSessions.find(s => s.activity === activity);
  return { date: new Date().toISOString(), activity, minutes: last ? last.minutes : 20, distance: (last && last.distance) || 0, calories: (last && last.calories) || 0 };
}
function recentActivities(){
  const names = [...new Set(state.cardioSessions.map(s => s.activity))];
  const list = [...new Set([...names, 'Concept2 RowErg', 'Running', 'Cycling'])].slice(0, 3);
  const cur = state.cardioDraft.activity;
  return list.includes(cur) ? list : [cur, ...list.slice(0, 2)];
}

function viewCardio(){
  const c = state.cardioDraft, cal = usesCalories(c.activity);
  const pace = cardioPace(c), last = cardioPaceSeries(state, c.activity).pop();
  return `<main class="page work">
    <div class="bar"><button type="button" class="round" data-a="closeCardio" aria-label="Close">${icon('down', 20)}</button></div>
    <h1 class="sm" style="margin-bottom:1rem">Log cardio</h1>
    <div class="chips">${recentActivities().map(n => `<button type="button" class="pill" data-a="activity" data-n="${esc(n)}" aria-pressed="${n === c.activity}">${esc(n.replace('Concept2 ', ''))}</button>`).join('')}<button type="button" class="pill" data-a="moreActivities">More</button></div>
    <div class="steps">${stepper('min', c.minutes, 'minutes', 'time')}${cal ? stepper('cal', c.calories, 'calories, optional', 'calories') : stepper('dist', c.distance, 'metres, optional', 'distance')}</div>
    <p class="muted" style="text-align:center;min-height:1.4375rem">${pace ? esc(pace.value) + (last ? `. Last time ${esc(last.pace.value)}.` : '.') : ''}</p>
  </main><div class="foot last"><button type="button" class="main" data-a="saveCardio">Save</button></div>`;
}

// ---------- History ----------

function calendar(){
  const m = ui.month, first = (new Date(m.y, m.m, 1).getDay() + 6) % 7, count = new Date(m.y, m.m + 1, 0).getDate();
  let html = 'MTWTFSS'.split('').map(l => `<small aria-hidden="true">${l}</small>`).join('') + '<span></span>'.repeat(first), cardio = false;
  for(let d = 1; d <= count; d++){
    const date = new Date(m.y, m.m, d), today = sameDay(date, Date.now()) ? ' today' : '';
    const lifted = state.sessions.some(s => sameDay(s.date, date)), moved = state.cardioSessions.some(s => sameDay(s.date, date));
    const kind = [lifted && 'lift', moved && 'cardio'].filter(Boolean).join(' ');
    if(moved) cardio = true;
    html += kind ? `<button type="button" class="${kind}${today}" data-a="day" data-t="${date.getTime()}" aria-label="${dateText(date)}, ${kind.replace('lift', 'workout').replace(' ', ' and ')}">${d}</button>` : `<span class="${today}">${d}</span>`;
  }
  return `<div class="cal">${html}</div>${cardio ? '<p class="small muted">A line under the date means cardio.</p>' : ''}`;
}

function trend(points, better){
  if(points.length < 2) return '';
  const min = Math.min(...points), span = Math.max(...points) - min;
  return `<svg viewBox="0 0 76 36" aria-hidden="true" style="width:4.75rem;height:2.25rem;color:var(--ember-ink);stroke-width:3.5"><polyline points="${points.map((v, i) => {
    const up = span ? (v - min) / span : 0.5;
    return `${3 + i * 70 / (points.length - 1)},${3 + 30 * (better === 'low' ? up : 1 - up)}`;
  }).join(' ')}"/></svg>`;
}

function liftSummary(name){
  const h = liftHistory(name).slice(0, 8).reverse(), tops = h.map(x => topSet(x.sets));
  const weighted = tops.some(t => t.w), vals = tops.map(t => weighted ? t.w : t.r);
  const diff = round2(vals[vals.length - 1] - vals[0]), unit = weighted ? ` ${WU()}` : ' reps';
  const weeks = Math.max(1, Math.round((new Date(h[h.length - 1].date) - new Date(h[0].date)) / (7 * DAY_MS)));
  return { h, vals, weighted, text: h.length < 2 ? 'Logged once' : diff ? `${diff > 0 ? 'Up' : 'Down'} ${Math.abs(diff)}${unit} in ${plural(weeks, 'week')}` : `Same for ${plural(weeks, 'week')}` };
}

function viewHistory(){
  const now = new Date();
  ui.month = ui.month || { y: now.getFullYear(), m: now.getMonth() };
  const m = ui.month, inMonth = s => { const d = new Date(s.date); return d.getFullYear() === m.y && d.getMonth() === m.m; };
  const lifts = state.sessions.filter(inMonth).length, cardio = state.cardioSessions.filter(inMonth).length;
  const isNow = m.y === now.getFullYear() && m.m === now.getMonth();
  const names = [...new Set(state.sessions.flatMap(s => Object.keys(s.lifts).filter(n => s.lifts[n].sets.length).map(liftName)))];
  const shown = ui.allLifts ? names : names.slice(0, 8), acts = [...new Set(state.cardioSessions.map(s => s.activity))];
  return `<main class="page">
    <header class="top"><div><span class="muted">${plural(lifts, 'workout')}${cardio ? `, ${cardio} cardio` : ''}</span><h1 class="month">${new Date(m.y, m.m, 1).toLocaleDateString('en-GB', m.y === now.getFullYear() ? { month: 'long' } : { month: 'short', year: 'numeric' })}</h1></div>
      <div style="flex-direction:row;gap:0.5rem"><button type="button" class="round" data-a="month" data-d="-1" aria-label="Previous month">${icon('back', 20)}</button><button type="button" class="round" data-a="month" data-d="1" aria-label="Next month"${isNow ? ' disabled style="opacity:.35"' : ''}>${icon('next', 20)}</button></div></header>
    ${calendar()}
    ${blockRow(true)}
    ${names.length ? `<section><h2>Your lifts</h2><div class="rows lead">${shown.map(n => {
      const s = liftSummary(n);
      return `<button type="button" class="row" data-a="lift" data-n="${esc(n)}"><span><b>${esc(n)}</b><small>${s.text}</small></span>${trend(s.vals)}<strong>${topText(s.h[s.h.length - 1].sets)}</strong></button>`;
    }).join('')}</div>${names.length > shown.length ? `<button type="button" class="quiet" data-a="allLifts">Show all ${names.length} lifts</button>` : ''}</section>` : '<p class="muted">Your workouts will appear here.</p>'}
    ${acts.length ? `<section><h2>Your cardio</h2><div class="rows lead">${acts.map(n => {
      const all = state.cardioSessions.filter(s => s.activity === n), p = cardioPaceSeries(state, n).slice(-8), l = p[p.length - 1];
      return `<button type="button" class="row" data-a="act" data-n="${esc(n)}"><span><b>${esc(n)}</b><small>${plural(all.length, 'session')}</small></span>${l ? trend(p.map(x => x.pace.metric), l.pace.higherIsBetter ? 'high' : 'low') : ''}<strong>${l ? esc(l.pace.value) : `${all[0].minutes} min`}</strong></button>`;
    }).join('')}</div></section>` : ''}
  </main>${nav()}`;
}

function bars(items){
  const vals = items.map(x => x.v), min = Math.min(...vals), span = Math.max(...vals) - min;
  return `<div class="bars">${items.map(x => `<div><b>${esc(x.t)}</b><i style="height:${(span ? 60 + 105 * (x.v - min) / span : 110) / 16}rem"></i><small>${dateText(x.d, { day: 'numeric', month: 'short' })}</small></div>`).join('')}</div>`;
}
const backTo = (view, label) => `<button type="button" class="quiet muted" data-a="go" data-v="${view}" style="align-self:flex-start;display:flex;align-items:center;gap:0.375rem">${icon('back', 20)}${label}</button>`;
const backBar = backTo('history', 'History');

function liftAdvice(name, last){
  const ex = plannedLift(name), top = topSet(last.sets);
  if(!ex) return '';
  if(ex.amrap || !top.w) return ` Beat ${plural(top.r, 'rep')} next time.`;
  const up = `${nextWeight(top.w, 1, ex.step)} ${WU()}`;
  return readyToGoUp(ex, last.sets, ex.sets) ? ` You hit every set, so go to ${up} next time.` : ` Hit ${ex.repsMax || ex.reps} on every set, then go to ${up}.`;
}

function viewLift(){
  const s = liftSummary(ui.lift), all = liftHistory(ui.lift), others = joinedTo(ui.lift);
  return `<main class="page">${ui.liftBack === 'block' ? backTo('block', '5-week block') : backBar}<h1 class="sm">${esc(ui.lift)}</h1>
    <p style="font-size:1.125rem">${s.text}.${esc(liftAdvice(ui.lift, all[0]))}</p>
    ${bars(s.h.slice(-5).map(x => { const t = topSet(x.sets); return { v: s.weighted ? t.w : t.r, t: s.weighted ? t.w : t.r, d: x.date }; }))}
    <div class="rows lead">${all.slice(0, 30).map(x => `<button type="button" class="row" data-a="day" data-t="${new Date(x.date).getTime()}"><span><b>${esc(setsText(x.sets))}</b><small>${dateText(x.date, { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' })}</small>${x.note ? `<small>${esc(x.note)}</small>` : ''}</span></button>`).join('')}</div>
    ${infoFor(ui.lift) ? `<button type="button" class="ring" data-a="how" data-n="${esc(ui.lift)}">How to do it</button>` : ''}
    ${others.length ? `<p class="muted">Includes ${esc(others.join(', '))}.</p>` : ''}
    <div class="split" style="${others.length ? '' : 'grid-template-columns:1fr'}"><button type="button" class="quiet" data-a="join">Join another lift</button>${others.length ? '<button type="button" class="quiet muted" data-a="separate">Separate</button>' : ''}</div>
  </main>${nav()}`;
}

// ---------- 5-week block ----------

function blockTitle(b){
  const week = blockWeek(b, Date.now());
  if(week < 1) return `Starts ${dateText(blockStart(b))}`;
  return week > BLOCK_WEEKS ? 'Block finished' : `Week ${week} of ${BLOCK_WEEKS}`;
}
// Today shows this only while a block is running or has just finished.
function blockRow(always){
  const b = currentBlock(), week = b && blockWeek(b, Date.now());
  if(!always && (!b || week < 1 || week > BLOCK_WEEKS + 2)) return '';
  const text = !b ? 'Compare each lift week by week' : week > BLOCK_WEEKS ? 'See what went up' : 'See each lift week by week';
  return `<button type="button" class="row block" data-a="block"><span><b>${b ? blockTitle(b) : '5-week block'}</b><small>${text}</small></span>${icon('next', 20)}</button>`;
}

function blockSummaryView(b){
  const all = blockSummary(b), group = (title, list) => list.length ? `<section><h2>${title}</h2><div class="rows lead">${list.map(l =>
    `<button type="button" class="row" data-a="lift" data-n="${esc(l.name)}"><span><b>${esc(l.name)}</b>${l.notes.map(n => `<small>Week ${n.week}: ${esc(n.text)}</small>`).join('')}</span>${l.change && l.change.dir ? `<strong>${l.change.text}</strong>` : ''}</button>`).join('')}</div></section>` : '';
  return group('Went up', all.filter(l => l.change && l.change.dir > 0)) + group('Stayed level', all.filter(l => l.change && !l.change.dir))
    + group('Went down', all.filter(l => l.change && l.change.dir < 0)) + group('Logged in one week only', all.filter(l => !l.change));
}

function viewBlock(){
  const list = state.blocks, at = ui.blockAt === null ? list.length - 1 : Math.min(ui.blockAt, list.length - 1), b = list[at];
  const startButton = '<button type="button" class="main" data-a="newBlock">Start a 5-week block</button>';
  if(!b) return `<main class="page">${backBar}<h1 class="sm">5-week block</h1><p style="font-size:1.125rem">See your best set for each exercise, week by week. It fills itself in from the workouts you log.</p>${startButton}</main>${nav()}`;
  const now = blockWeek(b, Date.now()), done = now > BLOCK_WEEKS, latest = at === list.length - 1, start = blockStart(b), days = blockTable(b);
  const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 7 * BLOCK_WEEKS - 1);
  return `<main class="page">${backBar}
    <header class="top wrap"><div><span class="muted">${dateText(start, { day: 'numeric', month: 'short' })} to ${dateText(end, { day: 'numeric', month: 'short', year: 'numeric' })}</span><h1 class="sm">${blockTitle(b)}</h1></div>
      ${list.length > 1 ? `<div style="flex-direction:row;gap:0.5rem"><button type="button" class="round" data-a="blockAt" data-i="${at - 1}" aria-label="Previous block"${at ? '' : ' disabled style="opacity:.35"'}>${icon('back', 20)}</button><button type="button" class="round" data-a="blockAt" data-i="${at + 1}" aria-label="Next block"${latest ? ' disabled style="opacity:.35"' : ''}>${icon('next', 20)}</button></div>` : ''}</header>
    ${done && latest ? startButton : ''}
    ${done ? blockSummaryView(b) : ''}
    ${days.length ? days.map(d => `<section><h2>${esc(d.name)}</h2><div class="weeks" aria-hidden="true">${Array.from({ length: BLOCK_WEEKS }, (_, i) => `<small${i + 1 === now ? ' class="now"' : ''}>W${i + 1}</small>`).join('')}</div>
      ${d.rows.map(r => {
        const c = blockChange(r.weeks);
        return `<button type="button" class="lane" data-a="lift" data-n="${esc(r.name)}"${liftHistory(r.name).length ? '' : ' disabled'}><span class="bar"><b>${esc(r.name)}</b>${c ? `<span class="small nowrap${c.dir > 0 ? ' up' : ' muted'}">${c.text}</span>` : ''}</span>
          <span class="weeks">${r.weeks.map((x, i) => `<span class="cell${x ? ' on' : ''}${i + 1 === now ? ' now' : ''}" role="img" aria-label="Week ${i + 1}: ${x ? setText(x, r.name) : 'not logged'}">${x ? (x.w || !BODYWEIGHT_EXERCISES.has(r.name) ? `<b>${x.w}</b>&times; ${x.r}` : `<b>${x.r}</b>${x.r === 1 ? 'rep' : 'reps'}`) : ''}</span>`).join('')}</span></button>`;
      }).join('')}</section>`).join('') : '<p class="muted">Nothing was logged in this block.</p>'}
    ${latest ? '<button type="button" class="quiet muted" data-a="editBlock">Move or delete this block</button>' : ''}
  </main>${nav()}`;
}

function cardioDetail(s){
  return [`${s.minutes} min`, s.distance && `${s.distance.toLocaleString('en-GB')} m`, s.calories && `${s.calories} cal`].filter(Boolean).join(', ');
}
function viewActivity(){
  const all = state.cardioSessions.filter(s => s.activity === ui.activity), series = cardioPaceSeries(state, ui.activity), best = bestCardioPace(series);
  return `<main class="page">${backBar}<h1 class="sm">${esc(ui.activity)}</h1>
    <p style="font-size:1.125rem">${plural(all.length, 'session')}.${best ? ` Best ${esc(best.pace.value)}.` : ''}</p>
    ${series.length > 1 ? bars(series.slice(-5).map(x => ({ v: x.pace.higherIsBetter ? x.pace.metric : -x.pace.metric, t: x.pace.value.split(/[ /]/)[0], d: x.date }))) : ''}
    <div class="rows lead">${all.slice(0, 30).map(s => { const p = cardioPace(s); return `<button type="button" class="row" data-a="day" data-t="${new Date(s.date).getTime()}"><span><b>${cardioDetail(s)}</b><small>${dateText(s.date, { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' })}</small></span><strong>${p ? esc(p.value) : ''}</strong></button>`; }).join('')}</div>
    ${CARDIO_INFO[ui.activity] ? `<p class="muted">${esc(CARDIO_INFO[ui.activity])}</p>` : ''}
  </main>${nav()}`;
}

// ---------- Plan ----------

function planDay(){ ui.planDay = Math.min(ui.planDay, state.plan.days.length - 1); return state.plan.days[ui.planDay]; }

function viewPlan(){
  const day = planDay();
  return `<main class="page">
    <header class="top"><div><span class="muted">${plural(state.plan.days.length, 'day')}</span><h1>Plan</h1></div>
      <button type="button" class="round" style="width:3rem;height:3rem;border-radius:1.5rem" data-a="settings" aria-label="Settings">${icon('settings', 24)}</button></header>
    <div class="chips">${state.plan.days.map((d, i) => `<button type="button" class="pill" style="min-height:3.25rem;border-radius:1.625rem;font-size:1.0625rem" data-a="planDay" data-i="${i}" aria-pressed="${i === ui.planDay}">${esc(d.name)}</button>`).join('')}<button type="button" class="pill" style="min-height:3.25rem;border-radius:1.625rem;font-size:1.375rem" data-a="addDay" aria-label="Add a day">+</button></div>
    <div class="rows" id="planRows">${day.exercises.map((ex, i) => `<div class="row plan" data-i="${i}"><span class="grip" aria-hidden="true">${icon('grip', 20)}</span>
      <button type="button" class="grow" data-a="editEx" data-id="${esc(ex.id)}"><b>${esc(ex.name)}</b>${state.machineSetups[ex.name] ? `<small>${esc(state.machineSetups[ex.name])}</small>` : ''}</button>
      <button type="button" class="pill" data-a="editEx" data-id="${esc(ex.id)}" aria-label="Edit ${esc(ex.name)}, ${ex.sets} sets of ${targetText(ex)}">${ex.sets} &times; ${repsText(ex)}</button></div>`).join('') || '<p class="muted">No exercises yet.</p>'}</div>
    <button type="button" class="ring" data-a="addEx">Add exercise</button>
    <button type="button" class="quiet" data-a="editDay">Rename or delete ${esc(day.name)}</button>
    <p class="muted small">Drag to reorder. Tap an exercise to change or remove it. Changes save as you make them.</p>
  </main>${nav()}`;
}

// ---------- Sheets ----------

const SHEETS = {
  confirm: s => `<h2>${esc(s.title)}</h2><p class="muted">${esc(s.text)}</p><button type="button" class="main slim" data-a="confirmYes">${esc(s.yes)}</button><button type="button" class="quiet" data-a="closeSheet">${esc(s.no || 'Cancel')}</button>`,

  change: s => `<div><h2>Change today</h2><p class="muted small">Only affects this session. Logged sets stay.</p></div>
    <div class="scroll">${state.active.exercises.map(ex => {
      const n = loggedSets(ex).length, open = s.open === ex.id, cur = state.active.cursor && state.active.cursor.exId === ex.id;
      return `<div style="border-top:1px solid var(--line);padding:0.3125rem 0"><button type="button" class="bar" style="width:100%;min-height:3rem" data-a="openEx" data-id="${ex.id}" aria-expanded="${open}"><b style="font-size:1.125rem">${esc(ex.name)}</b><span class="small muted nowrap">${isExerciseDone(ex) ? (n ? 'Done' : 'Skipped') : cur ? `Now, ${ex.sets.length} of ${ex.setCount}` : `${ex.sets.length} of ${ex.setCount}`}</span></button>
      ${open ? `<div style="padding:0.25rem 0 0.625rem;display:flex;flex-direction:column;gap:0.625rem"><div class="chips">${!isExerciseDone(ex) ? `${cur ? '' : `<button type="button" class="pill" data-a="jump" data-id="${ex.id}">Do now</button>`}<button type="button" class="pill" data-a="swap" data-id="${ex.id}">Swap</button><button type="button" class="pill" data-a="skipEx" data-id="${ex.id}">Skip</button>` : ''}</div>
        <div class="bar"><span class="muted">Sets</span><span style="display:flex;align-items:center;gap:0.5rem"><button type="button" class="round" data-a="sets" data-id="${ex.id}" data-d="-1" aria-label="One set fewer">&minus;</button><b style="min-width:2.125rem;text-align:center;font-size:1.125rem">${ex.setCount}</b><button type="button" class="round" data-a="sets" data-id="${ex.id}" data-d="1" aria-label="One set more">+</button></span></div></div>` : ''}</div>`;
    }).join('')}</div>
    <button type="button" class="ring" data-a="addToday">Add exercise</button>
    <button type="button" class="main slim" data-a="closeSheet">Back to workout</button>
    <button type="button" class="quiet" style="min-height:2.5rem" data-a="finishEarly">Finish workout now</button>`,

  picker: s => `<h2>${esc(s.title)}</h2><input type="search" id="q" data-i="q" value="${esc(s.q || '')}" placeholder="${s.kind === 'lifts' ? 'Search your lifts' : 'Search or type a new name'}" aria-label="Search exercises" autocomplete="off">
    <div class="scroll" id="results" style="height:46vh">${pickerResults(s)}</div><button type="button" class="quiet" data-a="closeSheet">Cancel</button>`,

  pad: s => `<div class="padval" id="padval">${esc(s.text || '0')} <small>${esc(s.unit)}</small></div>
    <div class="pad">${['1', '2', '3', '4', '5', '6', '7', '8', '9', s.decimal ? '.' : '', '0', 'del'].map(k => k ? `<button type="button" data-a="key" data-k="${k}"${k === 'del' ? ' aria-label="Delete"' : ''}>${k === 'del' ? '&#9003;' : k}</button>` : '<span></span>').join('')}</div>
    <button type="button" class="main slim" data-a="padDone">Done</button><button type="button" class="quiet" data-a="closeSheet">Cancel</button>`,

  how: s => {
    const info = infoFor(s.name), muscles = EXERCISE_MUSCLES[INFO_ALIASES[s.name] || s.name];
    return `<h2>${esc(s.name)}</h2><div class="scroll" style="display:flex;flex-direction:column;gap:0.875rem">${muscles ? `<p class="muted">Works: ${esc(muscles)}</p>` : ''}${info ? `<ol class="how">${info.steps.map(t => `<li>${esc(t)}</li>`).join('')}</ol><p>${esc(info.tip)}</p>` : '<p>No instructions for this one yet.</p>'}</div>
      ${s.fields ? '' : `<input type="text" id="setup" data-i="setup" data-n="${esc(s.name)}" value="${esc(state.machineSetups[s.name] || '')}" maxlength="60" placeholder="Machine setting, such as Seat 4" aria-label="Machine setting" autocomplete="off">`}
      <button type="button" class="main slim" data-a="closeSheet">Done</button>`;
  },

  note: s => {
    const ex = state.active.exercises.find(e => e.id === s.id), last = liftHistory(ex.name).find(x => x.note);
    return `<h2>${esc(ex.name)}</h2>${last ? `<p class="muted">Last note, ${dateText(last.date)}: ${esc(last.note)}</p>` : ''}<input type="text" id="note" data-i="note" data-id="${ex.id}" value="${esc(ex.note || '')}" maxlength="200" placeholder="How did it feel?" aria-label="Note for ${esc(ex.name)}" autocomplete="off"><button type="button" class="main slim" data-a="closeSheet">Done</button>`;
  },

  day: s => {
    const lifts = state.sessions.filter(x => sameDay(x.date, s.t)), cardio = state.cardioSessions.filter(x => sameDay(x.date, s.t));
    return `<h2>${dateText(s.t, { weekday: 'long', day: 'numeric', month: 'long' })}</h2><div class="scroll">${lifts.map(x => `<div class="bar"><p class="muted">${esc(x.day)}${x.durationSeconds >= 60 ? `, ${Math.round(x.durationSeconds / 60)} min` : ''}</p><button type="button" class="pill" data-a="editSaved" data-k="sessions" data-i="${state.sessions.indexOf(x)}" aria-label="Edit ${esc(x.day)}">Edit</button></div><div class="rows lead">${Object.entries(x.lifts).filter(([, l]) => l.sets.length).map(([n, l]) => `<div class="row"><span><b>${esc(n)}</b><small>${esc(setsText(l.sets))}</small>${l.note ? `<small>${esc(l.note)}</small>` : ''}</span></div>`).join('')}</div>`).join('')}
      ${cardio.length ? `<div class="rows">${cardio.map(x => `<div class="row"><span><b>${esc(x.activity)}</b><small>${cardioDetail(x)}</small>${x.notes ? `<small>${esc(x.notes)}</small>` : ''}</span><button type="button" class="pill" data-a="editSaved" data-k="cardioSessions" data-i="${state.cardioSessions.indexOf(x)}" aria-label="Edit ${esc(x.activity)}">Edit</button></div>`).join('')}</div>` : ''}</div><button type="button" class="main slim" data-a="closeSheet">Done</button>`;
  },

  savedWorkout: s => `<div><h2>${esc(s.item.day)}</h2><p class="muted">${dateText(s.item.date, { weekday: 'long', day: 'numeric', month: 'long' })}. Tap a set to change it.</p></div>
    <div class="scroll">${Object.entries(s.item.lifts).filter(([, l]) => l.sets.length).map(([n, l]) => `<div style="border-top:1px solid var(--line);padding:0.75rem 0;display:flex;flex-direction:column;gap:0.5rem"><b>${esc(n)}</b><div class="chips">${l.sets.map((x, i) => `<button type="button" class="pill" data-a="savedSet" data-n="${esc(n)}" data-i="${i}" aria-label="${esc(n)}, set ${i + 1}, ${setText(x, n)}">${setText(x, n)}</button>`).join('')}<button type="button" class="pill muted" data-a="addSavedSet" data-n="${esc(n)}" aria-label="Add a set to ${esc(n)}">Add set</button></div></div>`).join('')}</div>
    <button type="button" class="main slim" data-a="closeSheet">Done</button><div class="split"><button type="button" class="quiet" data-a="addSavedLift">Add exercise</button><button type="button" class="quiet muted" data-a="deleteSaved">Delete workout</button></div>`,

  savedSet: s => `<div><h2>${esc(s.name)}</h2><p class="muted">Set ${s.idx + 1}</p></div>
    <div class="scroll"><div class="steps">${stepper('w', s.draft.w, WU(), 'weight')}${stepper('r', s.draft.r, 'reps', 'reps')}</div></div>
    <button type="button" class="main slim" data-a="updateSaved">${s.isNew ? 'Add set' : 'Update set'}</button>${s.isNew ? '<button type="button" class="quiet" data-a="closeSheet">Cancel</button>' : '<div class="split"><button type="button" class="quiet muted" data-a="deleteSavedSet">Delete set</button><button type="button" class="quiet" data-a="closeSheet">Cancel</button></div>'}`,

  newBlock: () => `<div><h2>Start a 5-week block</h2><p class="muted">Weeks run Monday to Sunday. Workouts already logged in those weeks are included.</p></div>
    <button type="button" class="main slim" data-a="startBlock" data-w="0">This week, from ${dateText(mondayOf(Date.now()), { day: 'numeric', month: 'short' })}</button><button type="button" class="ring" data-a="startBlock" data-w="1">Next week, from ${dateText(mondayOf(Date.now(), 1), { day: 'numeric', month: 'short' })}</button><button type="button" class="quiet" data-a="closeSheet">Cancel</button>`,

  editBlock: () => `<div><h2>Move this block</h2><p class="muted">Your workouts stay as they are.</p></div>
    <div class="field"><span>Starts</span><span class="set"><button type="button" class="round" data-a="moveBlock" data-d="-1" aria-label="A week earlier">&minus;</button><b style="min-width:4.5rem">${dateText(blockStart(currentBlock()), { day: 'numeric', month: 'short' })}</b><button type="button" class="round" data-a="moveBlock" data-d="1" aria-label="A week later">+</button></span></div>
    <button type="button" class="main slim" data-a="closeSheet">Done</button><button type="button" class="quiet muted" data-a="deleteBlock">Delete this block</button>`,

  savedCardio: s => `<div><h2>${esc(s.item.activity)}</h2><p class="muted">${dateText(s.item.date, { weekday: 'long', day: 'numeric', month: 'long' })}</p></div>
    <div class="scroll"><div class="steps">${stepper('min', s.draft.minutes, 'minutes', 'time')}${usesCalories(s.item.activity) ? stepper('cal', s.draft.calories, 'calories, optional', 'calories') : stepper('dist', s.draft.distance, 'metres, optional', 'distance')}</div></div>
    <button type="button" class="main slim" data-a="updateSaved">Update</button><div class="split"><button type="button" class="quiet muted" data-a="deleteSaved">Delete</button><button type="button" class="quiet" data-a="closeSheet">Cancel</button></div>`,

  editEx: s => {
    const list = planDay().exercises, i = list.findIndex(e => e.id === s.id), ex = list[i];
    const num = (label, key, val, name) => `<div class="field"><span>${label}</span><span class="set"><button type="button" class="round" data-a="exNum" data-k="${key}" data-d="-1" aria-label="Less, ${name}">&minus;</button><b>${val}</b><button type="button" class="round" data-a="exNum" data-k="${key}" data-d="1" aria-label="More, ${name}">+</button></span></div>`;
    return `<div class="bar"><h2>${esc(ex.name)}</h2><button type="button" class="pill" data-a="planSwap">Swap</button></div>
      <div class="scroll">${num('Sets', 'sets', ex.sets, 'sets')}${ex.amrap ? '' : num('Reps from', 'reps', ex.reps, 'lowest reps') + num('Reps to', 'repsMax', ex.repsMax || ex.reps, 'highest reps')}
      <div class="field"><span>As many reps as you can</span><button type="button" class="pill" data-a="amrap" aria-pressed="${ex.amrap}">${ex.amrap ? 'On' : 'Off'}</button></div>
      ${num('Weight step', 'step', stepText(ex.step), 'weight step')}
      <div class="field"><span>Position</span><span class="set"><button type="button" class="pill" data-a="moveEx" data-d="-1"${i ? '' : ' disabled style="opacity:.35"'}>Up</button><button type="button" class="pill" data-a="moveEx" data-d="1"${i < list.length - 1 ? '' : ' disabled style="opacity:.35"'}>Down</button></span></div>
      <div class="field" style="padding:0.75rem 0"><input type="text" id="setup" data-i="setup" data-n="${esc(ex.name)}" value="${esc(state.machineSetups[ex.name] || '')}" maxlength="60" placeholder="Machine setting, such as Seat 4" aria-label="Machine setting" autocomplete="off"></div></div>
      <button type="button" class="main slim" data-a="closeSheet">Done</button><button type="button" class="quiet muted" data-a="removeEx">Remove from ${esc(planDay().name)}</button>`;
  },

  daily: () => {
    const day = state.plan.days[todayIndex()], b = currentBlock(), week = b ? blockWeek(b, Date.now()) : 0, mins = dayMinutes(day);
    return `${state.settings.gymPin ? `<p class="pin" aria-label="Gym PIN ${state.settings.gymPin.split('').join(' ')}">${pinText()}</p>` : ''}
    <div><h2>Today: ${esc(day.name)}</h2><p class="muted">${week >= 1 && week <= BLOCK_WEEKS ? `${blockTitle(b)}. ` : ''}${plural(day.exercises.length, 'exercise')}${mins ? `, about ${mins} min` : ''}</p></div>
    <div class="scroll"><div class="rows">${day.exercises.map(dailyRow).join('')}</div></div>
    ${day.exercises.length ? '<button type="button" class="main slim" data-a="start">Start</button>' : ''}
    ${state.settings.gymPin ? '<button type="button" class="quiet" data-a="closeSheet">Close</button>' : '<div class="split"><button type="button" class="quiet" data-a="editPin">Add gym PIN</button><button type="button" class="quiet" data-a="closeSheet">Close</button></div>'}`;
  },

  pin: () => `<h2>Gym PIN</h2><p class="pin" aria-label="${state.settings.gymPin.split('').join(' ')}">${pinText()}</p><button type="button" class="main slim" data-a="closeSheet">Done</button>`,

  editPin: () => `<div><h2>Gym PIN</h2><p class="muted">Saved on this phone, and in any backup you make.</p></div><input type="text" inputmode="numeric" id="gymPin" data-i="gymPin" value="${esc(state.settings.gymPin || '')}" maxlength="12" placeholder="Your PIN" aria-label="Gym PIN" autocomplete="off"><button type="button" class="main slim" data-a="closeSheet">Done</button>`,

  editDay: () => `<h2>Edit day</h2><input type="text" id="dayName" data-i="dayName" value="${esc(planDay().name)}" maxlength="24" aria-label="Day name" autocomplete="off"><button type="button" class="main slim" data-a="closeSheet">Done</button>${state.plan.days.length > 1 ? '<button type="button" class="quiet muted" data-a="deleteDay">Delete this day</button>' : ''}`,

  cloud: () => `<div><h2>Restore from iCloud</h2><p class="muted">Foundry asks before replacing anything.</p></div>
    <div class="scroll"><div class="rows">${cloud.copies.slice(0, 20).map(c => `<button type="button" class="row" data-a="cloudPick" data-n="${esc(c.name)}"><b>${copyTime(c)}</b>${icon('next', 20)}</button>`).join('') || '<p class="muted">No copies yet.</p>'}</div></div>
    <button type="button" class="main slim" data-a="closeSheet">Done</button>`,

  settings: () => {
    const s = state.settings, left = buildDaysLeft();
    return `<h2>Settings</h2><div class="scroll">
      <div class="field"><span>Rest between sets</span><span class="set"><button type="button" class="round" data-a="restLen" data-d="-15" aria-label="Less rest">&minus;</button><b>${restText(s.restSeconds || 60)}</b><button type="button" class="round" data-a="restLen" data-d="15" aria-label="More rest">+</button></span></div>
      <div class="field"><span>Alert when rest ends</span><button type="button" class="pill" data-a="alert" aria-pressed="${!!s.notifyRest}">${s.notifyRest ? 'On' : 'Off'}</button></div>
      <div class="field"><span>Weight step</span><span class="set"><button type="button" class="round" data-a="stepLen" data-d="-1" aria-label="Smaller step">&minus;</button><b>${defaultStep()} ${WU()}</b><button type="button" class="round" data-a="stepLen" data-d="1" aria-label="Bigger step">+</button></span></div>
      <div class="field"><span>Units<br><small class="muted small">Changes the label, not saved numbers</small></span><span class="set"><button type="button" class="pill" data-a="units" data-u="kg" aria-pressed="${WU() === 'kg'}">kg</button><button type="button" class="pill" data-a="units" data-u="lb" aria-pressed="${WU() === 'lb'}">lb</button></span></div>
      <div class="field"><span>Colours</span><span class="set">${[['dark', 'Dark'], ['light', 'Light'], ['auto', 'Auto']].map(([v, t]) => `<button type="button" class="pill" data-a="look" data-v="${v}" aria-pressed="${s.look === v}"${v === 'auto' ? ' aria-label="Auto, match my iPhone"' : ''}>${t}</button>`).join('')}</span></div>
      <div class="field"><span>Gym PIN<br><small class="muted small">${s.gymPin ? 'Shown from Today' : 'Adds a button to Today'}</small></span><button type="button" class="pill" data-a="editPin">${s.gymPin ? 'Change' : 'Add'}</button></div>
      ${cloudPlugin() ? `<div class="field"><span>iCloud backup<br><small class="muted small">${cloudStatus()}</small></span><button type="button" class="pill" data-a="cloud">Restore</button></div>` : ''}
      <div class="field"><span>Back up<br><small class="muted small">${state.lastBackupAt ? `Last backup ${dateText(state.lastBackupAt)}` : 'Not backed up yet'}</small></span><button type="button" class="pill" data-a="backup">Save a copy</button></div>
      <div class="field"><span>Load a backup or plan</span><button type="button" class="pill" data-a="restore">Choose file</button></div>
      ${ui.hasSafety ? '<div class="field"><span>Data from before the rebuild</span><button type="button" class="pill" data-a="oldData">Restore</button></div>' : ''}
      ${left !== null ? `<div class="field"><span>This build expires</span><span class="muted">${left > 0 ? `in ${plural(left, 'day')}` : 'now'}</span></div>` : ''}
    </div><button type="button" class="main slim" data-a="closeSheet">Done</button>`;
  }
};

// Exercises: the same muscle first, then everything else. Cardio: activities.
function pickerItems(s){
  if(s.kind === 'cardio') return [...new Set([...state.cardioSessions.map(x => x.activity), ...CARDIO_ACTIVITIES])].filter(n => n !== 'Custom').map(name => ({ name }));
  if(s.kind === 'lifts') return [...new Set(state.sessions.flatMap(x => Object.keys(x.lifts)).concat(state.plan.days.flatMap(x => x.exercises.map(e => e.name))).map(liftName))].filter(n => n !== s.not).map(name => ({ name }));
  const lib = exerciseLibrary(), known = new Set(lib.map(e => e.name));
  state.plan.days.forEach(d => d.exercises.forEach(e => { if(!known.has(e.name)){ known.add(e.name); lib.push({ name: e.name, muscle: e.muscle }); } }));
  return lib.filter(e => e.muscle === s.muscle).concat(lib.filter(e => e.muscle !== s.muscle)).filter(e => e.name !== s.not);
}
function pickerResults(s){
  const q = (s.q || '').trim(), words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const hits = pickerItems(s).filter(e => words.every(w => e.name.toLowerCase().includes(w)));
  const exact = hits.some(e => e.name.toLowerCase() === q.toLowerCase());
  return `<div class="rows lead">${hits.map(e => `<button type="button" class="row" style="min-height:3.375rem;padding:0.5rem 0" data-a="pick" data-n="${esc(e.name)}" data-m="${esc(e.muscle || '')}"><span><b>${esc(e.name)}</b></span><small class="muted">${esc(e.muscle || '')}</small></button>`).join('')}
    ${q && !exact && s.kind !== 'lifts' ? `<button type="button" class="row" data-a="pick" data-n="${esc(q)}" data-m="${esc(s.muscle || 'core')}"><span><b>Add "${esc(q)}"</b></span></button>` : ''}</div>`;
}

function openSheet(type, data){ ui.sheet = Object.assign({ type }, data); renderSheet(true); }
function closeSheet(){
  if(!ui.sheet) return;
  const back = ui.sheet.back;
  ui.sheet = back || null;
  render();
}
function ask(opts){ openSheet('confirm', opts); }

// ---------- Rendering ----------

const VIEWS = { today: viewToday, workout: viewWorkout, done: viewDone, cardio: viewCardio, history: viewHistory, block: viewBlock, lift: viewLift, activity: viewActivity, plan: viewPlan };
let shownView = null;

function focusKey(){
  const el = document.activeElement;
  return el && el.dataset && el.dataset.a ? Object.entries(el.dataset).map(([k, v]) => `[data-${k}="${CSS.escape(v)}"]`).join('') : null;
}
function render(){
  const page = app.querySelector('.page'), top = page && shownView === ui.view ? page.scrollTop : 0, key = focusKey();
  app.innerHTML = VIEWS[ui.view]();
  shownView = ui.view;
  if(top) app.querySelector('.page').scrollTop = top;
  renderSheet(false);
  if(key){ const el = document.querySelector(key); if(el) el.focus({ preventScroll: true }); }
}
function renderSheet(isNew){
  const scroll = !isNew && sheetEl.querySelector('.scroll'), top = scroll ? scroll.scrollTop : 0;
  const was = !isNew && sheetEl.firstChild;
  app.inert = !!ui.sheet;
  sheetEl.innerHTML = ui.sheet ? `<div class="veil" data-a="veil"><section class="sheet${was ? ' still' : ''}" role="dialog" aria-modal="true" tabindex="-1">${SHEETS[ui.sheet.type](ui.sheet)}</section></div>` : '';
  const next = sheetEl.querySelector('.scroll');
  if(next && top) next.scrollTop = top;
  if(isNew && ui.sheet) sheetEl.querySelector('.sheet').focus({ preventScroll: true });
}

function go(view){
  if(ui.view === 'workout' && view !== 'workout'){ save(); tickFrom = null; }
  ui.view = view; ui.sheet = null; ui.editSet = null;
  if(view === 'workout') tickFrom = Date.now();
  shownView = null;
  render();
}

function complete(){
  cancelRest();
  save();
  const record = finishSession();
  tickFrom = null;
  ui.dayPick = null;
  save();
  autoBackup();
  ui.done = record;
  go(record ? 'done' : 'today');
  if(!record) showToast('Nothing was logged, so nothing was saved');
}
// After any change to the session: save, then finish if nothing is left.
function sessionChanged(){
  if(!state.active.cursor){ complete(); return; }
  save();
  render();
}
function changedInSheet(){
  save();
  render();
}

// ---------- Actions ----------

// What a stepper or the keypad edits: [object, field, step, decimals allowed, unit].
function target(what){
  const draft = ui.sheet && ui.sheet.draft;
  const e = draft || ui.editSet || (state.active && state.active.entry), c = draft || state.cardioDraft;
  const ex = draft ? plannedLift(ui.sheet.name) || {} : ui.editSet ? state.active.exercises.find(x => x.id === ui.editSet.exId) : currentExercise();
  return {
    w: () => [e, 'w', 0, true, WU(), ex.step], r: () => [e, 'r', 1, false, 'reps'],
    min: () => [c, 'minutes', 1, true, 'min'], dist: () => [c, 'distance', 100, false, 'm'], cal: () => [c, 'calories', 5, false, 'cal']
  }[what]();
}
const STEPS = [0.5, 1, 1.25, 2, 2.5, 5, 10, 'stack'];
function nextStep(cur, d){
  const i = STEPS.indexOf(cur);
  if(i === -1) return d > 0 ? STEPS.find(x => x > cur) || cur : [...STEPS].reverse().find(x => x < cur) || cur;
  return STEPS[Math.max(0, Math.min(STEPS.length - 1, i + d))];
}
function editedExercise(){ return planDay().exercises.find(e => e.id === ui.sheet.id); }

// A second tap in the same place must not hit the button that replaced it.
let primaryAt = 0, zeroOk = null;
const PRIMARY = new Set(['log', 'endRest', 'saveEdit', 'start', 'resume', 'finish', 'saveCardio', 'updateSaved', 'deleteSaved', 'deleteSavedSet', 'startBlock', 'deleteBlock']);

const ACTIONS = {
  go: d => go(d.v),
  undo: () => { const fn = toastUndo; document.getElementById('toast').classList.remove('show'); if(fn) fn(); },
  closeSheet, veil: () => { if(ui.sheet.type !== 'confirm') closeSheet(); },
  confirmYes: () => { const fn = ui.sheet.fn; ui.sheet = null; fn(); },

  otherDay: () => { ui.dayPick = (todayIndex() + 1) % state.plan.days.length; render(); },
  start: () => { if(!state.active) startSession(state.plan.days[todayIndex()]); go('workout'); save(); },
  resume: () => {
    moveOn();
    if(!state.active.cursor){ complete(); return; }
    go('workout');
  },
  finish: complete,
  discard: () => {
    const n = loggedCount(state.active), fn = () => { cancelRest(); state.active = null; tickFrom = null; save(); go('today'); };
    if(!n) fn();
    else ask({ title: `Discard ${plural(n, 'set')}?`, text: 'They will not be added to your history.', yes: 'Keep them', no: 'Discard', fn: () => render(), noFn: fn });
  },
  leave: () => go('today'),

  step: d => {
    const [obj, key, by, , , weightStep] = target(d.w), dir = +d.d;
    const lowest = key === 'r' || key === 'minutes' ? 1 : 0;
    obj[key] = key === 'w' ? nextWeight(obj.w || 0, dir, weightStep) : Math.max(lowest, round2((obj[key] || 0) + dir * by));
    saveSoon(); render();
  },
  pad: d => { const [obj, key, , decimal, unit] = target(d.w); openSheet('pad', { obj, key, decimal, unit, text: '', back: ui.sheet }); },
  key: d => {
    const s = ui.sheet;
    if(d.k === 'del') s.text = s.text.slice(0, -1);
    else if(d.k === '.'){ if(!s.text.includes('.')) s.text = (s.text || '0') + '.'; }
    else if(s.text.length < 6) s.text = (s.text === '0' ? '' : s.text) + d.k;
    renderSheet(false);
  },
  padDone: () => {
    const s = ui.sheet, { obj, key } = s, v = parseFloat(s.text);
    if(!isNaN(v)) obj[key] = key === 'r' || key === 'minutes' ? Math.max(key === 'r' ? 1 : 0.5, v) : round2(v);
    ui.sheet = s.back || null; save(); render();
  },
  log: () => {
    const ex = currentExercise(), id = ex.id + ex.sets.length;
    if(!state.active.entry.w && !BODYWEIGHT_EXERCISES.has(ex.name) && zeroOk !== id && !ex.sets.some(x => x.w === 0)){
      zeroOk = id;
      showToast('No weight set. Tap again to log it as 0.');
      return;
    }
    logSet(); haptic(); beginRest(); sessionChanged();
  },
  skip: () => { skipSet(); cancelRest(); sessionChanged(); },
  endRest: () => { cancelRest(); save(); render(); },
  editSet: d => {
    const ex = ui.editSet ? state.active.exercises.find(e => e.id === ui.editSet.exId) : currentExercise(), x = ex.sets[+d.i];
    const base = x.skipped ? state.active.entry : x;
    ui.editSet = { exId: ex.id, idx: +d.i, w: base.w, r: base.r };
    render();
  },
  saveEdit: () => {
    const e = ui.editSet;
    state.active.exercises.find(x => x.id === e.exId).sets[e.idx] = { w: e.w, r: e.r };
    ui.editSet = null; save(); render();
  },
  cancelEdit: () => { ui.editSet = null; render(); },

  change: () => { ui.editSet = null; render(); openSheet('change', { open: state.active.cursor.exId }); },
  openEx: d => { ui.sheet.open = ui.sheet.open === d.id ? null : d.id; renderSheet(false); },
  jump: d => { goToExercise(d.id); cancelRest(); ui.sheet = null; changedInSheet(); },
  sets: d => { changeSetCount(d.id, +d.d); keepSheetOrFinish(); },
  skipEx: d => { skipExercise(d.id); cancelRest(); keepSheetOrFinish(); },
  swap: d => { const ex = state.active.exercises.find(e => e.id === d.id); openSheet('picker', { title: `Swap ${ex.name}`, muscle: ex.muscle, not: ex.name, back: ui.sheet, onPick: p => { swapExercise(d.id, p); save(); } }); },
  addToday: () => openSheet('picker', { title: 'Add exercise', back: ui.sheet, onPick: p => { addToSession(p); save(); } }),
  finishEarly: () => {
    const left = state.active.exercises.reduce((n, e) => n + e.setCount - e.sets.length, 0);
    ask({ title: 'Finish now?', text: `${plural(left, 'set')} left. Everything you logged is saved.`, yes: 'Finish and log', no: 'Keep going', back: null, fn: complete });
  },
  pick: d => {
    const s = ui.sheet;
    ui.sheet = s.back || null;
    s.onPick({ name: d.n.trim(), muscle: d.m });
    render();
  },
  note: () => openSheet('note', { id: currentExercise().id }),
  how: d => openSheet('how', { name: d.n }),

  cardio: () => {
    const c = state.cardioDraft;
    if(!c || !sameDay(c.date, Date.now())) state.cardioDraft = cardioFrom((state.cardioSessions[0] || {}).activity || 'Concept2 RowErg');
    go('cardio');
  },
  closeCardio: () => { save(); go('today'); },
  activity: d => { state.cardioDraft = cardioFrom(d.n); saveSoon(); render(); },
  moreActivities: () => openSheet('picker', { title: 'Activity', kind: 'cardio', onPick: p => { state.cardioDraft = cardioFrom(p.name); save(); } }),
  saveCardio: () => {
    const c = state.cardioDraft, cal = usesCalories(c.activity);
    state.cardioSessions.unshift({ id: newId('c'), date: new Date().toISOString(), activity: c.activity, minutes: c.minutes, distance: cal ? null : c.distance || null, calories: cal ? c.calories || null : null, rpe: null, notes: '' });
    state.cardioDraft = null;
    save(); autoBackup(); haptic(); go('today'); showToast('Cardio saved');
  },

  month: d => {
    const m = new Date(ui.month.y, ui.month.m + +d.d, 1);
    if(m > Date.now()) return;
    ui.month = { y: m.getFullYear(), m: m.getMonth() }; render();
  },
  day: d => openSheet('day', { t: +d.t }),
  editSaved: d => {
    const item = state[d.k][+d.i], x = { list: d.k, item, back: ui.sheet };
    if(d.k === 'sessions') openSheet('savedWorkout', x);
    else openSheet('savedCardio', Object.assign(x, { draft: { minutes: item.minutes || 1, distance: item.distance || 0, calories: item.calories || 0 } }));
  },
  savedSet: d => {
    const s = ui.sheet, x = s.item.lifts[d.n].sets[+d.i];
    openSheet('savedSet', { list: 'sessions', item: s.item, name: d.n, idx: +d.i, draft: { w: Number(x.w) || 0, r: Number(x.r) || 1 }, back: s });
  },
  addSavedSet: d => {
    const s = ui.sheet, sets = s.item.lifts[d.n].sets, x = sets[sets.length - 1];
    openSheet('savedSet', { list: 'sessions', item: s.item, name: d.n, idx: sets.length, isNew: true, draft: { w: Number(x.w) || 0, r: Number(x.r) || 1 }, back: s });
  },
  addSavedLift: () => {
    const s = ui.sheet;
    openSheet('picker', { title: 'Add exercise', back: s, onPick: p => {
      const now = s.item.lifts[p.name], last = liftHistory(p.name)[0], x = last ? last.sets[0] : (plannedLift(p.name) || {}).start || { w: 0, r: 10 };
      openSheet('savedSet', { list: 'sessions', item: s.item, name: p.name, idx: now ? now.sets.length : 0, isNew: true, draft: { w: Number(x.w) || 0, r: Number(x.r) || 1 }, back: s });
    } });
  },
  updateSaved: () => {
    const s = ui.sheet, c = s.draft;
    changeSaved(s, s.isNew ? 'Set added' : s.name ? 'Set updated' : 'Cardio updated', item => {
      if(s.isNew) (item.lifts[s.name] = item.lifts[s.name] || { sets: [], note: '' }).sets.push(c);
      else if(s.name) Object.assign(item.lifts[s.name].sets[s.idx], c);
      else Object.assign(item, { minutes: c.minutes, distance: c.distance || null, calories: c.calories || null });
      return true;
    });
  },
  deleteSavedSet: () => {
    const s = ui.sheet;
    changeSaved(s, 'Set deleted', item => {
      item.lifts[s.name].sets.splice(s.idx, 1);
      if(!item.lifts[s.name].sets.length) delete item.lifts[s.name];
      return Object.values(item.lifts).some(l => l.sets.length);
    });
  },
  deleteSaved: () => changeSaved(ui.sheet, ui.sheet.list === 'sessions' ? 'Workout deleted' : 'Cardio deleted', () => false),
  lift: d => { ui.lift = liftName(d.n); ui.liftBack = ui.view === 'block' ? 'block' : 'history'; go('lift'); },
  join: () => openSheet('picker', { title: `Join with ${ui.lift}`, kind: 'lifts', not: ui.lift, onPick: p => changeJoined(`${p.name} joined`, () => planExercise(p.name) && !planExercise(ui.lift) ? joinLifts(p.name, ui.lift) : joinLifts(ui.lift, p.name)) }),
  separate: () => changeJoined('Separated', () => joinedTo(ui.lift).forEach(n => { delete state.joined[n]; })),

  block: () => { ui.blockAt = null; go('block'); },
  blockAt: d => { ui.blockAt = +d.i; render(); },
  newBlock: () => openSheet('newBlock'),
  startBlock: d => {
    state.blocks.push({ id: newId('b'), start: dateKey(mondayOf(Date.now(), +d.w)) });
    ui.blockAt = null; ui.sheet = null; save(); render();
  },
  editBlock: () => openSheet('editBlock'),
  moveBlock: d => {
    const b = currentBlock(), before = state.blocks[state.blocks.length - 2], to = mondayOf(blockStart(b), +d.d);
    if(to > mondayOf(Date.now(), 1) || (before && to < mondayOf(blockStart(before), BLOCK_WEEKS))) return;
    b.start = dateKey(to); changedInSheet();
  },
  deleteBlock: () => {
    const b = state.blocks.pop();
    ui.blockAt = null; ui.sheet = null; save(); render();
    showToast('Block deleted', { undo: () => { state.blocks.push(b); save(); render(); } });
  },
  act: d => { ui.activity = d.n; go('activity'); },
  allLifts: () => { ui.allLifts = true; render(); },

  planDay: d => { ui.planDay = +d.i; render(); },
  addDay: () => { state.plan.days.push({ id: newId('d'), name: `Day ${state.plan.days.length + 1}`, exercises: [] }); ui.planDay = state.plan.days.length - 1; save(); render(); openSheet('editDay'); },
  pin: () => openSheet('pin'),
  editPin: () => openSheet('editPin', { back: ui.sheet }),
  editDay: () => openSheet('editDay'),
  deleteDay: () => {
    const i = ui.planDay, day = state.plan.days[i];
    state.plan.days.splice(i, 1); ui.planDay = 0; ui.dayPick = null; ui.sheet = null; save(); render();
    showToast(`${day.name} deleted`, { undo: () => { state.plan.days.splice(i, 0, day); save(); render(); } });
  },
  addEx: () => openSheet('picker', { title: `Add to ${planDay().name}`, onPick: p => { planDay().exercises.push({ id: newId('x'), name: p.name, muscle: p.muscle, sets: 3, reps: 8, repsMax: 12, amrap: false, step: null }); save(); } }),
  editEx: d => openSheet('editEx', { id: d.id }),
  exNum: d => {
    const ex = editedExercise(), dir = +d.d;
    if(d.k === 'sets') ex.sets = Math.max(1, Math.min(MAX_SETS, ex.sets + dir));
    if(d.k === 'reps'){ ex.reps = Math.max(1, Math.min(100, ex.reps + dir)); ex.repsMax = Math.max(ex.reps, ex.repsMax || 0); }
    if(d.k === 'repsMax'){ ex.repsMax = Math.max(1, Math.min(100, (ex.repsMax || ex.reps) + dir)); ex.reps = Math.min(ex.reps, ex.repsMax); }
    if(d.k === 'step') ex.step = nextStep(ex.step || defaultStep(), dir);
    changedInSheet();
  },
  amrap: () => { const ex = editedExercise(); ex.amrap = !ex.amrap; changedInSheet(); },
  moveEx: d => { const list = planDay().exercises, i = list.findIndex(e => e.id === ui.sheet.id); moveExercise(i, i + +d.d); },
  planSwap: () => { const ex = editedExercise(); openSheet('picker', { title: `Swap ${ex.name}`, muscle: ex.muscle, not: ex.name, back: ui.sheet, onPick: p => { ex.name = p.name; ex.muscle = p.muscle; ex.start = null; save(); } }); },
  removeEx: () => {
    const list = planDay().exercises, i = list.findIndex(e => e.id === ui.sheet.id), [ex] = list.splice(i, 1);
    ui.sheet = null; save(); render();
    showToast(`${ex.name} removed`, { undo: () => { list.splice(i, 0, ex); save(); render(); } });
  },

  settings: async () => {
    try{ ui.hasSafety = !!(await readSafetyCopy()); }catch(e){ ui.hasSafety = false; }
    openSheet('settings');
    if(cloudPlugin()) loadCopies().then(cloudChanged).catch(() => {});
  },
  restLen: d => { state.settings.restSeconds = Math.max(15, Math.min(600, (state.settings.restSeconds || 60) + +d.d)); changedInSheet(); },
  stepLen: d => { const next = nextStep(defaultStep(), +d.d); if(next !== 'stack') state.settings.progressionIncrement = next; changedInSheet(); },
  look: d => { state.settings.look = d.v; applyLook(); changedInSheet(); },
  units: d => { state.settings.units = d.u; changedInSheet(); },
  alert: async () => {
    const s = state.settings;
    if(!s.notifyRest && await window.FoundryNotify.checkPermission() !== 'granted' && !(await window.FoundryNotify.requestPermission())){
      showToast('Turn on notifications for Foundry in iPhone Settings', { long: true });
      return;
    }
    s.notifyRest = !s.notifyRest; changedInSheet();
  },
  backup: async () => {
    try{ if(await shareBackup()) render(); }
    catch(e){ showToast('Could not make the backup', { long: true }); }
  },
  restore: () => { if(canReplaceData()) document.getElementById('restoreFile').click(); },
  cloud: () => openSheet('cloud', { back: ui.sheet }),
  cloudPick: async d => {
    if(!canReplaceData()) return;
    showToast('Getting the copy', { long: true });
    try{ offerRestore(await readCopy(d.n)); }
    catch(e){ showToast('Could not get that copy. Check your connection', { long: true }); }
  },
  oldData: async () => {
    if(!canReplaceData()) return;
    try{ offerRestore(parseBackup(await readSafetyCopy())); }
    catch(e){ showToast('Could not read the old data', { long: true }); }
  }
};

// Changes one saved workout or cardio entry, saves, and offers Undo. fn edits the
// entry and returns false when it should be removed.
function changeSaved(sheet, message, fn){
  const { list, item } = sheet, before = JSON.parse(JSON.stringify(item)), at = state[list].indexOf(item);
  const kept = fn(item);
  if(!kept) state[list].splice(at, 1);
  else if(item.lifts) item.volume = sessionVolume(item.lifts);
  ui.sheet = sheet.back || null;
  while(ui.sheet && !kept && ui.sheet.item === item) ui.sheet = ui.sheet.back || null;
  settleHistory();
  showToast(message, { undo: () => {
    // Put the old contents back into the same object, so an open sheet stays valid.
    Object.keys(item).forEach(k => delete item[k]);
    Object.assign(item, before);
    if(!state[list].includes(item)) state[list].splice(at, 0, item);
    if(ui.sheet && ui.sheet.type === 'savedSet') ui.sheet = ui.sheet.back;   // set numbers may have moved
    settleHistory();
  } });
}
function changeJoined(message, fn){
  const before = Object.assign({}, state.joined), show = () => {
    ui.lift = liftName(ui.lift);
    if(ui.view === 'lift' && !liftHistory(ui.lift).length) ui.view = 'history';
    save(); render();
  };
  fn(); show();
  showToast(message, { undo: () => { state.joined = before; show(); } });
}
function settleHistory(){
  const s = ui.sheet;
  if(s && s.type === 'day' && !trainedKind(s.t)) ui.sheet = null;
  if(ui.view === 'lift' && !liftHistory(ui.lift).length) ui.view = 'history';
  if(ui.view === 'activity' && !state.cardioSessions.some(x => x.activity === ui.activity)) ui.view = 'history';
  save(); render();
}

function keepSheetOrFinish(){
  if(!state.active.cursor){ ui.sheet = null; complete(); return; }
  changedInSheet();
}

function canReplaceData(){
  if(!state.active) return true;
  showToast('Finish or discard your workout first', { long: true });
  return false;
}
function offerPlan(plan){
  ask({
    title: 'Use this plan?', yes: 'Use this plan',
    text: `${plan.days.map(d => d.name).join(', ')}. It replaces your current plan. Your history stays as it is.`,
    fn: () => {
      const before = state.plan;
      state.plan = plan; ui.planDay = 0; ui.dayPick = null; save(); go('plan');
      showToast('Plan loaded', { undo: () => { state.plan = before; ui.planDay = 0; save(); render(); } });
    }
  });
}
function offerRestore(next){
  const newest = next.sessions[0], count = s => `${plural(s.sessions.length, 'workout')} and ${s.cardioSessions.length} cardio`;
  ask({
    title: 'Replace your data?',
    text: `This copy has ${count(next)}${newest ? `, up to ${dateText(newest.date, { day: 'numeric', month: 'long', year: 'numeric' })}` : ''}. It replaces what is on this phone now: ${count(state)}.`,
    yes: 'Replace', fn: () => {
      const before = state;
      state = next; save(); applyLook(); ui.month = null; ui.dayPick = null; ui.planDay = 0; go('today');
      showToast('Restored', { undo: () => { state = before; save(); applyLook(); go('today'); } });
    }
  });
}
document.getElementById('restoreFile').onchange = async e => {
  const file = e.target.files[0];
  e.target.value = '';
  if(!file) return;
  try{
    const text = await file.text(), plan = parsePlanFile(text);
    if(plan) offerPlan(plan); else offerRestore(parseBackup(text));
  }catch(err){ showToast('That is not a Foundry file', { long: true }); }
};

document.addEventListener('click', e => {
  const el = e.target.closest('[data-a]');
  if(!el || el.disabled || (el.dataset.a === 'veil' && e.target !== el)) return;
  const name = el.dataset.a;
  wakeAudio();
  if(PRIMARY.has(name)){
    if(Date.now() - primaryAt < 450) return;
    primaryAt = Date.now();
  }
  if(name === 'closeSheet' && ui.sheet && ui.sheet.noFn){ const fn = ui.sheet.noFn; ui.sheet = null; fn(); return; }
  ACTIONS[name](el.dataset);
});

document.addEventListener('input', e => {
  const d = e.target.dataset, v = e.target.value;
  if(d.i === 'q'){ ui.sheet.q = v; document.getElementById('results').innerHTML = pickerResults(ui.sheet); return; }
  if(d.i === 'setup'){ if(v.trim()) state.machineSetups[d.n] = v.trim(); else delete state.machineSetups[d.n]; saveSoon(); }
  if(d.i === 'note'){ state.active.exercises.find(x => x.id === d.id).note = v.trim(); saveSoon(); }
  if(d.i === 'gymPin'){ state.settings.gymPin = e.target.value = v.replace(/\D/g, ''); saveSoon(); }
  if(d.i === 'dayName'){ planDay().name = v.trim() || `Day ${ui.planDay + 1}`; saveSoon(); }
});
document.addEventListener('keydown', e => {
  if(e.key === 'Enter' && e.target.matches('input')) e.target.blur();
  if(e.key === 'Escape' && ui.sheet) (ui.sheet.type === 'confirm' && ui.sheet.noFn ? () => { ui.sheet = null; render(); } : closeSheet)();
});

// ---------- Drag to reorder ----------

function moveExercise(from, to){
  const list = planDay().exercises;
  if(to < 0 || to >= list.length) return;
  list.splice(to, 0, list.splice(from, 1)[0]);
  save(); render();
}
let drag = null;
document.addEventListener('pointerdown', e => {
  const grip = e.target.closest('.grip');
  if(!grip || drag) return;
  const row = grip.closest('.row');
  drag = { row, id: e.pointerId, from: +row.dataset.i, to: +row.dataset.i, y: e.clientY, h: row.offsetHeight, rows: [...row.parentNode.children] };
  row.classList.add('drag');
  haptic();
});
document.addEventListener('pointermove', e => {
  if(!drag || e.pointerId !== drag.id) return;
  const dy = e.clientY - drag.y;
  drag.to = Math.max(0, Math.min(drag.rows.length - 1, drag.from + Math.round(dy / drag.h)));
  drag.rows.forEach((r, i) => {
    const shift = i === drag.from ? dy : i > drag.from && i <= drag.to ? -drag.h : i < drag.from && i >= drag.to ? drag.h : 0;
    r.style.transform = shift ? `translateY(${shift}px)` : '';
  });
});
function endDrag(e){
  if(!drag || e.pointerId !== drag.id) return;
  const { from, to } = drag;
  drag = null;
  if(e.type === 'pointerup' && from !== to) moveExercise(from, to);
  else render();
}
document.addEventListener('pointerup', endDrag);
document.addEventListener('pointercancel', endDrag);

// ---------- Light and dark ----------

const phoneLight = matchMedia('(prefers-color-scheme: light)');
function applyLook(){
  const look = state.settings.look, light = look === 'light' || (look === 'auto' && phoneLight.matches);
  document.documentElement.dataset.look = light ? 'light' : 'dark';
  document.querySelector('meta[name=theme-color]').content = light ? '#f4efeb' : '#0f0d0c';
  // The clock and battery. Capacitor names the style after the background.
  try{ window.Capacitor.Plugins.SystemBars.setStyle({ style: light ? 'LIGHT' : 'DARK' }).catch(() => {}); }catch(e){}
}
phoneLight.addEventListener('change', () => { if(state) applyLook(); });

// ---------- Launch ----------

document.addEventListener('visibilitychange', () => {
  if(document.visibilityState === 'visible') fitText();
  if(!state) return;
  if(document.visibilityState === 'hidden'){ if(state.active || entryTimer) save(); autoBackup(); return; }
  if(ui.view === 'today') render(); else tickRest();
  dailySummary();
});
window.addEventListener('pagehide', () => { if(state && (state.active || entryTimer)) save(); });

async function boot(){
  fitText();
  try{ await bootState(); }
  catch(e){
    // Never carry on with an empty state here: the next save would overwrite
    // data that is still on the phone.
    app.innerHTML = `<main class="page"><div class="finished"><h1 class="sm">Foundry could not read your saved data</h1><p class="muted">Nothing has been changed or deleted. Try again, or close Foundry fully and reopen it.</p></div></main><div class="foot last"><button type="button" class="main" id="retry">Try again</button></div>`;
    document.getElementById('retry').onclick = boot;
    return;
  }
  if(state.active && !state.active.cursor) moveOn();
  applyLook();
  render();
  dailySummary();
  if(hasHistory(state)) autoBackup();
  else if(cloudPlugin()) loadCopies().then(cloudChanged).catch(() => {});
  if(!restTimer) restTimer = setInterval(tickRest, 250);
}
boot();

// Web only. New versions wait for a tap, so an update never reloads mid-workout.
if('serviceWorker' in navigator && !window.FoundryNotify.isNative){
  const offer = worker => {
    const bar = document.getElementById('updateBar');
    bar.hidden = false;
    bar.onclick = () => { bar.textContent = 'Updating'; worker.postMessage({ type: 'SKIP_WAITING' }); };
  };
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').then(reg => {
    if(reg.waiting) offer(reg.waiting);
    reg.addEventListener('updatefound', () => {
      const fresh = reg.installing;
      if(fresh) fresh.addEventListener('statechange', () => { if(fresh.state === 'installed' && navigator.serviceWorker.controller) offer(fresh); });
    });
  }).catch(() => {}));
  let reloading = false;
  const hadWorker = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if(hadWorker && !reloading){ reloading = true; location.reload(); } });
}
