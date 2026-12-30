// Gear, gold and dungeon pieces on made-up data (no game files needed).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { loadAuctionator, loadPolestarItems, Prices } from '../src/addons.mjs';
import { writeAuctionator } from './helpers.mjs';
import { Gold, paceFrom, money } from '../src/gold.mjs';
import { Gear, bonusStats, hitText, percents, roleFor, score, weighing, WEIGHTS } from '../src/gear.mjs';
import { bossesFor } from '../src/bosses.mjs';
import { Planner } from '../src/planner.mjs';

const stubPlanner = names => ({ db: { name: (_, id) => names[id], item: () => ({ vendors: [1] }) } });

test('Auctionator prices: realm pick, freshness, stale flag', () => {
  const game = fs.mkdtempSync(path.join(os.tmpdir(), 'lw-auc-'));
  writeAuctionator(game, 'Realm Horde', { 2589: { price: 120 }, 4306: { price: 900, age: 5, seen: 1 } }, { 2589: 13 });
  const auc = loadAuctionator(game);
  const pr = new Prices(auc, { realm: 'Realm', faction: 'Horde' });
  assert.equal(pr.realmKey, 'Realm Horde');
  assert.equal(pr.get(2589).price, 120);
  assert.equal(pr.get(4306).ageDays, 5);
  assert.equal(pr.vendorPrice(2589), 13);
  const f = pr.freshness();
  assert.equal(f.ok, true); assert.equal(f.ageDays, 0); assert.equal(f.stale, false);
  assert.equal(new Prices(null, {}).freshness().ok, false);
});

test('Auctionator prices split over several blocks, as on Forever: all read, a cut-off block keeps what came before (#5)', () => {
  const game = fs.mkdtempSync(path.join(os.tmpdir(), 'lw-auc-'));
  const items = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [1000 + i, { price: 100 + i }]));
  writeAuctionator(game, 'PvP Horde', items, {}, { parts: 3 });
  const pr = new Prices(loadAuctionator(game), { realm: 'Realm', faction: 'Horde' });
  assert.equal(pr.realmKey, 'PvP Horde');
  assert.equal(pr.freshness().items, 30);
  assert.deepEqual([1000, 1001, 1002, 1029].map(i => pr.get(i).price), [100, 101, 102, 129], 'one from each block, and the last');
  assert.doesNotMatch(pr.freshness().text, /couldn't be read/);

  writeAuctionator(game, 'PvP Horde', items, {}, { parts: 3, cut: 40 });
  const cut = new Prices(loadAuctionator(game), { realm: 'Realm', faction: 'Horde' });
  const n = cut.freshness().items;
  assert.ok(n >= 21 && n < 30, `${n} items: the whole blocks and the start of the cut one`);
  assert.equal(cut.get(1000).price, 100);
  assert.match(cut.freshness().text, new RegExp(`couldn't be read \\(${30 - n} items\\)`));
});

test('Auctionator prices: with several rulesets for a faction, the newest scan is used', () => {
  const day = d => new Map([['1', { m: 5, h: { [d]: 5 }, a: { [d]: 1 } }]]);
  const pr = new Prices({ realms: { 'Normal Horde': day(100), 'PvP Horde': day(200), 'PvP Alliance': day(300) }, vendor: new Map() }, { realm: 'Realm', faction: 'Horde' });
  assert.equal(pr.realmKey, 'PvP Horde');
});

// Gear with made-up items: { id: { name, class, subClass, inv, st } }.
function gearWith(items) {
  const pole = { size: 0, drops: new Map(), get: () => null };
  const g = new Gear({ db: { item: id => items[id] ? { ...items[id], requiredLevel: 1 } : null, name: (_, id) => items[id]?.name, ids: () => [] } }, {}, pole);
  g.info = id => items[id] && { group: items[id].group, st: items[id].st, cls: items[id].class, sub: items[id].subClass, inv: items[id].inv, req: 1 };
  return g;
}
const hunter = over => ({ classFile: 'HUNTER', level: 60, skills: [], bags: new Map(), bank: new Map(), ...over });

