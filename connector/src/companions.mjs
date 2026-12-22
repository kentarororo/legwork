// Companion addons: other authors' addons that Legwork installs for the player, so one file sets up the
// whole kit. Three are required (QuestieDB's quest data, OneForAll's chains, Polestar's guide player) and
// go in under their own licences; the others are included with their authors' permission.
// Each is the author's own release, unchanged, kept as a zip in Legwork's repository (dist/companions)
// with its SHA-256 in dist/companions.json. A release with several addon folders (Polestar) lists the
// others in "folders"; one whose .toc isn't <folder>.toc (QuestieDB_Forever.toc) names it in "toc". The connector puts it into Interface/AddOns when the
// player doesn't have it. A zip over GitHub's 100 MB file limit is kept as byte ranges of the same
// file (<file>.part1, .part2, ...): joined in order they are the author's zip again, and the
// SHA-256 is checked on the whole. Rules:
//   - A copy the player (or CurseForge) installed is never touched.
//   - A copy Legwork installed is updated when Legwork carries a newer one.
//   - If the player deletes a copy Legwork installed, it stays deleted.
//   - Off with the in-game switch "Install partner addons for me", or LEGWORK_NO_COMPANIONS=1.
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { REPO_RAW, homeDir, unzip } from './selfupdate.mjs';

const MARK = '.legwork-installed';
const newer = (a, b) => { const x = String(a || '').split('.').map(Number), y = String(b || '').split('.').map(Number); for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); } return false; };

// The list that came with this build ({} when the build carries none).
export function loadManifest(dir) {
  try {
    const m = JSON.parse(fs.readFileSync(path.join(dir, 'companions.json'), 'utf8'));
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

function tocVersion(dir, folder, toc) {
  try { return (/^## Version:\s*(.+)$/m.exec(fs.readFileSync(path.join(dir, toc || `${folder}.toc`), 'utf8')) || [])[1]?.trim() || '0'; } catch { return null; }
}
const stateFile = home => path.join(home, 'companions.json');
function readState(home) { try { return JSON.parse(fs.readFileSync(stateFile(home), 'utf8')); } catch { return {}; } }
function writeState(home, s) { try { fs.mkdirSync(home, { recursive: true }); fs.writeFileSync(stateFile(home), JSON.stringify(s)); } catch {} }

// Installs what's missing. Never throws: returns one result per companion.
//   addonsDir: the game's Interface/AddOns folder
//   localDir: a folder that already holds the zips (tests, or a build that carries them)
//   skip: folders the player set to Not used in Legwork's Settings (never installed or updated)
export async function installCompanions(addonsDir, { manifest = {}, enabled = true, env = process.env, fetchFn = globalThis.fetch, base = REPO_RAW, localDir, skip = [] } = {}) {
  const out = {};
  if (!enabled || env.LEGWORK_NO_COMPANIONS) { for (const k of Object.keys(manifest)) out[k] = { off: true }; return out; }
  const home = homeDir(env);
  const state = readState(home);
  const unused = new Set(skip);
  for (const [key, c] of Object.entries(manifest)) {
    try {
      if (unused.has(c.folder) || unused.has(key)) { out[key] = { off: true, notUsed: true }; continue; }
      const dest = path.join(addonsDir, c.folder);
      const have = tocVersion(dest, c.folder, c.toc);
      const ours = have != null && fs.existsSync(path.join(dest, MARK));
      if (have != null && !(ours && newer(c.version, have))) { out[key] = { present: have, ours: ours || undefined, required: c.required || undefined }; continue; }
      // A folder of that name with no toc we can read is the player's: leave it alone.
      if (have == null && fs.existsSync(dest)) { out[key] = { present: 'unknown' }; continue; }
      if (have == null && state[key]) { out[key] = { removedByPlayer: true }; continue; }
      let buf = null;
      const local = localDir && path.join(localDir, path.basename(c.file));
      const get = async file => {
        const at = localDir && path.join(localDir, path.basename(file));
        if (at && fs.existsSync(at)) return fs.readFileSync(at);
        const r = await fetchFn(`${base}/main/dist/${file}`, { signal: AbortSignal.timeout(300000), headers: { 'User-Agent': 'legwork-companions' } });
        if (!r.ok) throw new Error(`HTTP ${r.status} for ${file}`);
        return Buffer.from(await r.arrayBuffer());
      };
      if (local && fs.existsSync(local)) buf = fs.readFileSync(local);
      else if (c.parts) {
        const got = [];
        for (let i = 1; i <= c.parts; i++) got.push(await get(`${c.file}.part${i}`));
        buf = Buffer.concat(got);
      } else buf = await get(c.file);
      if (crypto.createHash('sha256').update(buf).digest('hex') !== c.sha256) throw new Error(`${c.file} has the wrong checksum`);
      const tmp = path.join(home, `companion-${key}.tmp-${process.pid}`);
      fs.rmSync(tmp, { recursive: true, force: true });
      unzip(buf, tmp);
      const tops = fs.readdirSync(tmp).sort();
      const want = [c.folder, ...(c.folders || [])].sort();
      if (tops.length !== want.length || tops.some((t, i) => t !== want[i]) || tocVersion(path.join(tmp, c.folder), c.folder, c.toc) == null) {
        fs.rmSync(tmp, { recursive: true, force: true });
        throw new Error(`${c.file} isn't a ${c.folder} addon`);
      }
      const note = JSON.stringify({ by: 'Legwork', version: tocVersion(path.join(tmp, c.folder), c.folder, c.toc), note: `Installed by Legwork: the author's own release, unchanged. Delete this folder to remove it; Legwork won't put it back.` });
      for (const f of want) {
        const to = path.join(addonsDir, f);
        const mine = fs.existsSync(path.join(to, MARK));
        // Another folder of the release that the player already has (their own copy): left alone.
        if (f !== c.folder && fs.existsSync(to) && !mine) continue;
        if (mine) fs.rmSync(to, { recursive: true, force: true });
        fs.cpSync(path.join(tmp, f), to, { recursive: true, force: true });
        fs.writeFileSync(path.join(to, MARK), note);
      }
      fs.rmSync(tmp, { recursive: true, force: true });
      const version = tocVersion(dest, c.folder, c.toc);
      state[key] = { version, at: Math.floor(Date.now() / 1000) };
      writeState(home, state);
      out[key] = { installed: version, name: c.name, from: have || undefined, restart: true, required: c.required || undefined };
    } catch (e) {
      out[key] = { error: String(e.message || e).slice(0, 200), required: c.required || undefined, name: c.name, page: c.page };
    }
  }
  return out;
}

// One line for the AI app and doctor: what was installed just now.
export function companionNote(results) {
  const names = Object.values(results || {}).filter(r => r.installed).map(r => `${r.name} ${r.installed}`);
  const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0];
  return names.length ? `Legwork installed ${list} into the game's AddOns folder. Quit and start the game once so ${names.length > 1 ? 'they load' : 'it loads'}.` : undefined;
}

// A required addon that couldn't be put in (no network, a full disk): what to tell the player.
export function missingNote(results) {
  const bad = Object.values(results || {}).filter(r => r.required && r.error);
  return bad.length ? `Legwork couldn't install ${bad.map(r => r.name).join(' and ')} (${bad[0].error}). It tries again when your AI app next starts; or install ${bad.length > 1 ? 'them' : 'it'} yourself: ${bad.map(r => r.page).join(' , ')}` : undefined;
}
