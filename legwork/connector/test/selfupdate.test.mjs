import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';
import { execFileSync } from 'child_process';
import { fileURLToPath } from 'url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { fetchUpdate, pickRunnable, markGood, markBad, newerHere, whole, unzip, installedVersions } from '../src/selfupdate.mjs';
import { VERSION } from '../src/version.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const tmp = p => fs.mkdtempSync(path.join(os.tmpdir(), p));

// A small .mcpb-like zip made with the system zip tool, as the build does.
function makeZip(files) {
  const src = tmp('lw-zsrc-');
  for (const [f, body] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(src, f)), { recursive: true }); fs.writeFileSync(path.join(src, f), body); }
  const out = path.join(tmp('lw-zip-'), 'x.zip');
  if (process.platform === 'win32') execFileSync(path.join(process.env.SystemRoot, 'System32', 'tar.exe'), ['-a', '-cf', out, ...Object.keys(files).map(f => f.split('/')[0]).filter((f, i, a) => a.indexOf(f) === i)], { cwd: src });
  else execFileSync('zip', ['-qr', '-X', out, '.'], { cwd: src });
  return fs.readFileSync(out);
}
// A copy as a download leaves it.
function copy(home, v, server = '') {
  const d = path.join(home, 'connector', v);
  for (const [f, b] of Object.entries({ 'server.mjs': server, 'package.json': '{}', 'src/version.mjs': '', 'node_modules/@modelcontextprotocol/sdk/package.json': '{}' })) { fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true }); fs.writeFileSync(path.join(d, f), b); }
  return d;
}
const sha = b => crypto.createHash('sha256').update(b).digest('hex');
function fakeFetch(routes, seen = []) {
  return async url => {
    seen.push(url);
    const body = routes[url];
    if (body === undefined) return { ok: false, status: 404 };
    return { ok: true, json: async () => body, arrayBuffer: async () => body.buffer.slice(body.byteOffset, body.byteOffset + body.length) };
  };
}

test('unzip restores every file, and refuses paths that leave the folder', () => {
  const zip = makeZip({ 'server.mjs': 'x', 'src/a.mjs': 'a'.repeat(5000), 'node_modules/p/i.js': 'module' });
  const d = tmp('lw-unz-');
  unzip(zip, d);
  assert.equal(fs.readFileSync(path.join(d, 'src', 'a.mjs'), 'utf8'), 'a'.repeat(5000));
  assert.ok(fs.existsSync(path.join(d, 'node_modules', 'p', 'i.js')));
  const evil = Buffer.from(zip);
  const i = evil.indexOf('server.mjs', evil.indexOf(Buffer.from([0x50, 0x4b, 1, 2])));
  evil.write('../erver.m', i); // same length, now escapes
  assert.throws(() => unzip(evil, tmp('lw-unz2-')), /unsafe path/);
});

test('A newer version is downloaded, checked against its checksum and unpacked; older downloads are cleared', async () => {
  const home = tmp('lw-home-');
  const env = { LEGWORK_HOME: home };
  const zip = makeZip({ 'server.mjs': '// new', 'src/version.mjs': "export const VERSION = '9.1.0';" });
  const base = 'https://raw.example';
  for (const v of ['8.5.0', '9.0.0']) copy(home, v);
  const seen = [];
  const r = await fetchUpdate({ running: '8.0.0', env, base, fetchFn: fakeFetch({
    [`${base}/main/legwork/dist/latest.json`]: { version: '9.1.0', sha256: sha(zip), path: 'legwork/dist/legwork.mcpb' },
    [`${base}/v9.1.0/legwork/dist/legwork.mcpb`]: zip }, seen) });
  assert.equal(r.ready, '9.1.0');
  assert.deepEqual(installedVersions(home).sort(), ['9.0.0', '9.1.0'], 'the one before stays to fall back on, older ones go');
  assert.equal(fs.readFileSync(path.join(home, 'connector', '9.1.0', 'server.mjs'), 'utf8'), '// new');
  assert.equal((await fetchUpdate({ running: '8.0.0', env, base, fetchFn: fakeFetch({ [`${base}/main/legwork/dist/latest.json`]: { version: '9.1.0', sha256: sha(zip) } }) })).already, true);
  assert.ok((await fetchUpdate({ running: '9.1.0', env, base, fetchFn: fakeFetch({ [`${base}/main/legwork/dist/latest.json`]: { version: '9.1.0', sha256: sha(zip) } }) })).upToDate);
});