test('Gear: a two-hander is weighed against both hands, and better pieces you own come first (#5)', () => {
  const g = gearWith({ 50: { name: 'Bag Helm', class: 4, subClass: 2, group: 'head', st: { agi: 30 } }, 51: { name: 'Worse Helm', class: 4, subClass: 2, group: 'head', st: { agi: 1 } } });
  const eq = { 1: { id: 1, name: 'Old Helm', group: 'head', score: 5 }, 16: { id: 2, name: 'Axe', group: 'onehand', score: 20 }, 17: { id: 3, name: 'Dagger', group: 'onehand', score: 15 } };
  const both = g.replaces(eq, 'twohand');
  assert.deepEqual([both.score, both.name], [35, 'Axe + Dagger']);
  assert.match(both.note, /put away Dagger/);
  assert.equal(g.replaces({ 16: { id: 9, name: 'Polearm', group: 'twohand', score: 40 } }, 'offhand').score, 40, 'an off-hand means giving up the two-hander');
  const r = g.owned({ ...g.weigh(hunter({ bags: new Map([[50, 1], [51, 1], [1, 1]]) }), { weights: { agi: 1 } }), eq });
  assert.deepEqual(r.list.map(x => [x.name, x.where, x.replaces]), [['Bag Helm', 'in your bags', 'Old Helm']]);
  assert.equal(g.owned({ ...g.weigh(hunter({ bank: new Map([[50, 1]]) }), { weights: { agi: 1 } }), eq }).list[0].where, 'in your bank');
});

test('Gear: "train it first" only when the skill list could have named it (#5)', () => {
  const g = gearWith({});
  const mail = ch => g.canUse(ch, {}, 4, 3);
  assert.equal(mail(hunter({ skills: [{ name: 'Skinning' }, { name: 'Bows' }] })).train, undefined, 'no armour skills in the list at all');
  assert.equal(mail(hunter({ skills: [{ name: 'Leather' }, { name: 'Cloth' }] })).train, 'Mail');
});

test('Gold: sell list and craft profit use the prices', () => {
  const game = fs.mkdtempSync(path.join(os.tmpdir(), 'lw-auc-'));
  writeAuctionator(game, 'Realm Horde', { 2589: { price: 120 }, 2996: { price: 400 }, 9999: { price: 10 } }, { 9999: 9 });
  const pr = new Prices(loadAuctionator(game), { realm: 'Realm', faction: 'Horde' });
  const gold = new Gold(stubPlanner({ 2589: 'Linen Cloth', 2996: 'Bolt of Linen Cloth', 9999: 'Junk' }), pr);
  const sell = gold.sell({ bags: new Map([[2589, 20], [9999, 5]]) });
  assert.deepEqual(sell.map(x => x.name), ['Linen Cloth'], 'items barely over vendor price stay out');
  assert.equal(sell[0].total, 2400);
  const c = gold.craft({}, { Tailoring: [{ item: 2996, n: 1, c: 'optimal', reagents: [{ id: 2589, n: 2 }] }] });
  assert.equal(c.profits[0].recipe, 'Bolt of Linen Cloth');
  assert.equal(c.profits[0].profitCopper, Math.round(400 * 0.95 - 240));
  assert.equal(c.skillUps[0].profession, 'Tailoring');
  assert.equal(money(12345), '1g 23s'); assert.equal(money(345), '3s 45c');
});

