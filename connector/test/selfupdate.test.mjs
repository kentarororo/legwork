import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';
import { execFileSync } from 'child_process';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { fetchUpdate, pickRunnable, markGood, unzip, installedVersions } from '../src/selfupdate.mjs';
import { VERSION } from '../src/version.mjs';

const here = path.dirname(new URL(import.meta.url).pathname);
const tmp = p => fs.mkdtempSync(path.join(os.tmpdir(), p));

// A small .mcpb-like zip made with the system zip tool, as the build does.
function makeZip(files) {
  const src = tmp('lw-zsrc-');
  for (const [f, body] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(src, f)), { recursive: true }); fs.writeFileSync(path.join(src, f), body); }
  const out = path.join(tmp('lw-zip-'), 'x.mcpb');
  execFileSync('zip', ['-qr', '-X', out, '.'], { cwd: src });
  return fs.readFileSync(out);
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
  for (const v of ['8.5.0', '9.0.0']) { fs.mkdirSync(path.join(home, 'connector', v), { recursive: true }); fs.writeFileSync(path.join(home, 'connector', v, 'server.mjs'), ''); }
  const seen = [];
  const r = await fetchUpdate({ running: '8.0.0', env, base, fetchFn: fakeFetch({
    [`${base}/main/dist/latest.json`]: { version: '9.1.0', sha256: sha(zip), path: 'dist/legwork.mcpb' },
    [`${base}/v9.1.0/dist/legwork.mcpb`]: zip }, seen) });
  assert.equal(r.ready, '9.1.0');
  assert.deepEqual(installedVersions(home).sort(), ['9.0.0', '9.1.0'], 'the one before stays to fall back on, older ones go');
  assert.equal(fs.readFileSync(path.join(home, 'connector', '9.1.0', 'server.mjs'), 'utf8'), '// new');
  assert.equal((await fetchUpdate({ running: '8.0.0', env, base, fetchFn: fakeFetch({ [`${base}/main/dist/latest.json`]: { version: '9.1.0', sha256: sha(zip) } }) })).already, true);
  assert.ok((await fetchUpdate({ running: '9.1.0', env, base, fetchFn: fakeFetch({ [`${base}/main/dist/latest.json`]: { version: '9.1.0', sha256: sha(zip) } }) })).upToDate);
});

test('A download with the wrong checksum is never unpacked', async () => {
  const home = tmp('lw-home-');
  const zip = makeZip({ 'server.mjs': 'evil' });
  const base = 'https://raw.example';
  const r = await fetchUpdate({ running: '1.0.0', env: { LEGWORK_HOME: home }, base, fetchFn: fakeFetch({
    [`${base}/main/dist/latest.json`]: { version: '2.0.0', sha256: 'a'.repeat(64) },
    [`${base}/v2.0.0/dist/legwork.mcpb`]: zip, [`${base}/main/dist/legwork.mcpb`]: zip }) });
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
  for (const v of ['2.0.0', '3.0.0']) { fs.mkdirSync(path.join(home, 'connector', v), { recursive: true }); fs.writeFileSync(path.join(home, 'connector', v, 'server.mjs'), ''); }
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
  fs.symlinkSync(path.join(conn, 'node_modules'), path.join(dir, 'node_modules'));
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
  fs.mkdirSync(path.join(home, 'connector', '9.0.0'), { recursive: true }); fs.writeFileSync(path.join(home, 'connector', '9.0.0', 'server.mjs'), '');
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
