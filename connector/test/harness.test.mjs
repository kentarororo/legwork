// The review of AI-written plans, on a made-up quest table (no game data needed).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { goalKind, questions, gradePlan, cleanSources, KINDS } from '../src/harness.mjs';

const QUESTS = {
  1: { name: 'First Steps', requiredLevel: 10 },
  2: { name: 'Second Wind', requiredLevel: 10, pre: [1] },
  3: { name: 'For the Alliance', requiredLevel: 10, race: 'Alliance' },
  4: { name: 'Mage Only', requiredLevel: 10, cls: 'MAGE' },
  5: { name: 'High Road', requiredLevel: 40 },
  6: { name: 'Left Path', requiredLevel: 10, exclusiveTo: [7] },
  7: { name: 'Right Path', requiredLevel: 10 },
  8: { name: 'Furbolg Favour', requiredLevel: 10, gate: { fid: 576, npc: 'Nafien', faction: 'Timbermaw Hold', short: 3000 } },
};
const planner = {
  quest: id => (QUESTS[id] ? { id, ...QUESTS[id] } : null),
  qname: id => QUESTS[id]?.name || `quest ${id}`,
  status: (id, ch) => (ch.completed.has(id) ? 'done' : ch.log.has(id) ? 'in_log' : 'todo'),
  raceOk: (q, ch) => !q.race || q.race === ch.faction,
  classOk: (q, ch) => !q.cls || q.cls === ch.classFile,
  preOf: q => q.pre,
  repGates: q => (q.gate ? [{ ...q.gate, role: 'give' }] : []),
};
const hunter = (over = {}) => ({ key: 'Hunter-Realm', level: 20, faction: 'Horde', classFile: 'HUNTER', completed: new Set(), log: new Map(), ...over });
const quest = (id, wp = { m: 1, x: 0.5, y: 0.5 }) => [
  { text: `Pick up ${id}`, done: { t: 'quest_accepted', id }, wp },
  { text: `Do ${id}`, done: { t: 'quest_ready', id }, wp },
  { text: `Hand in ${id}`, done: { t: 'quest_done', id }, wp },
];
const grade = (list, o = {}) => gradePlan({ list, ch: o.ch || hunter(), planner, ...o });

test('The kind of goal is read from the player\'s words', () => {
  assert.equal(goalKind('pre-BiS for my hunter'), 'gear');
  assert.equal(goalKind('best in slot at 60'), 'gear');
  assert.equal(goalKind('Argent Dawn to revered'), 'reputation');
  assert.equal(goalKind('level alchemy to 300'), 'profession');
  assert.equal(goalKind('Onyxia attunement'), 'attunement');
  assert.equal(goalKind('Scholomance key'), 'attunement');
  assert.equal(goalKind('level 30 to 40 in Stranglethorn'), 'levelling');
  assert.equal(goalKind('Scholomance', { isDungeon: true }), 'dungeon');
  assert.equal(goalKind('The Green Hills of Stranglethorn'), 'chain');
  for (const k of KINDS) {
    const qs = questions(k);
    assert.ok(qs.length >= 4, `${k} has its own questions`);
    assert.ok(qs.every(q => q.ask && q.with && q.because), 'each names the tool that answers it and why it matters');
  }
});

test('A sound plan passes with a full score', () => {
  const r = grade([...quest(1), ...quest(2)], { grounded: true });
  assert.deepEqual(r.must, []); assert.deepEqual(r.should, []); assert.equal(r.score, 100);
});

