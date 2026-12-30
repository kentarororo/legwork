// The logbook: what goes to Legwork's maker, what never does, and when.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import vm from 'vm';
import { fileURLToPath } from 'url';
import { address, collect, send, readState, cleaner, ADDRESS_URL } from '../src/logbook.mjs';
import { appendLog } from '../src/feedback.mjs';
const here = path.dirname(fileURLToPath(import.meta.url));
const tmp = n => fs.mkdtempSync(path.join(os.tmpdir(), n));
const SHEET = 'https://script.google.com/macros/s/AKfycbx_TEST-0123456789abcdef/exec';
const KEY = 'Sim-Hunter-Realm';
const PLANS = { [KEY]: [{ id: 'p1', goal: "Sim's Rhok'delar", steps: [{ id: 's1', text: 'Talk to Vartrus', done: { t: 'npc' } }] }] };
const db = () => ({
  chars: { [KEY]: { name: 'Sim', realm: 'Hunter-Realm', class: 'HUNTER', race: 'Orc', faction: 'Horde', level: 60, addonVersion: '0.37.0', money: 987654, zone: 'Felwood' } },
  journal: { [KEY]: [
    { t: 100, e: 'step', plan: 'p1', step: 's1', how: 'manual', secs: 42, lvl: 60, m: 1448, x: 0.512, y: 0.251 },
    { t: 101, e: 'note', plan: 'p1', step: 's1', text: 'Sim of Hunter-Realm says: arrow points wrong, see C:\\Users\\simon\\pic.png or simon@example.com' },
    { t: 102, e: 'gather', o: 5 }, { t: 103, e: 'flight', from: 1, to: 2, secs: 60 }, { t: 104, e: 'whisper', text: 'secret words' },
  ] },
});
const lua = v => typeof v === 'object' ? (Array.isArray(v) ? `{ ${v.map(lua).join(', ')} }` : `{ ${Object.entries(v).map(([k, x]) => `[${JSON.stringify(k)}] = ${lua(x)}`).join(', ')} }`) : JSON.stringify(v);
function game(d) {
  const g = tmp('lw-log-game-'), sv = path.join(g, 'WTF', 'Account', 'A', 'SavedVariables');
  fs.mkdirSync(sv, { recursive: true }); fs.writeFileSync(path.join(sv, 'Legwork.lua'), `LegworkDB = ${lua(d)}\n`);
  return { game: g, p: { game: g } };
}
const reply = o => new Response(JSON.stringify(o));
function net({ url = SHEET, ok = () => true } = {}) {
  const got = [];
  return { got, fetchFn: async (u, o = {}) => {
    if (u === ADDRESS_URL) return reply({ url });
    assert.equal(u, SHEET); const b = JSON.parse(o.body); if (!ok(got.length)) return reply({ ok: false, why: 'full' });
    got.push(b); return reply({ ok: true, rows: b.rows.length });
  } };
}

