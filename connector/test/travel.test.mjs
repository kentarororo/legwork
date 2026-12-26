import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addTravel, bestWay, ISLE, groundSpeed, nearestFlightPoint, toWorld, toZone, SPEED } from '../src/travel.mjs';

// Invented continent 1: three 2000-yard zones in a row (west to east), and continent 0 far away.
const world = {
  10: { c: 1, ax: 0, ay: 0, bx: 2000, by: 2000 },
  11: { c: 1, ax: 2000, ay: 0, bx: 4000, by: 2000 },
  12: { c: 1, ax: 8000, ay: 0, bx: 10000, by: 2000 },
  20: { c: 0, ax: 0, ay: 0, bx: 2000, by: 2000 },
};
const nodes = { 1: { n: 'West Camp, Westzone', c: 1, x: 300, y: 1000 }, 2: { n: 'Far Post, Farzone', c: 1, x: 9000, y: 1000 }, 3: { n: 'Unfound Hold, Midzone', c: 1, x: 3000, y: 1000 } };
const ch = over => ({ level: 50, skills: [{ name: 'Riding', rank: 75 }], world, taxiNodes: nodes, taxiIds: [1, 2], taxi: [], flightTimes: {},
  pos: { c: 1, x: 400, y: 1000 }, time: 1000, ...over });
const step = (id, m, x, y) => ({ id, kind: 'start', leg: 'Go', text: id, wp: { m, x, y } });

test('ground speed comes from Riding', () => {
  assert.equal(groundSpeed({ skills: [] , level: 10 }), SPEED.run);
  assert.equal(groundSpeed({ skills: [{ name: 'Riding', rank: 75 }] }), SPEED.mount60);
  assert.equal(groundSpeed({ skills: [{ name: 'Riding', rank: 150 }] }), SPEED.mount100);
});

test('world and zone positions convert both ways', () => {
  const w = toWorld({ m: 11, x: 0.5, y: 0.25 }, world);
  assert.deepEqual(w, { c: 1, x: 3000, y: 500 });
  const z = toZone(w, world);
  assert.equal(z.m, 11); assert.equal(z.x, 0.5); assert.equal(z.y, 0.25);
});

test('a long trip flies between known flight points; a short one does not', () => {
  const steps = [step('near', 10, 0.3, 0.5), step('far', 12, 0.5, 0.5)];
  const r = addTravel(steps, ch());
  assert.equal(r.mode, 'recorded');
  assert.deepEqual(steps.map(s => s.id.split('-')[0]), ['near', 'fly', 'far']);
  const fly = steps[1];
  assert.equal(fly.text, 'Fly from West Camp, Westzone to Far Post, Farzone');
  assert.equal(fly.wp.m, 10, 'arrow points at the flight master you leave from');
  assert.equal(fly.done.t, 'near'); assert.equal(fly.done.m, 12, 'ticks when you land');
  assert.match(fly.why, /in the air, about \d+ min door to door instead of about \d+ min over land/);
});

test('unknown flight points are never used', () => {
  const steps = [step('mid', 11, 0.05, 0.5)]; // the Unfound Hold (not found yet) would be nearer
  addTravel(steps, ch({ pos: { c: 1, x: 9000, y: 1000 } }));
  const fly = steps.find(s => s.mode === 'fly');
  assert.ok(fly, 'still flies');
  assert.doesNotMatch(fly.text, /Unfound/);
});

test("learned flight times beat estimates", () => {
  const ctx = { nodes: Object.entries(nodes).filter(([id]) => id !== '3').map(([id, n]) => ({ id, ...n })), speed: SPEED.mount60, learned: { '1>2': 75 }, hearth: null };
  const w = bestWay({ c: 1, x: 400, y: 1000 }, { c: 1, x: 9000, y: 1100 }, ctx);
  assert.equal(w.mode, 'fly'); assert.equal(w.flight.t, 75); assert.ok(w.flight.learned);
});

test('the Hearthstone is used when it is ready and lands near the next stop, and only once an hour', () => {
  const hearthPos = { name: 'Far Post', c: 1, wx: 9100, wy: 1000 };
  const steps = [step('far1', 12, 0.55, 0.5), step('back', 10, 0.3, 0.5), step('far2', 12, 0.6, 0.5)];
  addTravel(steps, ch({ hearthPos, hearthReady: 1000 }));
  assert.equal(steps.filter(s => s.mode === 'hearth').length, 1);
  assert.equal(steps[0].mode, 'hearth');
  assert.match(steps[0].text, /Use your Hearthstone \(Far Post\)/);
  const cooling = [step('far1', 12, 0.55, 0.5)];
  addTravel(cooling, ch({ hearthPos, hearthReady: 1000 + 3000 }));
  assert.ok(!cooling.some(s => s.mode === 'hearth'), 'on cooldown: fly instead');
  assert.ok(cooling.some(s => s.mode === 'fly'));
});

