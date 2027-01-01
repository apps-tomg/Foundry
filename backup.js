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
  return next;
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
