#!/usr/bin/env node
// Legwork: ask Claude for the full steps to a WoW Forever goal, from your character's real state.
import fs from 'fs';
import path from 'path';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { QuestieDB } from './src/db.mjs';
import { INSTRUCTIONS } from './src/instructions.mjs';
import { Zones } from './src/zones.mjs';
import { Planner } from './src/planner.mjs';
import { appendLog, readLog, buildReport, reportPath, ISSUE_URL } from './src/feedback.mjs';
import { findGameDir, paths, loadCharacter, readLegworkDB, addonTocVersion, cleanSetting } from './src/character.mjs';
import { loadDropRates, loadFactionFixes, loadRxpFlightTimes } from './src/extras.mjs';
import { readInbox, writeInbox, plansOf, ensureInboxAddon } from './src/inbox.mjs';
import { VERSION } from './src/version.mjs';



const cfgPath = cleanSetting(process.env.LEGWORK_WOW_PATH || process.env.WOW_PATH || '');
let state = null;
function ctx() {
  if (state) return state;
  const game = findGameDir(cfgPath);
  const p = paths(game);
  const db = new QuestieDB(p.toc);
  const zones = new Zones(p.questieDb);
  const extras = { drops: loadDropRates(p.questieDb), fixes: loadFactionFixes(p.questieDb), rxpFlights: loadRxpFlightTimes(path.dirname(p.questieDb)) };
  // The inbox addon is made by the connector, not shipped in the zip, so an addon update can't wipe plans.
  try { ensureInboxAddon(p); } catch {}
  state = { game, p, db, zones, extras, planner: new Planner(db, zones, extras), drafts: new Map(), n: 0 };
  return state;
}
const ok = obj => ({ content: [{ type: 'text', text: typeof obj === 'string' ? obj : JSON.stringify(obj, null, 1) }] });
const fail = e => ({ isError: true, content: [{ type: 'text', text: String(e?.message || e) }] });
const wrap = fn => async args => { try { return ok(await fn(args || {})); } catch (e) { return fail(e); } };
const ago = t => { if (!t) return 'never'; const m = Math.round((Date.now() / 1000 - t) / 60); return m < 60 ? `${m} min ago` : m < 2880 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`; };
const slug = s => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'plan';

const server = new McpServer({ name: 'legwork', version: VERSION }, { instructions: INSTRUCTIONS });

server.registerTool('get_character', {
  title: 'Get character',
  description: "The player's character as of their last Sync: level, race/class, zone, quests in log, completed count, professions, money, bags. Defaults to the last character they played.",
  inputSchema: { character: z.string().optional().describe('Name or Name-Realm; defaults to the last one played') },
}, wrap(({ character }) => {
  const { game, db } = ctx();
  const ch = loadCharacter(game, character);
  return {
    character: ch.key, level: ch.level, race: ch.race, class: ch.classFile, faction: ch.faction,
    zone: [ch.zone, ch.subzone].filter(Boolean).join(' / '), hearth: ch.hearth,
    gold: +(ch.money / 10000).toFixed(2), snapshot: ago(ch.time),
    questsCompleted: ch.completed.size,
    questLog: [...ch.log.values()].map(q => ({ id: q.id, name: q.title, level: q.level, ready: q.complete || undefined })),
    professions: ch.skills.filter(s => s.max >= 75 || /smith|tailor|leather|alchem|enchant|engineer|herb|mining|skinning|cooking|fishing|first aid/i.test(s.name)).map(s => `${s.name} ${s.rank}/${s.max}`),
    bagItems: ch.bags.size, bankKnown: ch.bankTime ? `bank seen ${ago(ch.bankTime)}` : 'bank not seen yet (open it once in game)',
    otherCharacters: ch.others.filter(k => k !== ch.key),
    flightPoints: ch.taxi.length ? ch.taxi.length : 'not recorded yet (open a flight map once in game)',
    wantsReplan: ch.replan ? `yes: the player pressed Replan in game for plan "${ch.replan.plan}". Call replan.` : undefined,
    addonVersion: ch.addonVersion || 'unknown (older than 0.3.0)',
  };
}));

server.registerTool('find', {
  title: 'Find quest, item, NPC, object or dungeon',
  description: 'Search Questie\'s Forever data by name. Use to turn the player\'s words into ids.',
  inputSchema: { query: z.string(), kind: z.enum(['quest', 'item', 'npc', 'object', 'dungeon', 'any']).optional() },
}, wrap(({ query, kind = 'any' }) => {
  const { db, zones } = ctx();
  const out = {};
  const want = k => kind === 'any' || kind === k;
  if (want('quest')) out.quests = db.search('Quest', query, 8).map(r => { const q = db.quest(r.id); return { ...r, level: q?.questLevel, minLevel: q?.requiredLevel, zone: zones.name(q?.zoneOrSort) }; });
  if (want('item')) out.items = db.search('Item', query, 8);
  if (want('npc')) out.npcs = db.search('Npc', query, 6);
  if (want('object')) out.objects = db.search('Object', query, 4);
  if (want('dungeon')) out.dungeons = zones.findDungeon(query).map(d => ({ id: d.id, name: d.name }));
  return out;
}));

function keepDraft(plan, ch, src) {
  const s = ctx();
  const id = `${slug(plan.goal)}-${++s.n}`;
  s.drafts.set(id, { ...plan, character: ch.key, src });
  return id;
}

const TURN_INS = /\b(hand.?ins?|turn.?ins?|clear (my )?(quest ?)?log|finished quests)\b/i;
function resolve(goal, kind, ch) {
  const { db, zones, planner } = ctx();
  goal = String(goal).trim();
  const num = /^\d+$/.test(goal) ? Number(goal) : null;
  if (kind === 'turn_ins' || (kind === 'auto' && TURN_INS.test(goal))) return planner.turnIns(ch);
  if (kind === 'dungeon' || (kind === 'auto' && !num && zones.findDungeon(goal.replace(/ prep$/i, '')).some(d => d.name.toLowerCase() === goal.toLowerCase().replace(/ prep$/, '')))) return planner.dungeonBrief(goal.replace(/ prep$/i, ''), ch);
  if (kind === 'item' || (kind === 'auto' && num && !db.quest(num) && db.item(num))) return planner.resolveItem(num ?? db.search('Item', goal, 1)[0]?.id, ch);
  if (num) return planner.resolveQuest(num, ch);
  const qs = db.search('Quest', goal, 5); const its = db.search('Item', goal, 5);
  const exactQ = qs.find(q => q.name.toLowerCase() === goal.toLowerCase());
  const exactI = its.find(i => i.name.toLowerCase() === goal.toLowerCase());
  if (kind === 'item' || (!exactQ && exactI)) return planner.resolveItem((exactI || its[0]).id, ch);
  if (qs.length) {
    // Several quests can share a name (faction/class versions): pick the one this character can do.
    const cands = qs.filter(q => q.name.toLowerCase() === (exactQ || qs[0]).name.toLowerCase()).map(q => planner.quest(q.id));
    const pick = cands.find(q => planner.raceOk(q, ch) && planner.classOk(q, ch)) || cands[0];
    const r = planner.resolveQuest(pick.id, ch);
    if (!exactQ && qs.length > 1) r.otherMatches = qs.slice(1, 5);
    return r;
  }
  if (its.length) return planner.resolveItem(its[0].id, ch);
  if (zones.findDungeon(goal).length) return planner.dungeonBrief(goal, ch);
  throw new Error(`Nothing in Questie's Forever data matches "${goal}". Try find with other words.`);
}
function summary(r, ch, draft_id) {
  return { character: `${ch.key}, level ${ch.level} ${ch.race || ''} ${ch.classFile || ''}`.trim(), where: [ch.zone, ch.subzone].filter(Boolean).join(' / '), snapshot: ago(ch.time), draft_id, ...r, stepCount: r.steps.length };
}

