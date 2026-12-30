// Asking inside the game: the picture, the message in it, the character it brings up to date, and the way back.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import zlib from 'zlib';
import { execFileSync } from 'child_process';
import { fileURLToPath } from 'url';
import { adler32, readPicture, readPng, COLS } from '../src/picture.mjs';
import { clearSignals, createTalk, ensureSignals, freshen, parseMessage, plain, promptFor, wantsIt, ring, SIGNALS, sigDir, up, upNow, UPS } from '../src/talk.mjs';
import { ask, findClaude, insideDesktop } from '../src/claude.mjs';
import { ANSWERERS, answererOf, codexArgs } from '../src/answerers.mjs';
import { normalize, paths } from '../src/character.mjs';
import { ensureSlots, SLOTS } from '../src/live.mjs';
import { readInbox, writeInbox } from '../src/inbox.mjs';
import { VERSION } from '../src/version.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'legwork-talk-'));
const lua = ['lua5.1', 'lua', 'luajit'].find(b => { try { execFileSync(b, ['-v'], { stdio: 'ignore' }); return true; } catch { return false; } });
const NOW = Math.floor(Date.now() / 1000);
const MESSAGE = (over = {}) => Object.entries({ v: 1, id: `${NOW}-1`, c: 'Hunter-Realm', t: NOW, s: 1, q: 'Is Perdition\'s Blade (item 18816) better? Größe', l: '55,120,9000,300,2000000', p: '1449,0.4512,0.3301,1,-100.5,2000.2',
  z: 'Un\'Goro Crater|Marshal\'s Refuge', h: '18816|Perdition\'s Blade', w: 'Devilsaur|55|6498|elite', d: '4001,4002', g: '1:9002,16:18816', o: '786:0:5/8,1/1;4003:1:', b: '6948x1,9001x3', ...over })
  .map(([k, v]) => `${k}=${v}`).join('\n');

// The cells as the addon itself makes them (tools/harness/strip.lua runs addon/Legwork/Send.lua), or the same made here
// on a computer without Lua. squeeze: compressed, the way the game's own C_EncodingUtil does it.
function drawn(text, squeeze = false) {
  const body = squeeze ? zlib.deflateSync(Buffer.from(text)) : Buffer.from(text), h = Buffer.alloc(10);
  h.write('LW'); h[2] = 1; h[3] = squeeze ? 1 : 0; h.writeUInt16BE(body.length, 4); h.writeUInt32BE(adler32(body), 6);
  const bits = [...h, ...body].map(x => x.toString(2).padStart(8, '0')).join('');
  const flat = [0, 1, 2, 3, 4, 5, 6, 7, ...bits.match(/.{1,3}/g).map(x => parseInt(x.padEnd(3, '0'), 2))];
  while (flat.length % 8) flat.push(0);
  const rows = [Array.from({ length: COLS }, (_, k) => (k % 2 ? 0 : 7))];
  for (let k = 0; k < flat.length; k += COLS) rows.push(flat.slice(k, k + COLS));
  return rows;
}
function cells(text) {
  if (!lua) return drawn(text);
  const f = path.join(tmp(), 'm.txt'); fs.writeFileSync(f, text);
  return execFileSync(lua, [path.join(here, '..', '..', 'tools', 'harness', 'strip.lua'), f], { encoding: 'utf8' }).trim().split('\n').map(r => [...r].map(Number));
}
// A game picture with those cells in its top left corner. look(rgb) is what the screen does to a colour.
function picture(rows, { width = 1920, height = 1080, cell = 4, lit = 90, notch = 0, look = c => c } = {}) {
  const px = Buffer.alloc(width * height * 3);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const r = Math.floor((y - notch) / cell), c = Math.floor(x / cell);
    let v = [(x * 7 + y) % 256, (y * 3) % 256, 80];
    if (r >= 0 && r < rows.length && c < COLS) { const k = rows[r][c] ?? 0; v = [k & 4 ? lit : 0, k & 2 ? lit : 0, k & 1 ? lit : 0]; }
    v = look(v); const o = (y * width + x) * 3;
    px[o] = v[0]; px[o + 1] = v[1]; px[o + 2] = v[2];
  }
  return { width, height, px };
}
function tga({ width, height, px }, { top = false, bpp = 24, rle = false } = {}) {
  const h = Buffer.alloc(18); h[2] = rle ? 10 : 2; h.writeUInt16LE(width, 12); h.writeUInt16LE(height, 14); h[16] = bpp; h[17] = top ? 0x20 : 0;
  const n = bpp / 8, body = Buffer.alloc(width * height * n, 255);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) { const a = (y * width + x) * 3, b = ((top ? y : height - 1 - y) * width + x) * n; body[b] = px[a + 2]; body[b + 1] = px[a + 1]; body[b + 2] = px[a]; }
  if (!rle) return Buffer.concat([h, body]);
  const out = [];
  for (let i = 0; i < width * height;) {
    let k = 1; while (k < 128 && i + k < width * height && body.compare(body, i * n, (i + 1) * n, (i + k) * n, (i + k + 1) * n) === 0) k++;
    out.push(Buffer.from([0x80 | (k - 1)]), body.subarray(i * n, (i + 1) * n)); i += k;
  }
  return Buffer.concat([h, ...out]);
}
function png({ width, height, px }) {
  const chunk = (t, d) => { const b = Buffer.alloc(12 + d.length); b.writeUInt32BE(d.length, 0); b.write(t, 4, 'latin1'); d.copy(b, 8); return b; };
  const h = Buffer.alloc(13); h.writeUInt32BE(width, 0); h.writeUInt32BE(height, 4); h[8] = 8; h[9] = 2;
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) { // "up" on every line but the first, to try a filter
    const o = y * (width * 3 + 1); raw[o] = y ? 2 : 0;
    for (let x = 0; x < width * 3; x++) raw[o + 1 + x] = px[y * width * 3 + x] - (y ? px[(y - 1) * width * 3 + x] : 0);
  }
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', h), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

