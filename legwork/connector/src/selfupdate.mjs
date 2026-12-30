// The connector updates itself, so the player installs the extension once and never again.
// When the daily update check finds a newer Legwork, the running connector downloads that version's
// .mcpb from GitHub (the same file as the manual download), checks its SHA-256 against dist/latest.json,
// and unpacks it into Legwork's own folder. The new copy takes over at once (src/handover.mjs) and
// puts its matching addon into the game folder; at the next start of the AI app start.mjs runs the newest good copy.
// If a downloaded version fails to start twice, it's marked bad and the bundled one runs again.
// Off with the in-game "Check for Legwork updates" switch, or LEGWORK_NO_SELF_UPDATE=1.
import fs from 'fs';
import os from 'os';
import path from 'path';
import zlib from 'zlib';
import crypto from 'crypto';
import { newer } from './version.mjs';

export const REPO_RAW = 'https://raw.githubusercontent.com/kentarororo/legwork';
export const LATEST_URL = `${REPO_RAW}/main/legwork/dist/latest.json`;

const VER = /^\d+\.\d+\.\d+$/;

export function homeDir(env = process.env) {
  if (env.LEGWORK_HOME) return env.LEGWORK_HOME;
  if (process.platform === 'win32') return path.join(env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'Legwork');
  if (process.platform === 'darwin') return path.join(os.homedir(), 'Library', 'Application Support', 'Legwork');
  return path.join(env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share'), 'legwork');
}
const versionsDir = home => path.join(home, 'connector');
export const copyDir = (version, env = process.env) => path.join(versionsDir(homeDir(env)), version);
const stateFile = home => path.join(home, 'connector', 'state.json');
function readState(home) { try { return JSON.parse(fs.readFileSync(stateFile(home), 'utf8')); } catch { return {}; } }
function writeState(home, s) { try { fs.mkdirSync(versionsDir(home), { recursive: true }); fs.writeFileSync(stateFile(home), JSON.stringify(s)); } catch {} }

// A copy is only one when all of it is there. Every download brings the list of its own files (LIST); copies from
// before 0.38.2 have none, so for those a few files from all over stand for the rest.
const LIST = 'files.json', SOME = ['server.mjs', 'package.json', 'src/version.mjs', 'node_modules/@modelcontextprotocol/sdk/package.json'];
const there = f => { try { return fs.existsSync(f); } catch { return false; } };
export function whole(dir) {
  if (!there(path.join(dir, 'server.mjs'))) return false;
  let files = SOME;
  try { const l = JSON.parse(fs.readFileSync(path.join(dir, LIST), 'utf8')); if (Array.isArray(l) && l.length) files = l; } catch {}
  return files.every(f => there(path.join(dir, f)));
}
// Several AI apps and windows share these folders, so a copy goes in one move (a new name) and is deleted after that:
// nobody ever sees half of one. When it is in use (Windows), it stays for another day. -> is it gone?
function putAway(dir) {
  if (!there(dir)) return true;
  const to = `${dir}.old-${process.pid}-${Date.now()}`;
  try { fs.renameSync(dir, to); } catch { return false; }
  try { fs.rmSync(to, { recursive: true, force: true }); } catch {}
  return true;
}
// What a stopped download or an unfinished delete left behind, an hour later.
function sweep(home, now = Date.now()) {
  let names = []; try { names = fs.readdirSync(versionsDir(home)); } catch {}
  for (const n of names) {
    const m = /^\d+\.\d+\.\d+\.(?:tmp|old)-/.test(n) && path.join(versionsDir(home), n);
    try { if (m && now - fs.statSync(m).mtimeMs > 3600e3) fs.rmSync(m, { recursive: true, force: true }); } catch {}
  }
}

export function installedVersions(home) {
  let names = []; try { names = fs.readdirSync(versionsDir(home)); } catch {}
  return names.filter(n => VER.test(n) && whole(path.join(versionsDir(home), n))).sort((a, b) => (newer(a, b) ? -1 : 1));
}

// A newer copy that another window or AI app on this computer has downloaded already, or null.
export function newerHere(running, env = process.env) {
  if (env.LEGWORK_NO_SELF_UPDATE || env.LEGWORK_CHILD) return null;
  const home = homeDir(env), bad = readState(home).bad || [];
  return installedVersions(home).find(v => newer(v, running) && !bad.includes(v)) || null;
}

// For doctor: which copies there are and how this one came to run.
export function copies({ took = false, env = process.env } = {}) {
  const home = homeDir(env), st = readState(home), bundled = env.LEGWORK_BUNDLED_VERSION;
  return [bundled ? `came with ${bundled}` : 'started without start.mjs', `downloaded: ${installedVersions(home).join(', ') || 'none'}`,
    ...(took ? ['this one took over after the start'] : []), ...(st.bad?.length ? [`did not start: ${st.bad.join(', ')}`] : []),
    ...(st.trying ? [`being tried: ${st.trying.v} (${st.trying.n})`] : [])].join('; ');
}

// Which copy to run: the newest downloaded one that is newer than the bundled one and hasn't failed,
// else the bundled one. Counts the start, so a copy that crashes before it says it's fine is dropped.
export function pickRunnable(bundledDir, bundledVersion, env = process.env, now = Date.now()) {
  if (env.LEGWORK_NO_SELF_UPDATE || env.LEGWORK_CHILD) return { dir: bundledDir, version: bundledVersion };
  const home = homeDir(env);
  const st = readState(home);
  const bad = new Set(st.bad || []);
  for (const v of installedVersions(home)) {
    if (!newer(v, bundledVersion) || bad.has(v)) continue;
    // Several AI apps starting together, or an app that asks twice, are one try: only a start that came
    // well after the last one, with still no word that all is fine, counts as another.
    const same = st.trying?.v === v;
    const tries = same ? st.trying.n || 0 : 0;
    if (same && now - (st.trying.at || 0) >= 0 && now - (st.trying.at || 0) < 60e3) return { dir: path.join(versionsDir(home), v), version: v, downloaded: true };
    if (tries >= 2) { bad.add(v); writeState(home, { ...st, bad: [...bad], trying: undefined }); continue; }
    writeState(home, { ...st, trying: { v, n: tries + 1, at: now } });
    return { dir: path.join(versionsDir(home), v), version: v, downloaded: true };
  }
  return { dir: bundledDir, version: bundledVersion };
}
// The running copy started and talked to the AI app: it's good.
export function markGood(version, env = process.env) {
  const home = homeDir(env);
  const st = readState(home);
  const bad = (st.bad || []).filter(v => v !== version); // it runs, whatever was thought of it before
  if (st.trying?.v === version || st.good !== version || bad.length !== (st.bad || []).length) writeState(home, { ...st, trying: st.trying?.v === version ? undefined : st.trying, good: version, bad: bad.length ? bad : undefined });
}
export function markBad(version, env = process.env) {
  const home = homeDir(env), dir = path.join(versionsDir(home), version);
  // Files are missing: that says nothing about the version. It goes, and is downloaded again.
  if (there(dir) && !whole(dir)) { putAway(dir); return; }
  const st = readState(home);
  writeState(home, { ...st, trying: undefined, bad: [...new Set([...(st.bad || []), version])] });
}

const filesIn = (dir, at = '') => fs.readdirSync(path.join(dir, at), { withFileTypes: true }).flatMap(e => (e.isDirectory() ? filesIn(dir, `${at}${e.name}/`) : [`${at}${e.name}`]));

// Unpacks a .zip (stored or deflated entries, as `zip` and the mcpb tool make them).
export function unzip(buf, dest) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('not a zip file');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const root = path.resolve(dest);
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('bad zip directory');
    const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20);
    const nlen = buf.readUInt16LE(p + 28), xlen = buf.readUInt16LE(p + 30), clen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nlen);
    p += 46 + nlen + xlen + clen;
    const out = path.resolve(root, name);
    if (out !== root && !out.startsWith(root + path.sep)) throw new Error(`unsafe path in zip: ${name}`);
    if (name.endsWith('/')) { fs.mkdirSync(out, { recursive: true }); continue; }
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const raw = buf.subarray(start, start + csize);
    const data = method === 0 ? raw : method === 8 ? zlib.inflateRawSync(raw) : null;
    if (!data) throw new Error(`unsupported zip method ${method}`);
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, data);
  }
}

