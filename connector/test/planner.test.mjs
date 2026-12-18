import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Planner, schedule, distance } from '../src/planner.mjs';
import { StubDB, StubZones, TABLES, extras, hunter } from './fixtures/world.mjs';

const planner = () => new Planner(new StubDB(TABLES), new StubZones(), extras);
const brief = (over) => planner().dungeonBrief('Bear Den', hunter(over));
const legs = r => [...new Set(r.steps.map(s => s.leg))];
const leg = (r, name) => r.steps.filter(s => s.leg === name);

test('the route starts where the player stands', () => {
  const r = brief();
  const before = leg(r, 'Before you go');
  assert.equal(before[0].wp.m, 2000, 'first stop is in Redrock, where the player is');
  // All Redrock stops come together, before any Greenvale stop.
  const maps = before.filter(s => s.wp).map(s => s.wp.m);
  assert.deepEqual(maps, [...maps].sort((a, b) => (a === 2000 ? 0 : 1) - (b === 2000 ? 0 : 1)));
  // Standing in Greenvale instead puts Greenvale first.
  const r2 = brief({ map: 1000, x: 0.4, y: 0.2 });
  assert.equal(leg(r2, 'Before you go')[0].wp.m, 1000);
});

test('nearest first on the same map', () => {
  const p = planner();
  const ch = hunter();
  p.use(ch);
  const steps = [23, 24].flatMap(id => p.stepsForQuest(p.quest(id), ch).steps);
  const out = schedule(steps, new Map(), { m: 2000, x: 0.5, y: 0.5 });
  assert.match(out[0].text, /Near Errand/);
});

test('quests you cannot take yet go to a "Come back at level N" leg', () => {
  const r = brief();
  assert.ok(!leg(r, 'Before you go').some(s => /Pouches/.test(s.text)), 'no Pouches before the run at 54');
  const later = leg(r, 'Come back at level 55');
  assert.ok(later.length > 1);
  assert.deepEqual(later[0].done, { t: 'level', n: 55 });
  assert.ok(later.some(s => /Pouches/.test(s.text)));
  assert.equal(r.quests.find(q => q.name === 'Pouches').lockedUntil, 55);
  // At 55 the same quest is part of the normal prep.
  const r55 = brief({ level: 55 });
  assert.ok(leg(r55, 'Before you go').some(s => /Pouches/.test(s.text)));
  assert.ok(!legs(r55).some(l => /Come back/.test(l)));
});

test('a repeat of the same quest is collapsed with a note', () => {
  const r = brief({ level: 55 });
  assert.equal(r.steps.filter(s => /Pick up "Pouches"/.test(s.text)).length, 1);
  assert.ok(r.notes.some(n => /second time/.test(n)));
});

test('an item that starts a quest and is its objective is listed once', () => {
  const r = brief();
  const charm = r.steps.filter(s => /Lost Charm/.test(s.text));
  assert.equal(charm.length, 2, charm.map(s => s.text).join(' | ')); // get it (starts the quest), hand it in
  assert.match(charm[0].text, /to start "Lost Charm"/);
  assert.equal(charm[0].leg, 'Bear Den');
});

test('a quest with no giver or ender becomes one optional step inside the dungeon', () => {
  const r = brief();
  const ft = r.steps.filter(s => /Feeding Time/.test(s.text));
  assert.equal(ft.length, 1);
  assert.match(ft[0].text, /^Optional: look out for "Feeding Time" inside Bear Den/);
  assert.equal(ft[0].leg, 'Bear Den');
  assert.ok(r.dataGaps.some(g => /Feeding Time/.test(g)));
});

test('finished quests: hand-ins on the route join the plan, the rest are listed', () => {
  const r = brief();
  assert.deepEqual(r.handInsAdded, ['Ready Here']);
  assert.ok(r.steps.some(s => /Hand in "Ready Here"/.test(s.text)));
  assert.ok(r.alsoReady.some(x => /Ready Far/.test(x)));
});

test('"hand in my finished quests" plans every hand-in', () => {
  const r = planner().turnIns(hunter());
  assert.deepEqual(r.steps.map(s => s.q).sort(), [17, 18]);
});

