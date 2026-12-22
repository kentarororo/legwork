// The fit check: a plan against the tool that plays it for this player (src/fit.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fitSteps, fitPlan, playerSetup, ticksIn, stopKind } from '../src/fit.mjs';

const POLESTAR = { player: 'polestar', name: 'Polestar', installed: true, lfg: true, maps: true };
const CARD = { player: 'card', name: "Legwork's own step card", installed: true, card: true, pathlab: true, lfg: true, maps: true };
const wp = { m: 1448, x: 0.5, y: 0.5 };

test('Each tool ticks what it watches: the same step can tick in one and wait for a click in the other', () => {
  const both = [
    { text: 'Pick up "A"', done: { t: 'quest_accepted', id: 1 } }, { text: 'Do "A"', done: { t: 'quest_ready', id: 1 } }, { text: 'Hand in "A"', done: { t: 'quest_done', id: 1 } },
    { text: 'Get 5 Pelts', done: { t: 'item', id: 9, n: 5 } }, { text: 'Equip Hat', done: { t: 'gear', id: 9 } }, { text: 'Kill Rend', done: { t: 'boss', name: 'Rend' } },
    { text: 'Reach level 58', done: { t: 'level', n: 58 } }, { text: 'Go to Everlook', done: { t: 'zone', map: 1452, name: 'Everlook' } },
    { text: 'Go to the cave', wp, done: { t: 'near', m: 1448, x: 0.5, y: 0.5 } }, { text: 'Sell your junk', done: { t: 'visit', w: 'merchant' } },
    { text: 'RXP 54: Fly to Felwood', done: { t: 'manual' } }, { text: 'Get the Everlook flight path', done: { t: 'fp', name: 'Everlook' } },
    { text: 'Kill 8 Furbolg (for "A")', done: { t: 'objective', id: 1, n: 1, ob: { k: 'kill', id: 7, name: 'Furbolg' } } },
    { text: 'Reach Neutral with Timbermaw Hold.', done: { t: 'rep', id: 576, n: 0 } },
  ];
  for (const st of both) { assert.ok(ticksIn(st, 'polestar'), `Polestar: ${st.text}`); assert.ok(ticksIn(st, 'card'), `card: ${st.text}`); }
  // Only Legwork's card: one line of a quest nobody named, a boat ride, a faction with no name.
  for (const st of [{ text: 'Do the thing', done: { t: 'objective', id: 1, n: 2 } }, { text: 'Take the boat', done: { t: 'continent', c: 1 } }, { text: 'Earn rep', done: { t: 'rep', id: 576, n: 0 } },
    { text: 'Both', done: { t: 'all', of: [{ t: 'item', id: 1 }, { t: 'continent', c: 0 }] } }]) {
    assert.ok(!ticksIn(st, 'polestar'), `Polestar waits: ${st.text}`); assert.ok(ticksIn(st, 'card'), `card ticks: ${st.text}`);
  }
  // Only Polestar: a Hearthstone step written as plain text.
  const hs = { text: 'Hearth to Winterspring', done: { t: 'manual' } };
  assert.ok(ticksIn(hs, 'polestar') && !ticksIn(hs, 'card'));
  // Neither: a step only the player can judge.
  const talk = { text: 'Decide which reward you want', done: { t: 'manual' } };
  assert.ok(!ticksIn(talk, 'polestar') && !ticksIn(talk, 'card'));
  assert.equal(stopKind({ text: 'RXP 53: Vizzie: sell junk', done: { t: 'manual' } }), null, 'a label with a name in front is the addon\'s business');
  assert.equal(stopKind({ text: 'Train new spells', done: { t: 'manual' } }), 'trainer');
});

test('fitSteps fills in what a quest line is about and a faction\'s name, from the game\'s data', () => {
  const planner = {
    questPlaces: id => (id === 5096 ? { objectives: [{ ob: { k: 'kill', id: 10822, name: 'Warlord Thresh\'jin' } }, { ob: { k: 'item', id: 12813, name: 'Flask of Mystery Goo' } }, {}] } : null),
    repValue: (ch, id) => (id === 576 ? { name: 'Timbermaw Hold', value: -3000 } : null),
  };
  const list = [
    { text: 'a', done: { t: 'objective', id: 5096, n: 1 } }, { text: 'b', done: { t: 'objective', id: 5096, n: 2 } }, { text: 'c', done: { t: 'objective', id: 5096, n: 3 } },
    { text: 'd', done: { t: 'objective', id: 1, n: 1 } }, { text: 'e', done: { t: 'rep', id: 576, n: 0 } },
    { text: 'f', done: { t: 'all', of: [{ t: 'objective', id: 5096, n: 2 }, { t: 'level', n: 55 }] } },
    { text: 'g', done: { t: 'objective', id: 5096, n: 1, ob: { k: 'kill', name: 'Someone else' } } },
  ];
  assert.equal(fitSteps(list, planner, {}), 4);
  assert.deepEqual(list[0].done.ob, { k: 'kill', id: 10822, name: 'Warlord Thresh\'jin' });
  assert.deepEqual(list[1].done.ob, { k: 'item', id: 12813, name: 'Flask of Mystery Goo' });
  assert.equal(list[2].done.ob, undefined, 'a line the data doesn\'t describe is left alone');
  assert.equal(list[3].done.ob, undefined);
  assert.equal(list[4].done.name, 'Timbermaw Hold');
  assert.equal(list[5].done.of[0].ob.k, 'item');
  assert.equal(list[6].done.ob.name, 'Someone else', 'what the plan already says is kept');
  assert.deepEqual(list.map(st => ticksIn(st, 'polestar')), [true, true, false, false, true, true, true]);
  assert.equal(fitSteps([{ text: 'x', done: { t: 'objective', id: 5096, n: 1 } }], { questPlaces: () => { throw new Error('bad data'); } }), 0, 'bad data never stops a save');
});