// One file from the web. Slow is fine, silence isn't: it gives up when nothing has come in for `stall` ms.
export async function pull(url, { fetchFn = globalThis.fetch, headers = {}, stall = 30000 } = {}) {
  const ac = new AbortController();
  let timer; const alive = () => { clearTimeout(timer); timer = setTimeout(() => ac.abort(new Error(`the download stopped (nothing for ${Math.round(stall / 1000)} seconds)`)), stall); };
  try {
    alive();
    const r = await fetchFn(url, { signal: ac.signal, headers });
    if (!r.ok) return { status: r.status, headers: r.headers };
    if (!r.body?.getReader) return { ok: true, buf: Buffer.from(await r.arrayBuffer()) };
    const got = [], reader = r.body.getReader();
    for (;;) { const { done, value } = await reader.read(); if (done) break; alive(); got.push(Buffer.from(value)); }
    return { ok: true, buf: Buffer.concat(got) };
  } catch (e) { throw ac.signal.aborted && ac.signal.reason instanceof Error ? ac.signal.reason : e; } finally { clearTimeout(timer); }
}

// Downloads and unpacks a newer version if there is one. Never throws: returns what happened.
export async function fetchUpdate({ running, env = process.env, fetchFn = globalThis.fetch, base = REPO_RAW } = {}) {
  if (env.LEGWORK_NO_SELF_UPDATE || env.LEGWORK_CHILD) return { off: true };
  const home = homeDir(env);
  try {
    const ua = { 'User-Agent': 'legwork-self-update' };
    const get = async url => {
      const r = await pull(url, { fetchFn, headers: ua });
      if (!r.ok) throw new Error(`HTTP ${r.status} for ${url}`);
      return r.buf;
    };
    const lr = await fetchFn(`${base}/main/legwork/dist/latest.json`, { signal: AbortSignal.timeout(20000), headers: ua });
    if (!lr.ok) throw new Error(`HTTP ${lr.status} for ${base}/main/legwork/dist/latest.json`);
    const latest = await lr.json();
    if (!VER.test(latest.version || '') || !/^[a-f0-9]{64}$/.test(latest.sha256 || '')) throw new Error('latest.json looks wrong');
    if (!newer(latest.version, running)) return { upToDate: running };
    const dir = path.join(versionsDir(home), latest.version);
    const st = readState(home), have = whole(dir);
    if ((st.bad || []).includes(latest.version)) {
      if (have) return { skipped: `${latest.version} failed to start before` };
      writeState(home, { ...st, bad: st.bad.filter(v => v !== latest.version) }); // half a copy was tried: once more with a whole one
    }
    if (have) return { ready: latest.version, already: true };
    let buf = null;
    for (const ref of [`v${latest.version}`, 'main']) {
      try {
        const b = await get(`${base}/${ref}/${latest.path || 'legwork/dist/legwork.mcpb'}`);
        if (crypto.createHash('sha256').update(b).digest('hex') === latest.sha256) { buf = b; break; }
      } catch {}
    }
    if (!buf) throw new Error(`couldn't download Legwork ${latest.version} with the right checksum`);
    const tmp = `${dir}.tmp-${process.pid}`;
    fs.rmSync(tmp, { recursive: true, force: true });
    unzip(buf, tmp);
    if (!fs.existsSync(path.join(tmp, 'server.mjs'))) throw new Error('download has no server.mjs');
    fs.writeFileSync(path.join(tmp, LIST), JSON.stringify(filesIn(tmp)));
    // Another AI app may have put the same version in meanwhile, and may be running it: then that one stays.
    for (let i = 0; !whole(dir); i++) {
      try { putAway(dir); fs.renameSync(tmp, dir); } catch (e) {
        if (whole(dir)) break;
        if (i >= 20) { try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {} throw e; }
        await new Promise(r => setTimeout(r, 250)); // a virus scanner still looks at the new files
      }
    }
    // Tidying up never spoils an update that is in. Kept: the running copy, the new one and the one before it
    // (another AI app may be running that).
    try {
      fs.rmSync(tmp, { recursive: true, force: true });
      for (const [i, v] of installedVersions(home).entries()) if (i > 1 && v !== latest.version && v !== running) putAway(path.join(versionsDir(home), v));
      sweep(home);
    } catch {}
    return { ready: latest.version };
  } catch (e) {
    return { error: String(e.message || e).slice(0, 200) };
  }
}
