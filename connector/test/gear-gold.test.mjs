// Gear, gold and dungeon pieces on made-up data (no game files needed).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { loadAuctionator, Prices } from '../src/addons.mjs';
import { writeAuctionator } from './helpers.mjs';
import { Gold, paceFrom, money } from '../src/gold.mjs';
import { Gear, roleFor, score, WEIGHTS } from '../src/gear.mjs';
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
  const r = g.owned(hunter({ bags: new Map([[50, 1], [51, 1], [1, 1]]) }), eq, { agi: 1 });
  assert.deepEqual(r.list.map(x => [x.name, x.where, x.replaces]), [['Bag Helm', 'in your bags', 'Old Helm']]);
  assert.equal(g.owned(hunter({ bank: new Map([[50, 1]]) }), eq, { agi: 1 }).list[0].where, 'in your bank');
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