server.registerTool('resolve_goal', {
  title: 'Work out the steps to a goal',
  description: 'Given a goal (quest, reward/item, dungeon prep, or "hand in my finished quests") and the character, returns the full ordered steps from where they stand: prerequisite quest chain, where each NPC is, what to kill or collect (with drop rates), which steps need a group, a "Come back at level N" leg for quests they can\'t take yet, finished quests to hand in on the way, and a draft_id to save it. Steps already done are left out.',
  inputSchema: {
    goal: z.string().describe('Quest name, item name, dungeon name, a numeric id, or "hand in my finished quests"'),
    kind: z.enum(['auto', 'quest', 'item', 'dungeon', 'turn_ins']).optional(),
    character: z.string().optional(),
  },
}, wrap(({ goal, kind = 'auto', character }) => {
  const { game } = ctx();
  const ch = loadCharacter(game, character);
  const r = resolve(goal, kind, ch);
  appendLog(ctx().p, { e: 'resolve', goal: String(goal).slice(0, 120), kind, steps: r.steps.length, gaps: (r.dataGaps || []).slice(0, 10), travel: r.steps.filter(x => x.kind === 'travel').length });
  return summary(r, ch, keepDraft(r, ch, { goal, kind }));
}));

server.registerTool('quests_available', {
  title: 'Quests available now',
  description: 'Quests this character can pick up right now (prerequisites met, right race/class/level), best level first. Optional zone filter.',
  inputSchema: { zone: z.string().optional(), minLevel: z.number().optional(), maxLevel: z.number().optional(), limit: z.number().optional(), character: z.string().optional() },
}, wrap(({ character, ...o }) => {
  const { game, planner } = ctx();
  const ch = loadCharacter(game, character);
  return { character: ch.key, level: ch.level, quests: planner.available(ch, o) };
}));