test('Farming: few kills give no gold per hour, a lucky drop is weighed with the known chance, bosses are no farm', () => {
  const names = { 1: { name: 'Ghoul', maxLevel: 58 }, 2: { name: 'Baroness Anastari', maxLevel: 60, rank: 1 }, 3: { name: 'Big One', maxLevel: 60, rank: 3 } };
  const p = { db: { npc: id => names[id], name: (e, id) => (e === 'Item' ? `Item ${id}` : names[id]?.name) }, x: { drops: { rate: (i, n) => (i === 7 && n === 1 ? 5 : null) } }, placeText: () => '', where: () => ({ spawns: 4 }) };
  const pr = { get: id => (id === 7 ? { price: 200000, ageDays: 0 } : null), vendorPrice: () => 0 };
  const g = new Gold(p, pr), of = r => g.farm({ level: 60 }, { 1: r })[0];
  const lucky = of({ kills: 5, items: { 7: 2 }, copper: 0 }); // looked like 40%
  assert.equal(lucky.perHour, undefined); assert.match(lucky.sample, /only 5 kills: too few/);
  assert.ok(lucky.perKillCopper < 200000 * 0.09, `${lucky.perKillCopper}`);
  const some = of({ kills: 30, items: { 7: 2 }, timed: 25, secs: 25 * 60 });
  assert.match(some.pace, /^44 kills an hour, all that respawn \(4 of them\)/); // 60 timed, but only four spawns
  assert.match(some.sample, /from 30 kills, so rough/);
  p.where = () => ({ spawns: 40 });
  assert.match(of({ kills: 30, items: { 7: 2 }, timed: 25, secs: 25 * 120 }).pace, /^30 kills an hour, timed from your own kills/);
  assert.match(of({ kills: 90, items: { 7: 4 } }).pace, /a guess/);
  assert.deepEqual(g.farm({ level: 60 }, { 2: { kills: 30, items: { 7: 3 } }, 3: { kills: 30, items: { 7: 3 } } }), []);
  // What a quest will take is not for sale.
  assert.equal(g.sell({ bags: new Map([[7, 5]]) }, 12, new Map([[7, { n: 4 }]]))[0].count, 1);
  assert.deepEqual(g.sell({ bags: new Map([[7, 4]]) }, 12, new Map([[7, { n: 4 }]])), []);
});

test('Gathering pace from the play log', () => {
  const rows = []; let t = 1000;
  for (let i = 0; i < 40; i++) { rows.push({ e: 'gather', m: 1447, t }); t += 60; }
  const p = paceFrom(rows);
  assert.equal(p.nodes[1447].perHour, 60);
});

test('Role: talents decide, Settings wins', () => {
  const ch = { classFile: 'PALADIN', raw: { talents: [{ name: 'Holy', n: 21 }, { name: 'Protection', n: 5 }] } };
  assert.equal(roleFor(ch).role, 'healer');
  assert.equal(roleFor(ch, 'tank').role, 'tank');
  assert.equal(roleFor({ classFile: 'HUNTER', raw: {} }).role, 'ranged');
  assert.ok(score({ agi: 10 }, WEIGHTS.ranged) > score({ int: 10 }, WEIGHTS.ranged));
});

test('Dungeon: shipped boss order, names as Questie spells them', () => {
  assert.equal(bossesFor('Scarlet Monastery').bosses[0], 'Interrogator Vishas');
  assert.ok(bossesFor('The Stockade'));
  assert.ok(bossesFor('The Temple of Atal\'Hakkar'));
  assert.equal(bossesFor('Blackmaw Hold'), null);
});

test('Dungeon route: quest steps land after the boss they need', () => {
  const bosses = [{ boss: 'A', text: 'Kill A' }, { boss: 'B', text: 'Kill B' }];
  const steps = [{ text: 'Trash quest', tg: ['Scarlet Monk'] }, { text: 'Get B head', tg: ['B'] }];
  const out = Planner.prototype.interleave.call({}, bosses, steps);
  assert.deepEqual(out.map(s => s.text), ['Trash quest', 'Kill A', 'Kill B', 'Get B head']);
  assert.match(out[2].why, /Your quest needs it: Get B head/);
});

// ---------- one unit, simulated weights, hit cap, sets, "this or that" (#6) ----------
// A level 60 melee hunter's belt question: what they wear, read by the game (rating), against an item from the data (percent).
function shelf(cacheItems = {}, poleItems = {}, names = {}) {
  const all = { ...cacheItems, ...poleItems };
  const db = { item: id => all[id] && { name: names[id] || `Item ${id}`, class: all[id].cls ?? 4, subClass: all[id].sub ?? 2, requiredLevel: 55 }, name: (_, id) => names[id], ids: () => Object.keys(all).map(Number), npc: () => null };
  return new Gear({ db, quest: () => null, x: {} }, cacheItems, { drops: new Map(), items: new Map(Object.entries(poleItems).map(([k, v]) => [Number(k), v])) });
}
const belt = (st, more) => ({ loc: 'INVTYPE_WAIST', il: 60, req: 55, cls: 4, sub: 3, st, ...more });
const worn = (s, id, loc, st, more) => ({ s, id, loc, il: 60, st, ...more });