test('A download with the wrong checksum is never unpacked', async () => {
  const home = tmp('lw-home-');
  const zip = makeZip({ 'server.mjs': 'evil' });
  const base = 'https://raw.example';
  const r = await fetchUpdate({ running: '1.0.0', env: { LEGWORK_HOME: home }, base, fetchFn: fakeFetch({
    [`${base}/main/legwork/dist/latest.json`]: { version: '2.0.0', sha256: 'a'.repeat(64) },
    [`${base}/v2.0.0/legwork/dist/legwork.mcpb`]: zip, [`${base}/main/legwork/dist/legwork.mcpb`]: zip }) });
  assert.match(r.error, /checksum/);
  assert.deepEqual(installedVersions(home), []);
});

test('Off switches: LEGWORK_NO_SELF_UPDATE and helper processes never download or switch', async () => {
  assert.ok((await fetchUpdate({ running: '1.0.0', env: { LEGWORK_NO_SELF_UPDATE: '1' } })).off);
  assert.ok((await fetchUpdate({ running: '1.0.0', env: { LEGWORK_CHILD: '1' } })).off);
  assert.equal(pickRunnable('/b', '1.0.0', { LEGWORK_CHILD: '1', LEGWORK_HOME: tmp('x') }).dir, '/b');
});

test('The newest good download runs; one that never starts twice is dropped for the bundled copy', () => {
  const home = tmp('lw-home-');
  const env = { LEGWORK_HOME: home };
  for (const v of ['2.0.0', '3.0.0']) copy(home, v);
  assert.equal(pickRunnable('/b', '1.0.0', env).version, '3.0.0');
  markGood('3.0.0', env);
  assert.equal(pickRunnable('/b', '1.0.0', env).version, '3.0.0', 'a good copy keeps running');
  markGood('3.0.0', env);
  // Two starts that never reach "good":
  const t = Date.now() + 120000;
  pickRunnable('/b', '1.0.0', env, t); pickRunnable('/b', '1.0.0', env, t + 90000);
  assert.equal(pickRunnable('/b', '1.0.0', env, t + 180000).version, '2.0.0', '3.0.0 is dropped after two failed starts');
  assert.equal(pickRunnable('/b', '4.0.0', env).dir, '/b', 'a newer bundled copy wins over older downloads');
});

test('start.mjs runs a downloaded newer connector, and falls back when it is broken', { timeout: 60000 }, async () => {
  const conn = path.join(here, '..');
  const home = tmp('lw-home-');
  const next = '99.0.0';
  const dir = path.join(home, 'connector', next);
  fs.mkdirSync(dir, { recursive: true });
  for (const f of ['server.mjs', 'start.mjs', 'package.json']) fs.copyFileSync(path.join(conn, f), path.join(dir, f));
  fs.cpSync(path.join(conn, 'src'), path.join(dir, 'src'), { recursive: true });
  fs.symlinkSync(path.join(conn, 'node_modules'), path.join(dir, 'node_modules'), 'junction');
  fs.writeFileSync(path.join(dir, 'src', 'version.mjs'), fs.readFileSync(path.join(conn, 'src', 'version.mjs'), 'utf8').replace(/VERSION = '[\d.]+'/, `VERSION = '${next}'`));
  const game = tmp('lw-game-');
  const env = { ...process.env, LEGWORK_HOME: home, LEGWORK_WOW_PATH: game, LEGWORK_NO_UPDATE_CHECK: '1', LEGWORK_ANSWER_WITH: 'off', LEGWORK_NO_ADDON_INSTALL: '1' };
  const run = async () => {
    const c = new Client({ name: 'test', version: '1' });
    await c.connect(new StdioClientTransport({ command: process.execPath, args: [path.join(conn, 'start.mjs')], env }));
    const v = c.getServerVersion().version;
    await new Promise(r => setTimeout(r, 300));
    await c.close();
    return v;
  };
  assert.equal(await run(), next);
  const st = JSON.parse(fs.readFileSync(path.join(home, 'connector', 'state.json'), 'utf8'));
  assert.equal(st.good, next, 'the new copy said it started fine');
  fs.writeFileSync(path.join(dir, 'server.mjs'), 'throw new Error("broken build")');
  assert.equal(await run(), VERSION, 'a broken download falls back to the bundled copy');
  assert.ok(JSON.parse(fs.readFileSync(path.join(home, 'connector', 'state.json'), 'utf8')).bad.includes(next));
});

