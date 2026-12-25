// The accuracy exam: real requests against the very data Legwork ships with (the authors' own zips in
// dist/companions, unpacked to a temporary folder). Every one of these was wrong once. All of them must
// pass before a release, and before a newer data zip goes in.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { unzip } from '../src/selfupdate.mjs';
import { QuestieDB } from '../src/db.mjs';
import { Zones } from '../src/zones.mjs';
import { Planner } from '../src/planner.mjs';
import { Gear } from '../src/gear.mjs';
import { loadOneForAll, bossListFrom } from '../src/oneforall.mjs';
import { gradePlan } from '../src/harness.mjs';

const kit = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'dist', 'companions');
const zip = n => { const f = fs.existsSync(kit) && fs.readdirSync(kit).find(x => x.startsWith(n) && x.endsWith('.zip')); return f && path.join(kit, f); };
const have = zip('QuestieDB-') && zip('OneForAll-');
const dir = have ? fs.mkdtempSync(path.join(os.tmpdir(), 'lw-exam-')) : null;
let db, zones, ofa;
if (have) {
  for (const n of ['QuestieDB-', 'OneForAll-']) unzip(fs.readFileSync(zip(n)), dir);
  db = new QuestieDB(path.join(dir, 'QuestieDB', 'QuestieDB_Forever.toc'));
  zones = new Zones(path.join(dir, 'QuestieDB'));
  ofa = loadOneForAll(dir);
}
test.after(() => { if (dir) fs.rmSync(dir, { recursive: true, force: true }); });
const exam = (name, fn) => test(name, { skip: have ? false : 'the bundled data zips are not here' }, fn);

const SIDES = { Horde: { race: 'Orc', raceId: 2, classFile: 'HUNTER', class: 'HUNTER', classId: 3 }, Alliance: { race: 'Human', raceId: 1, classFile: 'PALADIN', class: 'PALADIN', classId: 2 } };
const someone = (faction = 'Horde', over = {}) => ({ key: 'Sim-Realm', level: 60, faction, ...SIDES[faction], completed: new Set(), log: new Map(), bags: new Map(), bank: new Map(), taxi: [], raw: {}, itemCache: {}, ...over });
const planner = (withLists = true) => new Planner(db, zones, withLists ? { bossList: n => bossListFrom(ofa, n) } : {});
const dungeons = () => [...new Set([...zones.dungeons.values()].map(d => d.name))];

exam('every dungeon guide Legwork makes passes its own check, for both sides', () => {
  const bad = [];
  for (const side of Object.keys(SIDES)) {
    for (const name of dungeons()) {
      const p = planner(), ch = someone(side);
      const b = p.dungeonBrief(name, ch);
      for (const m of gradePlan({ list: b.steps, ch, planner: p, grounded: true }).must) bad.push(`${side} ${name}: ${m}`);
    }
  }
  assert.deepEqual(bad, []);
});

exam('Stratholme: a quest that opens after a hand-in is for the next run', () => {
  const b = planner().dungeonBrief('Stratholme', someone('Alliance'));
  const leg = t => b.steps.find(s => s.text.includes(t))?.leg;
  assert.equal(leg('Pick up "The Archivist"'), 'Before you go');
  assert.equal(leg('Hand in "The Archivist"'), 'After: hand in');
  assert.equal(leg('to start "The Truth Comes Crashing Down"'), 'Next run');
  assert.equal(leg('Pick up "Above and Beyond"'), 'Run 3');
  assert.ok(b.notes.some(n => /another run of Stratholme/.test(n) && /Above and Beyond/.test(n)));
});

exam('Hyjal Summit is the Forever raid in Mount Hyjal, not the old one in Tanaris', () => {
  const b = planner().dungeonBrief('Hyjal Summit', someone());
  assert.match(b.entrance, /^Mount Hyjal \(89/);
  assert.ok(!b.steps.some(s => /Tanaris/.test(s.text || '')));
});

exam('The Stockade is found by every name players use', () => {
  for (const q of ['The Stockade', 'stockade', 'stocks', 'Stormwind Stockade']) assert.equal(zones.findDungeon(q)[0]?.name, 'The Stockade', q);
});

exam('the five newest dungeons show real bosses, never an elite that is not one', () => {
  for (const [name, boss] of [["Shaper's Terrace", 'Nanaya'], ["Krol'dok Stronghold", 'Overlord Mugg'], ['Alcaz Prison', 'Tidemistress Ca\'zass'], ['Blackmaw Hold', 'Varrox Bleakhoof'], ['The Drowned City', "Min'loth the Serpent"]]) {
    const b = planner().dungeonBrief(name, someone());
    assert.ok(b.bossOrder.includes(boss), `${name}: ${b.bossOrder}`);
    assert.match(b.bossOrderSource, /OneForAll/);
    assert.ok(!b.bossOrder.includes('Seeping Slime'));
    // Without a list it says so and has no boss steps at all.
    const none = planner(false).dungeonBrief(name, someone());
    assert.match(none.bossOrderSource, /unknown/, name);
    assert.equal(none.steps.filter(s => s.kind === 'boss').length, 0, name);
    assert.ok(none.tips.some(t => /isn't known/.test(t)));
  }
});

exam('the weekly "In Demand" quests are all there, with their giver and what they ask for', () => {
  const p = planner(), ch = someone();
  assert.ok(db.search('Quest', 'Plague Records', 5).some(q => q.id === 96087));
  const r = p.resolveQuest(96087, ch);
  assert.ok(r.steps.some(s => /Pix Xizzix/.test(s.text)));
  assert.deepEqual(gradePlan({ list: r.steps, ch, planner: p, grounded: true }).must, []);
});

exam('gear: a vendor who wants a PvP rank is said to, and a fishing pole is not a weapon', () => {
  const p = planner(), ch = someone();
  const g = new Gear(p, {}, null);
  const id = db.search('Item', "High Warlord's Blade", 3)[0].id;
  const how = g.howToGet(ch, id)[0];
  assert.equal(how.effort, 5);
  assert.match(how.text, /needs a PvP rank/);
  // An ordinary vendor stays the easy way.
  assert.equal(g.howToGet(someone('Alliance'), db.search('Item', 'Strong Fishing Pole', 1)[0].id)?.[0].effort, 1);
  const stats = { 276203: { st: { agi: 99, rdps: 99, dps: 99 }, group: 'twohand', cls: 2, sub: 6, req: 40, il: 45 } };
  g.info = i => stats[i] || null;
  assert.ok(!g.upgrades(someone('Horde', { level: 45 })).upgrades.some(u => /Fishing/.test(u.name)));
  assert.equal(g.lootUpgrades(someone('Horde', { level: 45 }), [276203]).length, 0);
});
