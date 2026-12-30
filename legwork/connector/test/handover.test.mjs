// A new version takes over the open line to the AI app; a broken one gives it back.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { olderCopies, canTake } from '../src/handover.mjs';
import { VERSION } from '../src/version.mjs';
import { parseAssignments, toLua } from '../src/lua.mjs';

const CONNECTOR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const NEXT = '99.0.0';
async function run(change, more = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'legwork-take-')), game = path.join(root, 'wow', '_forever_'), home = path.join(root, 'home');
  fs.mkdirSync(path.join(game, 'Interface', 'AddOns'), { recursive: true }); fs.mkdirSync(path.join(game, 'WTF'), { recursive: true });
  // The next version is already downloaded, and GitHub's list (a local file server stands in) names it.
  const dir = path.join(home, 'connector', NEXT);
  fs.mkdirSync(dir, { recursive: true });
  for (const f of ['server.mjs', 'start.mjs', 'src', 'package.json', 'companions.json']) fs.cpSync(path.join(CONNECTOR, f), path.join(dir, f), { recursive: true });
  fs.symlinkSync(path.join(CONNECTOR, 'node_modules'), path.join(dir, 'node_modules'), 'junction');
  fs.cpSync(path.join(CONNECTOR, '..', 'addon'), path.join(dir, 'addon'), { recursive: true });
  const vf = path.join(dir, 'src', 'version.mjs'); fs.writeFileSync(vf, fs.readFileSync(vf, 'utf8').replace(VERSION, NEXT));
  change?.(dir);
  const pre = path.join(root, 'fetch.mjs');
  fs.writeFileSync(pre, `globalThis.fetch = async u => String(u).endsWith('latest.json') ? new Response(JSON.stringify({ version: '${NEXT}', sha256: '${'a'.repeat(64)}' })) : new Response('', { status: 404 });`);
  const env = { ...process.env, LEGWORK_WOW_PATH: game, LEGWORK_HOME: home, LEGWORK_TALK: '0', LEGWORK_NO_UPDATE_CHECK: '1', ...more };
  delete env.LEGWORK_NO_SELF_UPDATE; delete env.LEGWORK_CHILD;
  const client = new Client({ name: 'claude-ai', version: '1' });
  let closed = false; client.onclose = () => { closed = true; };
  await client.connect(new StdioClientTransport({ command: process.execPath, args: ['--import', new URL(`file://${pre.replace(/\\/g, '/').replace(/^([A-Z]:)/i, '/$1')}`).href, path.join(CONNECTOR, 'server.mjs')], env, stderr: 'inherit' }));
  const text = async (name, args = {}) => (await client.callTool({ name, arguments: args })).content.map(c => c.text).join('\n');
  const version = async () => (await text('doctor')).match(/Legwork connector ([\d.]+)/)?.[1];
  return { client, text, version, home, game, closed: () => closed };
}
const until = async (fn, ms = 15000) => { const t = Date.now(); for (;;) { const r = await fn(); if (r || Date.now() - t > ms) return r; await new Promise(r => setTimeout(r, 300)); } };

test('update_legwork: the new version answers on the same line, nothing restarted', { timeout: 60000 }, async () => {
  const r = await run();
  try {
    assert.equal(await r.version(), VERSION);
    const said = await r.text('update_legwork');
    assert.match(said, /takes over in a few seconds/); assert.doesNotMatch(said, /Restart Claude/);
    assert.ok(await until(async () => (await r.version()) === NEXT), 'the new one answers');
    // Asked while it changes hands, nothing is lost, and only one of them answers.
    const many = await Promise.all(Array.from({ length: 10 }, () => r.version()));
    assert.deepEqual([...new Set(many)], [NEXT]); assert.equal(r.closed(), false);
    assert.match(await r.text('doctor'), /Claude/, 'it knows which app it is in');
  } finally { await r.client.close(); }
});