test('0.29.0: every number of a version counts', async () => {
  const { newer } = await import('../src/version.mjs');
  assert.ok(newer('0.5.0.1', '0.5.0')); assert.ok(newer('0.5.0.3', '0.5.0.2')); assert.ok(!newer('0.5.0', '0.5.0.1')); assert.ok(!newer('0.5.0', '0.5.0.0'));
  assert.ok(newer('6.20.0', '6.19.1')); assert.ok(newer('1.10.0', '1.9.9')); assert.ok(newer('6.20.0', '6.20.0-beta1')); assert.ok(!newer('6.20.0-beta1', '6.20.0'));
});

test('0.29.0: apps that start together are one try, and a version that runs is never held back', () => {
  const home = tmp('lw-home-'), env = { LEGWORK_HOME: home };
  copy(home, '9.0.0');
  const t = 1e12;
  for (const at of [0, 10, 500, 30000]) assert.equal(pickRunnable('/b', '1.0.0', env, t + at).version, '9.0.0');
  // Marked bad by mistake, or by an older Legwork: the moment it says it runs, that is forgotten.
  fs.writeFileSync(path.join(home, 'connector', 'state.json'), JSON.stringify({ bad: ['9.0.0'] }));
  assert.equal(pickRunnable('/b', '1.0.0', env, t).version, '1.0.0');
  markGood('9.0.0', env);
  assert.equal(pickRunnable('/b', '1.0.0', env, t).version, '9.0.0');
});

test('0.29.0: a slow download is fine, a silent one is given up on', async () => {
  const { pull } = await import('../src/selfupdate.mjs');
  const stream = (n, gap, end = true) => async (_u, { signal }) => ({ ok: true, status: 200, body: new ReadableStream({
    async start(c) { signal.addEventListener('abort', () => { try { c.error(signal.reason); } catch {} }); for (let i = 0; i < n; i++) { await new Promise(r => setTimeout(r, gap)); try { c.enqueue(new Uint8Array([i])); } catch { return; } } if (end) c.close(); } }) });
  // Longer than the limit in total, never silent for that long.
  assert.equal((await pull('x', { fetchFn: stream(10, 30), stall: 200 })).buf.length, 10);
  await assert.rejects(pull('x', { fetchFn: stream(2, 10, false), stall: 100 }), /download stopped/);
});

test('0.29.0: a check time in the future (the clock was wrong once) does not stop update checks', async () => {
  const { checkUpdate } = await import('../src/update.mjs');
  const p = { game: tmp('lw-game-') }; fs.mkdirSync(path.join(p.game, 'WTF'));
  const now = Date.now(); let asked = 0;
  fs.writeFileSync(path.join(p.game, 'WTF', 'Legwork-update.json'), JSON.stringify({ latest: '0.1.0', checked: now + 365 * 864e5 }));
  const off = process.env.LEGWORK_NO_UPDATE_CHECK; delete process.env.LEGWORK_NO_UPDATE_CHECK;
  try {
    const u = await checkUpdate(p, { now, fetchFn: async () => { asked++; return { ok: true, text: async () => "export const VERSION = '99.0.0';" }; } });
    assert.equal(asked, 1); assert.equal(u.latest, '99.0.0'); assert.ok(u.available);
  } finally { if (off !== undefined) process.env.LEGWORK_NO_UPDATE_CHECK = off; }
});

// 0.38.2, from the play logs: updates on Windows failed with "EPERM" and "Cannot find package", because several AI
// apps updated at once and deleted each other's copies.
const BASE = 'https://raw.example';
const release = (v, zip) => ({ [`${BASE}/main/legwork/dist/latest.json`]: { version: v, sha256: sha(zip), path: 'legwork/dist/legwork.mcpb' }, [`${BASE}/v${v}/legwork/dist/legwork.mcpb`]: zip });
const next = () => makeZip({ 'server.mjs': '// new', 'package.json': '{}', 'src/version.mjs': '', 'src/a.mjs': 'a', 'node_modules/p/i.js': 'm' });
function failing(name, when, code = 'EPERM') {
  const real = fs[name];
  fs[name] = (...a) => { if (when(...a.map(String))) throw Object.assign(new Error(`${code}: operation not permitted`), { code }); return real(...a); };
  return () => { fs[name] = real; };
}

