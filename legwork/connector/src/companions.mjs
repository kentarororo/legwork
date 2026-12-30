// Companion addons: other authors' addons that Legwork installs for the player, so one file sets up the
// whole kit. Three are required (QuestieDB's quest data, OneForAll's chains, Polestar's guide player) and
// go in under their own licences; the others are included with their authors' permission.
// Each is the author's own release, unchanged, kept as a zip in Legwork's repository (dist/companions)
// with its SHA-256 in dist/companions.json. A release with several addon folders (Polestar) lists the
// others in "folders"; one whose .toc isn't <folder>.toc (QuestieDB_Forever.toc) names it in "toc". The connector puts it into Interface/AddOns when the
// player doesn't have it. A zip over GitHub's 100 MB file limit is kept as byte ranges of the same
// file (<file>.part1, .part2, ...): joined in order they are the author's zip again, and the
// SHA-256 is checked on the whole. Rules:
//   - An older copy is brought up to the author's newer release, whoever installed it: the player, CurseForge
//     or Legwork. The player's own old copy is set aside for two weeks (Interface/Legwork-old-addons), not deleted.
//     Left alone: a folder that is a link or a git checkout (someone works on it), and one without a version number.
//   - The list of releases is read from GitHub every few hours, so an author's new release arrives without a new Legwork.
//   - One that is missing, or a copy of Legwork's own with files gone, is put in again, whatever happened to
//     it: every addon Legwork comes with is there unless the player switched it off in Legwork (Not used).
//   - Half a copy left by an app closed in the middle (older versions could) is moved aside, not deleted.
//   - The ones Legwork needs first, then the smallest first, so one big download holds up as little as possible.
//   - A folder only appears in AddOns once it is complete.
//   - A newer copy (the author's next release, put over Legwork's by an addon manager) is never put back
//     to an older one.
//   - What was downloaded is kept until it is in place: a try that fails later doesn't start again from zero.
//   - Two AI apps never do this work at the same time: the second waits, then finds it done.
//   - Off with the in-game switch "Install and update the addons Legwork comes with", or LEGWORK_NO_COMPANIONS=1.
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { REPO_RAW, homeDir, unzip, pull } from './selfupdate.mjs';
import { newer, VERSION } from './version.mjs';

const MARK = '.legwork-installed';

// The list that came with this build ({} when the build carries none).
export function loadManifest(dir) {
  try { return checked(JSON.parse(fs.readFileSync(path.join(dir, 'companions.json'), 'utf8'))); } catch { return {}; }
}
function checked(m) {
  try {
    const out = {};
    for (const [key, c] of Object.entries(m || {})) {
      const parts = c?.parts == null || (Number.isInteger(c.parts) && c.parts >= 1 && c.parts <= 8);
      const more = c?.folders == null || (Array.isArray(c.folders) && c.folders.length <= 40 && c.folders.every(f => /^[\w-]{1,48}$/.test(f || '')));
      const toc = c?.toc == null || /^[\w-]{1,60}\.toc$/.test(c.toc);
      if (parts && more && toc && /^[\w-]{1,48}$/.test(c?.folder || '') && /^[a-f0-9]{64}$/.test(c?.sha256 || '') && /^[\w./-]+\.zip$/.test(c?.file || '') && !c.file.includes('..')) out[key] = c;
    }
    return out;
  } catch { return {}; }
}

// The same list as it is on GitHub now. A new release of an addon goes in there (tools/scripts/refresh-companions.mjs)
// without a new Legwork. Kept in Legwork's folder, so it is asked for every few hours and works offline.
export const LIST_URL = `${REPO_RAW}/main/legwork/connector/companions.json`;
const LIST_AGE = 3 * 3600e3;
const listFile = env => path.join(homeDir(env), 'companions-list.json');
function savedList(env) { try { return JSON.parse(fs.readFileSync(listFile(env), 'utf8')); } catch { return {}; } }
// This build's addons, each in the newest release known. Never one this build doesn't know, never an older
// one, and none that asks for a newer Legwork than this ("needs").
export function currentList(dir, env = process.env) {
  const mine = loadManifest(dir), out = {}, now = checked(savedList(env).list || {});
  for (const [k, c] of Object.entries(mine)) {
    const n = now[k];
    const take = n && n.folder === c.folder && newer(n.version, c.version) && !(n.needs && newer(n.needs, VERSION));
    out[k] = take ? { ...c, parts: undefined, folders: undefined, ...n, required: c.required } : c;
  }
  return out;
}
export async function freshList(dir, { env = process.env, fetchFn = globalThis.fetch, url = LIST_URL, now = Date.now(), force = false } = {}) {
  const age = now - (savedList(env).at || 0);
  if (!env.LEGWORK_NO_UPDATE_CHECK && !env.LEGWORK_NO_COMPANIONS && (force || age < 0 || age > LIST_AGE)) {
    try {
      const r = await pull(url, { fetchFn, headers: { 'User-Agent': 'legwork-companions' } });
      const list = r.ok ? JSON.parse(r.buf.toString('utf8')) : null;
      if (list && Object.keys(checked(list)).length) {
        const f = listFile(env), t = `${f}.tmp-${process.pid}`;
        fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(t, JSON.stringify({ at: now, list })); fs.renameSync(t, f);
      }
    } catch {} // offline: the last list, or this build's, does
  }
  return currentList(dir, env);
}