test('picture: what the addon draws is what the connector reads', () => {
  const text = MESSAGE(), rows = cells(text);
  assert.equal(rows[0].length, COLS);
  assert.ok(rows.length < 30, `${rows.length} rows`);
  assert.equal(readPicture(tga(picture(rows))).text, text);
  assert.equal(readPicture(tga(picture(rows), { top: true, bpp: 32 })).text, text);
  assert.equal(readPicture(tga(picture(rows, { width: 1280, height: 720 }), { rle: true })).text, text);
  assert.equal(readPicture(png(picture(rows, { width: 1280, height: 720 }))).text, text);
  // Another cell size, a dim screen, washed-out colours, a colour filter and grain.
  assert.equal(readPicture(tga(picture(rows, { cell: 3 }))).text, text);
  assert.equal(readPicture(tga(picture(rows, { width: 3840, height: 2160, cell: 8 }))).text, text);
  assert.equal(readPicture(tga(picture(rows, { width: 3472, height: 2266, notch: 80 }), { top: true, bpp: 32, rle: true })).text, text, 'under the notch of a MacBook');
  let i = 0; const grain = () => (i = (i * 1103515245 + 12345) & 0x7fffffff) % 9 - 4, fit = v => Math.max(0, Math.min(255, Math.round(v)));
  assert.equal(readPicture(tga(picture(rows, { lit: 60, look: ([r, g, b]) => [fit(20 + r * .7 + g * .2 + grain()), fit(25 + g * .8 + grain()), fit(30 + b * .6 + g * .15 + grain())] }))).text, text);
});
test('picture: the cells are the same without Lua', { skip: !lua && 'needs Lua' }, () => assert.deepEqual(cells(MESSAGE()), drawn(MESSAGE())));
test('picture: a compressed message, a damaged one, and the player\'s own pictures', () => {
  const rows = cells(MESSAGE());
  const own = picture([]);
  assert.equal(readPicture(tga(own)), null);
  assert.equal(readPicture(Buffer.from('not a picture at all, just some text')), null);
  assert.equal(readPicture(tga(picture(rows)).subarray(0, 2e6)), null, 'still being written');
  rows[2][100] = (rows[2][100] + 3) % 8;
  assert.deepEqual(readPicture(tga(picture(rows))), { damaged: true });
  assert.equal(readPicture(tga(picture(drawn(MESSAGE(), true)))).text, MESSAGE(), 'compressed by the game');
  assert.equal(readPng(Buffer.alloc(100)), null);
});

