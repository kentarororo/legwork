// Brings the addons Legwork comes with up to their authors' newest releases: puts each new zip, unchanged, in
// dist/companions and its version, size and SHA-256 in connector/companions.json. Players get it from there within
// hours, without a new Legwork (freshList in connector/src/companions.mjs).
//   node tools/scripts/refresh-companions.mjs --from <folder>   zips you downloaded from the authors' pages yourself
//   node tools/scripts/refresh-companions.mjs                   asks for them: CurseForge through its official API (needs
//                                                         CURSEFORGE_API_KEY), GitHub for authors who release there
// .github/workflows/addons.yml runs the second one on a schedule, tests Legwork with what came in, and commits it.
// CurseForge wants a key from programs that download (https://docs.curseforge.com): without one it is not asked,
// and never read any other way.
import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';
import { unzip } from '../../connector/src/selfupdate.mjs';
import { newer } from '../../connector/src/version.mjs';
import { broken } from '../../connector/src/companions.mjs';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');
const FOREVER = 88568; // CurseForge's id for the game version "WoW Forever"
export const SOURCES = {
  QuestieDB: { curse: 1696795, file: /-Forever\.zip$/ }, OneForAll: { curse: 1714201 },
  Polestar: { curse: 1744437, github: 'Polestar-Guides/polestar', file: /^Polestar-[\d.]+\.zip$/ },
  DungeonNav: { curse: 1833468 }, LFGForever: { curse: 1707849 }, Pathlab: { curse: 1829435 }, TacoTip: { curse: 1555962 },
};
const PART = 40 * 1024 * 1024; // GitHub refuses files over 100 MB and warns over 50
// Every release stays in the repository's history, so the big ones come in less often than their authors make them.
const REST = b => (b > 50e6 ? 7 : b > 10e6 ? 2 : 0) * 86400e3;

// What a zip holds, or an error when it isn't this addon's release for WoW Forever.
export function look(buf, c) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'lw-refresh-'));
  try {
    unzip(buf, d);
    const tops = fs.readdirSync(d).sort();
    const odd = tops.filter(t => t !== c.folder && !t.startsWith(`${c.folder}_`));
    if (!tops.includes(c.folder) || odd.length) throw new Error(`holds ${tops.join(', ')}, not just ${c.folder}`);
    const toc = fs.readFileSync(path.join(d, c.folder, c.toc || `${c.folder}.toc`), 'utf8');
    const version = /^## Version:\s*v?(\d[\w.-]*)\s*$/m.exec(toc)?.[1];
    if (!version) throw new Error('its .toc has no version');
    if (!/^## Interface:.*\b160\d\d\b/m.test(toc)) throw new Error('is not made for WoW Forever');
    const folders = tops.filter(t => t !== c.folder);
    if (broken(d, { ...c, folders })) throw new Error('lacks files its .toc lists');
    return { version, folders };
  } finally { fs.rmSync(d, { recursive: true, force: true }); }
}

export function take(list, key, buf, { dist, thirdParty, day = new Date().toISOString().slice(0, 10) }) {
  const c = list[key], { version, folders } = look(buf, c);
  if (!newer(version, c.version)) return null;
  const at = v => `companions/${path.basename(c.file).replace(c.version, v)}`;
  const file = at(version), from = c.version;
  if (file === c.file) throw new Error(`the name ${c.file} doesn't carry its version`);
  fs.rmSync(path.join(dist, c.file), { force: true });
  for (let i = 1; i <= (c.parts || 0); i++) fs.rmSync(path.join(dist, `${c.file}.part${i}`), { force: true });
  const parts = buf.length > 50e6 ? Math.ceil(buf.length / PART) : 0;
  if (parts) for (let i = 0; i < parts; i++) fs.writeFileSync(path.join(dist, `${file}.part${i + 1}`), buf.subarray(i * PART, (i + 1) * PART));
  else fs.writeFileSync(path.join(dist, file), buf);
  const next = {};
  for (const [k, v] of Object.entries(c)) {
    if (k === 'parts' || k === 'folders' || k === 'added') continue;
    next[k] = v;
    if (k === 'file') { if (parts) next.parts = parts; if (folders.length) next.folders = folders; }
  }
  list[key] = { ...next, version, file, sha256: crypto.createHash('sha256').update(buf).digest('hex'), bytes: buf.length, added: day };
  if (thirdParty) {
    const esc = t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    let t = fs.readFileSync(thirdParty, 'utf8');
    t = t.replace(new RegExp(esc(c.file), 'g'), file).replace(new RegExp(`(${esc(c.name)}|${esc(c.folder)}) ${esc(from)}(?![\\w.]*\\d)`, 'g'), `$1 ${version}`);
    fs.writeFileSync(thirdParty, t);
  }
  return { from, version };
}

