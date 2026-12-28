// End-to-end against real Questie data. Runs only when LEGWORK_TEST_WOW points at a game folder
// (or a World of Warcraft folder) that has QuestieDB installed, e.g.
//   LEGWORK_TEST_WOW="/Applications/World of Warcraft" npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { findGameDir, paths } from '../src/character.mjs';
import { readInbox } from '../src/inbox.mjs';
import { VERSION } from '../src/version.mjs';
import { writeAuctionator } from './helpers.mjs';

const real = process.env.LEGWORK_TEST_WOW;
const skip = real ? false : 'set LEGWORK_TEST_WOW to run against real Questie data';
const here = path.dirname(new URL(import.meta.url).pathname);

// A throwaway game folder: real QuestieDB linked in, a made-up level 54 Horde hunter snapshot.
function sandbox(extra = '', opts = {}) {
  const game = fs.mkdtempSync(path.join(os.tmpdir(), 'legwork-live-'));
  const addons = path.join(game, 'Interface', 'AddOns');
  fs.mkdirSync(addons, { recursive: true });
  fs.symlinkSync(path.join(findGameDir(real, { defaults: [] }), 'Interface', 'AddOns', 'QuestieDB'), path.join(addons, 'QuestieDB'));
  fs.cpSync(path.join(here, '..', '..', 'addon', 'Legwork'), path.join(addons, 'Legwork'), { recursive: true });
  // OneForAll (GPL-3) is never in this repo: tests link the tester's own copy when LEGWORK_TEST_OFA points at it.
  if (opts.ofa && process.env.LEGWORK_TEST_OFA) fs.symlinkSync(process.env.LEGWORK_TEST_OFA, path.join(addons, 'OneForAll'));
  const sv = path.join(game, 'WTF', 'Account', 'TEST', 'SavedVariables');
  fs.mkdirSync(sv, { recursive: true });
  fs.writeFileSync(path.join(sv, 'Legwork.lua'), `LegworkDB = {
  ["lastChar"] = "Hunter-Realm",
  ["chars"] = { ["Hunter-Realm"] = {
    ["name"] = "Hunter", ["realm"] = "Realm", ["level"] = 54, ["class"] = "HUNTER", ["classId"] = 3,
    ["race"] = "Windshaper Skyborne", ["raceId"] = 96, ["faction"] = "Horde", ["time"] = ${Math.floor(Date.now() / 1000)},
    ["map"] = 1449, ["x"] = 0.5, ["y"] = 0.5, ["zone"] = "Un'Goro Crater", ["completed"] = "", ["money"] = 1000000,
    ["log"] = {}, ["bags"] = {}, ["addonVersion"] = "${VERSION}",
    ["taxi"] = { "Valormok, Azshara", "Thunder Bluff, Mulgore" },${extra}
  } },
}
`);
  return game;
}

async function connect(game, name = 'legwork-test') {
  const client = new Client({ name, version: '1' });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [path.join(here, '..', 'server.mjs')], env: { ...process.env, LEGWORK_WOW_PATH: game, LEGWORK_NO_UPDATE_CHECK: '1', LEGWORK_HOME: path.join(game, 'legwork-home') } }));
  const call = async (name, args = {}) => {
    const r = await client.callTool({ name, arguments: args });
    const text = r.content[0].text;
    if (r.isError) throw new Error(text);
    try { return JSON.parse(text); } catch { return text; }
  };
  return { client, call };
}

test('Blackmaw Hold prep at level 54, saved, replanned and restored', { skip, timeout: 120000 }, async () => {
  const game = sandbox();
  const { client, call } = await connect(game);
  try {
    const doc = await call('doctor');
    assert.match(doc.questieData, /^ok/);
    assert.match(doc.versions, /^all /);
    const r = await call('resolve_goal', { goal: 'Blackmaw Hold' });
    const before = r.steps.filter(s => s.leg === 'Before you go');
    assert.ok(before.length > 3);
    assert.ok(!before.some(s => /Blackmaw Pouches/.test(s.text)), 'level 55 quest not before the run at 54');
    assert.ok(r.steps.some(s => s.leg === 'Come back at level 55'));
    assert.equal(r.steps.filter(s => /Pick up "Blackmaw Pouches"/.test(s.text)).length, 1, 'repeat collapsed');
    assert.equal(r.steps.filter(s => /Feathered Charm Necklace/.test(s.text)).length, 1, 'item-start listed once');
    // Older Questie data doesn't say who gives this one; from 1.1.18 on it does.
    assert.ok(r.steps.some(s => /^Optional: look out for "Feeding Time!"|^At Flesh-Eating Lasher.*"Feeding Time!"/.test(s.text)));
    assert.ok(r.steps.some(s => s.travel === 'Fly to Valormok, Azshara'));
    const saved = await call('save_plan', { draft_id: r.draft_id, goal: 'Blackmaw Hold prep' });
    assert.equal(saved.steps, r.steps.length);
    const re = await call('replan', {});
    assert.equal(re.replanned, 'Blackmaw Hold prep');
    // An addon reinstall that wipes the inbox: plans come back.
    fs.writeFileSync(path.join(game, 'Interface', 'AddOns', 'Legwork_Inbox', 'Inbox.lua'), 'Legwork_Inbox = { plans = {} }\n');
    const plans = await call('list_plans');
    assert.match(plans.note, /restored/);
    assert.equal(plans['Hunter-Realm'][0].goal, 'Blackmaw Hold prep');
    const t = await call('resolve_goal', { goal: 'hand in my finished quests' });
    assert.equal(t.goal, 'Hand in finished quests');
  } finally { await client.close(); }
});