test('Gear: hit and crit from the game are rating, from item data percent; both count the same (#6)', () => {
  assert.deepEqual(percents({ agi: 21, hit: 10, crit: 14 }, 'game'), { agi: 21, hit: 1, crit: 1 });
  assert.deepEqual(percents({ agi: 21, hit: 1, spellHit: 1, spellCrit: 1.5 }, 'Polestar'), { agi: 21, hit: 1, crit: 1.5 });
  assert.deepEqual(percents({ crit: 50 }, 'Polestar'), {}, 'a potion, not gear');
  const g = shelf({ 1: belt({ agi: 21, hit: 10 }), 2: belt({ agi: 24, int: 14 }) }, { 3: { inv: 6, il: 60, req: 55, cls: 4, sub: 3, st: { agi: 21, hit: 1, spellHit: 1 } } });
  const ch = hunter({ raw: { gear: [worn(6, 2, 'INVTYPE_WAIST', { agi: 24, int: 14 })], talents: [{ name: 'Survival', n: 40 }] } });
  const r = g.compare(ch, [1, 2, 3], { role: 'meleehunter' });
  const by = id => r.rows.find(x => x.id === id);
  assert.equal(by(1).points, by(3).points, 'the same belt from two sources');
  assert.ok(Math.abs(by(1).points) <= 3, `a belt with 10 hit rating is about even, not 85 points ahead: ${by(1).points}`);
  assert.match(r.verdict, /Too close to matter/);
  assert.match(r.x.from, /MythicSim/);
});

test('Gear: decimals in the item data are read', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lw-pole-')); fs.mkdirSync(path.join(dir, 'Polestar_ItemDB'));
  fs.writeFileSync(path.join(dir, 'Polestar_ItemDB', 'Forever.lua'), '873\t17 40 35 4 2 10 int20 sp60 hit1.5 spellHit1.5 crit0.5 dmin88 dmax133 speed3700\n7348\t10 25 20 2 4 2 armor53 parry-1\n');
  const p = loadPolestarItems(dir);
  assert.equal(p.items.get(873).st.hit, 1.5); assert.equal(p.items.get(873).st.crit, 0.5); assert.equal(p.items.get(7348).st.parry, -1);
});

test('Gear: past the hit cap more hit is worth nothing, half for a dual wielder', () => {
  const g = shelf({ 1: belt({ agi: 10, hit: 30 }), 2: belt({ agi: 20 }) });
  const at = (hit, extra = []) => g.compare(hunter({ classFile: 'WARRIOR', raw: { combat: { hit }, talents: [{ name: 'Fury', n: 40 }], gear: [worn(6, 2, 'INVTYPE_WAIST', { agi: 20 }), ...extra] } }), [1]);
  assert.equal(at(2).rows[0].hitAfter, 5);
  const free = at(2).rows[0].points, full = at(8).rows[0].points;
  assert.ok(free > 20 && full < 0, `${free} below the cap, ${full} at it`);
  const dual = at(8, [worn(16, 90, 'INVTYPE_WEAPON', {}), worn(17, 91, 'INVTYPE_WEAPON', {})]).rows[0].points;
  assert.ok(dual > full && dual < free);
  assert.match(hitText(at(2).x), /^2% hit of the 8% that never misses against a raid boss.*6% to go/);
  assert.match(hitText(at(9).x), /full, so more hit does nothing/);
});