server.registerTool('item_sources', {
  title: 'Where an item comes from',
  description: 'Drops (with boss/elite and dungeon), containers, vendors and quest rewards for an item.',
  inputSchema: { item: z.string().describe('Item name or id') },
}, wrap(({ item }) => {
  const { db, planner } = ctx();
  const id = /^\d+$/.test(item) ? Number(item) : db.search('Item', item, 1)[0]?.id;
  if (!id) throw new Error(`No item matches "${item}".`);
  const r = planner.itemSources(id, 8);
  return { ...r, readable: r.sources.map(s => planner.sourceText(s)) };
}));

// ---------- plans: the inbox file the addon loads ----------
const TESTS = new Set(['quest_done', 'quest_accepted', 'quest_ready', 'item', 'level', 'skill', 'zone', 'near', 'continent', 'manual', 'all']);
function cleanTest(t) {
  if (!t || !TESTS.has(t.t)) return { t: 'manual' };
  const out = { t: t.t };
  for (const k of ['id', 'n', 'm', 'map', 'x', 'y', 'r', 'c']) if (typeof t[k] === 'number') out[k] = t[k];
  for (const k of ['name', 'inst']) if (t[k]) out[k] = String(t[k]).slice(0, 60);
  if (t.t === 'all') out.of = (t.of || []).slice(0, 8).map(cleanTest);
  return out;
}
function cleanStep(s, i) {
  if (!s || !s.text) throw new Error(`Step ${i + 1} has no text.`);
  const out = { id: String(s.id || `s${i + 1}`), text: String(s.text).slice(0, 240), done: cleanTest(s.done) };
  if (s.why) out.why = String(s.why).slice(0, 400);
  if (s.leg) out.leg = String(s.leg).slice(0, 60);
  if (s.group) out.group = true;
  if (s.travel) out.travel = String(s.travel).slice(0, 60);
  if (s.kind) out.kind = String(s.kind).slice(0, 12);
  if (s.mode) out.mode = String(s.mode).slice(0, 12);
  if (Array.isArray(s.tg) && s.tg.length) out.tg = s.tg.filter(n => typeof n === 'string' && n).slice(0, 4).map(n => n.slice(0, 60));
  if (typeof s.q === 'number') out.q = s.q;
  if (Array.isArray(s.pre) && s.pre.length) out.pre = s.pre.filter(n => typeof n === 'number').slice(0, 10);
  if (s.wp && s.wp.m && s.wp.x >= 0 && s.wp.x <= 1 && s.wp.y >= 0 && s.wp.y <= 1) out.wp = { m: Number(s.wp.m), x: Number(s.wp.x), y: Number(s.wp.y), title: s.wp.title ? String(s.wp.title).slice(0, 60) : undefined };
  return out;
}
function inboxNote(r) {
  if (r.restored) return `Your saved plans were missing from the game folder (an addon reinstall can do that), so I restored them from the backup.${r.created ? ' The Legwork_Inbox folder was recreated: restart the game once.' : ''}`;
  return undefined;
}
function storePlan(s, charKey, plan) {
  const r = readInbox(s.p);
  const inbox = r.inbox;
  const mine = plansOf(inbox, charKey).filter(p => p.id !== plan.id);
  inbox.plans[charKey] = [plan, ...mine].slice(0, 8);
  const w = writeInbox(s.p, inbox);
  return { restoredNote: inboxNote(r), created: w.created };
}
const StepSchema = z.object({
  id: z.string().optional(), text: z.string(), why: z.string().optional(), leg: z.string().optional(), group: z.boolean().optional(),
  done: z.object({ t: z.string(), id: z.number().optional(), n: z.number().optional(), name: z.string().optional(), map: z.number().optional(),
    m: z.number().optional(), x: z.number().optional(), y: z.number().optional(), r: z.number().optional(), c: z.number().optional(), inst: z.string().optional(), of: z.array(z.any()).optional() }).optional(),
  q: z.number().optional(), pre: z.array(z.number()).optional(), travel: z.string().optional(),
  kind: z.string().optional(), mode: z.string().optional(), tg: z.array(z.string()).optional(),
  wp: z.object({ m: z.number(), x: z.number(), y: z.number(), title: z.string().optional() }).optional(),
});