const character = () => normalize({ name: 'Hunter', realm: 'Realm', level: 54, class: 'HUNTER', classId: 3, faction: 'Horde', time: NOW - 7200, zone: 'Azshara', completed: '100', money: 5, map: 1447, x: 0.1, y: 0.1,
  gear: [{ s: 1, id: 9002, n: 'Raider\'s Helm', st: { agi: 9 } }, { s: 16, id: 5, n: 'Old Dagger' }], bags: { 6948: 1 },
  log: [{ id: 786, title: 'Kolkar', level: 12, objectives: [{ text: 'Kolkar slain: 3/8', have: 3, need: 8 }, { text: 'Totem', have: 0, need: 1 }] }, { id: 4001, title: 'Done now' }] }, 'Hunter-Realm', {});
test('message: read, and the character brought up to date', () => {
  const m = parseMessage(MESSAGE());
  assert.equal(m.q, 'Is Perdition\'s Blade (item 18816) better? Größe');
  assert.deepEqual(m.item, { id: 18816, name: 'Perdition\'s Blade' });
  assert.deepEqual(m.target, { name: 'Devilsaur', level: 55, npc: 6498, kind: 'elite' });
  assert.equal(parseMessage('hello'), null);
  assert.equal(parseMessage(MESSAGE({ v: 2 })), null);
  assert.equal(parseMessage(MESSAGE({ id: '../../x' })), null);
  const ch = freshen(character(), m);
  assert.equal(ch.level, 55); assert.equal(ch.money, 2000000); assert.equal(ch.zone, 'Un\'Goro Crater'); assert.equal(ch.time, NOW);
  assert.deepEqual(ch.pos, { c: 1, x: -100.5, y: 2000.2 });
  assert.ok(ch.completed.has(4001) && ch.completed.has(100));
  assert.deepEqual([...ch.log.keys()], [786, 4003]);
  assert.equal(ch.log.get(786).objectives[0].text, 'Kolkar slain: 5/8'); assert.equal(ch.log.get(786).objectives[1].done, true);
  assert.equal(ch.log.get(786).title, 'Kolkar'); assert.equal(ch.log.get(4003).complete, true);
  assert.equal(ch.raw.gear.find(g => g.s === 1).st.agi, 9, 'gear that stayed keeps what was read of it');
  assert.equal(ch.raw.gear.find(g => g.s === 16).id, 18816);
  assert.equal(ch.bags.get(9001), 3);
  // Without bags in the message the saved ones stand; an older message or another character changes nothing.
  assert.equal(freshen(character(), parseMessage(MESSAGE().split('\n').filter(l => !l.startsWith('b=')).join('\n'))).bags.get(6948), 1);
  const old = character(); assert.equal(freshen(old, parseMessage(MESSAGE({ t: NOW - 9000 }))), old);
  assert.equal(freshen(old, parseMessage(MESSAGE({ c: 'Paladin-Realm' }))), old);
});
test('answer: only plain text reaches the game', () => {
  assert.equal(plain('## Yes\n**Better** by `12` | see [here](https://x.y/z)\n* one'), 'Yes\nBetter by 12 / see here\n- one');
  assert.equal(plain('|cffff0000|Hurl:x|hclick|h'), '/cffff0000/Hurl:x/hclick/h');
  assert.ok(plain('word '.repeat(500)).length <= 900);
  const p = promptFor(parseMessage(MESSAGE({ i: 'Stratholme', n: 5 })), 'SHEET', [{ q: 'before?', a: 'that' }]);
  for (const x of ['Marshal\'s Refuge, Un\'Goro Crater', 'inside Stratholme', 'group of 5', 'item 18816', 'Devilsaur, level 55, elite (npc 6498)', 'SHEET', 'Player: before?\nYou: that', 'The player asks: Is Perdition']) assert.ok(p.includes(x), x);
});
test('Claude Code: found in the desktop app too, the newest one', () => {
  const home = tmp(), win = path.join(home, 'L');
  for (const v of ['2.1.9', '2.1.100']) { const d = path.join(win, 'Claude-Data', 'p1', 'claude-code', v, 'abc'); fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, 'claude.exe'), ''); }
  assert.match(insideDesktop({ LOCALAPPDATA: win }, 'win32', home)[0], /2\.1\.100/);
  const mac = path.join(home, 'Library', 'Application Support', 'Claude', 'claude-code', '2.1.5', 'h', 'claude.app', 'Contents', 'MacOS'); fs.mkdirSync(mac, { recursive: true }); fs.writeFileSync(path.join(mac, 'claude'), '');
  assert.equal(insideDesktop({}, 'darwin', home).length, 1);
  assert.equal(findClaude({ LEGWORK_CLAUDE_PATH: path.join(home, 'nope') }), null);
});

