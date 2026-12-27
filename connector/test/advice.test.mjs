// 0.30.0: the advice loop (what was said, what came of it, what was wrong), dungeon runs side by side, and
// "this or that" through the server (#6).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { advise, correct, findAdvice, follow, followHabits, keepRuns, lost, readAdvice, rescore, runBefore, saveAdvice, since, standingAdvice, touching } from '../src/advice.mjs';
import { analyse, compareRuns, fightingStyle, review, styleFrom } from '../src/combat.mjs';
import { VERSION } from '../src/version.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'lw-adv-'));
const env = () => ({ LEGWORK_HOME: tmp() });
const NOW = 1766700000;
const char = over => ({ key: 'Hunter-Realm', name: 'Hunter', realm: 'Realm', time: NOW, level: 60, money: 1000000, completed: new Set(), log: new Map(), bags: new Map(), bank: new Map(), raw: { gear: [] }, bossKills: {}, ...over });
const names = { item: id => `Item ${id}`, quest: id => `Quest ${id}`, slot: n => `slot ${n}` };

test('Advice: kept, checked against the save, and a lost roll stays a target', () => {
  const e = env(), book = readAdvice('Hunter-Realm', e);
  const ring = advise(book, { kind: 'item', item: 18500, text: 'Get the Tarnished Ring', why: '6 points' }, NOW);
  advise(book, { kind: 'quest', quest: 77, text: "Do Warlord's Command" }, NOW);
  assert.equal(advise(book, { kind: 'item', item: 18500, text: 'Get the Tarnished Ring' }, NOW).id, ring.id, 'said twice, kept once');
  lost(findAdvice(book, 'tarnished'), NOW);
  assert.deepEqual(follow(book, char(), NOW), []);
  assert.match(standingAdvice(book, NOW + 90000)[0], /Get the Tarnished Ring \(6 points\), lost the roll 1 time, 1 day ago/);
  saveAdvice('Hunter-Realm', book, e);
  const next = readAdvice('Hunter-Realm', e); // another chat
  const bag = follow(next, char({ bags: new Map([[18500, 1]]) }), NOW);
  assert.match(bag[0].says, /they have it \(bags\) and don't wear it yet/);
  const on = follow(next, char({ bags: new Map(), completed: new Set([77]), raw: { gear: [{ s: 11, id: 18500 }] } }), NOW).map(n => n.says);
  assert.match(on[0], /they wear it now, after 1 lost roll/); assert.match(on[1], /quest done/);
  assert.deepEqual(follow(next, char({ raw: { gear: [{ s: 11, id: 18500 }] } })), [], 'news once');
  assert.deepEqual(standingAdvice(next), []);
});

test('Advice: an offer nobody wrote down still counts when they end up wearing it', () => {
  const book = readAdvice('X', env());
  advise(book, { kind: 'item', item: 5, text: 'Get Helm', offered: true }, NOW);
  assert.deepEqual(standingAdvice(book), []);
  assert.match(follow(book, char({ raw: { gear: [{ s: 1, id: 5 }] } }))[0].says, /they wear it now/);
});

test('Advice: a habit is measured in the fights after it, not the ones before', () => {
  const book = readAdvice('X', env());
  advise(book, { kind: 'habit', text: 'Press Raptor Strike more', habit: { spell: 'Raptor Strike', measure: 'casts', from: 3 } }, NOW);
  assert.deepEqual(followHabits(book, { casts: { 'Raptor Strike': 9 } }, NOW - 60), []);
  assert.match(followHabits(book, { casts: { 'Raptor Strike': 3.1 } }, NOW + 60)[0].says, /3 a minute when it was brought up, 3.1 a minute since. No real change/);
  assert.match(followHabits(book, { casts: { 'Raptor Strike': 6 } }, NOW + 90)[0].says, /It improved/);
  assert.deepEqual(followHabits(book, { casts: { 'Raptor Strike': 7 } }, NOW + 120), []);
});

test('Advice: a correction comes back whenever an answer touches it', () => {
  const book = readAdvice('X', env());
  correct(book, { about: "Warlord's Command", right: 'It starts in Kargath, not in the dungeon' });
  correct(book, { about: "warlord's command", right: 'It starts in Kargath, from Warlord Goretooth' });
  assert.equal(touching(book, 'Pick up "Warlord\'s Command"').length, 1, 'the newer one replaced it');
  assert.equal(touching(book, 'something else').length, 0);
  assert.throws(() => correct(book, { about: '', right: 'x' }), /needs about/);
});

test('Advice: it ends. Old advice, advice a correction touches, and items they have outgrown stop standing', () => {
  const DAY = 86400, book = readAdvice('X', env());
  advise(book, { kind: 'item', item: 5, text: 'Get Helm' }, NOW);
  advise(book, { kind: 'other', text: 'Farm Scholomance for the Shoulders' }, NOW);
  assert.equal(standingAdvice(book, NOW).length, 2);
  const w = correct(book, { about: 'Scholomance', right: 'The shoulders drop in Blackrock Spire' }, NOW + 60);
  assert.deepEqual(w.closed, ['Farm Scholomance for the Shoulders']);
  assert.equal(standingAdvice(book, NOW).length, 1);
  // Weighed again only when something changed, and gone once it is no better.
  let asked = 0;
  const worth = points => () => { asked++; return { points, over: 'New Helm' }; };
  assert.deepEqual(rescore(book, 'gear 1', worth(4), NOW), []);
  assert.deepEqual(rescore(book, 'gear 1', worth(-3), NOW), []); assert.equal(asked, 1);
  assert.deepEqual(rescore(book, 'gear 2', () => null, NOW), [], 'no numbers, no verdict');
  assert.match(rescore(book, 'gear 3', worth(-3), NOW)[0].says, /no longer better than what they wear \(New Helm\)/);
  assert.deepEqual(standingAdvice(book, NOW), []);
  advise(book, { kind: 'quest', quest: 9, text: 'Do the quest' }, NOW);
  follow(book, char(), NOW + 13 * DAY); assert.equal(standingAdvice(book, NOW).length, 1);
  follow(book, char(), NOW + 15 * DAY); assert.equal(standingAdvice(book, NOW).length, 0);
});

test('Since the last answer: gear, quests, bosses and gold, once per save', () => {
  const book = readAdvice('X', env());
  assert.equal(since(book, char({ log: new Map([[7, {}]]), raw: { gear: [{ s: 6, id: 1 }] }, bossKills: { Rattlegore: NOW - 9 } }), names), null, 'the first look has nothing to compare');
  const later = char({ time: NOW + 3600, money: 1500000, completed: new Set([7]), log: new Map([[8, {}]]), raw: { gear: [{ s: 6, id: 2 }] }, bossKills: { Rattlegore: NOW - 9, 'Ras Frostwhisperer': NOW + 60 } });
  assert.deepEqual(since(book, later, names).says, ['now wears Item 2 (slot 6, was Item 1)', 'quests done: Quest 7', 'picked up: Quest 8', 'bosses killed: Ras Frostwhisperer', '+50 gold']);
  assert.equal(since(book, later, names), null);
});

// ---------- runs ----------
const ME = 'Player-1-0000AAAA', PAL = 'Player-1-0000DDDD';
const who = `${ME},"Hunter-Realm",0x511,0x0`, pal = `${PAL},"Paladin-Realm",0x512,0x0`;
const adv = `${ME},0000000000000000,100,100,0,0,0,0,0,0,0,-9213.11,144.31,37,1.7189,30`;
const stamp = s => { const d = new Date(Date.UTC(2026, 11, 25, 12, 0, 0) + s * 1000); return `12/25 ${d.toISOString().slice(11, 23)}`; };
function dungeonRun(t0, { hit = 100, blessing = true, zone = true } = {}) {
  const L = [];
  if (zone) L.push([t0 - 5, 'ZONE_CHANGE,289,"Scholomance",1']);
  if (blessing) L.push([t0 - 3, `SPELL_AURA_APPLIED,${pal},${who},25782,"Greater Blessing of Might",0x2,BUFF`]);
  const fight = (a, n, name) => {
    const mob = `Creature-0-1-1-1-${n}-0001,"${name}",0x10a48,0x0`;
    for (let s = 0; s <= 30; s += 2) L.push([a + s, `SWING_DAMAGE,${who},${mob},${adv},${hit},${hit},0,1,0,0,0,nil,nil,nil`]);
    for (let s = 1; s <= 30; s += 6) { L.push([a + s, `SPELL_CAST_SUCCESS,${who},${mob},2973,"Raptor Strike",0x1,${adv}`]); L.push([a + s, `SPELL_DAMAGE,${who},${mob},2973,"Raptor Strike",0x1,${adv},${hit},${hit},0,1,0,0,0,nil,nil,nil`]); }
  };
  fight(t0, 1, 'Risen Guard'); fight(t0 + 60, 2, 'Risen Guard');
  L.push([t0 + 119, 'ENCOUNTER_START,451,"Rattlegore",1,5']); fight(t0 + 120, 3, 'Rattlegore'); L.push([t0 + 151, 'ENCOUNTER_END,451,"Rattlegore",1,5,1']);
  if (blessing) L.push([t0 + 160, `SPELL_AURA_REMOVED,${pal},${who},25782,"Greater Blessing of Might",0x2,BUFF`]);
  L.push([t0 + 170, 'ZONE_CHANGE,0,"Western Plaguelands",0']);
  return L.sort((a, b) => a[0] - b[0]).map(([t, x]) => `${stamp(t)}  ${x}`);
}

test('Runs: fights in one dungeon are one run; buffs from others are named in the comparison', () => {
  const { runs } = analyse([...dungeonRun(0), ...dungeonRun(3600, { hit: 80, blessing: false })].join('\n'), { name: 'Hunter', realm: 'Realm' }, { year: 2026 });
  assert.equal(runs.length, 2);
  assert.deepEqual([runs[0].name, runs[0].fights, runs[0].bosses.map(b => [b.name, b.killed]), runs[0].buffs['Greater Blessing of Might']], ['Scholomance', 3, [['Rattlegore', true]], { uptime: 100, from: 'someone in your group' }]);
  const c = compareRuns(runs[1], runs[0]);
  assert.match(c.damage, /-20%/);
  assert.match(c.buffsYouHadThen[0], /Greater Blessing of Might \(from someone in your group\): 100% of the fighting then, 0% now/);
  assert.match(c.bosses[0], /^Rattlegore: 30 s then, 30 s now/);
  const bare = analyse(dungeonRun(0, { zone: false }).filter(l => !/ZONE_CHANGE/.test(l)).join('\n'), { name: 'Hunter', realm: 'Realm' }, { year: 2026 }).runs;
  assert.equal(bare[0].name, 'Scholomance', 'without zone lines the boss names the dungeon');
});

test('Runs: remembered after the log is gone, and compared with the next one', () => {
  const e = env(), game = tmp(); fs.mkdirSync(path.join(game, 'Logs'));
  const log = path.join(game, 'Logs', 'WoWCombatLog.txt'), ch = { name: 'Hunter', realm: 'Realm', classFile: 'HUNTER', key: 'Hunter-Realm' };
  const go = () => { const book = readAdvice('Hunter-Realm', e); const r = review(game, ch, { fight: 'run', runs: runs => { keepRuns(book, runs); return x => runBefore(book, x); } }); saveAdvice('Hunter-Realm', book, e); return r; };
  fs.writeFileSync(log, dungeonRun(0).join('\n'));
  assert.match(go().vsRunBefore, /first run/);
  fs.writeFileSync(log, dungeonRun(7200, { hit: 150 }).join('\n'));
  const r = go();
  assert.match(r.vsRunBefore.damage, /\+50%/);
  assert.equal(readAdvice('Hunter-Realm', e).runs.length, 2);
  assert.equal(go().vsRunBefore.damage, r.vsRunBefore.damage, 'reading the same log again adds nothing');
  assert.equal(readAdvice('Hunter-Realm', e).runs.length, 2);
  // The same log says how they fight.
  fs.writeFileSync(log, Array.from({ length: 3 }, (_, i) => dungeonRun(i * 3600)).flat().join('\n'));
  assert.equal(fightingStyle(game, ch).role, 'meleehunter');
  assert.equal(fightingStyle(game, { ...ch, classFile: 'ROGUE' }), null);
  assert.equal(styleFrom({ swings: 30, shots: 70 }).role, 'ranged'); assert.equal(styleFrom({ swings: 5, shots: 5 }), null);
});

// ---------- through the server ----------
const here = path.dirname(fileURLToPath(import.meta.url));
const wow = process.env.LEGWORK_TEST_WOW || '';
const real = wow && [path.join(wow, 'Interface', 'AddOns', 'QuestieDB'), path.join(wow, '_forever_', 'Interface', 'AddOns', 'QuestieDB')].find(p => fs.existsSync(p));
const skip = real ? false : 'set LEGWORK_TEST_WOW to a WoW folder with QuestieDB';

test('The loop through the server: compare, tell, lose, win, correct (#6)', { skip, timeout: 120000 }, async () => {
  const game = tmp(), sv = path.join(game, 'WTF', 'Account', 'TEST', 'SavedVariables');
  fs.mkdirSync(path.join(game, 'Interface', 'AddOns'), { recursive: true }); fs.mkdirSync(sv, { recursive: true });
  fs.symlinkSync(real, path.join(game, 'Interface', 'AddOns', 'QuestieDB'));
  const t0 = Math.floor(Date.now() / 1000) - 7200;
  const save = (t, belt, extra = '') => fs.writeFileSync(path.join(sv, 'Legwork.lua'), `LegworkDB = {
  ["lastChar"] = "Hunter-Realm",
  ["items"] = { [18505] = { ["loc"] = "INVTYPE_WAIST", ["il"] = 62, ["req"] = 57, ["cls"] = 4, ["sub"] = 2, ["st"] = { ["agi"] = 40, ["hit"] = 10 } }, [18393] = { ["loc"] = "INVTYPE_WAIST", ["il"] = 61, ["req"] = 56, ["cls"] = 4, ["sub"] = 3, ["st"] = { ["agi"] = 21, ["hit"] = 10 } } },
  ["vendors"] = { ["99999"] = { ["n"] = "Coin Trader", ["zone"] = "Stranglethorn Vale", ["t"] = ${t}, ["items"] = { { ["id"] = 18505, ["c"] = { { ["n"] = 100, ["name"] = "Tarnished Real", ["cur"] = 5, ["have"] = 62 } } } } } },
  ["chars"] = { ["Hunter-Realm"] = {
    ["name"] = "Hunter", ["realm"] = "Realm", ["level"] = 60, ["class"] = "HUNTER", ["classId"] = 3, ["race"] = "Troll", ["raceId"] = 8, ["faction"] = "Horde", ["time"] = ${t},
    ["map"] = 1413, ["x"] = 0.5, ["y"] = 0.5, ["zone"] = "The Barrens", ["completed"] = "", ["money"] = 100000, ["log"] = {}, ["bags"] = {}, ["addonVersion"] = "${VERSION}",
    ["talents"] = { { ["name"] = "Survival", ["n"] = 41 } }, ["combat"] = { ["hit"] = 4 },
    ["gear"] = { { ["s"] = 6, ["id"] = ${belt}, ["n"] = "Worn Belt", ["loc"] = "INVTYPE_WAIST", ["il"] = 60, ["st"] = { ["agi"] = 24, ["int"] = 14 } } },${extra}
  } },
}
`);
  save(t0, 1);
  const client = new Client({ name: 'legwork-test', version: '1' });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [path.join(here, '..', 'server.mjs')], env: { ...process.env, LEGWORK_WOW_PATH: game, LEGWORK_NO_UPDATE_CHECK: '1', LEGWORK_NO_COMPANIONS: '1', LEGWORK_HOME: path.join(game, 'legwork-home') } }));
  const call = async (name, args = {}) => { const r = await client.callTool({ name, arguments: args }); const all = r.content.map(c => c.text); if (r.isError) throw new Error(all.join('\n')); return { ...JSON.parse(all[0]), _said: all.slice(1).join('\n') }; };
  try {
    const c = await call('compare_items', { items: [18393, 18505], role: 'meleehunter' });
    assert.equal(c.items[0].id, 18505);
    assert.match(c.items[0].howToGet, /sold by Coin Trader in Stranglethorn Vale for 100 Tarnished Real \(they need 38 Tarnished Real more\)/);
    assert.match(c.hit, /^4% hit of the 8%/);
    assert.match(c._said, /Checked against: the save of Hunter \(2 h ago\), not the bank/);
    assert.ok(Math.abs(c.items.find(i => i.id === 18393).points) <= 3);
    const told = await call('advice', { action: 'told', text: 'Save 100 Reals for the belt', item: 18505, why: c.verdict });
    assert.equal(told.checks, 'whether they wear it');
    assert.match((await call('advice', { action: 'lost', item: 18505 })).kept, /still a target, lost 1 time/);
    const before = await call('from_here');
    assert.match(before.adviceStillOpen[0], /Save 100 Reals/);
    save(t0 + 3600, 18505);
    const after = await call('from_here');
    assert.match(after.adviceOutcome[0], /they wear it now, after 1 lost roll/);
    assert.match(after.sinceLastAnswer.happened[0], /now wears .*was Worn Belt|now wears/);
    assert.equal(after.adviceStillOpen, undefined);
    await call('advice', { action: 'wrong', about: 'The Barrens', text: 'They are in Kargath, not the Barrens' });
    assert.match((await call('quests_available', {}))._said, /got this wrong before: The Barrens/);
    assert.match((await call('advice', { action: 'review' })).followed, /1 of 1/);
    const g = await call('gear_upgrades', { role: 'meleehunter' });
    assert.match(g.weightsFrom, /MythicSim/);
  } finally { await client.close(); }
});