test('Names, realms, places, folders and mail addresses never leave', () => {
  const { rows } = collect({ db: db(), plans: PLANS, id: 'abcd', log: [{ t: 5, e: 'resolve', goal: 'mount for sim', steps: 3 }, { t: 6, e: 'talk', q: 'private question' }, { t: 7, e: 'error', why: "ENOENT: open '/Users/simon/Games/WTF/x.lua'" }] });
  const all = JSON.stringify(rows);
  for (const bad of [/\bsim\b/i, /hunter-realm/i, /simon/i, /private question/, /secret words/, /987654/, /Felwood/, /0\.512/, /1448/, /gather|flight/]) assert.doesNotMatch(all, bad);
  const step = rows.find(r => r.event === 'step');
  assert.equal(step.step, 'Talk to Vartrus'); assert.equal(step.result, 'ticked by hand'); assert.equal(step.seconds, 42); assert.equal(step.class, 'HUNTER'); assert.match(step.goal, /Rhok'delar/);
  assert.match(rows.find(r => r.event === 'note').details, /arrow points wrong/);
});
test('A short or common name only goes as a whole word', () => {
  const c = cleaner({ chars: { 'Al-Sun': { name: 'Al', realm: 'Sun' } } });
  assert.equal(c('Al walks to Alterac at sunrise'), '(name) walks to Alterac at sunrise');
});
test('Nothing goes before the notice was closed, then all the old rows once, then only new ones', async () => {
  const env = { LEGWORK_HOME: tmp('lw-log-home-') }, n = net(), d = db();
  let g = game(d); const go = () => send({ ...g, plansFor: k => PLANS[k], env, fetchFn: n.fetchFn });
  assert.deepEqual(await go(), { why: 'not told yet' }); assert.equal(n.got.length, 0);
  d.share = { seen: 50 }; g = game(d); appendLog(g.p, { e: 'save', goal: 'x', steps: 2 });
  assert.equal((await go()).sent, 3); assert.equal((await go()).sent, 0); assert.equal(n.got.length, 1);
  d.journal[KEY].push({ t: 200, e: 'plan_done', plan: 'p1' }); fs.writeFileSync(path.join(g.game, 'WTF', 'Account', 'A', 'SavedVariables', 'Legwork.lua'), `LegworkDB = ${lua(d)}\n`);
  assert.equal((await go()).sent, 1); assert.equal(n.got[1].rows[0].result, 'finished'); assert.equal(n.got[1].rows[0].player, n.got[0].rows[0].player);
});
test('No address, or one that is not a Google sheet script: nothing goes', async () => {
  for (const url of ['', 'https://evil.example/exec', 'http://script.google.com/macros/s/AKfycbx_TEST-0123456789abcdef/exec']) {
    const env = { LEGWORK_HOME: tmp('lw-log-home-') }, n = net({ url }); assert.equal(await address({ env, fetchFn: n.fetchFn }), '');
    assert.equal((await send({ ...game({ ...db(), share: { seen: 1 } }), env, fetchFn: n.fetchFn })).why, 'no logbook');
  }
  assert.equal(await address({ env: { LEGWORK_NO_UPDATE_CHECK: '1' }, fetchFn: async () => assert.fail('no look') }), '');
});
test('A new address is seen within 15 minutes, a known one is asked again after 6 hours', async () => {
  const env = { LEGWORK_HOME: tmp('lw-log-look-') }, url = 'https://script.google.com/macros/s/AKfycbx_TEST-0123456789abcdef/exec', MIN = 60_000;
  let looks = 0, there = '';
  const fetchFn = async () => { looks++; return { ok: true, text: async () => JSON.stringify({ url: there }) }; };
  const at = m => address({ env, fetchFn, now: 1e12 + m * MIN });
  assert.equal(await at(0), ''); there = url;
  assert.equal(await at(10), ''); assert.equal(looks, 1);
  assert.equal(await at(16), url); assert.equal(looks, 2);
  assert.equal(await at(300), url); assert.equal(looks, 2);
  await at(16 + 361); assert.equal(looks, 3);
});

test('When a parcel fails, the ones that arrived are not sent twice', async () => {
  const env = { LEGWORK_HOME: tmp('lw-log-home-') }, d = { ...db(), share: { seen: 1 } };
  d.journal[KEY] = Array.from({ length: 1200 }, (_, i) => ({ t: 1000 + i, e: 'boss', name: `b${i}` }));
  let open = false; const n = net({ ok: i => open || i < 1 }), g = game(d);
  assert.equal((await send({ ...g, env, fetchFn: n.fetchFn })).why, 'full');
  open = true; await send({ ...g, env, fetchFn: n.fetchFn });
  const seen = n.got.flatMap(b => b.rows.map(r => r.result)); assert.equal(new Set(seen).size, 1200); assert.ok(seen.length <= 1201, String(seen.length));
  assert.ok(readState(env).id);
});
test("The sheet's script takes a parcel, keeps text as text and refuses anything else", () => {
  const cells = []; const sheet = { getLastRow: () => cells.length, setFrozenRows() {}, getRange: (r, c, h, w) => ({ setValues(v) { assert.equal(v.length, h); v.forEach(x => assert.equal(x.length, w)); cells.push(...v); return this; }, setFontWeight() { return this; } }) };
  let made = null;
  const box = vm.createContext({ SpreadsheetApp: { getActiveSpreadsheet: () => ({ getSheetByName: () => made, insertSheet: () => (made = sheet) }), flush() {} },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) }, ContentService: { MimeType: { JSON: 1 }, createTextOutput: t => ({ setMimeType: () => t }) } });
  vm.runInContext(fs.readFileSync(path.join(here, '..', '..', 'docs', 'logbook', 'Code.gs'), 'utf8'), box);
  const post = b => JSON.parse(box.doPost({ postData: { contents: typeof b === 'string' ? b : JSON.stringify(b) } }));
  const { rows } = collect({ db: db(), plans: PLANS, id: 'abcd' });
  assert.deepEqual(post({ legwork: 1, rows: [...rows, { when: 1, event: '=IMPORTXML("x")' }] }), { ok: true, rows: rows.length + 1 });
  assert.equal(cells[0][0], 'received'); assert.equal(cells.at(-1)[cells[0].indexOf('event')], '\'=IMPORTXML("x")');
  for (const b of ['nope', {}, { legwork: 1, rows: [] }, { legwork: 1, rows: Array(1001).fill({}) }]) assert.equal(post(b).ok, false);
});