test('another continent gets a boat or zeppelin step that ticks on arrival', () => {
  const steps = [step('ek', 20, 0.5, 0.5)];
  addTravel(steps, ch());
  assert.equal(steps[0].mode, 'cross');
  assert.match(steps[0].text, /^Travel to Eastern Kingdoms: /);
  for (const [faction, way] of [['Horde', /zeppelin to Undercity.+Orgrimmar/], ['Alliance', /boat from Theramore/]]) {
    const own = [step('ek', 20, 0.5, 0.5)];
    addTravel(own, ch({ faction }));
    assert.match(own[0].text, way, 'names the line for ' + faction);
  }
  assert.deepEqual(steps[0].done, { t: 'continent', c: 0 });
});

test('no flight network and no world map: nothing is invented', () => {
  const steps = [step('far', 12, 0.5, 0.5)];
  const r = addTravel(steps, ch({ world: null }));
  assert.equal(r.added, 0); assert.equal(steps.length, 1);
});

test("RestedXP's flight times are read from the player's own install and used after their own timings", async () => {
  const fs = await import('fs'); const os = await import('os'); const path = await import('path');
  const { loadRxpFlightTimes } = await import('../src/extras.mjs');
  const addons = fs.mkdtempSync(path.join(os.tmpdir(), 'legwork-rxp-'));
  const dir = path.join(addons, 'RXPGuides', 'DB', 'forever');
  fs.mkdirSync(dir, { recursive: true });
  // Invented numbers in the same shape: [from] = { [to] = seconds, name = "..." }
  fs.writeFileSync(path.join(dir, 'flightData.lua'), 'local _,addon = ...\nif addon.game ~= "FOREVER" then return end\naddon.FPDB = {\n ["Horde"] = { [1] = { [2] = 99, ["name"] = "West Camp" } },\n ["Alliance"] = {},\n}\n');
  const rxp = loadRxpFlightTimes(addons);
  assert.equal(rxp.Horde['1>2'], 99);
  assert.equal(loadRxpFlightTimes(path.join(addons, 'nothing')), null);
  const steps = [step('far', 12, 0.5, 0.5)];
  addTravel(steps, ch(), { rxpTimes: rxp.Horde });
  assert.match(steps[0].why, /^About 2 min in the air \(RestedXP's timing\)/);
  const own = [step('far', 12, 0.5, 0.5)];
  addTravel(own, ch({ flightTimes: { '1>2': 70 } }), { rxpTimes: rxp.Horde });
  assert.match(own[0].why, /\(your own timing\)/);
});

test('a hand-written "Fly to X" step points at the known flight master nearest the step before it', () => {
  const wp = nearestFlightPoint(ch(), { m: 12, x: 0.6, y: 0.5 });
  assert.equal(wp.m, 12); assert.match(wp.title, /Far Post flight master/);
  const here = nearestFlightPoint(ch(), null); // no step before: from where the player stands
  assert.equal(here.m, 10); assert.match(here.title, /West Camp/);
  assert.equal(nearestFlightPoint({ ...ch(), world: null }, null), null, 'no map data, no arrow');
});

test('Zephras Isle: the skyboat of your side, there and back, and the way to its dock first', () => {
  const isle = (id, x) => ({ id, kind: 'start', leg: 'Zephras Isle', wp: { m: ISLE, x, y: 0.5 }, done: { t: 'manual' } });
  const world = { ...ch().world, 1412: { c: 1, ax: 5000, ay: 1000, bx: 4000, by: 0 } };
  const at = { ...ch({ world, faction: 'Horde' }), map: 20 };
  const steps = [isle('a', 0.5), isle('b', 0.6), step('home', 10, 0.5, 0.5)];
  addTravel(steps, { ...at, pos: { c: 0, x: 0, y: 0 } });
  const boats = steps.filter(s => s.mode === 'boat');
  assert.equal(boats.length, 2); assert.match(boats[0].text, /^Take the skyboat to Zephras Isle$/); assert.match(boats[1].text, /to Mulgore/);
  assert.equal(steps[0].mode, 'cross', 'to Kalimdor first'); assert.match(steps[1].text, /cliff dock northwest of Thunder Bluff in Mulgore/); assert.equal(steps[1].wp.m, 1412); assert.equal(steps[steps.indexOf(boats[0]) + 1].id, 'a');
  assert.ok(steps.every(s => s.kind !== 'boat'));
  const there = [isle('a', 0.5)]; addTravel(there, { ...at, map: ISLE }); assert.equal(there.length, 1, 'already on the island');
  const blind = [isle('a', 0.5)]; addTravel(blind, { map: 1420, faction: 'Alliance' }); assert.match(blind[0].text, /Dalaran/);
});