// A stand-in for Claude Code: a small Node program that does what the test says.
function fakeClaude(dir, body) { return fakeAI(dir, 'claude', { ...body, status: `if (a[0] === 'auth') { ${body.auth || "console.log(JSON.stringify({ loggedIn: true }))"}; process.exit(0); }` }); }
// Any of the three. status: what it does before it reads the question.
function fakeAI(dir, name, body) {
  const js = path.join(dir, `${name}.cjs`), bin = path.join(dir, process.platform === 'win32' ? `${name}.cmd` : name);
  fs.writeFileSync(js, `const a = process.argv.slice(2), fs = require('fs');\n${body.status}\nlet q = ''; process.stdin.on('data', d => q += d).on('end', () => { fs.appendFileSync(${JSON.stringify(path.join(dir, 'seen.jsonl'))}, JSON.stringify({ a, q, name: ${JSON.stringify(name)}, key: process.env.ANTHROPIC_API_KEY || process.env.OPENAI_API_KEY || process.env.GEMINI_API_KEY || null, run: process.env.LEGWORK_RUN || null }) + '\\n'); ${body.run} });`);
  fs.writeFileSync(bin, process.platform === 'win32' ? `@"${process.execPath}" "${js}" %*\r\n` : `#!/bin/sh\nexec "${process.execPath}" "${js}" "$@"\n`, { mode: 0o755 });
  return bin;
}
function game(body, over = {}, env = {}) {
  const root = tmp(), g = path.join(root, '_forever_'), p = paths(g), home = path.join(root, 'home');
  fs.mkdirSync(p.addons, { recursive: true }); fs.mkdirSync(path.join(g, 'Screenshots')); fs.mkdirSync(home);
  ensureSlots(p.addons); assert.equal(ensureSignals(p), true); assert.equal(ensureSignals(p), false);
  const bin = fakeClaude(root, body), logs = [];
  const deps = { p, env: { ...process.env, LEGWORK_HOME: home, ANTHROPIC_API_KEY: 'never-this-one', OPENAI_API_KEY: 'never-this-one', GEMINI_API_KEY: 'never-this-one', LEGWORK_CLAUDE_PATH: bin, LEGWORK_CODEX_PATH: path.join(root, 'no'), LEGWORK_AGY_PATH: path.join(root, 'no'), ...env }, callTool: async () => 'SHEET', readInbox: () => readInbox(p).inbox, writeInbox: i => writeInbox(p, i),
    mcp: async () => ({ newRun: () => ({ url: 'http://127.0.0.1:1/mcp', token: 't', calls: () => 2, end() {} }) }), log: o => logs.push(o), ...over };
  return { root, g, p, home, deps, logs, talk: createTalk(deps), seen: () => fs.readFileSync(path.join(root, 'seen.jsonl'), 'utf8').trim().split('\n').map(l => JSON.parse(l)) };
}
const rung = (p, n) => fs.statSync(path.join(sigDir(p), `${String(n).padStart(3, '0')}.wav`)).size > 44;