test('Gear: a set bonus that would go is named and counted', () => {
  const g = shelf({ 1: belt({ agi: 30 }) });
  const set = { 143: { n: 'Devilsaur Armor', b: [{ n: 2, x: 'Improves your chance to hit by 2%.' }] } };
  const legs = worn(7, 71, 'INVTYPE_LEGS', { ap: 46 }, { set: 143 }), waist = worn(6, 72, 'INVTYPE_WAIST', { agi: 20 }, { set: 143 });
  const ch = sets => hunter({ raw: { sets, talents: [{ name: 'Survival', n: 40 }], gear: [legs, waist] } });
  const r = g.compare(ch(set), [1], { role: 'meleehunter' }).rows[0];
  assert.match(r.losesSetBonus, /Devilsaur Armor 2 to 1 pieces: Improves your chance to hit by 2%/);
  assert.ok(r.points < 0, `10 Agility doesn't make up for 2% hit: ${r.points}`);
  assert.match(g.compare(ch({}), [1], { role: 'meleehunter' }).rows[0].losesSetBonus, /aren't read yet/);
  assert.deepEqual(bonusStats('+40 Attack Power.'), { ap: 40 });
  assert.deepEqual(bonusStats('+81 Attack Power when fighting Undead.'), {});
});

test('Gear: melee hunters have their own role; simulated weights only at 60 and only for the build', () => {
  const ch = over => hunter({ raw: { talents: [{ name: 'Survival', n: 40 }] }, ...over });
  assert.equal(roleFor(ch()).role, 'ranged');
  assert.equal(roleFor(ch({ style: { role: 'meleehunter', why: 'most of their hits in the combat log are melee' } })).role, 'meleehunter');
  assert.equal(weighing(ch(), 'ranged').sim.label, 'Survival, shots and melee');
  assert.equal(weighing(ch({ level: 40 }), 'ranged').sim, null);
  assert.equal(weighing(ch(), 'tank').sim, null);
  assert.equal(weighing(hunter({ classFile: 'PRIEST', raw: { talents: [{ name: 'Holy', n: 40 }] } }), 'healer').sim, null);
  const arms = weighing(hunter({ classFile: 'WARRIOR', raw: { talents: [{ name: 'Arms', n: 40 }] } }), 'melee');
  assert.equal(arms.w.hit, arms.w.crit, 'below the cap hit counts, though the simulation was at it');
});

test('Gear: "this or that" says who can use it, what is owned, and asks for stats it lacks', () => {
  const g = shelf({ 1: belt({ agi: 40 }), 2: belt({ agi: 60 }, { sub: 4 }) }, {}, { 1: 'Good Belt', 2: 'Plate Belt' });
  const r = g.compare(hunter({ bags: new Map([[1, 1]]), raw: { gear: [worn(6, 5, 'INVTYPE_WAIST', { agi: 10 }, { n: 'Old Belt' })] } }), [2, 1, 99]);
  assert.equal(r.rows[0].name, 'Good Belt'); assert.equal(r.rows[0].have, 'in your bags');
  assert.match(r.rows[1].cantUse, /hunter can't use it/);
  assert.deepEqual(r.lookup, [99]);
  assert.match(r.verdict, /Good Belt is better than Old Belt/);
});

test('Gear: which dungeon holds most; raids after dungeons; a boss is where the client says (#6)', () => {
  const st = agi => ({ inv: 0, il: 60, req: 55, cls: 4, sub: 3, st: { agi } });
  const items = { 1: { ...st(40), inv: 1 }, 2: { ...st(30), inv: 6 }, 3: { ...st(90), inv: 7 }, 4: { ...st(20), inv: 8 } };
  const g = shelf({}, items);
  const from = { 1: 10, 2: 11, 3: 12, 4: 13 }, npc = { 10: ['Rattlegore', 'Scholomance'], 11: ['Ras Frostwhisperer', 'Scholomance'], 12: ['Ragnaros', 'Molten Core'], 13: ["Gahz'ranka", "Zul'Farrak"] };
  const item = g.db.item; g.db.item = id => ({ ...item(id), npcDrops: [from[id]], itemLevel: 60 }); g.db.npc = () => ({ rank: 3, maxLevel: 60 });
  Object.assign(g.p, { where: (_, n) => ({ name: npc[n][0], instance: npc[n][1] }), placeText: () => '' });
  g.pole.drops = new Map([[1, new Map([[10, 20]])], [2, new Map([[11, 50]])]]);
  const r = g.upgrades(hunter({ raw: { talents: [{ name: 'Survival', n: 40 }] } }), { role: 'meleehunter' });
  assert.deepEqual(r.whereToRun.map(d => d.dungeon), ['Scholomance', 'Molten Core', "Zul'Gurub"]);
  assert.equal(r.whereToRun[0].slots, 2); assert.equal(r.whereToRun[0].somethingDrops, 'about 60% of runs');
  assert.ok(r.upgrades.find(u => u.id === 3).raid && r.upgrades.find(u => u.id === 3).effort === 5);
  assert.match(r.role, /as asked/);
});