function tocVersion(dir, folder, toc) {
  try { return (/^## Version:\s*(.+)$/m.exec(fs.readFileSync(path.join(dir, toc || `${folder}.toc`), 'utf8')) || [])[1]?.trim() || '0'; } catch { return null; }
}
const stateFile = home => path.join(home, 'companions.json');
function readState(home) { try { return JSON.parse(fs.readFileSync(stateFile(home), 'utf8')); } catch { return {}; } }
function writeState(home, s) { try { fs.mkdirSync(home, { recursive: true }); fs.writeFileSync(stateFile(home), JSON.stringify(s)); } catch {} }

const TMP = /^\.legwork-(new|old)-/;

// Files the addon's own .toc lists that aren't there.
function filesGone(dir, folder, toc) {
  let lines = []; try { lines = fs.readFileSync(path.join(dir, toc || `${folder}.toc`), 'utf8').split(/\r?\n/); } catch { return []; }
  return lines.map(l => l.trim().replace(/\\/g, '/')).filter(l => l && !l.startsWith('#') && !l.includes('[') && !fs.existsSync(path.join(dir, l)));
}
// Is this copy whole: its files, and the other folders of its release?
export function broken(addonsDir, c) {
  if (filesGone(path.join(addonsDir, c.folder), c.folder, c.toc).length) return true;
  return (c.folders || []).some(f => !fs.existsSync(path.join(addonsDir, f, `${f}.toc`)) || filesGone(path.join(addonsDir, f), f).length > 0);
}

// The order they go in: what Legwork needs, as listed, then the rest, smallest download first.
function inOrder(manifest) {
  const all = Object.entries(manifest);
  return [...all.filter(([, c]) => c.required), ...all.filter(([, c]) => !c.required).sort((a, b) => (a[1].bytes || 0) - (b[1].bytes || 0))];
}

// GitHub limits how much one address may download without signing in, and then answers 429 for a while. So:
// its file host first, its API (counted separately) right after, then both again with a pause in between.
// Whichever it comes from, the checksum decides whether it is used.
const API = 'https://api.github.com/repos/kentarororo/legwork/contents/legwork/dist';
async function download(file, { fetchFn, base, waits }) {
  const routes = [[`${base}/main/legwork/dist/${file}`, {}], [`${API}/${file}?ref=main`, { Accept: 'application/vnd.github.raw' }]];
  let first = null;
  for (let i = 0; ; i++) {
    let after = 0;
    for (const [url, headers] of routes) {
      try {
        const r = await pull(url, { fetchFn, headers: { 'User-Agent': 'legwork-companions', ...headers } });
        if (r.ok) return r.buf;
        after = after || Number(r.headers?.get?.('retry-after')) || 0;
        throw new Error(r.status === 429 ? `GitHub is limiting downloads from this connection right now (HTTP 429 for ${file})` : `HTTP ${r.status} for ${file}`);
      } catch (e) { first = first || e; }
    }
    if (i >= waits.length) throw first;
    await new Promise(r => setTimeout(r, Math.max(waits[i], Math.min(after, 60)) * 1000));
  }
}

// Windows (or a virus scanner) can hold a new folder for a moment: try again before giving up.
function move(a, b) {
  for (let i = 0; ; i++) {
    try { return fs.renameSync(a, b); } catch (e) {
      if (i >= 5 || !['EPERM', 'EACCES', 'EBUSY'].includes(e.code)) throw e;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 200);
    }
  }
}

// Puts one finished folder in place. It is copied under a name the game ignores and then renamed, so an app
// that is closed halfway never leaves half an addon behind. An older copy of Legwork's own steps aside first:
// if the game holds it open, nothing is lost and the next try finds it whole.
// The player's own copy steps aside to keep (a folder outside AddOns) and stays there.
function place(from, addonsDir, folder, note, keep) {
  const to = path.join(addonsDir, folder);
  const fresh = path.join(addonsDir, `.legwork-new-${folder}-${process.pid}`), gone = path.join(addonsDir, `.legwork-old-${folder}-${process.pid}`);
  const old = keep && fs.existsSync(to) && !fs.existsSync(path.join(to, MARK)) ? path.join(keep, folder) : gone;
  try {
    fs.rmSync(fresh, { recursive: true, force: true });
    if (old !== gone) { fs.mkdirSync(keep, { recursive: true }); fs.rmSync(old, { recursive: true, force: true }); }
    fs.cpSync(from, fresh, { recursive: true, force: true });
    fs.writeFileSync(path.join(fresh, MARK), note);
    const had = fs.existsSync(to);
    if (had) move(to, old);
    try { move(fresh, to); } catch (e) {
      if (had) move(old, to);
      else if (fs.existsSync(path.join(to, MARK))) return; // another AI app's Legwork was quicker
      throw e;
    }
  } finally {
    for (const d of [fresh, gone]) try { fs.rmSync(d, { recursive: true, force: true }); } catch {}
  }
}

// Someone works on this folder (a link to a checkout, or the checkout itself): not ours to update.
function worked(dir) {
  try { return fs.lstatSync(dir).isSymbolicLink() || fs.existsSync(path.join(dir, '.git')); } catch { return false; }
}
const KEEP_DAYS = 14;
export const keepDir = addonsDir => path.join(addonsDir, '..', 'Legwork-old-addons');

// Installs what's missing and updates what's older. Never throws: returns one result per companion.
//   addonsDir: the game's Interface/AddOns folder
//   localDir: a folder that already holds some of the zips (the small ones ride in the extension itself)
//   skip: folders the player set to Not used in Legwork's Settings (never installed or updated)
//   back: { folder: time } the player asked for by name, in seconds: goes in also when the switch is off
//   waits: seconds between tries of one download
//   onEach: called with (key, result) as each one is settled
export async function installCompanions(addonsDir, opts = {}) {
  const env = opts.env || process.env;
  const free = env.LEGWORK_NO_COMPANIONS || !Object.keys(opts.manifest || {}).length ? null : await holdLock(homeDir(env), opts.lockWait);
  try { return await installAll(addonsDir, opts); } finally { free?.(); }
}
// One at a time on this computer. The holder touches the file while it works, so one left by an app that
// was closed goes stale within half a minute. When the lock can't be made at all, the work goes on without.
async function holdLock(home, wait = 600000) {
  const file = path.join(home, 'companions.lock');
  try { fs.mkdirSync(home, { recursive: true }); } catch { return null; }
  for (const until = Date.now() + wait; ;) {
    try {
      fs.writeFileSync(file, String(process.pid), { flag: 'wx' });
      const beat = setInterval(() => { try { const n = new Date(); fs.utimesSync(file, n, n); } catch {} }, 5000); beat.unref?.();
      return () => { clearInterval(beat); try { fs.rmSync(file, { force: true }); } catch {} };
    } catch (e) {
      if (e.code !== 'EEXIST') return null;
      let age = Infinity; try { age = Date.now() - fs.statSync(file).mtimeMs; } catch { continue; }
      if (age > 30000 || age < -30000) { try { fs.rmSync(file, { force: true }); } catch { return null; } continue; }
      if (Date.now() > until) return null;
      await new Promise(r => setTimeout(r, 500));
    }
  }
}
async function installAll(addonsDir, { manifest = {}, enabled = true, env = process.env, fetchFn = globalThis.fetch, base = REPO_RAW, localDir, skip = [], back = {}, onEach, waits = [3, 10, 30] } = {}) {
  const out = {};
  const settle = (key, r) => { out[key] = r; try { onEach?.(key, r); } catch {} };
  if (env.LEGWORK_NO_COMPANIONS) { for (const k of Object.keys(manifest)) settle(k, { off: true }); return out; }
  const home = homeDir(env);
  const cacheDir = path.join(home, 'downloads');
  // Downloads for a release Legwork no longer carries, or older than two weeks.
  try {
    const now = new Set(Object.values(manifest).map(c => c.sha256.slice(0, 12)));
    for (const f of fs.readdirSync(cacheDir)) if (!now.has(f.slice(0, 12)) || Date.now() - fs.statSync(path.join(cacheDir, f)).mtimeMs > 14 * 864e5) fs.rmSync(path.join(cacheDir, f), { force: true });
  } catch {}
  const state = readState(home);
  const unused = new Set(skip);
  // Old copies set aside more than two weeks ago.
  for (const x of Object.values(state)) for (const [f, at] of Object.entries(x?.aside || {})) {
    if (Date.now() / 1000 - at < KEEP_DAYS * 86400 || !/^[\w-]{1,48}$/.test(f)) continue;
    try { fs.rmSync(path.join(keepDir(addonsDir), f), { recursive: true, force: true }); fs.rmdirSync(keepDir(addonsDir)); } catch {}
    delete x.aside[f]; writeState(home, state);
  }
  // Left behind by an app that was closed in the middle.
  try { for (const f of fs.readdirSync(addonsDir)) if (TMP.test(f) && Date.now() - fs.statSync(path.join(addonsDir, f)).mtimeMs > 3600e3) fs.rmSync(path.join(addonsDir, f), { recursive: true, force: true }); } catch {}
  for (const [key, c] of inOrder(manifest)) {
    try {
      const asked = Number(back[c.folder]) > (state[key]?.at || 0); // a wish from before the last install is done
      const dest = path.join(addonsDir, c.folder);
      const have = tocVersion(dest, c.folder, c.toc);
      if (!asked && (unused.has(c.folder) || unused.has(key))) { settle(key, { off: true, notUsed: true, present: have || undefined }); continue; }
      if (!asked && !enabled) { settle(key, { off: true, present: have || undefined }); continue; }
      const ours = fs.existsSync(path.join(dest, MARK));
      const bad = have != null && (ours ? broken(addonsDir, c) : have === c.version && filesGone(dest, c.folder, c.toc).length > 0);
      const all = [c.folder, ...(c.folders || [])];
      const older = have != null && /^v?\d/i.test(have) && have !== '0' && newer(c.version, have);
      const hands = older && all.some(f => worked(path.join(addonsDir, f)));
      if (have != null && (newer(have, c.version) || hands || (!bad && !older))) {
        settle(key, { present: have, ours: ours || undefined, required: c.required || undefined, newest: hands ? c.version : undefined });
        continue;
      }
      // A folder of that name without this addon's .toc. Another game version's copy (it has some .toc) is the
      // player's: leave it alone. With none at all the game can't load it.
      const there = fs.existsSync(dest);
      if (have == null && there && !ours && fs.readdirSync(dest).some(f => /\.toc$/i.test(f))) { settle(key, { present: 'unknown', blocked: true }); continue; }
      let buf = null;
      const get = async file => {
        const at = localDir && path.join(localDir, path.basename(file));
        if (at && fs.existsSync(at)) return fs.readFileSync(at);
        // Kept until this release is in place, under a name that says which release it belongs to.
        const kept = path.join(cacheDir, `${c.sha256.slice(0, 12)}-${path.basename(file)}`);
        try { const b = fs.readFileSync(kept); if (b.length) return b; } catch {}
        const b = await download(file, { fetchFn, base, waits });
        try { fs.mkdirSync(cacheDir, { recursive: true }); fs.writeFileSync(`${kept}.tmp-${process.pid}`, b); fs.renameSync(`${kept}.tmp-${process.pid}`, kept); } catch {}
        return b;
      };
      const forget = () => { try { for (const f of fs.readdirSync(cacheDir)) if (f.startsWith(c.sha256.slice(0, 12))) fs.rmSync(path.join(cacheDir, f), { force: true }); } catch {} };
      const whole = localDir && path.join(localDir, path.basename(c.file));
      if (c.parts && !(whole && fs.existsSync(whole))) {
        const got = [];
        for (let i = 1; i <= c.parts; i++) got.push(await get(`${c.file}.part${i}`));
        buf = Buffer.concat(got);
      } else buf = await get(c.file);
      if (crypto.createHash('sha256').update(buf).digest('hex') !== c.sha256) { forget(); throw new Error(`${c.file} has the wrong checksum`); }
      let aside;
      const tmp = path.join(home, `companion-${key}.tmp-${process.pid}`);
      try {
        fs.rmSync(tmp, { recursive: true, force: true });
        unzip(buf, tmp);
        const tops = fs.readdirSync(tmp).sort();
        const want = [...all].sort();
        if (tops.length !== want.length || tops.some((t, i) => t !== want[i]) || tocVersion(path.join(tmp, c.folder), c.folder, c.toc) == null) throw new Error(`${c.file} isn't a ${c.folder} addon`);
        const note = JSON.stringify({ by: 'Legwork', version: tocVersion(path.join(tmp, c.folder), c.folder, c.toc), note: `Installed by Legwork: the author's own release, unchanged. To do without it, untick it on Legwork's Setup tab or set it to Not used in Legwork's Settings; if you only delete this folder, Legwork installs it again.` });
        // Not Legwork's, and not whole: kept next to it under a name the game ignores.
        if (there && !ours && !older) {
          let to = path.join(addonsDir, `${c.folder}.old`);
          for (let i = 2; fs.existsSync(to); i++) to = path.join(addonsDir, `${c.folder}.old${i}`);
          move(dest, to);
        }
        const mine = older ? want.filter(f => fs.existsSync(path.join(addonsDir, f)) && !fs.existsSync(path.join(addonsDir, f, MARK))) : [];
        // The addon's own folder last: once it is there, the rest is too.
        for (const f of [...want.filter(x => x !== c.folder), c.folder]) {
          const to = path.join(addonsDir, f);
          // Another folder of the release that the player already has (their own copy): left alone, unless the
          // whole addon is being updated (its folders belong to one release).
          if (!older && f !== c.folder && fs.existsSync(to) && !fs.existsSync(path.join(to, MARK))) continue;
          place(path.join(tmp, f), addonsDir, f, note, older ? keepDir(addonsDir) : undefined);
        }
        if (mine.length) aside = Object.fromEntries(mine.map(f => [f, Math.floor(Date.now() / 1000)]));
      } finally { try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {} }
      const version = tocVersion(dest, c.folder, c.toc);
      forget();
      state[key] = { version, at: Math.floor(Date.now() / 1000), aside: aside || state[key]?.aside };
      writeState(home, state);
      settle(key, { installed: version, name: c.name, from: older ? have : undefined, yours: aside ? true : undefined, repaired: bad || (there && have == null) || undefined, restart: true, required: c.required || undefined });
    } catch (e) {
      settle(key, { error: String(e.message || e).slice(0, 200), required: c.required || undefined, name: c.name, page: c.page });
    }
  }
  return out;
}

// Where each addon stands, by folder, for the game (Kit.lua): ready (in the folder), waiting (on its way),
// failed, blocked (another addon has its name) or off (switched off in Legwork).
export function kitState(manifest, results = {}) {
  const out = {};
  for (const [k, c] of Object.entries(manifest)) {
    const x = results[k];
    out[c.folder] = !x ? 'waiting' : x.blocked ? 'blocked' : x.installed || x.present ? 'ready' : x.error ? 'failed' : 'off';
  }
  return out;
}

// One line for the AI app and doctor: what was installed or updated just now.
const listed = names => (names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0]);
export function companionNote(results) {
  const all = Object.values(results || {}).filter(r => r.installed);
  if (!all.length) return undefined;
  const fresh = all.filter(r => !r.from).map(r => `${r.name} ${r.installed}`), up = all.filter(r => r.from).map(r => `${r.name} from ${r.from} to ${r.installed}`);
  const said = [fresh.length && `installed ${listed(fresh)} into the game's AddOns folder`, up.length && `updated ${listed(up)}`].filter(Boolean).join(' and ');
  const kept = all.some(r => r.yours) ? ' The player\'s own older copies are kept for two weeks in Interface/Legwork-old-addons.' : '';
  return `Legwork ${said}. Quit and start the game once so ${all.length > 1 ? 'they load' : 'it loads'}.${kept}`;
}

// An addon that couldn't be put in (no network, a full disk): what to tell the player.
export function missingNote(results) {
  const bad = Object.values(results || {}).filter(r => r.error);
  return bad.length ? `Legwork couldn't install ${bad.map(r => r.name).join(' and ')} (${bad[0].error}). It keeps trying while your AI app is open; or install ${bad.length > 1 ? 'them' : 'it'} yourself: ${bad.map(r => r.page).join(' , ')}` : undefined;
}