test('a question from a picture is answered and rung in; the player\'s own pictures stay', { timeout: 60000 }, async () => {
  const t = game({ run: "console.log(JSON.stringify({ is_error: false, result: '**Yes**, take [item:18816].' }))" });
  assert.equal(t.talk.lead(), true);
  const shots = path.join(t.g, 'Screenshots'), msg = path.join(shots, 'WoWScrnShot_122626_140000.tga'), own = path.join(shots, 'WoWScrnShot_122626_135900.tga'), jpg = path.join(shots, 'WoWScrnShot_122626_135800.jpg');
  const small = { width: 1000, height: 300 };
  fs.writeFileSync(own, tga(picture([], small))); fs.writeFileSync(jpg, 'x'); fs.writeFileSync(msg, tga(picture(cells(MESSAGE()), small)));
  t.talk.look();
  assert.equal(rung(t.p, 1), true, 'heard at once'); assert.equal(rung(t.p, 2), false);
  await t.talk.idle();
  assert.equal(rung(t.p, 2), true, 'answered');
  assert.deepEqual([fs.existsSync(msg), fs.existsSync(own), fs.existsSync(jpg)], [false, true, true]);
  const a = readInbox(t.p).inbox.chat['Hunter-Realm'];
  assert.equal(a[0].id, `${NOW}-1`); assert.equal(a[0].a, 'Yes, take [item:18816].');
  for (const i of [1, SLOTS]) assert.match(fs.readFileSync(path.join(t.p.addons, `Legwork_Live${i}`, 'Live.lua'), 'utf8'), /take \[item:18816\]/);
  const run = t.seen()[0];
  assert.match(run.q, /The player asks: Is Perdition's Blade/); assert.equal(run.key, null, 'never on an API key');
  assert.ok(!run.a.some(x => /Perdition|never-this/.test(x)), 'nothing the player typed is on the command line');
  assert.equal(run.a[run.a.indexOf('--tools') + 1], 'WebSearch');
  assert.deepEqual(fs.readdirSync(path.join(t.home, 'talk')), [], 'nothing left behind');
  // The same question again, brighter: not asked twice.
  t.talk.take(MESSAGE(), 'picture'); await t.talk.idle(); assert.equal(t.seen().length, 1);
  // The next one knows the last.
  t.talk.take(MESSAGE({ id: `${NOW}-2`, s: 3, q: 'and for tanking?' }), 'save'); await t.talk.idle();
  assert.match(t.seen()[1].q, /You: Yes, take/); assert.equal(rung(t.p, 4), true);
  assert.equal(t.talk.freshen(character()).level, 55);
  clearSignals(t.p); assert.equal(rung(t.p, 4), false); assert.equal(ring(t.p, SIGNALS + 1), false);
});
test('"take me there" plays: a plan the AI put aside is not left waiting', { timeout: 60000 }, async () => {
  const wants = ['take me there', 'ok, make me the guide', 'How do I get to Ratchet?', 'show me the way'], not = ['where is the nearest trainer?', 'save me a guide for later', 'is this better?'];
  for (const q of wants) assert.equal(wantsIt(q), true, q); for (const q of not) assert.equal(wantsIt(q), false, q);
  let t, n = 0;
  const save = () => { const i = readInbox(t.p).inbox; i.plans['Hunter-Realm'] = [{ id: `new-${++n}`, goal: 'New', created: NOW, steps: [], switch: false }, ...(i.plans['Hunter-Realm'] || [])]; writeInbox(t.p, i); };
  t = game({ run: "console.log(JSON.stringify({ result: 'ok' }))" }, { mcp: async () => ({ newRun: () => { if (n < 2) save(); return { url: 'http://127.0.0.1:1/mcp', token: 't', calls: () => 2, end() {} }; } }) });
  const ask = async (q, i) => { t.talk.take(MESSAGE({ q, id: `${NOW}-${i}`, s: i * 2 - 1 }), 'picture'); await t.talk.idle(); const b = readInbox(t.p).inbox; return [b.chat['Hunter-Realm'].find(a => a.id === `${NOW}-${i}`), b.plans['Hunter-Realm']]; };
  let [a, plans] = await ask('take me there', 1); assert.equal(a.plan, 'new-1'); assert.equal(plans[0].switch, undefined);
  [a, plans] = await ask('save the way to the bank for later', 2); assert.equal(a.plan, 'new-2'); assert.equal(plans[0].switch, false);
  [a] = await ask('hello', 3); assert.equal(a.plan, undefined);
});
test('no Claude Code, not signed in, at the limit: said in the game, in plain words', { timeout: 60000 }, async () => {
  const one = async (t, q) => { t.talk.take(MESSAGE({ q }), 'picture'); await t.talk.idle(); return readInbox(t.p).inbox.chat['Hunter-Realm'][0]; };
  let t = game({ run: '' }, {}, { LEGWORK_CLAUDE_PATH: '/no/claude' });
  let a = await one(t, 'x'); assert.equal(a.err, true); assert.match(a.a, /click Code once/);
  const flag = path.join(tmp(), 'login');
  t = game({ auth: `if (a[1] === 'login') fs.writeFileSync(${JSON.stringify(flag)}, 'x'); else console.log(JSON.stringify({ loggedIn: false }))`, run: '' });
  a = await one(t, 'x'); assert.match(a.a, /sign-in is needed, once/);
  for (let i = 0; i < 50 && !fs.existsSync(flag); i++) await new Promise(r => setTimeout(r, 100));
  assert.ok(fs.existsSync(flag), 'the sign-in page was opened');
  t = game({ run: "console.log(JSON.stringify({ is_error: true, result: 'Claude usage limit reached. Resets at 3pm.' })); process.exitCode = 1" });
  a = await one(t, 'x'); assert.match(a.a, /limit is reached.*3pm/);
  t = game({ run: "process.stderr.write('boom'); process.exitCode = 1" });
  a = await one(t, 'x'); assert.match(a.a, /couldn't answer: boom/);
  assert.equal(rung(t.p, 2), true, 'a failure is an answer too: the game must not wait for nothing');
});
test('a question in the save file is taken once, and an old one is left', { timeout: 60000 }, async () => {
  let at = 1, text = MESSAGE({ t: NOW - 3600 });
  const t = game({ run: "console.log(JSON.stringify({ result: 'ok' }))" }, { savedAt: () => at, pending: () => text });
  t.talk.saved(); await t.talk.idle(); assert.equal(t.talk.stats.asked, 0);
  text = MESSAGE(); t.talk.saved(); await t.talk.idle(); assert.equal(t.talk.stats.asked, 0, 'the file has not changed');
  at = 2; t.talk.saved(); await t.talk.idle(); assert.equal(t.talk.stats.answered, 1);
});
test('one of several connectors listens', () => {
  const t = game({ run: '' });
  assert.equal(t.talk.lead(), true);
  fs.writeFileSync(path.join(t.home, 'talk.lock'), JSON.stringify({ pid: process.ppid, t: Date.now(), v: VERSION })); assert.equal(t.talk.lead(), false);
  fs.writeFileSync(path.join(t.home, 'talk.lock'), JSON.stringify({ pid: process.ppid, t: Date.now() })); assert.equal(t.talk.lead(), true, 'an older version makes way');
  fs.writeFileSync(path.join(t.home, 'talk.lock'), JSON.stringify({ pid: process.ppid, t: Date.now() - 60000 })); assert.equal(t.talk.lead(), true);
});
test('an older Claude Code is asked again without the options it does not know', { timeout: 60000 }, async () => {
  const dir = tmp(), bin = fakeClaude(dir, { run: "if (a.includes('--effort')) { process.stderr.write(\"error: unknown option '--effort'\"); process.exitCode = 1; } else console.log(JSON.stringify({ result: 'fine' }))" });
  assert.equal((await ask(bin, { system: 's', prompt: 'p', mcp: { url: 'u', token: 't' }, dir })).text, 'fine');
});

// ---------- ChatGPT and Gemini ----------
const said = (t, i = 0) => readInbox(t.p).inbox.chat['Hunter-Realm'].at(-1 - i);
const put = async (t, over) => { t.talk.take(MESSAGE(over), 'picture'); await t.talk.idle(); return said(t); };
const CODEX_IN = "if (a[0] === 'login') { console.error('Logged in using ChatGPT'); process.exit(0); }";
const CODEX_SAYS = "fs.writeFileSync(a[a.indexOf('--output-last-message') + 1], 'From ChatGPT.'); console.log(JSON.stringify({ type: 'turn.completed' }));";
const AGY_IN = "if (a[0] === 'login') process.exit(0);";
const AGY_SAYS = "fs.appendFileSync(DIR + '/mcp.jsonl', fs.readFileSync('.agents/mcp_config.json', 'utf8').replace(/\\n/g, '') + '\\n'); fs.appendFileSync(DIR + '/settings.jsonl', fs.readFileSync(a[a.indexOf('--settings') + 1], 'utf8') + '\\n'); console.log(JSON.stringify({ event: 'result', result: { status: 'SUCCESS', response: 'From Gemini.' } }));";
const agySays = dir => AGY_SAYS.replaceAll('DIR', JSON.stringify(dir.replace(/\\/g, '/')));

test('ChatGPT answers through Codex: signed in with the player\'s own account, tools only, nothing typed on the command line', { timeout: 60000 }, async () => {
  const dir = tmp(), codex = fakeAI(dir, 'codex', { status: CODEX_IN, run: CODEX_SAYS });
  const t = game({ run: '' }, { appName: () => 'ChatGPT' }, { LEGWORK_CODEX_PATH: codex });
  const a = await put(t); assert.equal(a.a, 'From ChatGPT.'); assert.equal(a.by, 'ChatGPT'); assert.equal(a.with, 'auto'); assert.equal(a.err, undefined);
  const run = JSON.parse(fs.readFileSync(path.join(dir, 'seen.jsonl'), 'utf8').trim());
  assert.match(run.q, /The player asks: Is Perdition's Blade/); assert.equal(run.key, null); assert.equal(run.run, 't', 'the token goes in the environment');
  assert.ok(!run.a.some(x => /Perdition|never-this/.test(x)));
  for (const f of ['shell_tool', 'unified_exec', 'apps', 'plugins', 'browser_use', 'computer_use', 'view_image', 'hooks']) assert.ok(run.a.some((x, i) => x === f && run.a[i - 1] === '--disable'), f);
  assert.equal(run.a[run.a.indexOf('--sandbox') + 1], 'read-only'); assert.ok(run.a.includes('--ignore-user-config'));
  assert.ok(run.a.includes("mcp_servers.legwork.url='http://127.0.0.1:1/mcp'"), run.a.join(' '));
  assert.deepEqual(fs.readdirSync(path.join(t.home, 'talk')), []);
});
test('Codex: a key that costs money is not used, and what can\'t be switched off stops it', { timeout: 60000 }, async () => {
  const mk = (status, run) => { const dir = tmp(); return game({ run: '' }, { appName: () => 'Codex' }, { LEGWORK_CODEX_PATH: fakeAI(dir, 'codex', { status, run }), LEGWORK_CLAUDE_PATH: '/no/claude' }); };
  let a = await put(mk("if (a[0] === 'login') { console.error('Logged in using an API key - sk-x'); process.exit(0); }", CODEX_SAYS));
  assert.equal(a.err, true); assert.match(a.a, /API key, which costs money/);
  a = await put(mk("if (a[0] === 'login') { console.error('Not logged in'); process.exit(1); }", CODEX_SAYS)); assert.match(a.a, /ChatGPT's page is open in your web browser/);
  a = await put(mk(CODEX_IN, `if (a.includes('goals')) { process.stderr.write('Error: Unknown feature flag: goals'); process.exitCode = 1; } else { ${CODEX_SAYS} }`)); assert.equal(a.a, 'From ChatGPT.', 'one it only spares itself');
  a = await put(mk(CODEX_IN, `if (a.includes('shell_tool')) { process.stderr.write('Error: Unknown feature flag: shell_tool'); process.exitCode = 1; } else { ${CODEX_SAYS} }`)); assert.equal(a.err, true); assert.match(a.a, /newer than Legwork knows/);
  a = await put(mk(CODEX_IN, "console.log(JSON.stringify({ type: 'turn.failed', error: { message: \"You've hit your usage limit. Try again in 2 hours.\" } })); process.exitCode = 1")); assert.match(a.a, /ChatGPT plan's limit is reached.*2 hours/);
  assert.ok(codexArgs({ sys: "C:\\Users\\O'Neil\\s.txt", out: 'o', dir: 'd', url: 'u' }).includes("model_instructions_file=C:/Users/O'Neil/s.txt"));
});
test('Gemini answers through Antigravity: its own folder, no files or commands, whatever the player allows elsewhere', { timeout: 60000 }, async () => {
  const dir = tmp(), agy = fakeAI(dir, 'agy', { status: AGY_IN, run: agySays(dir) });
  const t = game({ run: '' }, { appName: () => 'Antigravity' }, { LEGWORK_AGY_PATH: agy });
  const a = await put(t); assert.equal(a.a, 'From Gemini.'); assert.equal(a.by, 'Gemini');
  const run = JSON.parse(fs.readFileSync(path.join(dir, 'seen.jsonl'), 'utf8').trim()), m = JSON.parse(run.q);
  assert.equal(m.event, 'user'); assert.match(m.message.content, /^You are Legwork[^]*The player asks: Is Perdition's Blade/); assert.equal(run.key, null);
  assert.ok(!run.a.some(x => /Perdition/.test(x)));
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'mcp.jsonl'), 'utf8')).mcpServers['legwork-game'].headers.Authorization, 'Bearer t');
  const set = JSON.parse(fs.readFileSync(path.join(dir, 'settings.jsonl'), 'utf8'));
  assert.deepEqual(set.permissions.deny, ['command(*)', 'read_file(*)', 'write_file(*)', 'execute_url(*)']); assert.equal(set.permissions.allow.includes('mcp(legwork-game/*)'), true);
  assert.deepEqual(fs.readdirSync(path.join(t.home, 'talk')), []);
});
test('who answers: the app that is open, then whoever is ready, and always the one you picked', { timeout: 60000 }, async () => {
  assert.deepEqual(['Claude', 'Claude Code', 'ChatGPT', 'Codex', 'Antigravity', 'Gemini CLI', 'Cursor', ''].map(answererOf), ['claude', 'claude', 'chatgpt', 'chatgpt', 'gemini', 'gemini', null, null]);
  const dir = tmp(), codex = fakeAI(dir, 'codex', { status: CODEX_IN, run: CODEX_SAYS }), agy = fakeAI(dir, 'agy', { status: AGY_IN, run: agySays(dir) });
  const claude = "console.log(JSON.stringify({ result: 'From Claude.' }))";
  const t = game({ run: claude }, { appName: () => 'Claude' }, { LEGWORK_CODEX_PATH: codex, LEGWORK_AGY_PATH: agy });
  assert.equal((await put(t)).a, 'From Claude.');
  let a = await put(t, { id: `${NOW}-2`, a: 'gemini' }); assert.equal(a.a, 'From Gemini.'); assert.equal(a.with, 'gemini');
  assert.equal((await put(t, { id: `${NOW}-3` })).a, 'From Gemini.', 'the pick stays');
  t.talk.setPick('chatgpt'); a = await put(t, { id: `${NOW}-4` }); assert.equal(a.a, 'From ChatGPT.'); assert.equal(a.with, 'chatgpt', 'picked from the AI app: the game hears it');
  a = await put(t, { id: `${NOW}-5`, a: 'auto' }); assert.equal(a.a, 'From Claude.');
  a = await put(t, { id: `${NOW}-6`, a: 'nobody' }); assert.equal(a.a, 'From Claude.');
  const st = await t.talk.status(); assert.deepEqual([st.answers, st.state, st.with, st.each], ['claude', 'ready', 'auto', { claude: 'ready', chatgpt: 'ready', gemini: 'ready' }]);
  // Cursor is open and there is no Claude: whoever is there. The one picked is missing: said, not swapped.
  const c = game({ run: '' }, { appName: () => 'Cursor' }, { LEGWORK_CLAUDE_PATH: '/no/claude', LEGWORK_CODEX_PATH: codex });
  assert.equal((await put(c)).a, 'From ChatGPT.');
  a = await put(c, { id: `${NOW}-2`, a: 'gemini' }); assert.equal(a.err, true); assert.match(a.a, /One thing is missing: Antigravity CLI/); assert.equal(a.by, 'Gemini');
  for (const x of Object.values(ANSWERERS)) assert.ok(x.install.windows.startsWith('irm https://') && x.install.mac.startsWith('curl -fsSL https://'));
});

test('the game can tell that the AI app is open: one file a minute, and old signals go off', () => {
  const t = game({ run: '' }), p = t.p, on = n => fs.statSync(path.join(sigDir(p), `${n}.wav`)).size > 44;
  fs.copyFileSync(path.join(sigDir(p), 'here.wav'), path.join(sigDir(p), `${up((upNow() + 7) % UPS)}.wav`)); // left behind by a connector that was cut off
  ring(p, 9); ring(p, 10); const old = new Date(Date.now() - 700000); fs.utimesSync(path.join(sigDir(p), '009.wav'), old, old);
  t.talk.start(); t.talk.stop();
  const lit = Array.from({ length: UPS }, (_, i) => i).filter(i => on(up(i)));
  assert.equal(lit.length, 1); assert.ok([0, 1].includes((upNow() - lit[0] + UPS) % UPS));
  assert.equal(on('009'), false, 'ten minutes old'); assert.equal(on('010'), true);
});
