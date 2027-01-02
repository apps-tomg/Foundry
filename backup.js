// Backup to a JSON file through the iOS share sheet, and restore from one.

async function shareBackup(){
  const now = new Date();
  const stamp = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const name = `foundry-backup-${stamp}.json`;
  const text = JSON.stringify(state);
  const plugins = (window.Capacitor && window.Capacitor.Plugins) || {};
  if(plugins.Filesystem && plugins.Share){
    const file = await plugins.Filesystem.writeFile({ path: name, data: text, directory: 'CACHE', encoding: 'utf8' });
    try{ await plugins.Share.share({ files: [file.uri] }); }
    catch(e){
      if(/cancel/i.test((e && e.message) || '')) return false;
      throw e;
    }
  } else {
    const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url; a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  state.lastBackupAt = now.toISOString();
  saveState();
  return true;
}

// Returns a ready-to-use state, or throws if this is not a Foundry backup.
function parseBackup(text){
  const data = JSON.parse(text);
  if(!data || !Array.isArray(data.sessions) || !data.settings) throw new Error('not a Foundry backup');
  const next = normaliseState(data);
  migrate(next);
  next.backupId = null;   // its next iCloud copies must not replace the ones it came from
  return next;
}

// ---------- Automatic iCloud backup ----------
// One file a day in Foundry's iCloud Drive folder. The phone stays the only live
// copy: nothing is ever read back unless Tom asks for it. File names carry an ID
// made on this phone, so a reinstalled app never overwrites or deletes the copies
// made before it. Only in builds made with the iCloud capability (CLOUD_BUILD).

const CLOUD_KEEP = 10;                                        // newest copies, plus the first of each month
const cloud = { copies: [], problem: null, saved: null };   // problem: null, 'off', or 'failed'
let cloudRun = null, cloudAgain = false;

function cloudPlugin(){
  if(typeof CLOUD_BUILD === 'undefined' || !CLOUD_BUILD) return null;
  return (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.CloudBackup) || null;
}
function hasHistory(s){ return !!(s.sessions.length || s.cardioSessions.length); }
function ownCopies(){ return cloud.copies.filter(c => state.backupId && c.name.endsWith(` ${state.backupId}.json`)); }

async function loadCopies(){
  const { files } = await cloudPlugin().list();
  cloud.copies = files.filter(f => /^Foundry \d{4}-\d\d-\d\d \S+\.json$/.test(f.name)).sort((a, b) => b.modified - a.modified);
}

// Safe to call at any time. A call during a write runs once more afterwards.
function autoBackup(){
  if(cloudRun){ cloudAgain = true; return cloudRun; }
  const P = cloudPlugin();
  if(!P || !hasHistory(state) || cloud.saved === JSON.stringify(state)) return Promise.resolve();
  cloudRun = (async () => {
    try{
      if(!state.backupId){ state.backupId = newId('b'); saveState(); }
      const data = JSON.stringify(state);
      await P.write({ name: `Foundry ${dateKey(new Date())} ${state.backupId}.json`, data });
      cloud.saved = data;
      cloud.problem = null;
    }catch(e){ cloud.problem = e && e.code === 'UNAVAILABLE' ? 'off' : 'failed'; }
    try{ await loadCopies(); if(!cloud.problem) await pruneCopies(P); }catch(e){}
  })().then(() => {
    cloudRun = null;
    if(typeof cloudChanged === 'function') cloudChanged();
    if(cloudAgain){ cloudAgain = false; return autoBackup(); }
  });
  return cloudRun;
}

async function pruneCopies(P){
  const own = ownCopies().sort((a, b) => a.name < b.name ? 1 : -1), day = c => c.name.slice(8, 18);
  const old = own.slice(CLOUD_KEEP).filter(c => own.some(o => day(o) < day(c) && day(o).slice(0, 7) === day(c).slice(0, 7)));
  for(const c of old){
    await P.remove({ name: c.name });
    cloud.copies = cloud.copies.filter(x => x !== c);
  }
}

function readCopy(name){
  return Promise.race([
    cloudPlugin().read({ name }).then(r => parseBackup(r.data)),
    new Promise((_, no) => setTimeout(() => no(new Error('timeout')), 30000))
  ]);
}

// A plan file changes the plan and nothing else:
// { type: 'foundry-plan', days: [{ name, exercises: [{ name, muscle, sets,
//   reps, repsMax, amrap, step, start: { w, r } }] }] }
function parsePlanFile(text){
  const data = JSON.parse(text);
  if(!data || data.type !== 'foundry-plan') return null;
  const num = (v, low, high, or) => Math.min(high, Math.max(low, Math.round(Number(v)) || or));
  const days = data.days.map(d => ({
    id: newId('d'), name: String(d.name).slice(0, 24),
    exercises: d.exercises.map(e => {
      const reps = num(e.reps, 1, 100, 10), step = e.step === 'stack' ? 'stack' : Number(e.step) || null;
      return {
        id: newId('x'), name: String(e.name).slice(0, 60), muscle: MUSCLE_GROUPS.includes(e.muscle) ? e.muscle : 'core',
        sets: num(e.sets, 1, MAX_SETS, 3), reps, repsMax: Math.max(reps, num(e.repsMax, 1, 100, reps)), amrap: !!e.amrap, step,
        start: e.start ? { w: Number(e.start.w) || 0, r: num(e.start.r, 1, 100, reps) } : null
      };
    })
  }));
  if(!days.length) throw new Error('empty plan');
  return { v: 1, days };
}
