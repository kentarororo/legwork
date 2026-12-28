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
import { Zones, WINGS, BOSS_ALSO, wingsOf } from '../src/zones.mjs';
import { bossesFor } from '../src/bosses.mjs';
import { findGuide } from '../src/guide.mjs';
import { Planner } from '../src/planner.mjs';
import { Gear } from '../src/gear.mjs';
import { loadOneForAll, bossListFrom } from '../src/oneforall.mjs';
import { gradePlan } from '../src/harness.mjs';
import { countOf, itemsOf, locksFor, neededLater, toKeep } from '../src/ahead.mjs';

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

// ---------- every quest, not the ones that were reported (0.34.0, #7) ----------
const values = v => (Array.isArray(v) ? v : v && typeof v === 'object' ? Object.values(v) : []);
const words = q => values(q?.objectivesText).join(' ');

exam('names: nothing in the data is read one field off', () => {
  const missing = e => { const ids = db.ids(e); return ids.filter(id => !db.name(e, id)).length / ids.length; };
  for (const e of ['Quest', 'Npc', 'Item', 'Object']) assert.ok(missing(e) < 0.02, `${e}: ${(missing(e) * 100).toFixed(1)}% without a name`);
});

exam('every quest item: where the quest names the dungeon, the step goes there', () => {
  const p = planner(), bad = []; let n = 0;
  const insts = [...new Set([...zones.dungeons.values()].map(d => d.name))].filter(n => n.length > 5);
  for (const id of db.ids('Quest')) {
    const q = p.quest(id), text = words(q);
    const named = insts.filter(n => new RegExp(`\\b(?:in|inside|of|from|within|deep in|into)\\s+(?:the\\s+)?${n.replace(/^The /, '').replace(/[^\w ']/g, '.')}\\b`, 'i').test(text.replace(/\b(?:return|bring|take|deliver|report|speak)\b[^.]*/gi, '')));
    if (!named.length) continue; n++;
    for (const item of itemsOf(q)) {
      const s = p.withNear(q, () => p.itemSources(item, 40)).sources;
      if (s.some(x => named.includes(x.instance)) && !text.includes(String(s[0].instance).replace(/^The /, ''))) bad.push(`${id} ${q.name}: ${db.name('Item', item)} from ${s[0].name} (${s[0].instance || s[0].zoneName}), text names ${named}`);
    }
  }
  assert.ok(n > 100, `${n} quests name one`);
  assert.deepEqual(bad, []);
});

exam('every quest with a taker has a giver, except the few no data names', () => {
  const p = planner();
  const none = db.ids('Quest').map(id => p.quest(id)).filter(q => values(q.finishedBy).some(l => values(l).length) && !values(q.startedBy).some(l => values(l).length));
  assert.ok(none.length <= 25, none.map(q => `${q.id} ${q.name}`).join('; '));
  const r = p.resolveQuest(9017, someone('Horde', { completed: new Set([9015]) }));
  assert.match(r.steps[0].text, /from Anthion Harmon/); assert.match(r.steps[0].why, /most likely/);
});

exam('every item a quest counts is counted in the step', () => {
  const p = planner(), ch = someone(), bad = []; let n = 0;
  for (const id of db.ids('Quest')) {
    const q = p.quest(id), text = words(q);
    for (const item of itemsOf(q)) {
      const name = db.name('Item', item); if (!name) continue;
      const m = new RegExp(`\\b(\\d{1,3}) ${name.replace(/[^\w ']/g, '.')}s?\\b`, 'i').exec(text);
      if (m && Number(m[1]) > 0) { n++; if (countOf(q, name, ch) !== Number(m[1])) bad.push(`${id} ${name}: ${countOf(q, name, ch)} not ${m[1]}`); }
    }
  }
  assert.ok(n > 500, `${n} counted`); assert.deepEqual(bad, []);
});