// 0.5.0: gear upgrades, gold plan and dungeon brief through the server, and the reports the window shows.
test('Gear, gold and dungeon tools still answer in Claude; an old Gear tab ask is not listed', { skip, timeout: 120000 }, async () => {
  const game = sandbox();
  const sv = path.join(game, 'WTF', 'Account', 'TEST', 'SavedVariables', 'Legwork.lua');
  // A level 30 troll hunter wearing a few low pieces, with tailoring recipes, loot records and asks.
  const now = Math.floor(Date.now() / 1000);
  fs.writeFileSync(sv, `LegworkDB = {
  ["lastChar"] = "Hunter-Realm",
  ["settings"] = { ["roles"] = { ["Hunter-Realm"] = "auto" } },
  ["asks"] = { ["Hunter-Realm"] = { ["gear"] = { ["t"] = ${now - 60} } } },
  ["recipes"] = { ["Hunter-Realm"] = { ["Tailoring"] = { { ["item"] = 2996, ["n"] = 1, ["c"] = "optimal", ["reagents"] = { { ["id"] = 2589, ["n"] = 2 } } } } } },
  ["chars"] = { ["Hunter-Realm"] = {
    ["name"] = "Hunter", ["realm"] = "Realm", ["level"] = 30, ["class"] = "HUNTER", ["classId"] = 3,
    ["race"] = "Troll", ["raceId"] = 8, ["faction"] = "Horde", ["time"] = ${now},
    ["map"] = 1413, ["x"] = 0.5, ["y"] = 0.5, ["zone"] = "The Barrens", ["completed"] = "", ["money"] = 100000,
    ["log"] = {}, ["bags"] = { ["2589"] = 40 }, ["addonVersion"] = "${VERSION}",
    ["skills"] = { { ["name"] = "Leather", ["rank"] = 1, ["max"] = 1 }, { ["name"] = "Bows", ["rank"] = 150, ["max"] = 150 }, { ["name"] = "Mining", ["rank"] = 150, ["max"] = 150 }, { ["name"] = "Tailoring", ["rank"] = 100, ["max"] = 150 } },
    ["gear"] = { { ["s"] = 1, ["id"] = 1, ["loc"] = "INVTYPE_HEAD", ["il"] = 10, ["st"] = { ["agi"] = 1, ["sta"] = 1 } } },
  } },
}
`);
  writeAuctionator(game, 'Realm Horde', { 2589: { price: 150 }, 2996: { price: 600 }, 2772: { price: 2500 }, 2770: { price: 300 }, 2771: { price: 900 } }, { 2589: 13 });
  const pole = process.env.LEGWORK_TEST_POLESTAR;
  if (pole) fs.symlinkSync(pole, path.join(game, 'Interface', 'AddOns', 'Polestar_ItemDB'));
  const { client, call } = await connect(game);
  try {
    const ch = await call('get_character');
    assert.equal(ch.askedInGame, undefined, 'asks from the old Gear tab are left alone');
    const g = await call('gear_upgrades', {});
    assert.match(g.role, /ranged/);
    if (pole) { assert.ok(g.upgrades.length > 3, 'Polestar stats give a list'); assert.ok(g.draft_id); }
    else assert.ok(g.waitingForStats, 'without stats the items go to the game to look up');
    const gold = await call('gold_plan', {});
    assert.match(gold.prices, /today/);
    assert.equal(gold.sell[0].name, 'Linen Cloth');
    assert.ok(gold.gather.length > 0, 'mining nodes priced');
    assert.equal(gold.craft.profits[0].recipe, 'Bolt of Linen Cloth');
    if (gold.draft_id) {
      const saved = await call('save_plan', { draft_id: gold.draft_id });
      assert.equal(saved.steps, 3);
    }
    const d = await call('dungeon_brief', { dungeon: 'Scarlet Monastery' });
    assert.equal(d.bossOrder[0], 'Interrogator Vishas');
    assert.ok(d.steps.some(s => s.kind === 'boss' && s.done.t === 'boss'));
    const inbox = fs.readFileSync(path.join(game, 'Interface', 'AddOns', 'Legwork_Inbox', 'Inbox.lua'), 'utf8');
    for (const k of ['gear', 'gold', 'dungeon']) assert.match(inbox, new RegExp(`\\b${k} = \\{`), `${k} report written`);
    if (!pole) assert.match(inbox, /\blookup = \{/);
    const doc = await call('doctor');
    assert.match(doc.optionalAddons.Auctionator, /not installed/);
    assert.match(doc.oneForAll, /^MISSING: installing addons is switched off/);
    assert.match(doc.polestar, /^MISSING: .*curseforge\.com\/wow\/addons\/polestar.* Legwork's guides play in it\.$/, 'guides play in Polestar; the line says why it is missing');
    const noOfa = await call('guide', { goal: 'Onyxia attunement' });
    assert.equal(noOfa.found, false);
    assert.equal(noOfa.missing, 'OneForAll - Forever');
    assert.match(noOfa.next, /oneforall-forever/);
    assert.match(doc.prices, /Realm Horde/);
  } finally { await client.close(); }
});

test('Where the player stands comes with every plan; a typed question from an older addon is not listed', { skip, timeout: 120000 }, async () => {
  const game = sandbox();
  const sv = path.join(game, 'WTF', 'Account', 'TEST', 'SavedVariables', 'Legwork.lua');
  const now = Math.floor(Date.now() / 1000);
  fs.writeFileSync(sv, `LegworkDB = {
  ["lastChar"] = "Hunter-Realm",
  ["asks"] = { ["Hunter-Realm"] = { ["chat"] = { { ["t"] = ${now - 30}, ["text"] = "What should I do next?" } } } },
  ["chars"] = { ["Hunter-Realm"] = {
    ["name"] = "Hunter", ["realm"] = "Realm", ["level"] = 12, ["class"] = "HUNTER", ["classId"] = 3,
    ["race"] = "Troll", ["raceId"] = 8, ["faction"] = "Horde", ["time"] = ${now - 5 * 3600},
    ["map"] = 1411, ["x"] = 0.5, ["y"] = 0.5, ["zone"] = "Durotar", ["subzone"] = "Razor Hill", ["completed"] = "", ["money"] = 1000,
    ["log"] = { { ["id"] = 786, ["title"] = "Thwarting Kolkar Aggression", ["level"] = 12, ["complete"] = 1 } }, ["bags"] = {}, ["addonVersion"] = "${VERSION}",
  } },
}
`);
  // The inbox addon exists as soon as the connector starts, before any question.
  const { client, call } = await connect(game);
  try {
    assert.ok(fs.existsSync(path.join(game, 'Interface', 'AddOns', 'Legwork_Inbox', 'Legwork_Inbox.toc')), 'inbox addon made at startup');
    const here = await call('from_here');
    assert.match(here.startingPoint.openWith, /Level 12 hunter in Razor Hill, Durotar, 1 quest in the log, 1 ready to hand in/);
    assert.match(here.startingPoint.staleSnapshot, /last save is 5 h ago.*pressing Load my plan/, 'a 5 hour old save is flagged');
    assert.deepEqual(here.handIns.quests, ['Thwarting Kolkar Aggression']);
    assert.ok(here.canPickUpNow.length > 0);
    const r = await call('resolve_goal', { goal: 'hand in my finished quests' });
    assert.ok(r.startingPoint.openWith, 'resolve_goal carries the starting point too');
    const ch = await call('get_character');
    assert.equal(ch.askedInGame, undefined, 'typed questions are answered in the AI app now, not in game');
    const tools = (await client.listTools()).tools.map(t => t.name);
    assert.ok(!tools.includes('reply_in_game'));
  } finally { await client.close(); }
  // The AI app's name goes to the game, so it can say "in Claude".
  const c2 = await connect(game, 'claude-ai');
  try {
    await c2.call('doctor');
    const inbox = fs.readFileSync(path.join(game, 'Interface', 'AddOns', 'Legwork_Inbox', 'Inbox.lua'), 'utf8');
    assert.match(inbox, /app = "Claude"/);
  } finally { await c2.client.close(); }
});

// 0.8.0, from player feedback: reputation gates, plans built from a quest list, hand-written steps
// filled in and checked, and the addon installed by the connector.
test('Rep-gated NPCs, plans from a quest list, and checks on hand-written steps', { skip, timeout: 120000 }, async () => {
  const game = sandbox(`
    ["reps"] = { { ["id"] = 576, ["name"] = "Timbermaw Hold", ["value"] = -2970, ["standing"] = 3 } },`);
  const { client, call } = await connect(game);
  try {
    const ch = await call('get_character');
    assert.ok(ch.reputations.some(r => /^Timbermaw Hold: Unfriendly/.test(r)), 'reputations are shown');
    const r = await call('resolve_goal', { goal: '92066' });
    assert.equal(r.repNeeded?.[0]?.faction, 'Timbermaw Hold', 'The Twin Bears needs Timbermaw rep');
    assert.equal(r.repNeeded[0].short, 2970);
    assert.equal(r.steps[0].done.t, 'rep');
    assert.match(r.steps[0].text, /Get to Neutral with Timbermaw Hold \(2,970 rep to go\)/);
    assert.ok(r.blocked.some(b => /Lorekeeper Nok won't talk to you below Neutral/.test(b)));
    const avail = await call('quests_available', { minLevel: 1, maxLevel: 70, limit: 400 });
    assert.ok(!avail.quests.some(q => q.id === 92066), 'not listed as available');

    const felwood = [
      { quest: 8461 },
      { text: 'Set your Hearthstone to Everlook' },
      { text: 'Fly to Winterspring' },
      { text: 'Delete Linen Cloth from your bags' },
      { quest: 92066, action: 'handin' },
    ];
    // 0.22.0: the review sends it back. Lorekeeper Nok won't talk to this character yet, and a plan
    // this size with quests in it needs a research brief.
    const sent = await call('plan_from_quests', { goal: 'Felwood list', items: felwood });
    assert.equal(sent.saved, false, 'not saved');
    assert.ok(sent.review.mustFix.some(m => /Lorekeeper Nok won't talk/.test(m)) && sent.review.mustFix.some(m => /no research brief/.test(m)), JSON.stringify(sent.review));
    assert.equal(sent.review.mustFix.filter(m => /Lorekeeper Nok/.test(m)).length, 1, 'one line per problem, not one per step');
    assert.ok(!readInbox(paths(game)).inbox.plans?.['Hunter-Realm']?.some(p => p.goal === 'Felwood list'), 'nothing reached the game');
    // The held draft can't slip through save_plan either.
    const slip = await call('save_plan', { draft_id: sent.draft_id });
    assert.equal(slip.saved, false, 'a held draft is reviewed again');
    const brief = await call('research_brief', { goal: 'Felwood quests' });
    assert.match(brief.brief_id, /^brief-/);
    // With the brief, but nothing saying where the steps came from.
    const noSrc = await call('plan_from_quests', { goal: 'Felwood list', items: felwood, brief_id: brief.brief_id });
    assert.ok(noSrc.saved === false && noSrc.review.mustFix.some(m => /where these steps came from/.test(m)), JSON.stringify(noSrc.review));
    // The player knows about the reputation and wants the plan anyway: accept, with the reason kept.
    const built = await call('plan_from_quests', { goal: 'Felwood list', items: felwood, brief_id: brief.brief_id,
      sources: [{ url: 'https://example.com/felwood', what: 'quest order' }], accept: 'The player is grinding Timbermaw reputation first and asked for the list now.' });
    assert.equal(built.saved, 'Felwood list');
    assert.match(built.review.verdict, /Saved as you asked/);
    const kept = readInbox(paths(game)).inbox.plans['Hunter-Realm'][0].src;
    assert.equal(kept.sources[0].url, 'https://example.com/felwood'); assert.equal(kept.brief, 'chain'); assert.match(kept.accepted, /Timbermaw/);
    assert.ok(built.withTargets >= 3, 'quest steps get targets');
    // 0.15.1 (#3): a hand-in with no pick-up before it gets the pick-up step instead of a warning.
    assert.ok(!built.warnings.some(w => /no earlier step picks it up/.test(w)), 'no hand-in warning');
    const steps = readInbox(paths(game)).inbox.plans['Hunter-Realm'][0].steps;
    const pick = steps.findIndex(x => x.done.t === 'quest_accepted' && x.done.id === 92066);
    assert.ok(pick >= 0 && pick < steps.findIndex(x => x.done.t === 'quest_done' && x.done.id === 92066), 'picked up first');
    assert.ok(built.warnings.some(w => /Lorekeeper Nok won't talk to the player/.test(w)), 'rep gate warned');
    const inbox = fs.readFileSync(path.join(game, 'Interface', 'AddOns', 'Legwork_Inbox', 'Inbox.lua'), 'utf8');
    assert.match(inbox, /t = "bind"/, 'Hearthstone step ticks itself');
    assert.match(inbox, /t = "zone"/, 'travel step ticks itself');
    assert.match(inbox, /t = "noitem"/, 'a Delete step ticks once the item is gone');
    const at = inbox.indexOf('text = "Fly to Winterspring"');
    const fly = inbox.slice(at, inbox.indexOf('text = ', at + 10));
    assert.match(fly, /mode = "fly"/, 'a Fly step is a flight');

    // Hand-written steps: missing targets and arrows are filled in, a wrong arrow is moved.
    const hand = await call('save_plan', { goal: 'By hand', steps: [
      { text: 'Pick up Deadwood of the North', done: { t: 'quest_accepted', id: 8461 } },
      { text: 'Hand it in at the wrong place', done: { t: 'quest_done', id: 8461 }, wp: { m: 1412, x: 0.5, y: 0.5 } },
    ] });
    assert.ok(hand.fixedForYou.filled >= 2);
    assert.equal(hand.fixedForYou.moved, 1);
    assert.ok(hand.warnings.some(w => /now points at Nafien/.test(w)));

    // Steps an AI wrote as plain sentences: each gets its quest's own check, so the guide moves on by
    // itself like a ready-made one. What still needs a click comes back, with how to fix it.
    const ai = await call('save_plan', { goal: 'AI wrote this', steps: [
      { text: 'Accept Deadwood of the North from Nafien' },
      { text: 'Kill 5 Deadwood Avengers in the north camp' },
      { text: 'Turn in "Deadwood of the North"' },
      { text: 'Have a look around the camp' },
    ] });
    const made = readInbox(paths(game)).inbox.plans['Hunter-Realm'].find(x => x.goal === 'AI wrote this').steps;
    assert.deepEqual(made.map(x => x.done.t), ['quest_accepted', 'objective', 'quest_done', 'manual']);
    assert.deepEqual(made.slice(0, 3).map(x => x.done.id), [8461, 8461, 8461]);
    assert.ok(made[0].wp && made[0].tg?.includes('Nafien'), 'the pick-up gets its NPC and arrow');
    assert.ok(made[1].wp, 'the objective gets its arrow');
    assert.equal(ai.tickByThemselves, 3);
    assert.equal(ai.needsClick.count, 1); assert.equal(ai.needsClick.steps[0].step, 4);
    assert.match(ai.needsClick.fix, /one action per step/);
    // A distance in yards would tick the step anywhere in the zone: it is a share of the map.
    await call('save_plan', { goal: 'Yards', steps: [{ text: 'Go to the camp', wp: { m: 1452, x: 0.6, y: 0.3 }, done: { t: 'near', m: 1452, x: 0.6, y: 0.3, r: 10 } }] });
    assert.equal(readInbox(paths(game)).inbox.plans['Hunter-Realm'].find(x => x.goal === 'Yards').steps[0].done.r, 0.03);
    // A place written the way a map shows it, or only in the sentence, still gets its arrow and its tick.
    const spots = await call('save_plan', { goal: 'Spots', steps: [
      { text: 'Go to the camp', kind: 'travel', done: { t: 'near', map: 1452, x: 60.2, y: 29.1, r: 0.03 } },
      { text: 'Go to the tall elf', wp: { map: 1452, x: 60.2, y: 29.1 } },
      { text: 'Go to the elf in Felwood\u2019s north camp (64.8, 8.1).', done: { t: 'near', r: 5 } },
      { text: 'Talk to Nafien' },
    ] });
    const spot = readInbox(paths(game)).inbox.plans['Hunter-Realm'].find(x => x.goal === 'Spots').steps;
    for (const x of spot.slice(0, 2)) { assert.deepEqual([x.wp.m, x.wp.x, x.wp.y], [1452, 0.602, 0.291]); assert.deepEqual([x.done.t, x.done.m, x.done.x], ['near', 1452, 0.602]); assert.equal(x.done.map, undefined); }
    assert.deepEqual([spot[2].wp?.m, spot[2].wp?.x, spot[2].done.t], [1448, 0.648, 'near']);
    assert.equal(spot[3].wp?.title, 'Nafien'); assert.equal(spot[3].done.t, 'manual', 'being there is not talking'); assert.equal(spots.needsClick.count, 1);
    assert.ok((await call('find', { query: 'Nafien', kind: 'npc' })).npcs[0].wp, 'find says where an NPC stands');
    // Several quests in one sentence become one step each; a name that isn't a quest is left alone.
    const three = [
      { text: 'Accept Deadwood of the North and Speak to Salfa' },
      { text: 'Accept the mission from the tall elf' },
    ];
    // 0.22.0: the review knows the chain. Speak to Salfa only opens once Deadwood of the North is handed in.
    const early = await call('save_plan', { goal: 'Three at once', steps: three });
    assert.equal(early.saved, false);
    assert.ok(early.review.mustFix.some(m => /"Speak to Salfa" can't be picked up until "Deadwood of the North" \(8461\) is handed in/.test(m)), JSON.stringify(early.review));
    assert.match(early.next, /accept: "<the reason>"/);
    const short = await call('save_plan', { draft_id: early.draft_id, accept: 'no' });
    assert.equal(short.saved, false, 'a reason has to say something');
    const many = await call('save_plan', { draft_id: early.draft_id, accept: 'Testing how one sentence splits into steps.' });
    assert.equal(many.saved, 'Three at once');
    const split = readInbox(paths(game)).inbox.plans['Hunter-Realm'].find(x => x.goal === 'Three at once').steps;
    assert.deepEqual(split.map(x => x.done.t), ['quest_accepted', 'quest_accepted', 'manual']);
    assert.equal(many.needsClick.count, 1);
  } finally { await client.close(); }
});

test('The connector installs the matching addon and never touches the inbox', async () => {
  const { installAddon } = await import('../src/inbox.mjs');
  const game = fs.mkdtempSync(path.join(os.tmpdir(), 'legwork-install-'));
  const p = { legwork: path.join(game, 'Legwork'), inboxDir: path.join(game, 'Legwork_Inbox') };
  const bundle = fs.mkdtempSync(path.join(os.tmpdir(), 'legwork-bundle-'));
  fs.cpSync(path.join(here, '..', '..', 'addon', 'Legwork'), path.join(bundle, 'Legwork'), { recursive: true });
  fs.mkdirSync(p.legwork, { recursive: true }); fs.mkdirSync(p.inboxDir, { recursive: true });
  fs.writeFileSync(path.join(p.legwork, 'Legwork.toc'), '## Version: 0.3.1\nCore.lua\n');
  fs.writeFileSync(path.join(p.inboxDir, 'Inbox.lua'), 'Legwork_Inbox = { plans = { x = 1 } }\n');
  const a = installAddon(p, bundle);
  assert.equal(a.from, '0.3.1'); assert.equal(a.to, VERSION); assert.ok(a.updated); assert.ok(a.restart, 'new files need a restart');
  assert.match(fs.readFileSync(path.join(p.legwork, 'Legwork.toc'), 'utf8'), new RegExp(`Version: ${VERSION}`));
  assert.match(fs.readFileSync(path.join(p.inboxDir, 'Inbox.lua'), 'utf8'), /x = 1/, 'plans untouched');
  assert.ok(installAddon(p, bundle).upToDate, 'second run does nothing');
  fs.rmSync(game, { recursive: true, force: true }); fs.rmSync(bundle, { recursive: true, force: true });
});

test('0.11: faction-right goals, attunement names, dungeon short names, guide plans that rebuild, every objective on the arrow', { skip, timeout: 120000 }, async () => {
  const game = sandbox();
  const { client, call } = await connect(game);
  try {
    // "Drakefire Amulet" is also the name of the Alliance quest: a Horde character gets the Horde chain.
    const amulet = await call('resolve_goal', { goal: 'Drakefire Amulet' });
    assert.match(amulet.via, /Blood of the Black Dragon Champion/);
    const ony = await call('resolve_goal', { goal: 'onyxia attunement' });
    assert.equal(ony.via, amulet.via);
    // An Alliance-only quest by id says so plainly instead of planning it.
    const goulash = (await call('find', { query: 'Redridge Goulash', kind: 'quest' })).quests[0];
    await assert.rejects(call('resolve_goal', { goal: String(goulash.id) }), /Alliance/);
    // Short names: "sm lib" is Scarlet Monastery's Library, never Ragefire Chasm.
    const sm = await call('dungeon_brief', { dungeon: 'sm lib' });
    assert.match(JSON.stringify(sm.goal || sm.dungeon || sm), /Scarlet Monastery/);
    assert.doesNotMatch(JSON.stringify(sm.goal || ''), /Ragefire/);
    // A guide-style plan keeps its list, so replan builds it again; a quest with several objectives
    // points the arrow at all of them, each tagged with its objective.
    // 0.22.0: the review stops a quest this character can't take (the first match is the other faction's)...
    const wrong = await call('plan_from_quests', { goal: 'Goulash run', items: [{ quest: goulash.id }] });
    if (wrong.saved === false) assert.ok(wrong.review.mustFix.length === 1 && /another race or faction/.test(wrong.review.mustFix[0]), JSON.stringify(wrong.review));
    // ...unless the AI says why it's right.
    const saved = await call('plan_from_quests', { goal: 'Goulash run', items: [{ quest: goulash.id }], accept: 'The player asked for this exact quest for another character.' });
    assert.ok(saved.steps >= 2);
    const { inbox } = readInbox(paths(game));
    const plan = inbox.plans['Hunter-Realm'].find(p => p.goal === 'Goulash run');
    assert.equal(plan.src.kind, 'list');
    const doStep = plan.steps.find(s => s.kind === 'do');
    assert.ok(doStep.pts.length > 3, 'places for every objective');
    assert.ok(new Set(doStep.pts.map(p => p.nm)).size >= 3, 'each place says which objective it is for');
    assert.ok(doStep.tg.length >= 3, 'every objective\'s mob is on the target key');
    const start = plan.steps.find(s => s.kind === 'start');
    assert.ok(start.lvl > 1, 'pick-ups carry their level so Nearby never offers them too early');
    const again = await call('replan', { plan_id: plan.id });
    assert.equal(again.steps, saved.steps);
  } finally { await client.close(); }
});

test('0.12: no heartbeat in the inbox, and side plans wait', { skip, timeout: 120000 }, async () => {
  const game = sandbox();
  const { client, call } = await connect(game);
  try {
    // 0.14.1: nothing answers in game any more, so the inbox carries no heartbeat.
    await new Promise(r => setTimeout(r, 2500)); // the Guide me watcher starts 1.5 s after the app connects
    const lw = readInbox(paths(game)).inbox.legwork || {};
    assert.equal(lw.alive, undefined); assert.equal(lw.auto, undefined);
    // A plan saved as a side plan keeps the flag; a normal one doesn't carry it.
    await call('plan_from_quests', { goal: 'Side job', items: [{ text: 'Buy arrows' }], switch: false });
    await call('plan_from_quests', { goal: 'Main job', items: [{ text: 'Sell junk' }] });
    const plans = readInbox(paths(game)).inbox.plans['Hunter-Realm'];
    assert.equal(plans.find(p => p.goal === 'Side job').switch, false);
    assert.equal(plans.find(p => p.goal === 'Main job').switch, undefined);
    // "st" and "Sunken Temple" are the Temple of Atal'Hakkar.
    for (const q of ['st', 'Sunken Temple']) {
      const b = await call('dungeon_brief', { dungeon: q });
      assert.match(JSON.stringify(b), /Atal'Hakkar/, q);
    }
  } finally { await client.close(); }
});

const ofaSkip = real && process.env.LEGWORK_TEST_OFA ? false : 'set LEGWORK_TEST_WOW and LEGWORK_TEST_OFA (a OneForAll folder) to run';
test('guide: OneForAll first, then Questie, else found false with what to do next', { skip: ofaSkip, timeout: 120000 }, async () => {
  const game = sandbox('', { ofa: true });
  const { client, call } = await connect(game);
  try {
    const ony = await call('guide', { goal: 'Onyxia attunement' });
    assert.match(ony.source, /^OneForAll /, 'the attunement comes from OneForAll');
    assert.match(ony.saved, /Drakefire Amulet/);
    assert.ok(ony.steps >= 8, `a real chain (${ony.steps} steps)`);
    assert.ok(!ony.firstSteps.some(t => /Dragonkin Menace|Helendis/.test(t)), 'no Alliance steps for a Horde character');
    const inbox = readInbox(paths(game)).inbox;
    const plan = inbox.plans['Hunter-Realm'].find(p => p.goal === ony.saved);
    assert.ok(plan.steps.some(st => st.done.t === 'item' && st.done.id === 16309), 'ticks when the amulet is in the bags');
    assert.ok(plan.steps.filter(st => st.tg).length >= 3, 'quest steps get targets');

    const key = await call('guide', { goal: 'how do i get the scholo key' });
    assert.match(key.saved, /Skeleton Key/, 'everyday names work');

    const hunter = await call('guide', { goal: "Rhok'delar" });
    assert.match(hunter.saved, /Rhok'delar/, 'class quests for this character\'s class');

    const q = await call('guide', { goal: 'Deadwood of the North' });
    assert.match(q.source, /^(OneForAll|Questie) /, 'a plain quest still works');

    const none = await call('guide', { goal: 'zzqx nothing like this' });
    assert.equal(none.found, false);
    assert.match(none.next, /Call research_brief with this goal/);
    assert.ok(none.oneForAllGuides.some(t => /Skeleton Key/.test(t)), 'lists what OneForAll can guide');
  } finally { await client.close(); }
});

test('0.14: sell, buy, repair and train steps tick by themselves and point at the nearest vendor or trainer', { skip, timeout: 120000 }, async () => {
  const game = sandbox();
  const { client, call } = await connect(game);
  try {
    // The sandbox has no world map data, so "nearest" means on the same map as the step before.
    const r = await call('plan_from_quests', { goal: 'Town stop', items: [
      { text: 'Go to Orgrimmar', wp: { m: 1454, x: 0.5, y: 0.5 } }, { text: 'Sell your junk' }, { text: 'Buy 200 Jagged Arrow' }, { text: 'Repair your gear' }, { text: 'Train new skills' }, { text: 'Talk to Marshal Bluewall' },
    ] });
    assert.equal(r.steps, 6);
    const plan = readInbox(paths(game)).inbox.plans['Hunter-Realm'].find(p => p.goal === 'Town stop');
    const [, sell, buy, repair, train, talk] = plan.steps;
    assert.deepEqual(sell.done, { t: 'visit', w: 'merchant', any: true }, 'the arrow picks the nearest vendor, but any vendor ticks it');
    assert.equal(sell.wp?.m, 1454, 'the arrow goes to a vendor in Orgrimmar');
    assert.equal(buy.done.t, 'item'); assert.equal(buy.done.n, 200, 'buying ticks when the arrows are in the bags');
    assert.deepEqual(repair.done, { t: 'visit', w: 'merchant', any: true });
    assert.ok(repair.wp, 'the arrow goes to someone who repairs');
    assert.deepEqual(train.done, { t: 'visit', w: 'trainer', any: true });
    assert.match(train.wp?.title || '', /Hunter Trainer/, 'the class trainer, not any trainer');
    assert.equal(talk.done.t, 'manual');
  } finally { await client.close(); }
});

// The player set Polestar and OneForAll to Not used in game: nothing asks for them, and Guide me builds from Questie.
test('Not used: no OneForAll or Polestar asked for, guide builds from Questie, the plan plays on Legwork\'s card', { skip, timeout: 120000 }, async () => {
  const game = sandbox('', { ofa: true });
  const sv = path.join(game, 'WTF', 'Account', 'TEST', 'SavedVariables', 'Legwork.lua');
  fs.writeFileSync(sv, fs.readFileSync(sv, 'utf8').replace('LegworkDB = {', 'LegworkDB = {\n  ["settings"] = { ["unlinked"] = { ["OneForAll"] = true, ["Polestar"] = true, ["LFGForever"] = true } },'));
  const { client, call } = await connect(game);
  try {
    const doc = await call('doctor');
    assert.match(doc.oneForAll, /^not used \(the player's choice/);
    assert.match(doc.polestar, /^not used \(the player's choice.*own step card/);
    assert.match(doc.notUsed, /^LFGForever, OneForAll, Polestar: the player set these to Not used/);
    const q = await call('guide', { goal: 'Deadwood of the North' });
    assert.equal(q.missing, undefined, 'OneForAll is not asked for');
    assert.match(q.source, /^Questie /, 'the chain comes from Questie alone, even with OneForAll in the folder');
    const none = await call('guide', { goal: 'zzqx nothing like this' });
    assert.equal(none.found, false);
    assert.match(none.oneForAll, /set OneForAll to Not used/);
    const saved = await call('save_plan', { goal: 'Group test', steps: [{ text: 'Kill Darkmaster Gandling', inst: 'Scholomance', done: { t: 'boss', name: 'Darkmaster Gandling' } }] });
    assert.match(saved.next, /opens on Legwork's own step card/);
    const inbox = fs.readFileSync(path.join(game, 'Interface', 'AddOns', 'Legwork_Inbox', 'Inbox.lua'), 'utf8');
    assert.match(inbox, /inst = "Scholomance"/, 'a dungeon step keeps its dungeon, for Find a group');
  } finally { await client.close(); }
});

// 40 ways players ask for what OneForAll guides. Each must land on the right guide.
test('guide: 40 everyday phrasings find the right OneForAll guide', { skip: ofaSkip, timeout: 300000 }, async () => {
  const game = sandbox('', { ofa: true });
  const { client, call } = await connect(game);
  const cases = [
    ['Onyxia attunement', /Drakefire/], ['ony attunement', /Drakefire/], ['onyxias lair', /Drakefire/], ['drakefire amulet', /Drakefire/],
    ['how do i get attuned to onyxia', /Drakefire/], ['onyxia attunment', /Drakefire/], ['scholo key', /Skeleton Key/], ['skeleton key', /Skeleton Key/],
    ['scholomance', /Skeleton Key/], ['how do i get the scholomance key', /Skeleton Key/], ['ubrs key', /Seal of Ascension/], ['seal of ascension', /Seal of Ascension/],
    ['upper blackrock spire', /Seal of Ascension/], ['brd key', /Blackrock Depths/], ['shadowforge key', /Shadowforge/], ['prison cell key', /Prison Cell/],
    ['strat key', /Key to the City/], ['key to the city', /Key to the City/], ['dire maul west', /Dire Maul: West/], ['dm west', /Dire Maul: West/],
    ['dm north', /Dire Maul: North/], ['dire maul north', /Dire Maul: North/], ['crescent key', /Crescent Key/], ['sm armory', /Armory/],
    ['scarlet key', /Scarlet Key/], ['sm cathedral', /Cathedral/], ['gnomer key', /Workshop Key/], ['workshop key', /Workshop Key/],
    ['gnomeregan', /Workshop Key/], ['mara portal', /Celebras/], ['scepter of celebras', /Celebras/], ['maraudon', /Celebras/],
    ['kroldok key', /Krol'dok/], ["krol'dok compound key", /Krol'dok/], ['dalaran sewer key', /Dalaran Sewer/], ['dalaran key', /Dalaran/],
    ["Rhok'delar", /Rhok'delar/], ['onyxia key', /Drakefire/], ['the dalaran sewer key', /Dalaran Sewer/], ['Cozy Sleeping Bag', /Cozy Sleeping Bag/],
  ];
  assert.equal(cases.length, 40);
  const wrong = [];
  try {
    for (const [goal, want] of cases) {
      const r = await call('guide', { goal });
      if (!r.found || !want.test(r.saved || '')) wrong.push(`${goal} -> ${r.saved || 'nothing'}`);
    }
    // Level gates: Rhok'delar needs level 60, so a level 54 hunter gets that step first.
    const rh = await call('guide', { goal: "Rhok'delar" });
    assert.equal(rh.firstSteps[0], 'Reach level 60');
  } finally { await client.close(); }
  assert.deepEqual(wrong, []);
});

// A class milestone lists every race's chain in one string: an orc in Orgrimmar gets the Orgrimmar one only.
test('guide: a class quest follows one chain, the one that starts nearest', { skip: ofaSkip, timeout: 120000 }, async () => {
  const game = sandbox('["race"] = "Orc", ["raceId"] = 2, ["map"] = 1454, ["zone"] = "Orgrimmar", ["level"] = 12,', { ofa: true });
  const { client, call } = await connect(game);
  try {
    for (const goal of ['tame beast', 'pet taming']) {
      const r = await call('guide', { goal });
      assert.match(r.saved, /Tame Beast/, goal);
      assert.match(r.firstSteps[0], /Sian'dur in Orgrimmar/, 'starts at the Orgrimmar hunter trainer');
      assert.ok(!r.firstSteps.some(t => /Kary Thunderhorn|Kali Remik|Yaw Sharpmane/.test(t)), 'no other race\'s chain');
    }
  } finally { await client.close(); }
});

// #3 from a play session: Forever-zone points, guide labels, flight paths, deletes, objectives Questie
// doesn't list, and hand-ins whose quest starts at the same object or NPC.
test('0.15.1: issue #3 fixes in plan_from_quests', { skip, timeout: 120000 }, async () => {
  const game = sandbox();
  const { client, call } = await connect(game);
  try {
    const r = await call('plan_from_quests', { goal: 'Issue 3', items: [
      { quest: 5096, action: 'objective', n: 2 },
      { quest: 5058, action: 'handin' },
      { text: 'RXP 54: Fly to Felwood' },
      { text: 'RXP 64: Hearth to Winterspring' },
      { text: "Get the Light's Hope Chapel flight path" },
      { text: 'RXP 60 (optional): Delete any leftover Videre Elixirs' },
      { text: 'RXP 53: Vizzie: sell junk, restock food and water' },
      { text: 'Go to the West fel pool, Felblood Scar', wp: { m: 2482, x: 0.43, y: 0.75 } },
      { text: 'Search the bone piles', wp: { m: 2482, x: 0.432, y: 0.752 } },
    ], brief_id: (await call('research_brief', { goal: 'level 53 to 54 in Felwood' })).brief_id, sources: [{ url: 'https://example.com/guide', what: 'the route being followed' }] });
    assert.equal(r.saved, 'Issue 3', JSON.stringify(r.review));
    assert.ok(r.warnings.some(w => /objective\(s\) in Questie's data, not 2/.test(w)), 'a missing objective is a warning, not an error');
    assert.ok(!r.warnings.some(w => /no earlier step picks it up/.test(w)), 'no hand-in warning for Mrs. Dalson\'s Diary');
    const plan = readInbox(paths(game)).inbox.plans['Hunter-Realm'][0];
    const by = re => plan.steps.find(s => re.test(s.text));
    assert.equal(by(/Scarlet Diversions/).done.t, 'quest_ready');
    const pick = plan.steps.findIndex(s => s.done.t === 'quest_accepted' && s.done.id === 5058);
    const hand = plan.steps.findIndex(s => s.done.t === 'quest_done' && s.done.id === 5058);
    assert.ok(pick >= 0 && pick < hand, 'picks up the diary quest before handing it in');
    assert.equal(by(/Fly to Felwood/).mode, 'fly');
    assert.equal(by(/Hearth to Winterspring/).done.t, 'zone');
    assert.deepEqual(by(/flight path/).done, { t: 'fp', name: "Light's Hope Chapel" });
    assert.deepEqual(by(/Videre/).done, { t: 'noitem', id: 11243 });
    assert.equal(by(/Vizzie/).done.t, 'visit');
    const pool = by(/fel pool/);
    assert.equal(pool.wp.f, 'l', 'Hyjal points are on the live map');
    assert.equal(pool.done.t, 'near');
    assert.equal(pool.done.f, 'l');
    assert.equal(by(/bone piles/).wp.f, 'l');
  } finally { await client.close(); }
});

test('0.15.1: Guide me reads past typos', { skip }, async () => {
  const { QuestieDB } = await import('../src/db.mjs');
  const { Zones } = await import('../src/zones.mjs');
  const { fixTypos, notAGoal } = await import('../src/guide.mjs');
  const p = paths(findGameDir(real, { defaults: [] }));
  const db = new QuestieDB(p.toc); const zones = new Zones(p.questieDb);
  assert.equal(fixTypos('Altarac Valley quest', { db, zones }), 'alterac valley quest');
  assert.equal(fixTypos('Onyxia attunement', { db, zones }), null);
  assert.equal(notAGoal('Copy my 56-58 Rested XP guide please'), 'levelling guide');
  assert.equal(notAGoal('Onyxia attunement'), null);
});

test('0.16.0: What next? builds hand-ins, log quests and pick-ups near you with no AI', { skip: ofaSkip, timeout: 120000 }, async () => {
  const game = sandbox('', { ofa: true });
  const sv = path.join(game, 'WTF', 'Account', 'TEST', 'SavedVariables', 'Legwork.lua');
  const now = Math.floor(Date.now() / 1000);
  fs.writeFileSync(sv, `LegworkDB = {
  ["lastChar"] = "Hunter-Realm",
  ["chars"] = { ["Hunter-Realm"] = {
    ["name"] = "Hunter", ["realm"] = "Realm", ["level"] = 12, ["class"] = "HUNTER", ["classId"] = 3,
    ["race"] = "Troll", ["raceId"] = 8, ["faction"] = "Horde", ["time"] = ${now - 60},
    ["map"] = 1411, ["x"] = 0.5, ["y"] = 0.5, ["zone"] = "Durotar", ["subzone"] = "Razor Hill", ["completed"] = "", ["money"] = 1000,
    ["log"] = { { ["id"] = 786, ["title"] = "Thwarting Kolkar Aggression", ["level"] = 12, ["complete"] = 1 } }, ["bags"] = {}, ["addonVersion"] = "${VERSION}",
  } },
}
`);
  const { client, call } = await connect(game);
  try {
    for (const goal of ['what next', "What's next?", 'what now']) {
      const r = await call('guide', { goal });
      assert.equal(r.found, true, goal);
      assert.match(r.saved, /^What next/, goal);
      assert.match(r.summary, /Hand in: Thwarting Kolkar Aggression/);
      assert.match(r.summary, /Pick up: /);
      assert.ok(r.steps >= 3, `${goal}: ${r.steps} steps`);
      if (process.env.LEGWORK_SHOW) console.log(JSON.stringify({ summary: r.summary, first: r.firstSteps }));
    }
    // The dashboard's Hand in button.
    const h = await call('guide', { goal: 'hand in' });
    assert.equal(h.found, true);
    assert.equal(h.saved, 'Hand in finished quests');
    assert.match(h.summary, /Hand in: Thwarting Kolkar Aggression/);
  } finally { await client.close(); }
});

test('0.22.0: the research brief, and the review of plans an AI wrote', { skip: ofaSkip, timeout: 120000 }, async () => {
  const game = sandbox(`
    ["skills"] = { { ["name"] = "Leatherworking", ["rank"] = 210, ["max"] = 225 }, { ["name"] = "Bows", ["rank"] = 270, ["max"] = 270 } },
    ["reps"] = { { ["name"] = "Argent Dawn", ["id"] = 529, ["value"] = 1200 }, { ["name"] = "Timbermaw Hold", ["id"] = 576, ["value"] = -3000 } },`, { ofa: true });
  const { client, call } = await connect(game);
  try {
    // The server tells every app about the brief and the review when it connects.
    const said = client.getInstructions();
    assert.match(said, /research_brief first, then plan_from_quests/);
    const raw = await client.callTool({ name: 'research_brief', arguments: { goal: 'pre-BiS for my hunter' } });
    assert.match(raw.content.at(-2).text + raw.content.at(-1).text, /Not saved while review\.mustFix has anything/, 'the rule for building comes with the brief');
    assert.ok((await client.listPrompts()).prompts.some(p => p.name === 'research'));

    // A gear goal: its own questions, the character's facts, and how the save will be judged.
    const gear = await call('research_brief', { goal: 'pre-BiS for my hunter' });
    assert.equal(gear.kind, 'gear');
    assert.match(gear.character.is, /level 54 .*hunter, Horde/);
    assert.deepEqual(gear.character.professions, ['Leatherworking 210'], 'professions, not weapon skills');
    assert.ok(gear.legworkKnows.gear.role, 'the role its stat weights use');
    assert.ok(gear.answerFirst.some(q => /item_sources/.test(q.with)) && gear.answerFirst.some(q => /pass its address in sources/.test(q.with)));
    assert.ok(gear.buildRules.length >= 6 && /not saved/.test(gear.review));
    assert.match(gear.startingPoint.openWith, /Level 54 hunter/);

    // A goal Legwork has a ready-made guide for: the brief says so, so the AI doesn't rebuild it.
    const ony = await call('research_brief', { goal: 'Onyxia attunement' });
    assert.equal(ony.kind, 'attunement');
    assert.match(ony.legworkKnows.guide, /from OneForAll .*ready-made/);
    assert.match(ony.next, /Call guide with this goal first/);
    assert.ok(ony.legworkKnows.quests.every(q => q.id && q.status), 'matching quests carry ids and where the character stands');

    const rep = await call('research_brief', { goal: 'Argent Dawn to revered' });
    assert.equal(rep.kind, 'reputation');
    assert.deepEqual(rep.legworkKnows.reputations, ['Argent Dawn: Neutral (1200)']);
    const prof = await call('research_brief', { goal: 'level leatherworking to 300' });
    assert.deepEqual(prof.legworkKnows.professions, ['Leatherworking: 210 of 225'], 'weapon skills are not professions');

    // Legwork's own drafts are not reviewed: they come from the data already.
    const own = await call('resolve_goal', { goal: 'Deadwood of the North' });
    const ownSaved = await call('save_plan', { draft_id: own.draft_id });
    assert.ok(ownSaved.saved && ownSaved.review === undefined);
    // A lazy plan: six sentences, nothing that can tick. Sent back, with the way to fix it.
    const lazy = await call('save_plan', { goal: 'Pre-BiS', steps: ['Run Scholomance for the bow', 'Run Stratholme for the cape', 'Farm Blackrock Depths for the ring', 'Buy the belt on the auction house', 'Do the Winterspring quests for the trinket', 'Ask a leatherworker for the gloves'].map(text => ({ text })) });
    assert.equal(lazy.saved, false);
    assert.ok(lazy.review.mustFix.some(m => /5 of 6 steps .* wait for the player to click/.test(m)), JSON.stringify(lazy.review));
    assert.ok(lazy.review.score < 100);
    // A brief for another character can't be reused.
    await assert.rejects(call('save_plan', { goal: 'x', steps: [{ text: 'Sell junk' }], brief_id: 'brief-nope-1' }), /Unknown brief_id/);
    // A good plan, with the brief and where it came from, saves with a clean review.
    const good = await call('plan_from_quests', { goal: 'Deadwood', items: [{ quest: 8461 }], brief_id: ony.brief_id, sources: [{ what: 'Legwork tools: find and resolve_goal' }] });
    assert.equal(good.saved, 'Deadwood');
    assert.equal(good.review.mustFix, undefined);
    // The play log keeps each review, so the feedback report shows how plans were made.
    const log = fs.readFileSync(path.join(game, 'WTF', 'Legwork-log.jsonl'), 'utf8').trim().split('\n').map(l => JSON.parse(l));
    assert.ok(log.some(e => e.e === 'brief' && e.kind === 'gear'));
    assert.ok(log.some(e => e.e === 'review' && e.saved === false && e.must >= 1) && log.some(e => e.e === 'review' && e.saved === true));
  } finally { await client.close(); }
});

test('0.24.0: every plan is fitted to the tool that plays it, and the player changes the setup by asking', { skip, timeout: 120000 }, async () => {
  const game = sandbox(`
    ["setup"] = { ["who"] = { { ["job"] = "Guide steps", ["who"] = "Polestar" }, { ["job"] = "Selling greys", ["who"] = "nobody", ["note"] = "off" } },
      ["twice"] = {}, ["addons"] = { ["Polestar"] = "loaded", ["Pathlab"] = "missing" } },`);
  fs.mkdirSync(path.join(game, 'Interface', 'AddOns', 'Polestar'));
  const { client, call } = await connect(game);
  const box = () => readInbox(paths(game)).inbox;
  try {
    assert.match(client.getInstructions(), /settings \(their screen, addons and helpers\)/);
    // A plan Legwork built itself gets the same fit check as one an AI wrote.
    const own = await call('resolve_goal', { goal: 'Deadwood of the North' });
    const saved = await call('save_plan', { draft_id: own.draft_id });
    assert.equal(saved.fit.playsIn, 'Polestar');
    assert.match(saved.fit.ticksByItself, /^\d+ of \d+ steps$/);
    assert.match(saved.next, /Polestar/);
    // One line of a quest: Legwork looks up what the line is about, so Polestar can watch it.
    const q = (await call('find', { query: 'Deadwood of the North' })).quests?.[0] || {};
    const line = await call('save_plan', { goal: 'One line', accept: 'a short test plan', steps: [
      { text: 'Pick up the quest', done: { t: 'quest_accepted', id: 8461 } }, { text: 'Do the first line', done: { t: 'objective', id: 8461, n: 1 } }, { text: 'Hand it in', done: { t: 'quest_done', id: 8461 } }] });
    assert.ok(line.saved, JSON.stringify(line).slice(0, 400));
    const stored = Object.values(box().plans).flat().find(p => p.goal === 'One line');
    const ob = stored.steps.find(st => st.done?.t === 'objective').done.ob;
    assert.ok(ob && ['kill', 'item', 'object'].includes(ob.k) && ob.name, `what the line is about: ${JSON.stringify(ob)} (${q.name})`);
    assert.equal(line.fit.ticksByItself, '3 of 3 steps');

    // The setup as it stands: switches with their defaults, the addons, who does what.
    const now = await call('settings');
    const sw = k => now.switches.find(e => e.key === k);
    assert.deepEqual([sw('selljunk').on, sw('selljunk').default, sw('minimap').on, sw('minimap').default], [false, 'off', true, 'on']);
    assert.equal(sw('selljunk').label, 'Sell grey items at vendors', 'an entry that runs over two lines is read whole');
    assert.ok(now.switches.length >= 20 && now.switches.every(e => e.label && e.what));
    assert.deepEqual([sw('dungeonmap').on, sw('dungeonmap').label], [false, 'Switch the dungeon overlay on at my first dungeon'], '0.25.0: the calm screen leaves the overlay to its key');
    assert.deepEqual(now.addons.map(a => a.folder), ['QuestieDB', 'OneForAll', 'Polestar', 'DungeonNav', 'LFGForever', 'Pathlab', 'TacoTip']);
    assert.deepEqual([sw('calm').on, sw('floating').on], [true, false]);
    assert.match(now.screen, /^calm/);
    assert.ok(now.addons.every(a => a.used && a.does));
    assert.deepEqual(now.whoDoesWhat, ['Guide steps: Polestar', 'Selling greys: nobody (off)']);
    assert.equal(now.changed, undefined); assert.equal(box().settings, undefined, 'looking changes nothing');

    // "Sell my greys, and I don't want Polestar": saved for the next Sync, and said back.
    const ch = await call('settings', { set: { selljunk: true }, use: { Polestar: false }, role: 'tank' });
    assert.deepEqual(ch.changed, ['Sell grey items at vendors: on', 'Polestar: not used', 'Gear role: tank']);
    assert.match(ch.next, /press Load my plan/);
    assert.ok(ch.switches.find(e => e.key === 'selljunk').on && !ch.addons.find(a => a.folder === 'Polestar').used && ch.gearRole === 'tank');
    const first = box().settings;
    assert.deepEqual([first.set, first.use, first.role], [{ selljunk: true }, { Polestar: false }, 'tank']);
    // A second ask before the game has synced is added to the first, under a new id.
    await call('settings', { set: { minimap: false } });
    const second = box().settings;
    assert.ok(second.id > first.id);
    assert.deepEqual([second.set, second.use, second.role], [{ selljunk: true, minimap: false }, { Polestar: false }, 'tank']);
    assert.match((await call('settings')).waiting, /next loading screen/);
    // The full screen, asked for: the switches that only the calm one keeps off come on by default.
    const full = await call('settings', { set: { calm: false } });
    assert.deepEqual(full.changed, ['Calm screen: off']);
    assert.match(full.screen, /^full/);
    assert.deepEqual(['dungeonmap', 'floating', 'fullpolestar', 'travelpanel', 'addonbuttons', 'repair'].map(k => full.switches.find(e => e.key === k).on), [true, true, true, true, true, false]);
    await call('settings', { set: { calm: true } });
    // A plan saved now is fitted to the setup the player asked for: Legwork's own card.
    const again = await call('save_plan', { draft_id: (await call('resolve_goal', { goal: 'Deadwood of the North' })).draft_id });
    assert.equal(again.fit.playsIn, "Legwork's own step card");
    assert.match(again.next, /step card/);
    // What can't be asked for.
    await assert.rejects(call('settings', { set: { autoplay: true } }), /No switch called "autoplay"/);
    await assert.rejects(call('settings', { use: { QuestieDB: false } }), /can't be set to Not used/);
    assert.deepEqual(box().settings.set, { selljunk: true, minimap: false, calm: true }, 'a refused ask changes nothing');
    const log = fs.readFileSync(path.join(game, 'WTF', 'Legwork-log.jsonl'), 'utf8').trim().split('\n').map(l => JSON.parse(l));
    assert.ok(log.some(e => e.e === 'fit' && e.tool === 'Polestar') && log.some(e => e.e === 'settings' && e.set.includes('selljunk')));
  } finally { await client.close(); }
});

// 0.25.0: what a group running one side of Stratholme gets, and what the character already has.
test('0.25.0: issue #5: Stratholme by side, the weekly quest\'s items, the right quest ender, an alt from an older addon', { skip, timeout: 120000 }, async () => {
  const game = sandbox(`
    ["skills"] = { { ["name"] = "Skinning", ["rank"] = 300, ["max"] = 300 }, { ["name"] = "Bows", ["rank"] = 268, ["max"] = 270 } },`);
  const sv = path.join(game, 'WTF', 'Account', 'TEST', 'SavedVariables', 'Legwork.lua');
  const now = Math.floor(Date.now() / 1000);
  fs.writeFileSync(sv, fs.readFileSync(sv, 'utf8')
    .replace('["level"] = 54', '["level"] = 60')
    .replace('["log"] = {}', `["log"] = {
      { ["id"] = 5944, ["title"] = "In Dreams", ["complete"] = true, ["objectives"] = {} },
      { ["id"] = 96087, ["title"] = "In Demand - Plague Records", ["level"] = 60, ["objectives"] = {
        { ["text"] = "Headmaster's Records: 0/1", ["done"] = false, ["need"] = 1 }, { ["text"] = "Grain Shipment Records: 0/1", ["done"] = false, ["need"] = 1 },
        { ["text"] = "Dathrohan's Correspondance: 0/1", ["done"] = false, ["need"] = 1 } } } }`)
    .replace('["chars"] = {', `["chars"] = { ["Alt-Realm"] = { ["name"] = "Alt", ["realm"] = "Realm", ["level"] = 12, ["class"] = "MAGE", ["classId"] = 8, ["race"] = "Troll", ["raceId"] = 8, ["faction"] = "Horde", ["time"] = ${now - 86400 * 9}, ["addonVersion"] = "0.20.0", ["log"] = {}, ["bags"] = {}, ["completed"] = "" },`));
  const { client, call } = await connect(game);
  try {
    const ch = await call('get_character');
    assert.deepEqual([ch.professions, ch.weaponSkills], [['Skinning 300/300'], ['Bows 268/270']]);
    assert.ok(ch.questLog.find(q => q.id === 5944).level > 0, 'a level the game did not give comes from Questie');
    assert.match((await call('doctor')).versions, /^all /, 'an alt last played on an older addon is not a mismatch');

    const all = await call('dungeon_brief', { dungeon: 'Stratholme' });
    const dead = await call('dungeon_brief', { dungeon: 'strat undead' });
    const live = await call('dungeon_brief', { dungeon: 'Stratholme living side' });
    assert.ok(dead.bossOrder.includes('Baron Rivendare') && !dead.bossOrder.includes('Balnazzar'), dead.bossOrder.join());
    assert.ok(live.bossOrder.some(b => /Balnazzar|Dathrohan/.test(b)) && !live.bossOrder.includes('Baron Rivendare'), live.bossOrder.join());
    assert.equal(all.bossOrder.length, new Set([...dead.bossOrder, ...live.bossOrder]).size, 'the whole dungeon is both sides');
    assert.ok(all.quests.some(q => q.id === 96087), 'the weekly quest is in the brief though Questie does not know it');
    const text = b => b.steps.map(s => s.text).join('\n');
    assert.match(text(live), /Dathrohan's Correspond/);
    assert.doesNotMatch(text(dead), /Get Dathrohan's Correspond/, 'an item from the other side is not a step on this one');
    // resolve_goal reads the same words.
    assert.deepEqual((await call('resolve_goal', { goal: 'strat undead' })).bossOrder, dead.bossOrder);

    // "In Dreams" ends at the tower, not at the hut where the chain began.
    const inn = await call('resolve_goal', { goal: 'hand in my finished quests' });
    const dreams = inn.steps.find(s => /In Dreams/.test(s.text));
    assert.match(dreams.text, /Lord Tirion Fordring.*Western Plaguelands/);
  } finally { await client.close(); }
});

test('0.29.0: get_character says what you wear and carry, by name', { skip, timeout: 120000 }, async () => {
  const game = sandbox(`
    ["xp"] = 12000, ["xpMax"] = 40000, ["rested"] = 9000, ["unspent"] = 2,
    ["talents"] = { { ["name"] = "Beast Mastery", ["n"] = 5 }, { ["name"] = "Marksmanship", ["n"] = 40 } },
    ["gear"] = { { ["s"] = 1, ["id"] = 7719, ["n"] = "Raging Berserker's Helm", ["il"] = 44 }, { ["s"] = 11, ["id"] = 12001, ["n"] = "Onyx Ring of the Bear" }, { ["s"] = 12, ["id"] = 7731 } },
    ["names"] = { [9999991] = "Bandit Cloak of the Monkey" }, ["bank"] = { [2589] = 40 }, ["bankTime"] = ${Math.floor(Date.now() / 1000)},`);
  const file = path.join(game, 'WTF', 'Account', 'TEST', 'SavedVariables', 'Legwork.lua');
  const many = Array.from({ length: 70 }, (_, i) => `[${8000000 + i}] = 1`).join(', ');
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('["bags"] = {}', `["bags"] = { [2589] = 12, [6948] = 1, [9999991] = 1, ${many} }`));
  const { client, call } = await connect(game);
  try {
    const c = await call('get_character');
    assert.match(c.xp, /12000 of 40000 \(30%\), rested for 9000 more/);
    assert.deepEqual(c.talents, ['Beast Mastery 5', 'Marksmanship 40']);
    assert.equal(c.talentPointsToSpend, 2);
    assert.match(c.gear.Head, /Raging Berserker's Helm \(item level 44\)/);
    assert.match(c.gear.Ring, /^Onyx Ring of the Bear.*; Ghostshard Talisman|^Onyx Ring of the Bear.*; /);
    assert.match(c.gear.emptySlots, /Chest/);
    assert.ok(c.bags.includes('Linen Cloth x12'), c.bags.join(' | '));
    assert.ok(c.bags.includes('Bandit Cloak of the Monkey') && c.bags.includes('Hearthstone'));
    assert.equal(c.bags.length, 60);
    assert.match(c.bagsMore, /13 more kinds/);
    const all = await call('get_character', { detail: 'bags' });
    assert.equal(all.bags.length, 73);
    assert.deepEqual((await call('get_character', { detail: 'bank' })).bank, ['Linen Cloth x40']);
  } finally { await client.close(); }
});

test('0.29.0: remembered between chats, eight plans with a word about the ninth, and the live test message', { skip, timeout: 120000 }, async () => {
  const game = sandbox();
  let c = await connect(game);
  try {
    await c.call('remember', { text: 'Plays an hour on weekday evenings', kind: 'time' });
    await c.call('remember', { text: 'Wants the Onyxia attunement', kind: 'goal', character: 'Hunter' });
  } finally { await c.client.close(); }
  c = await connect(game, 'another-app');
  try {
    const here = await c.call('from_here');
    assert.deepEqual(here.remembered, ['goal: Wants the Onyxia attunement', 'time: Plays an hour on weekday evenings']);
    assert.match(here.lately[0], /level 54, last in Un'Goro Crater/);
    assert.deepEqual((await c.call('get_character')).remembered, here.remembered);
    assert.deepEqual((await c.call('forget', { text: 'weekday' })).forgot, ['Plays an hour on weekday evenings']);
    let last;
    for (let i = 1; i <= 9; i++) last = await c.call('save_plan', { goal: `Plan ${i}`, steps: [{ text: `Go ${i}`, done: { t: 'zone', name: 'Azshara' } }] });
    assert.match(last.note, /eight plans per character, so "Plan 1" made room.*set aside with its ticks, not lost/);
    const away = (await c.call('list_plans')).setAside;
    const back = Object.values(away)[0]; assert.deepEqual(back.map(p => p.goal), ['Plan 1']);
    assert.match(String(await c.call('archive_plan', { plan_id: back[0].id, bring_back: true })), /"Plan 1" is back in the list.*"Plan 2" made room/);
    assert.deepEqual(Object.values((await c.call('list_plans')).setAside)[0].map(p => p.goal), ['Plan 2']);
    const t = await c.call('doctor', { test: 'live' });
    assert.ok(t.sent); assert.equal(t.needsRestart, undefined); assert.match(t.tellThePlayer, /Load my plan/);
    const slot = fs.readFileSync(path.join(game, 'Interface', 'AddOns', 'Legwork_Live3', 'Live.lua'), 'utf8');
    assert.match(slot, /Plan 9/); assert.match(slot, /test/);
    assert.match((await c.call('doctor')).plansWithoutLoadingScreen, /not tried/);
  } finally { await c.client.close(); }
});

test('0.34.0: keys, what a quest will take, and what is missing reach the AI (#7)', { skip, timeout: 120000 }, async () => {
  const game = sandbox(`
    ["keys"] = { [12382] = 1 }, ["gear"] = { { ["s"] = 3, ["id"] = 16679, ["n"] = "Beaststalker's Mantle" } },`);
  const f = path.join(game, 'WTF', 'Account', 'TEST', 'SavedVariables', 'Legwork.lua');
  fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace('["level"] = 54', '["level"] = 60').replace('["completed"] = ""', '["completed"] = "8947,8948"')
    .replace('["log"] = {}', '["log"] = { { ["id"] = 8949, ["title"] = "Falrin\'s Vendetta", ["objectives"] = {} } }').replace('["bags"] = {}', '["bags"] = { [20520] = 1 }'));
  const { client, call } = await connect(game);
  try {
    const me = await call('get_character');
    assert.equal(me.keys, 'Key to the City');
    assert.ok(me.keepForQuests.some(k => /^4 Dark Rune: for "The Instigator's Enchantment" \(the next quest\)/.test(k)), String(me.keepForQuests));
    const scholo = await call('dungeon_brief', { dungeon: 'Scholomance' });
    assert.equal(scholo.lockedDoors[0].have, false);
    assert.ok(scholo.neededLater.some(x => x.item === 'Dark Rune'));
    assert.equal((await call('dungeon_brief', { dungeon: 'Stratholme undead' })).lockedDoors[0].have, true);
    const goal = await call('resolve_goal', { goal: "The Instigator's Enchantment" });
    assert.equal(goal.materials.find(m => m.name === 'Dark Rune').missing, 3);
  } finally { await client.close(); }
});

test('0.36.0: an addon updated while the AI app is open is read again, with no restart of the app', { skip, timeout: 120000 }, async () => {
  const game = sandbox();
  const { client, call } = await connect(game);
  try {
    const goal = async () => (await call('resolve_goal', { goal: 'Blackmaw Hold' })).draft_id;
    const draft = await goal();
    const link = path.join(game, 'Interface', 'AddOns', 'QuestieDB'), from = fs.realpathSync(link);
    fs.rmSync(link); // as in the middle of an update
    assert.match((await call('find', { query: 'Blackmaw Magic', type: 'quest' }).then(JSON.stringify)), /Blackmaw Magic/, 'the data in hand does meanwhile');
    fs.cpSync(from, link, { recursive: true });
    const toc = path.join(link, 'QuestieDB_Forever.toc');
    fs.writeFileSync(toc, fs.readFileSync(toc, 'utf8').replace(/^## Version:.*$/m, '## Version: 99.1.0'));
    assert.match((await call('doctor')).questieData, /QuestieDB 99\.1\.0/);
    assert.ok((await call('save_plan', { draft_id: draft, goal: 'Blackmaw Hold prep' })).steps > 5, 'a plan made before the update is still there');
    assert.ok(await goal());
  } finally { await client.close(); }
});