server.registerTool('save_plan', {
  title: 'Save plan to the game',
  description: 'Saves a plan so it shows in game on the next Sync (/reload): checklist, progress ticks itself as quests complete, map arrow to the current step. Pass draft_id from resolve_goal, optionally with steps to replace the draft\'s steps (after reordering or trimming) and a shorter goal name.',
  inputSchema: {
    draft_id: z.string().optional(), goal: z.string().optional().describe('Short title shown on the bar, e.g. "Onyxia attunement"'),
    steps: z.array(StepSchema).optional(), character: z.string().optional(),
  },
}, wrap(({ draft_id, goal, steps, character }) => {
  const s = ctx();
  const d = draft_id ? s.drafts.get(draft_id) : null;
  if (draft_id && !d) throw new Error(`Unknown draft_id ${draft_id}. Run resolve_goal again.`);
  const charKey = character ? loadCharacter(s.game, character).key : d?.character || loadCharacter(s.game).key;
  const list = (steps || d?.steps || []).map(cleanStep);
  if (!list.length) throw new Error('A plan needs at least one step.');
  const title = (goal || d?.goal || 'Plan').slice(0, 48);
  const plan = { id: slug(title), goal: title, created: Math.floor(Date.now() / 1000), steps: list };
  if (d?.src) plan.src = { goal: String(d.src.goal).slice(0, 80), kind: d.src.kind, edited: steps ? true : undefined };
  const r = storePlan(s, charKey, plan);
  appendLog(s.p, { e: 'save', plan: plan.id, goal: plan.goal, steps: list.length, draftSteps: d?.steps?.length, edited: !!steps });
  return {
    saved: plan.goal, character: charKey, steps: list.length, withArrows: list.filter(x => x.wp).length,
    note: r.restoredNote || (r.created ? 'I created the Legwork_Inbox addon folder: restart the game once so it loads.' : undefined),
    next: r.created ? 'Restart the game once, then the plan shows.' : 'Press Sync on the Legwork card (or type /lw sync) to load it in game.',
  };
}));

server.registerTool('replan', {
  title: 'Replan from where the player is now',
  description: 'Works out a plan again from the latest snapshot, for the same goal, and saves it over the old one (manual ticks carry over). Uses the plan the player asked to replan in game, else their active plan. Hand edits made when the plan was first saved are not kept.',
  inputSchema: { plan_id: z.string().optional(), character: z.string().optional() },
}, wrap(({ plan_id, character }) => {
  const s = ctx();
  const ch = loadCharacter(s.game, character);
  const { inbox } = readInbox(s.p);
  const plans = plansOf(inbox, ch.key);
  if (!plans.length) throw new Error(`No saved plans for ${ch.key}. Ask for a goal first.`);
  const want = plan_id || ch.replan?.plan || ch.activePlan;
  const old = plans.find(p => p.id === want) || plans.sort((a, b) => (b.created || 0) - (a.created || 0))[0];
  if (!old.src?.goal) throw new Error(`"${old.goal}" was saved before replanning existed. Ask for the goal again in your own words.`);
  const r = resolve(old.src.goal, old.src.kind || 'auto', ch);
  const list = r.steps.map(cleanStep);
  const plan = { id: old.id, goal: old.goal, created: Math.floor(Date.now() / 1000), steps: list, src: { goal: old.src.goal, kind: old.src.kind } };
  const w = storePlan(s, ch.key, plan);
  const was = (old.steps || []).length;
  appendLog(s.p, { e: 'replan', plan: plan.id, goal: plan.goal, steps: list.length, before: was });
  return {
    replanned: plan.goal, character: ch.key, where: [ch.zone, ch.subzone].filter(Boolean).join(' / '), snapshot: ago(ch.time),
    steps: list.length, before: was, firstSteps: list.slice(0, 5).map(x => x.text),
    handInsAdded: r.handInsAdded, alsoReady: r.alsoReady, lockedUntil: r.quests?.filter(q => q.lockedUntil).map(q => `${q.name} at ${q.lockedUntil}`),
    note: [old.src.edited ? 'The first version had hand edits; this one is straight from the data.' : null, w.restoredNote].filter(Boolean).join(' ') || undefined,
    next: 'Press Sync on the Legwork card (or /lw sync) to load it.',
  };
}));

