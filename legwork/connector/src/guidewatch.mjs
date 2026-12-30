// "Guide me" in game: the player types a goal and presses Sync. The save file then holds the ask, and this
// watcher runs the guide tool itself (OneForAll, then Questie) and writes the plan into the inbox.
// No AI, no other program, nothing billed. The plan shows after the player's next Sync.
import fs from 'fs';

export const MAX_AGE = 6 * 3600; // older asks are left for the player to ask again

// One lock for all connectors on this computer (Claude desktop and Claude Code can both run one).
export function takeLock(file, now = Date.now()) {
  try { fs.writeFileSync(file, JSON.stringify({ pid: process.pid, t: now }), { flag: 'wx' }); return true; } catch {}
  try {
    const l = JSON.parse(fs.readFileSync(file, 'utf8'));
    let alive = true; try { process.kill(l.pid, 0); } catch (e) { alive = e.code === 'EPERM'; } // EPERM: alive, just not ours
    if (alive && l.pid !== process.pid && now - l.t < 120000) return false;
    fs.writeFileSync(file, JSON.stringify({ pid: process.pid, t: now }));
    return true;
  } catch { return false; }
}
export function dropLock(file) { try { const l = JSON.parse(fs.readFileSync(file, 'utf8')); if (l.pid === process.pid) fs.unlinkSync(file); } catch {} }

// deps: readDB() -> {db, mtime} | null, loadCharacter(), readInbox(), callTool(name, args), log(obj),
//       reportError(ch, kind, msg), appName(), lockFile
export function createGuideWatch(deps) {
  const tried = new Set();
  let lastMtime = 0, busy = false;
  const now = () => Math.floor(Date.now() / 1000);

  async function guide(ch, inbox) {
    const rep = inbox.reports?.[ch.key] || {};
    const a = ch.asks?.guide;
    if (!a?.t || !a.arg || now() - a.t > MAX_AGE || (rep.guide?.t || 0) >= a.t) return null;
    const plans = Array.isArray(inbox.plans?.[ch.key]) ? inbox.plans[ch.key] : Object.values(inbox.plans?.[ch.key] || {});
    if (plans.some(p => (p.created || 0) >= a.t)) return null; // already saved
    if (tried.has(a.t)) return null;
    tried.add(a.t);
    let err = null;
    try {
      const out = await deps.callTool('guide', { goal: String(a.arg), character: ch.key });
      let r = null; try { r = JSON.parse(out); } catch {}
      if (r && r.missing) err = `Legwork needs ${r.missing}. It installs it when your AI app starts: restart the app, then the game. (CurseForge has it too.)`;
      else if (r && r.levellingGuide) err = `Guide me builds one goal at a time, not a whole levelling guide. Ask ${deps.appName?.() || 'your AI app'} to "follow my RestedXP guide from here", then press Load my plan.`;
      else if (r && r.found === false) err = `Nothing for "${String(a.arg).slice(0, 40)}" in OneForAll or Questie. Ask ${deps.appName?.() || 'your AI app'}: it can look it up online, then press Load my plan.`;
    } catch (e) { err = String(e.message || e).slice(0, 160); }
    deps.log({ e: err ? 'guide_error' : 'guide_button', arg: String(a.arg).slice(0, 60), err: err || undefined });
    if (err && deps.reportError) try { deps.reportError(ch, 'guide', err); } catch {}
    return err ? { error: err } : { guide: true };
  }

  async function check(force = false) {
    if (busy) return { busy: true };
    const r = deps.readDB();
    if (!r) return { none: 'no save file' };
    if (!force && r.mtime === lastMtime) return { unchanged: true };
    lastMtime = r.mtime;
    busy = true;
    try {
      let ch; try { ch = deps.loadCharacter(); } catch { return { none: 'no character yet' }; }
      if (deps.lockFile && !takeLock(deps.lockFile)) return { locked: true };
      try { return (await guide(ch, deps.readInbox())) || { nothing: true }; }
      finally { if (deps.lockFile) dropLock(deps.lockFile); }
    } finally { busy = false; }
  }
  return { check };
}