test('reputation gates keep a quest out and say why', () => {
  const r = brief();
  assert.ok(!r.steps.some(s => /Rep Gated/.test(s.text)));
  assert.ok(r.notes.some(n => /Rep Gated: needs Friendly with Bear Clan/.test(n)));
  const ok = brief({ reps: [{ id: 500, name: 'Bear Clan', value: 3500 }] });
  assert.ok(ok.steps.some(s => /Rep Gated/.test(s.text)));
});

test("faction corrections change the quest giver for this character's faction", () => {
  const horde = planner().resolveQuest(20, hunter());
  assert.match(horde.steps[0].text, /Horde Giver/);
  const ally = planner().resolveQuest(20, hunter({ faction: 'Alliance' }));
  assert.match(ally.steps[0].text, /Alliance Giver/);
});

test('item sources use drop rates and prefer the planned dungeon', () => {
  const p = planner();
  p.use(hunter());
  const src = p.itemSources(5003, 2);
  assert.equal(src.sources[0].name, 'Old Wolf');
  assert.match(p.sourceText(src.sources[0]), /40% drop/);
});

test('a level gate sits right before the quest it gates, not at the top', () => {
  const r = planner().resolveQuest(22, hunter());
  const i = r.steps.findIndex(s => s.done.t === 'level');
  assert.ok(i > 0, 'not first');
  assert.match(r.steps[i + 1].text, /Gated Goal/);
  assert.ok(r.steps.slice(0, i).some(s => /Pelts/.test(s.text)), 'Pelts first');
});

test('stops at the same NPC are merged using who you talk to', () => {
  const r = brief();
  const at = r.steps.find(s => s.text.startsWith('At Rexar'));
  assert.ok(at, r.steps.map(s => s.text).join('\n'));
  assert.match(at.text, /hand in "Prep Chain", then pick up "After Prep"/);
  assert.equal(at.done.t, 'all');
});

test('dungeon entrance step ticks itself when you get there', () => {
  const r = brief();
  const enter = r.steps.find(s => s.kind === 'enter');
  assert.equal(enter.done.t, 'near');
  assert.equal(enter.done.inst, 'Bear Den');
  assert.equal(enter.leg, 'Bear Den');
});

test('steps carry their prerequisites for the in-game closer-step hint', () => {
  const r = brief();
  const kill = r.steps.find(s => /Withermaw/.test(s.text) && s.q === 16);
  assert.deepEqual(kill.pre, [15]);
});

test('without a recorded flight network, travel hints fall back to known flight point names', () => {
  const r = brief({ taxi: ['Bear Post, Greenvale'] });
  const first = r.steps.find(s => s.zone === 'Greenvale');
  assert.equal(first.travel, 'Fly to Bear Post, Greenvale');
  assert.match(first.why, /^Travel: you know the Bear Post, Greenvale flight point/);
  assert.ok(!r.steps.some(s => s.zone === 'Redrock' && s.travel), 'no hint where you already are');
});

test('with world map data, the nearest zone comes next', () => {
  const world = { 1000: { c: 1, ax: 0, ay: 0, bx: 1000, by: 1000 }, 2000: { c: 1, ax: 5000, ay: 0, bx: 6000, by: 1000 }, 3000: { c: 1, ax: 1000, ay: 0, bx: 2000, by: 1000 } };
  assert.ok(distance({ m: 1000, x: 0.5, y: 0.5 }, { m: 3000, x: 0.5, y: 0.5 }, world) < distance({ m: 1000, x: 0.5, y: 0.5 }, { m: 2000, x: 0.5, y: 0.5 }, world));
  const steps = [
    { id: 'a', q: 1, kind: 'start', wp: { m: 2000, x: 0.5, y: 0.5 } },
    { id: 'b', q: 2, kind: 'start', wp: { m: 2000, x: 0.6, y: 0.5 } },
    { id: 'c', q: 3, kind: 'start', wp: { m: 3000, x: 0.5, y: 0.5 } },
  ];
  const out = schedule(steps, new Map(), { m: 1000, x: 0.9, y: 0.5 }, world);
  assert.equal(out[0].id, 'c', 'Capital is next door; Redrock is far even though it has more stops');
});