test('0.38.2: several apps update at once: all are ready, and the copy that is in is never touched again', async () => {
  const home = tmp('lw-home-'), env = { LEGWORK_HOME: home }, zip = next(), dir = path.join(home, 'connector', '9.1.0');
  const all = await Promise.all([1, 2, 3, 4].map(() => fetchUpdate({ running: '8.0.0', env, base: BASE, fetchFn: fakeFetch(release('9.1.0', zip)) })));
  assert.deepEqual(all.map(r => [r.ready, r.error]), Array(4).fill(['9.1.0', undefined])); assert.ok(whole(dir));
  // One that was still downloading when another finished leaves that one where it is.
  const home2 = tmp('lw-home-'), d2 = path.join(home2, 'connector', '9.1.0'), get = fakeFetch(release('9.1.0', zip));
  const r = await fetchUpdate({ running: '8.0.0', env: { LEGWORK_HOME: home2 }, base: BASE, fetchFn: async u => { if (u.endsWith('.mcpb')) copy(home2, '9.1.0', '// theirs'); return get(u); } });
  assert.equal(r.ready, '9.1.0'); assert.equal(fs.readFileSync(path.join(d2, 'server.mjs'), 'utf8'), '// theirs');
  assert.deepEqual(fs.readdirSync(path.join(home2, 'connector')).filter(n => /tmp|old/.test(n)), []);
});

test('0.38.2: an old copy in use stays whole, and the update still counts', async () => {
  const home = tmp('lw-home-'), env = { LEGWORK_HOME: home }, zip = next();
  for (const v of ['8.5.0', '8.6.0', '9.0.0']) copy(home, v);
  const undo = [failing('renameSync', from => from.endsWith('8.5.0')), failing('rmSync', d => d.includes('8.6.0'))];
  let r; try { r = await fetchUpdate({ running: '8.0.0', env, base: BASE, fetchFn: fakeFetch(release('9.1.0', zip)) }); } finally { undo.forEach(u => u()); }
  assert.deepEqual(r, { ready: '9.1.0' });
  assert.deepEqual(installedVersions(home), ['9.1.0', '9.0.0', '8.5.0']); assert.ok(whole(path.join(home, 'connector', '8.5.0')));
});

test('0.38.2: a virus scanner that holds the new files for a moment is waited for', async () => {
  const home = tmp('lw-home-'); let n = 0;
  const undo = failing('renameSync', from => from.includes('.tmp-') && ++n <= 3);
  try { assert.deepEqual(await fetchUpdate({ running: '8.0.0', env: { LEGWORK_HOME: home }, base: BASE, fetchFn: fakeFetch(release('9.1.0', next())) }), { ready: '9.1.0' }); } finally { undo(); }
  assert.equal(n, 4);
});

test('0.38.2: half a copy is never run, not held against the version, and downloaded again', async () => {
  const zip = next();
  for (const gone of ['node_modules/p/i.js', 'src/a.mjs', 'package.json', 'server.mjs']) {
    const home = tmp('lw-home-'), env = { LEGWORK_HOME: home }, dir = path.join(home, 'connector', '9.1.0'), get = () => fetchUpdate({ running: '8.0.0', env, base: BASE, fetchFn: fakeFetch(release('9.1.0', zip)) });
    await get(); fs.rmSync(path.join(dir, gone));
    assert.equal(newerHere('8.0.0', env), null, gone); assert.equal(pickRunnable('/b', '8.0.0', env).dir, '/b', gone);
    markBad('9.1.0', env);
    assert.deepEqual(await get(), { ready: '9.1.0' }, gone); assert.ok(whole(dir)); assert.equal(newerHere('8.0.0', env), '9.1.0');
  }
  // From before 0.38.2: no list of files, and marked as "does not start".
  const home = tmp('lw-home-'), env = { LEGWORK_HOME: home }, dir = copy(home, '9.1.0');
  fs.rmSync(path.join(dir, 'node_modules'), { recursive: true });
  fs.writeFileSync(path.join(home, 'connector', 'state.json'), JSON.stringify({ bad: ['9.1.0'] }));
  assert.deepEqual(await fetchUpdate({ running: '8.0.0', env, base: BASE, fetchFn: fakeFetch(release('9.1.0', zip)) }), { ready: '9.1.0' });
  assert.equal(newerHere('8.0.0', env), '9.1.0');
  // A whole copy that doesn't start is still left alone.
  markBad('9.1.0', env);
  assert.ok((await fetchUpdate({ running: '8.0.0', env, base: BASE, fetchFn: fakeFetch(release('9.1.0', zip)) })).skipped);
});