server.registerTool('list_plans', {
  title: 'List saved plans',
  description: 'Plans saved for each character, with step counts and how far along they are as of the last Sync.',
  inputSchema: {},
}, wrap(() => {
  const s = ctx(); const { inbox, restored } = readInbox(s.p);
  const lw = readLegworkDB(s.game)?.db || {};
  const out = {};
  for (const [k, plans] of Object.entries(inbox.plans || {})) {
    out[k] = (Array.isArray(plans) ? plans : Object.values(plans)).map(p => {
      const pr = lw.progress?.[k]?.[p.id];
      return { id: p.id, goal: p.goal, steps: (p.steps || []).length, ticked: pr ? Object.keys(pr.manual || {}).length + Object.keys(pr.skipped || {}).length : 0, saved: ago(p.created), active: lw.active?.[k] === p.id || undefined, canReplan: !!p.src?.goal };
    });
  }
  if (restored) out.note = 'Plans were missing from the game folder and have been restored from the backup.';
  return out;
}));

server.registerTool('archive_plan', {
  title: 'Remove a plan',
  description: 'Removes a saved plan from the game (takes effect on the next Sync).',
  inputSchema: { plan_id: z.string(), character: z.string().optional() },
}, wrap(({ plan_id, character }) => {
  const s = ctx(); const { inbox } = readInbox(s.p);
  if (Array.isArray(inbox.plans)) inbox.plans = {};
  let removed = 0;
  for (const k of Object.keys(inbox.plans || {})) {
    if (character && !k.toLowerCase().startsWith(character.toLowerCase())) continue;
    const before = Array.isArray(inbox.plans[k]) ? inbox.plans[k] : Object.values(inbox.plans[k]);
    inbox.plans[k] = before.filter(p => p.id !== plan_id); removed += before.length - inbox.plans[k].length;
  }
  if (!removed) throw new Error(`No plan "${plan_id}".`);
  writeInbox(s.p, inbox);
  return `Removed ${plan_id}. Sync in game to update.`;
}));

server.registerTool('feedback_report', {
  title: 'Make a feedback report',
  description: 'Builds a report of how the player\'s recent plans went (which steps ticked themselves, were ticked by hand, skipped or noted with /lw note, time per step, flights flown, goals asked), without the character\'s name or realm. Saves it to WTF/Legwork-feedback.md and returns it with a link to share it as a GitHub issue. Use when the player says something was wrong, wants to send feedback, or asks for a report. Nothing is sent anywhere: the player decides whether to share it.',
  inputSchema: { days: z.number().optional().describe('How many days back (default 7)'), character: z.string().optional() },
}, wrap(({ days = 7, character }) => {
  const s = ctx();
  const ch = loadCharacter(s.game, character);
  const { inbox } = readInbox(s.p);
  const plans = plansOf(inbox, ch.key);
  const nodes = ch.taxiNodes ? Object.keys(ch.taxiNodes).length : 0;
  const info = {
    connector: VERSION, questie: s.db.version,
    travel: (nodes ? `flight network recorded (${nodes} points, ${ch.taxiIds.length} known)` : 'flight network not recorded yet') +
      `; ${Object.keys(ch.flightTimes || {}).length} own flight times` + (s.extras.rxpFlights ? '; RestedXP flight times available' : ''),
  };
  const text = buildReport({ ch, plans, log: readLog(s.p), info, days: Math.max(1, Math.min(60, days)) });
  fs.writeFileSync(reportPath(s.p), text);
  return { saved: reportPath(s.p), share: ISSUE_URL, howToShare: 'Open the link, paste the report into the form and submit. Nothing is sent unless the player does this.', report: text };
}));