async function json(url, headers) {
  const r = await fetch(url, { headers: { 'User-Agent': 'legwork-addon-refresh', Accept: 'application/json', ...headers } });
  if (!r.ok) throw new Error(`HTTP ${r.status} from ${new URL(url).host}`);
  return r.json();
}
// The newest release for WoW Forever: { version guess, size, url, headers }.
async function newest(key) {
  const s = SOURCES[key], k = process.env.CURSEFORGE_API_KEY;
  if (k) {
    const h = { 'x-api-key': k };
    const { data } = await json(`https://api.curseforge.com/v1/mods/${s.curse}/files?gameVersionTypeId=${FOREVER}&pageSize=20`, h);
    const f = (data || []).filter(x => x.releaseType === 1 && x.isAvailable !== false && (!s.file || s.file.test(x.fileName))).sort((a, b) => b.id - a.id)[0];
    if (!f) throw new Error('no release for WoW Forever found');
    if (!f.downloadUrl) throw new Error('its author keeps downloads to CurseForge itself');
    return { name: f.displayName, bytes: f.fileLength, url: f.downloadUrl, headers: h };
  }
  if (s.github) {
    const t = process.env.GITHUB_TOKEN;
    const r = await json(`https://api.github.com/repos/${s.github}/releases/latest`, t ? { Authorization: `Bearer ${t}` } : {});
    const a = (r.assets || []).find(x => s.file.test(x.name));
    if (!a) throw new Error(`no zip in ${s.github}'s latest release`);
    return { name: a.name, bytes: a.size, url: a.browser_download_url, headers: {} };
  }
  return null;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) {
  const listAt = path.join(root, 'connector', 'companions.json');
  const list = JSON.parse(fs.readFileSync(listAt, 'utf8')), opts = { dist: path.join(root, 'dist'), thirdParty: path.join(root, 'docs', 'THIRD_PARTY.md') };
  const from = process.argv.includes('--from') ? process.argv[process.argv.indexOf('--from') + 1] : null;
  const zips = from ? fs.readdirSync(from).filter(f => f.endsWith('.zip')).map(f => fs.readFileSync(path.join(from, f))) : [];
  const done = []; let failed = 0;
  for (const key of Object.keys(list)) {
    const c = list[key];
    try {
      let buf = null;
      if (from) buf = zips.find(z => { try { look(z, c); return true; } catch { return false; } });
      else {
        const n = await newest(key);
        if (!n) { console.log(`${key} ${c.version}: not checked (no CURSEFORGE_API_KEY)`); continue; }
        const v = /(\d+(?:\.\d+)+)/.exec(n.name)?.[1];
        if (n.bytes === c.bytes || v && !newer(v, c.version)) { console.log(`${key} ${c.version}: the newest`); continue; }
        const wait = REST(n.bytes) - (Date.now() - Date.parse(c.added || 0));
        if (wait > 0) { console.log(`${key} ${c.version}: ${n.name} is out, taken in ${Math.ceil(wait / 86400e3)} day(s)`); continue; }
        const r = await fetch(n.url, { headers: { 'User-Agent': 'legwork-addon-refresh', ...n.headers } });
        if (!r.ok) throw new Error(`HTTP ${r.status} for ${n.name}`);
        buf = Buffer.from(await r.arrayBuffer());
      }
      if (!buf) { console.log(`${key} ${c.version}: no zip for it`); continue; }
      const got = take(list, key, buf, opts);
      console.log(got ? `${key}: ${got.from} -> ${got.version}` : `${key} ${c.version}: the newest`);
      if (got) done.push(`${c.name} ${got.version}`);
    } catch (e) { failed++; console.error(`${key} ${c.version}: ${e.message}`); }
  }
  if (done.length) fs.writeFileSync(listAt, JSON.stringify(list, null, 2) + '\n');
  if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `updated=${done.join(', ')}\nfailed=${failed}\n`);
  if (failed && !done.length) process.exitCode = 1;
}