test('fitPlan: how the plan plays in this player\'s tool, and a hand-written plan that stalls there is sent back', () => {
  const good = [{ text: 'Pick up "A"', done: { t: 'quest_accepted', id: 1 } }, { text: 'Kill 8 Furbolg', done: { t: 'objective', id: 1, n: 1, ob: { k: 'kill', name: 'Furbolg' } } }, { text: 'Hand in "A"', done: { t: 'quest_done', id: 1 } }];
  const f = fitPlan(good, POLESTAR);
  assert.deepEqual([f.tool, f.ticks, f.clicks, f.must, f.should], ['Polestar', 3, [], [], []]);
  assert.deepEqual(f.out, { playsIn: 'Polestar', ticksByItself: '3 of 3 steps', waitsForAClick: undefined, noArrow: undefined, notes: undefined });
  // Four of six steps only Legwork's card would tick: in Polestar the guide stalls, so it is a must-fix.
  const stall = [...good, ...[1, 2, 3, 4].map(n => ({ text: `Line ${n}`, done: { t: 'objective', id: 2, n } }))];
  const p = fitPlan(stall, POLESTAR);
  assert.deepEqual(p.lost, [4, 5, 6, 7]);
  assert.equal(p.must.length, 1); assert.match(p.must[0], /play in Polestar\. 4 steps \(4, 5, 6, 7\) would tick by themselves elsewhere but wait for a click there/);
  assert.equal(p.out.waitsForAClick, '4, 5, 6, 7');
  // The same plan for a player who set Polestar to Not used: Legwork's card ticks them all.
  const c = fitPlan(stall, CARD);
  assert.deepEqual([c.tool, c.clicks.length, c.must.length], ["Legwork's own step card", 0, 0]);
  assert.match(c.out.notes[0], /PathLab draws the way/);
  // One stray step is advice, not a refusal.
  const one = fitPlan([...good, { text: 'Take the boat', done: { t: 'continent', c: 1 } }], POLESTAR);
  assert.equal(one.must.length, 0); assert.match(one.should[0], /1 step \(4\) would tick by itself elsewhere but waits for a click there/);
  // Legwork's own arrow only knows the step's own place.
  const blind = fitPlan([1, 2, 3, 4].map(n => ({ text: `Talk to NPC ${n}`, done: { t: 'manual' } })), { ...CARD, pathlab: false });
  assert.match(blind.should[0], /4 steps have none \(1, 2, 3, 4\)/); assert.match(blind.out.notes[0], /Legwork's own arrow points/);
  assert.equal(fitPlan([1, 2, 3, 4].map(n => ({ text: `Hand in ${n}`, done: { t: 'quest_done', id: n } })), POLESTAR).blind.length, 0, 'Polestar finds a quest\'s people from its own data');
  // The player's own setup: no LFG Forever, no Dungeon Maps, Polestar not in the folder yet, the card switched off.
  const run = [{ text: 'Kill Rend', inst: 'Upper Blackrock Spire', done: { t: 'boss', name: 'Rend' } }];
  const bare = fitPlan(run, { ...POLESTAR, installed: false, lfg: false, maps: false });
  assert.equal(bare.out.notes.length, 3);
  assert.match(bare.out.notes.join(' '), /Polestar isn't in the game's AddOns folder yet.*without LFG Forever.*no map inside the dungeon/);
  assert.match(fitPlan(run, { ...CARD, card: false, name: "the Guides tab's step list" }).out.notes[0], /step card is switched off/);
});

test('playerSetup reads the tool from the player\'s Not used list, switches and AddOns folder', () => {
  const addons = fs.mkdtempSync(path.join(os.tmpdir(), 'lw-fit-'));
  for (const f of ['Polestar', 'Pathlab', 'LFGForever']) fs.mkdirSync(path.join(addons, f));
  const a = playerSetup({ addonsDir: addons });
  assert.deepEqual([a.player, a.name, a.installed, a.lfg, a.maps, a.pathlab], ['polestar', 'Polestar', true, true, false, false]);
  const b = playerSetup({ unused: new Set(['Polestar']), addonsDir: addons });
  assert.deepEqual([b.player, b.name, b.card, b.pathlab], ['card', "Legwork's own step card", true, true]);
  const c = playerSetup({ unused: new Set(['Polestar', 'Pathlab', 'LFGForever']), settings: { owncard: false }, addonsDir: addons });
  assert.deepEqual([c.name, c.card, c.pathlab, c.lfg], ["the Guides tab's step list", false, false, false]);
  assert.equal(playerSetup({ addonsDir: path.join(addons, 'none') }).installed, false);
});