server.registerTool('doctor', {
  title: 'Check the setup',
  description: 'Checks the WoW folder, Questie data, both Legwork addon folders, TomTom, versions, the plan backup and the latest character snapshots. Repairs what it safely can (restores lost plans, recreates the inbox folder). Use when anything fails.',
  inputSchema: {},
}, wrap(() => {
  const r = { connector: VERSION, wowPathSetting: cfgPath || '(not set: looking in the usual install folders)' };
  try {
    const s = ctx();
    r.gameFolder = s.game;
    r.questieData = `ok, QuestieDB ${s.db.version}, ${s.db.ids('Quest').length} quests`;
    const sample = s.db.quest(s.db.ids('Quest')[0]);
    if (!sample || typeof sample.name !== 'string') r.questieData = `PROBLEM: Questie's data format looks different (first quest reads as ${JSON.stringify(sample).slice(0, 80)}). Legwork may need an update.`;
    r.questieExtras = `${s.extras.drops.size} items with drop rates, ${s.extras.fixes.count} faction corrections`;
    r.flightTimes = s.extras.rxpFlights ? `RestedXP installed: using its ${s.extras.rxpFlights.size} flight times, plus your own` : 'from your own flights (learned as you fly) and estimates';
    const toc = addonTocVersion(s.game);
    r.legworkAddon = toc ? `installed, version ${toc}` : 'MISSING: copy the Legwork folder into Interface/AddOns';
    const created = ensureInboxAddon(s.p);
    r.legworkInbox = created ? 'was missing, so I created it: restart the game once' : 'installed';
    r.tomtom = fs.existsSync(s.p.tomtom) ? 'installed (map arrows on)' : 'not installed (Legwork falls back to the built-in map pin)';
    const lw = readLegworkDB(s.game);
    r.snapshots = lw ? Object.fromEntries(Object.entries(lw.db.chars || {}).map(([k, c]) => [k, `level ${c.level}, ${ago(c.time)}, addon ${c.addonVersion || 'before 0.3.0'}`])) : 'none yet: log in and press Sync once';
    const synced = lw ? Object.values(lw.db.chars || {}).map(c => c.addonVersion).filter(Boolean) : [];
    const mism = [toc && toc !== VERSION ? `addon folder is ${toc}` : null, ...new Set(synced.filter(v => v !== VERSION).map(v => `last sync came from addon ${v}`))].filter(Boolean);
    r.versions = mism.length ? `MISMATCH with connector ${VERSION}: ${mism.join('; ')}. Install the matching Legwork-update.zip and restart the game.` : `all ${VERSION}`;
    const ib = readInbox(s.p);
    if (ib.restored) r.restored = 'Saved plans were missing from the game folder; restored them from the backup.';
    r.plans = Object.fromEntries(Object.entries(ib.inbox.plans || {}).map(([k, v]) => [k, (Array.isArray(v) ? v : Object.values(v)).map(p => p.goal)]));
    r.planBackup = fs.existsSync(s.p.mirror) ? 'ok (WTF/Legwork-plans.json)' : 'none yet (made on the next save)';
  } catch (e) { r.problem = String(e.message || e); }
  return r;
}));

server.registerPrompt('replan', {
  title: 'Replan my goal',
  description: 'Work out my active Legwork plan again from where my character is now.',
}, () => ({ messages: [{ role: 'user', content: { type: 'text', text: 'Replan my active Legwork goal from where my character is now: call get_character, then replan, and tell me the first few steps.' } }] }));

server.registerPrompt('feedback', {
  title: 'Send feedback',
  description: 'Make a report of how my recent Legwork plans went, to share with the developer.',
}, () => ({ messages: [{ role: 'user', content: { type: 'text', text: 'Something in my Legwork plans could be better. Call feedback_report, show me the "Steps to look at" part, and give me the link to share the full report.' } }] }));

server.registerPrompt('what_next', {
  title: 'What should I do next?',
  description: 'Suggest the best next thing for my character, then save it as a plan.',
}, () => ({ messages: [{ role: 'user', content: { type: 'text', text: 'What should my character do next? Call get_character, hand in any finished quests on the way, look at quests_available near my level and zone, suggest one goal, and save it as a Legwork plan.' } }] }));

await server.connect(new StdioServerTransport());