exam('locked doors: every key exists with a way to get it, and a run says so before the door', () => {
  const p = planner(), at = (inst, wing, keys, over) => locksFor(p, someone('Horde', { raw: { keys }, ...over }), [{ inst, wing, whole: true }]);
  for (const [inst, wing] of [['Scholomance'], ['Blackrock Spire', 'upper'], ['Dire Maul', 'west'], ['Dire Maul', 'north'], ['Stratholme', 'undead'], ['Scarlet Monastery', 'cathedral'], ['Blackrock Depths'], ['Gnomeregan']]) {
    const [l] = at(inst, wing, {});
    assert.equal(l?.have, false, inst); assert.match(l.say, /To get it: /, inst);
    assert.equal(at(inst, wing, { [l.keyId]: 1 })[0].have, true, inst);
    assert.equal(at(inst, wing, undefined)[0].have, 'not known yet', `${inst}: an older save knows no keys`);
  }
  assert.deepEqual(at('Stratholme', 'live', {}), []); assert.deepEqual(at('Blackrock Spire', 'lower', {}), []);
  const b = p.dungeonBrief('Scholomance', someone('Horde', { raw: { keys: {} } }));
  assert.match(b.steps.find(s => s.kind === 'enter').why, /^Locked: you don't have the Skeleton Key/);
  assert.equal(at('Stratholme', 'undead', {}, { classFile: 'ROGUE', skills: [{ name: 'Lockpicking', rank: 300 }] })[0].canPick, true);
});

exam('looking ahead: what later quests take is known before it is sold or walked past', () => {
  const p = planner(), ch = someone('Horde', { completed: new Set([8947, 8948]), log: new Map([[8949, { id: 8949, title: "Falrin's Vendetta", objectives: [] }]]), bags: new Map([[20520, 1], [16675, 1]]), raw: { gear: [{ s: 3, id: 16679 }], keys: {} } });
  const later = neededLater(p, ch);
  assert.deepEqual(later.filter(x => x.questId === 8950).map(x => [x.n, x.name]), [[1, "Jeering Spectre's Essence"], [4, 'Dark Rune'], [8, 'Large Brilliant Shard']]);
  assert.deepEqual([...toKeep(p, ch).keys()].sort(), [16675, 16679, 20520], 'in the bags or worn');
  assert.ok(!later.some(x => /Lightforge|Shadowcraft/.test(x.name)), 'other classes\' sets stay out');
  const b = p.dungeonBrief('Scholomance', ch);
  assert.ok(b.neededLater.some(x => x.item === 'Dark Rune' && x.need === 4));
  const step = p.resolveQuest(8950, ch).steps.find(s => /Dark Rune/.test(s.text));
  assert.match(step.text, /4 Dark Rune \(Scholomance\) and 8 Large Brilliant Shard/);
});

// "What happened to the ping on my targets?" (28 Dec): the addon marks, targets and points at whoever a step
// names, so every quest there is has to name them, not just the one somebody noticed.
exam('every quest in the game names who to look for, and where', () => {
  const p = planner(), nameless = [], one = [], lost = [];
  const list = v => v == null ? [] : Array.isArray(v) ? v : Object.values(v);
  const at = (o, k) => o == null ? undefined : Array.isArray(o) ? o[k - 1] : o[k];
  let quests = 0, places = 0, shared = 0;
  const dropped = [], droppers = p.droppers.bind(p);
  p.droppers = sources => { const who = droppers(sources); dropped.push(new Set(who.map(x => x.name))); return who; };
  for (const id of db.ids('Quest')) {
    const q = db.quest(id);
    if (!q?.name) continue;
    quests++;
    dropped.length = 0;
    const steps = p.stepsForQuest(q, someone()).steps;
    for (const s of steps) if (/\bundefined\b|\bnpc \d+|\b(?:kill|talk to|find) \d+(?=\s*(?:$|[,.;(]|at |in ))/i.test(`${s.text} ${s.why || ''}`)) nameless.push(`${id} ${s.text}`);
    const go = steps.find(s => s.kind === 'do');
    // Somewhere to walk to: a step of its own, with the place.
    if (list(at(q.triggerEnd, 2)).some(x => list(x).some(c => at(c, 1) >= 0))) {
      places++;
      if (!go?.wp) lost.push(`${id} ${q.name}`);
    }
    // One item that several creatures of one place drop: all of them count, not only the first.
    for (const names of dropped) if (names.size > 1) {
      shared++;
      if (!steps.some(s => [...names].slice(0, 2).every(n => s.tg?.includes(n)) || s.tg?.length === 8)) one.push(`${id} ${q.name}: ${[...names].join(', ')}`);
    }
  }
  assert.ok(quests > 6000 && places > 100 && shared > 400, `${quests} quests, ${places} places, ${shared} shared drops`);
  assert.deepEqual({ nameless, lost, one }, { nameless: [], lost: [], one: [] });
});

exam('every boss belongs to a side of its dungeon, under every name the creature data has for it', () => {
  const known = new Set(db.index('Npc').map(([, n]) => String(n).toLowerCase()));
  const bad = [];
  for (const [name, wings] of Object.entries(WINGS)) {
    const inWings = new Set(Object.values(wings).flat());
    const also = new Set(Object.values(BOSS_ALSO));
    for (const b of inWings) if (!known.has(b.toLowerCase()) && !also.has(b.toLowerCase())) bad.push(`${name}: no creature "${b}"`);
    for (const b of bossesFor(name)?.bosses || []) if (!inWings.has(b)) bad.push(`${name}: "${b}" is on no side`);
  }
  for (const n of Object.keys(BOSS_ALSO)) if (!known.has(n)) bad.push(`no creature "${n}"`);
  assert.deepEqual(bad, []);
});

exam('one side of a dungeon never asks for a kill or a drop from another side', () => {
  const bad = [];
  for (const [name, wings] of Object.entries(WINGS)) for (const wing of Object.keys(wingsOf(name))) for (const side of Object.keys(SIDES)) {
    const own = new Set(wings[wing].map(x => x.toLowerCase()));
    const others = [...Object.values(wings).flat(), ...Object.keys(BOSS_ALSO)].map(x => x.toLowerCase()).filter(x => !own.has(x) && !own.has(BOSS_ALSO[x]));
    const plan = planner().dungeonBrief(`${name} ${wing}`, someone(side));
    if (!plan?.steps?.length) { bad.push(`${name} ${wing}: no plan`); continue; }
    for (const s of plan.steps) {
      const t = (s.tg || []).map(x => String(x).toLowerCase());
      if (t.some(x => others.includes(x)) && !t.some(x => own.has(x) || own.has(BOSS_ALSO[x]))) bad.push(`${name} ${wing} (${side}): ${s.text}`);
    }
  }
  assert.deepEqual(bad, []);
});

exam('a class weapon asked for by name has a guide, with or without OneForAll\'s own', () => {
  for (const [classFile, classId, race, raceId, faction, goal, first] of [['HUNTER', 3, 'Orc', 2, 'Horde', "Rhok'delar", 'Reach level 60'], ['PRIEST', 5, 'Human', 1, 'Alliance', 'Benediction', 'Reach level 60']]) for (const o of [ofa, null]) {
    const ch = someone(faction, { classFile, class: classFile, classId, race, raceId, level: 54 });
    const g = findGuide(goal, { ofa: o, db, planner: planner(), ch });
    assert.ok(g, goal);
    assert.equal(g.items[0].text, first);
    assert.ok(g.items.filter(i => i.quest).length >= 2, `${goal}: ${JSON.stringify(g.items)}`);
    assert.notEqual(findGuide(goal, { ofa: o, db, planner: planner(), ch: someone(faction, { classFile: 'WARRIOR', class: 'WARRIOR', classId: 1 }) })?.kind, 'weapon', 'only for its own class');
  }
});