test('Another window has updated: this one follows by itself', { timeout: 60000 }, async () => {
  const r = await run(null, { LEGWORK_FOLLOW_MS: '300' });
  try { assert.ok(await until(async () => (await r.version()) === NEXT), 'nobody asked it to'); assert.equal(r.closed(), false); } finally { await r.client.close(); }
});

test('An older Legwork that starts first, or writes later, does not take away what the newest one told the game', { timeout: 60000 }, async () => {
  // The logbook's address is there before anything starts: a copy that starts without it only asks again after 20 seconds.
  const logbook = dir => fs.writeFileSync(path.join(dir, '..', '..', 'logbook.json'), JSON.stringify({ url: 'https://script.google.com/macros/s/AKfycbx_TEST-0123456789abcdef/exec', looked: Date.now() }));
  const r = await run(logbook, { LEGWORK_FOLLOW_MS: '300', LEGWORK_NO_UPDATE_CHECK: '', LEGWORK_NO_COMPANIONS: '1' });
  const f = path.join(r.game, 'Interface', 'AddOns', 'Legwork_Inbox', 'Inbox.lua');
  const now = () => { try { return parseAssignments(fs.readFileSync(f, 'utf8')).Legwork_Inbox; } catch { return {}; } };
  try {
    const right = () => { const l = now().legwork || {}; return l.connector === NEXT && l.logbook === true && !l.latest; };
    // What 0.33.1 leaves behind: its own number, an old "newest", no word about the logbook. The plans stay.
    const old = () => { fs.writeFileSync(f, `Legwork_Inbox = ${toLua({ version: 1, written: 1, plans: { 'Sim-Hunter-Realm': [{ id: 'p1', goal: 'Bow', steps: [] }] }, legwork: { connector: '0.33.1', latest: '0.35.0', app: 'Claude' } })}\n`); };
    old();
    assert.ok(await until(async () => (await r.version()) === NEXT), 'the newest one runs');
    const seen = () => JSON.stringify({ ...now().legwork, plans: Object.keys(now().plans || {}), log: (() => { try { return fs.readdirSync(path.join(r.game, 'Interface', 'AddOns', 'Legwork_Inbox')); } catch (e) { return e.message; } })() });
    assert.ok(await until(right), `put right after it took over: ${seen()}`);
    old();
    assert.ok(await until(right), `and again when an older one writes later: ${seen()}`);
    assert.equal(now().plans['Sim-Hunter-Realm'][0].goal, 'Bow'); assert.equal(now().legwork.app, 'Claude');
    assert.match(await r.text('doctor'), /this one took over after the start/);
  } finally { await r.client.close(); }
});

test('A new version that does not start gives the line back and is not tried again', { timeout: 60000 }, async () => {
  const r = await run(dir => fs.appendFileSync(path.join(dir, 'src', 'gear.mjs'), '\nthrow new Error("broken build");\n'));
  try {
    await r.text('update_legwork');
    const st = path.join(r.home, 'connector', 'state.json');
    assert.ok(await until(() => { try { return JSON.parse(fs.readFileSync(st, 'utf8')).bad?.includes(NEXT); } catch { return false; } }), 'marked bad');
    assert.equal(await r.version(), VERSION); assert.equal(r.closed(), false);
    assert.doesNotMatch(await r.text('update_legwork'), /takes over/);
  } finally { await r.client.close(); }
});

test('An older Legwork next to this one in Claude is named', () => {
  const f = fs.mkdtempSync(path.join(os.tmpdir(), 'legwork-ext-'));
  for (const [n, m] of [['a', { name: 'legwork', display_name: 'Legwork for WoW Forever', version: '0.2.0' }], ['b', { name: 'legwork', version: '0.32.1' }], ['c', { name: 'other', version: '1.0.0' }]]) { fs.mkdirSync(path.join(f, n)); fs.writeFileSync(path.join(f, n, 'manifest.json'), JSON.stringify(m)); }
  assert.deepEqual(olderCopies([f]), [{ name: 'Legwork for WoW Forever', version: '0.2.0' }]);
  assert.deepEqual(olderCopies([path.join(f, 'none')]), []); assert.equal(canTake(f), false);
});