test('Chain, faction, class and lock-out mistakes are sent back', () => {
  let r = grade(quest(2), { grounded: true });
  assert.ok(r.must.some(m => /"Second Wind" can't be picked up until "First Steps" \(1\) is handed in/.test(m)), r.must.join('|'));
  assert.equal(grade(quest(2), { grounded: true, ch: hunter({ completed: new Set([1]) }) }).must.length, 0, 'done before: fine');
  // In the log is not handed in.
  assert.equal(grade(quest(2), { grounded: true, ch: hunter({ log: new Map([[1, {}]]) }) }).must.length, 1);
  r = grade(quest(3), { grounded: true });
  assert.equal(r.must.length, 1, 'one line for the quest, not one per step');
  assert.match(r.must[0], /another race or faction/);
  assert.match(grade(quest(4), { grounded: true }).must[0], /another class/);
  assert.match(grade(quest(6), { grounded: true, ch: hunter({ completed: new Set([7]) }) }).must[0], /closed to this character: they did "Right Path"/);
  assert.match(grade([{ text: 'x', done: { t: 'quest_done', id: 999 } }], { grounded: true }).must[0], /quest 999 isn't in the game's data/);
  // A hand-in with nothing before it.
  assert.match(grade([quest(1)[2]], { grounded: true }).must[0], /no earlier step picks it up/);
  assert.equal(grade([quest(1)[2]], { grounded: true, ch: hunter({ log: new Map([[1, {}]]) }) }).must.length, 0, 'in the log already: fine');
});

test('Reputation and level gates want a step before them', () => {
  let r = grade(quest(8), { grounded: true });
  assert.equal(r.must.length, 1); assert.match(r.must[0], /Nafien won't talk to this character until they're Neutral with Timbermaw Hold/);
  r = grade([{ text: 'Get to Neutral', done: { t: 'rep', id: 576, n: 0 } }, ...quest(8)], { grounded: true });
  assert.deepEqual(r.must, []);
  r = grade(quest(5), { grounded: true });
  assert.deepEqual(r.must, []); assert.ok(r.should.some(m => /needs level 40 and the character is 20/.test(m)));
  r = grade([{ text: 'Reach level 40', done: { t: 'level', n: 40 } }, ...quest(5)], { grounded: true });
  assert.deepEqual(r.should, []);
});

test('A plan that would stall, wander or repeat finished quests is marked', () => {
  const click = t => ({ text: t, done: { t: 'manual' }, wp: { m: 1, x: 0.1, y: 0.1 } });
  let r = grade([click('a'), click('b'), click('c'), ...quest(1)], { grounded: true });
  assert.ok(r.must.some(m => /3 of 6 steps \(1, 2, 3\) wait for the player to click/.test(m)), r.must.join('|'));
  r = grade([click('a'), ...quest(1), ...quest(7)], { grounded: true });
  assert.deepEqual(r.must, []); assert.ok(r.should.some(m => /Step 1 waits for a click/.test(m)));
  // Back and forth between two zones.
  const a = { m: 1, x: 0.5, y: 0.5 }, b = { m: 2, x: 0.5, y: 0.5 };
  const zig = [quest(1, a)[0], quest(7, b)[0], quest(1, a)[1], quest(7, b)[1], quest(1, a)[2], quest(7, b)[2]];
  assert.ok(grade(zig, { grounded: true }).should.some(m => /goes back 4 times to a zone it already left/.test(m)));
  r = grade(quest(1), { grounded: true, ch: hunter({ completed: new Set([1]) }) });
  assert.ok(r.should.some(m => /already finished/.test(m)) && !r.must.length);
  r = grade([{ text: 'Kill the boss', done: { t: 'boss', name: 'Boss' } }], { grounded: true });
  assert.ok(r.should.some(m => /boss with no dungeon named/.test(m)));
  assert.deepEqual(grade([{ text: 'Kill the boss', inst: 'Scholomance', done: { t: 'boss', name: 'Boss' } }], { grounded: true }).should, []);
  // No arrows on most steps.
  r = grade([1, 7].flatMap(id => quest(id, null)), { grounded: true });
  assert.ok(r.should.some(m => /6 steps have no arrow/.test(m)));
});

test('An AI\'s own plan needs a brief and has to say where it came from', () => {
  const six = [...quest(1), ...quest(7)];
  assert.ok(grade(six).must.some(m => /6 steps and no research brief/.test(m)));
  assert.deepEqual(grade(six, { grounded: true }).must, [], "Legwork's own drafts need none");
  assert.deepEqual(grade(quest(1)).must, [], 'nor does a short plan');
  // Errands need no research.
  const errands = ['Sell junk', 'Repair', 'Train', 'Fly to Felwood', 'Buy arrows', 'Set your Hearthstone'].map(t => ({ text: t, done: { t: 'visit', w: 'merchant' }, wp: { m: 1, x: 0.5, y: 0.5 } }));
  assert.deepEqual(grade(errands).must, []);
  const brief = { kind: 'gear', character: 'Hunter-Realm', guide: null };
  assert.ok(grade(six, { brief }).must.some(m => /where these steps came from/.test(m)));
  assert.ok(grade(six, { brief: { ...brief, character: 'Paladin-Realm' } }).must.some(m => /made for Paladin-Realm/.test(m)));
  let r = grade(six, { brief, sources: [{ what: 'Legwork tools: gear_upgrades' }] });
  assert.deepEqual(r.must, []);
  assert.ok(r.should.some(m => /No web page among the sources/.test(m)) && r.should.some(m => /gear plan with no item steps/.test(m)));
  r = grade([...six, { text: 'Equip it', done: { t: 'gear', id: 5 }, kind: 'gear' }], { brief, sources: [{ url: 'https://example.com/list', what: 'pre-BiS list' }] });
  assert.deepEqual(r.must, []); assert.deepEqual(r.should, []); assert.equal(r.score, 100);
  r = grade(six, { brief: { kind: 'attunement', character: 'Hunter-Realm', guide: 'Onyxia Attunement' }, sources: [{ what: 'guide' }] });
  assert.ok(r.should.some(m => /own hand-checked guide for this \("Onyxia Attunement"\)/.test(m)));
  assert.equal(r.score, 95);
});

test('Sources are trimmed to what can be kept with a plan', () => {
  assert.deepEqual(cleanSources([{ url: 'https://a.example/x', what: 'list' }, { url: 'javascript:alert(1)', what: 'bad address' }, {}, null, { what: 'x'.repeat(500) }]),
    [{ url: 'https://a.example/x', what: 'list' }, { what: 'bad address' }, { what: 'x'.repeat(140) }]);
  assert.deepEqual(cleanSources('nope'), []);
  assert.equal(cleanSources(Array.from({ length: 20 }, (_, i) => ({ what: `s${i}` }))).length, 8);
});
