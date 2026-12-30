// 0.29.0: what the AI keeps between chats, the short instructions, and the files for plans without a loading screen.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { INSTRUCTIONS, RULES } from '../src/instructions.mjs';
import { forget, lately, memoryFile, noteSession, notesFor, readMemory, remember } from '../src/memory.mjs';
import { ensureSlots, liveSays, slotName, SLOTS } from '../src/live.mjs';
import { readInbox, writeInbox } from '../src/inbox.mjs';
import { parseAssignments } from '../src/lua.mjs';
import { paths } from '../src/character.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'lw-mem-'));
const home = () => ({ LEGWORK_HOME: tmp() });

test('the instructions fit every app: under 1,500 characters, the point within the first 500', () => {
  assert.ok(INSTRUCTIONS.length <= 1500, `${INSTRUCTIONS.length} characters`);
  const first = INSTRUCTIONS.slice(0, 500);
  for (const w of ['from_here', 'guide', 'connect_game', 'memory', 'Load my plan']) assert.ok(first.includes(w), w);
  const manifest = JSON.parse(fs.readFileSync(new URL('../manifest.json', import.meta.url), 'utf8')).tools.map(t => t.name);
  for (const [k, v] of Object.entries(RULES)) { assert.ok(manifest.includes(k), `${k} is a tool`); assert.ok(v.length <= 700, `${k}: ${v.length}`); }
  assert.doesNotMatch(INSTRUCTIONS + Object.values(RULES).join(' '), /\bSync\b|hand-checked|(Gear|Gold|Dungeon) tab/);
});

test('remember and forget: one readable file, the player can edit it, one line per thing', () => {
  const env = home();
  remember({ text: 'Plays about an hour on weekday evenings', kind: 'time' }, env, Date.parse('2026-12-25'));
  remember({ text: "Wants Rhok'delar", kind: 'goal', character: 'Hunter-Realm' }, env);
  remember({ text: "wants  rhok'delar.", kind: 'goal', character: 'Hunter-Realm' }, env); // the same thing again
  assert.match(fs.readFileSync(memoryFile(env), 'utf8'), /## Every character\n- \(time\) Plays about an hour on weekday evenings \[2026-12-25\]/);
  assert.equal(readMemory(env).length, 2);
  assert.deepEqual(notesFor('Hunter-Realm', env), ["goal: wants rhok'delar.", 'time: Plays about an hour on weekday evenings']);
  assert.deepEqual(notesFor('Paladin-Realm', env), ['time: Plays about an hour on weekday evenings'], "another character's goal stays with it");
  // A line written by hand counts, in any shape.
  fs.appendFileSync(memoryFile(env), '\n## Every character\n* No dungeons with strangers\n');
  assert.ok(notesFor('X', env).includes('note: No dungeons with strangers'));
  // Something changed.
  remember({ text: 'Has all weekend', kind: 'time', replaces: 'an hour on weekday evenings' }, env);
  assert.ok(!notesFor('X', env).some(n => /weekday/.test(n)));
  assert.equal(forget('strangers', env).forgot.length, 1);
  remember({ text: 'Likes herbalism' }, env); remember({ text: 'Likes fishing' }, env);
  assert.equal(forget('likes', env).which.length, 2, 'two fit: nothing goes until it is clear which');
  assert.equal(readMemory(env).length, 4);
  assert.deepEqual(forget('nothing like this', env).forgot, []);
  forget('everything', env); assert.equal(readMemory(env).length, 0);
  assert.throws(() => remember({ text: '  \n ' }, env), /empty/);
  // A line break can't write a heading or a second line.
  remember({ text: 'a\n## Hunter-Realm\n- (goal) b' }, env); assert.equal(readMemory(env).length, 1);
  for (let i = 0; i < 59; i++) remember({ text: `thing number ${i}` }, env);
  assert.throws(() => remember({ text: 'one too many' }, env), /60 notes already/);
});

test('the last days, worked out from the saves', () => {
  const env = home();
  const day = d => Math.floor(new Date(2026, 11, d, 20).getTime() / 1000);
  const ch = (t, level, quests, money, zone) => ({ key: 'Hunter-Realm', time: t, level, completed: { size: quests }, money, zone });
  noteSession(ch(day(23), 36, 400, 500000, 'Desolace'), env);
  noteSession(ch(day(24), 36, 404, 500000, 'Desolace'), env);
  noteSession(ch(day(24) + 3600, 37, 412, 620000, 'Feralas'), env);
  noteSession(ch(day(24) + 3600, 37, 412, 620000, 'Feralas'), env); // the same save, looked at again
  noteSession(ch(day(24), 36, 404, 500000, 'Desolace'), env); // an older one never overwrites
  assert.deepEqual(lately('Hunter-Realm', env), ['2026-12-24: level 36 to 37, 12 quests done, +12 gold, last in Feralas', '2026-12-23: level 36, last in Desolace']);
  assert.deepEqual(lately('Other-Realm', env), []);
  fs.writeFileSync(path.join(env.LEGWORK_HOME, 'sessions.json'), '{broken'); assert.deepEqual(lately('Hunter-Realm', env), []);
});

test('five small addons carry the newest inbox, for a plan without a loading screen', () => {
  const game = tmp(); fs.mkdirSync(path.join(game, 'Interface', 'AddOns'), { recursive: true });
  const p = paths(game), addons = path.join(game, 'Interface', 'AddOns');
  writeInbox(p, { plans: { 'Hunter-Realm': [{ id: 'a', goal: 'A', steps: [] }] } });
  assert.ok(!fs.existsSync(path.join(addons, slotName(1))), 'only made at startup, so the restart is asked for once');
  assert.equal(ensureSlots(addons), true); assert.equal(ensureSlots(addons), false);
  assert.equal(parseAssignments(fs.readFileSync(path.join(addons, slotName(1), 'Live.lua'), 'utf8')).Legwork_Live ?? null, null);
  const { inbox } = readInbox(p); inbox.plans['Hunter-Realm'].unshift({ id: 'b', goal: 'B "quoted" \\ [[x]]', steps: [] });
  writeInbox(p, inbox);
  for (let i = 1; i <= SLOTS; i++) {
    const toc = fs.readFileSync(path.join(addons, slotName(i), `${slotName(i)}.toc`), 'utf8');
    assert.match(toc, /^## LoadOnDemand: 1$/m); assert.match(toc, /^## Interface: 16001, 16002$/m); assert.match(toc, /^Live\.lua$/m);
    const box = parseAssignments(fs.readFileSync(path.join(addons, slotName(i), 'Live.lua'), 'utf8')).Legwork_Live;
    assert.deepEqual(box, readInbox(p).inbox, 'the same as what a loading screen would bring');
    assert.ok(!fs.readdirSync(path.join(addons, slotName(i))).some(f => f.endsWith('.tmp')));
  }
  assert.match(liveSays({ live: { ok: 2, wait: 9 } }), /works: 2 plan loads.*9 seconds/);
  assert.match(liveSays({ live: { off: '0.29.0' } }), /switched itself off/); assert.match(liveSays({}), /not tried/);
});
