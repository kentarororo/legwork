#!/usr/bin/env node
// Legwork: ask Claude for the full steps to a WoW Forever goal, from your character's real state.
import fs from 'fs';
import path from 'path';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { QuestieDB } from './src/db.mjs';
import { Zones } from './src/zones.mjs';
import { Planner } from './src/planner.mjs';
import { findGameDir, paths, loadCharacter, readLegworkDB } from './src/character.mjs';
import { parseAssignments, toLua } from './src/lua.mjs';

const INSTRUCTIONS = `Legwork answers "how do I get X" for the player's WoW Forever character, using Questie's quest database and a snapshot of the character saved by the Legwork addon.

How to answer a goal question:
1. Call get_character first (unless you just did), so you know level, zone and what's done.
2. Call resolve_goal with the goal in the player's words (quest name, item/reward name, dungeon name, or an id). Use quests_available for "what should I do next", item_sources for "where does X drop".
3. Reply in this shape, short:
   - One line of where they stand ("Paladin, 56, Orgrimmar: 2 of 12 quests in the chain done").
   - The legs in order, each with its steps, numbered. Say which need a group. Add one line of real advice where it matters (e.g. "do the two Blackrock Spire steps in one run if you can").
   - A rough time/effort note only if obvious; never invent drop rates.
   - End with: "Saved as <goal>. Press Sync on the Legwork bar (or /lw sync) to load it in game."
4. Call save_plan with the draft_id from resolve_goal (and edits if you reordered or trimmed). Always save unless the player only asked a question.
Data notes: Questie's data is community-maintained; if something looks off, say so plainly. The snapshot is only as fresh as the last Sync; mention its age if it's over a day old.`;

const cfgPath = process.env.LEGWORK_WOW_PATH || process.env.WOW_PATH || '';
let state = null;
function ctx() {
  if (state) return state;
  const game = findGameDir(cfgPath);
  const p = paths(game);
  const db = new QuestieDB(p.toc);
  const zones = new Zones(p.questieDb);
  state = { game, p, db, zones, planner: new Planner(db, zones), drafts: new Map(), n: 0 };
  return state;
}
const ok = obj => ({ content: [{ type: 'text', text: typeof obj === 'string' ? obj : JSON.stringify(obj, null, 1) }] });
const fail = e => ({ isError: true, content: [{ type: 'text', text: String(e?.message || e) }] });
const wrap = fn => async args => { try { return ok(await fn(args || {})); } catch (e) { return fail(e); } };
const ago = t => { if (!t) return 'never'; const m = Math.round((Date.now() / 1000 - t) / 60); return m < 60 ? `${m} min ago` : m < 2880 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`; };
const slug = s => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'plan';

const server = new McpServer({ name: 'legwork', version: '0.1.0' }, { instructions: INSTRUCTIONS });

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

function keepDraft(plan, ch) {
  const s = ctx();
  const id = `${slug(plan.goal)}-${++s.n}`;
  s.drafts.set(id, { ...plan, character: ch.key });
  return id;
}

server.registerTool('resolve_goal', {
  title: 'Work out the steps to a goal',
  description: 'Given a goal (quest, reward/item, or dungeon prep) and the character, returns the full ordered steps: prerequisite quest chain, where each NPC is, what to kill or collect, which steps need a group, and a draft_id to save it. Steps already done are left out.',
  inputSchema: {
    goal: z.string().describe('Quest name, item name, dungeon name, or a numeric id'),
    kind: z.enum(['auto', 'quest', 'item', 'dungeon']).optional(),
    character: z.string().optional(),
  },
}, wrap(({ goal, kind = 'auto', character }) => {
  const { game, db, zones, planner } = ctx();
  const ch = loadCharacter(game, character);
  let r;
  const num = /^\d+$/.test(goal.trim()) ? Number(goal) : null;
  if (kind === 'dungeon' || (kind === 'auto' && !num && zones.findDungeon(goal).some(d => d.name.toLowerCase() === goal.toLowerCase().replace(/ prep$/, '')))) r = planner.dungeonBrief(goal.replace(/ prep$/i, ''), ch);
  else if (kind === 'item' || (kind === 'auto' && num && !db.quest(num) && db.item(num))) r = planner.resolveItem(num ?? db.search('Item', goal, 1)[0]?.id, ch);
  else if (num) r = planner.resolveQuest(num, ch);
  else {
    const qs = db.search('Quest', goal, 5); const its = db.search('Item', goal, 5);
    const exactQ = qs.find(q => q.name.toLowerCase() === goal.toLowerCase());
    const exactI = its.find(i => i.name.toLowerCase() === goal.toLowerCase());
    if (kind === 'item' || (!exactQ && exactI)) r = planner.resolveItem((exactI || its[0]).id, ch);
    else if (qs.length) {
      // Several quests can share a name (faction/class versions): pick the one this character can do.
      const cands = qs.filter(q => q.name.toLowerCase() === (exactQ || qs[0]).name.toLowerCase()).map(q => db.quest(q.id));
      const pick = cands.find(q => planner.raceOk(q, ch) && planner.classOk(q, ch)) || cands[0];
      r = planner.resolveQuest(pick.id, ch);
      if (!exactQ && qs.length > 1) r.otherMatches = qs.slice(1, 5);
    } else if (its.length) r = planner.resolveItem(its[0].id, ch);
    else { const ds = zones.findDungeon(goal); if (ds.length) r = planner.dungeonBrief(goal, ch); else throw new Error(`Nothing in Questie's Forever data matches "${goal}". Try find with other words.`); }
  }
  const draft_id = keepDraft(r, ch);
  return { character: `${ch.key}, level ${ch.level} ${ch.race || ''} ${ch.classFile || ''}`.trim(), where: ch.zone, snapshot: ago(ch.time), draft_id, ...r, stepCount: r.steps.length };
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
function readInbox(p) {
  try { const v = parseAssignments(fs.readFileSync(p.inbox, 'utf8')).Legwork_Inbox; return v && typeof v === 'object' ? v : null; } catch { return null; }
}
function writeInbox(p, inbox) {
  if (!fs.existsSync(p.inboxDir)) throw new Error(`The Legwork_Inbox addon folder is missing (${p.inboxDir}). Install both Legwork folders into Interface/AddOns.`);
  inbox.version = 1; inbox.written = Math.floor(Date.now() / 1000);
  const tmp = p.inbox + '.tmp';
  fs.writeFileSync(tmp, '-- Written by the Legwork connector. Loaded by the game on /reload.\nLegwork_Inbox = ' + toLua(inbox) + '\n', 'utf8');
  fs.renameSync(tmp, p.inbox);
}
const TESTS = new Set(['quest_done', 'quest_accepted', 'quest_ready', 'item', 'level', 'skill', 'zone', 'manual', 'all']);
function cleanStep(s, i) {
  if (!s || !s.text) throw new Error(`Step ${i + 1} has no text.`);
  const done = s.done && TESTS.has(s.done.t) ? s.done : { t: 'manual' };
  const out = { id: String(s.id || `s${i + 1}`), text: String(s.text).slice(0, 240), done };
  if (s.why) out.why = String(s.why).slice(0, 400);
  if (s.leg) out.leg = String(s.leg).slice(0, 60);
  if (s.group) out.group = true;
  if (s.wp && s.wp.m && s.wp.x >= 0 && s.wp.x <= 1 && s.wp.y >= 0 && s.wp.y <= 1) out.wp = { m: Number(s.wp.m), x: Number(s.wp.x), y: Number(s.wp.y), title: s.wp.title ? String(s.wp.title).slice(0, 60) : undefined };
  return out;
}
const StepSchema = z.object({
  id: z.string().optional(), text: z.string(), why: z.string().optional(), leg: z.string().optional(), group: z.boolean().optional(),
  done: z.object({ t: z.string(), id: z.number().optional(), n: z.number().optional(), name: z.string().optional(), map: z.number().optional(), of: z.array(z.any()).optional() }).optional(),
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
  const inbox = readInbox(s.p) || { plans: {} };
  // An empty Lua table reads back as [], so normalise to an object keyed by character.
  inbox.plans = inbox.plans && typeof inbox.plans === 'object' && !Array.isArray(inbox.plans) ? inbox.plans : {};
  const mine = (Array.isArray(inbox.plans[charKey]) ? inbox.plans[charKey] : Object.values(inbox.plans[charKey] || {})).filter(p => p.id !== plan.id);
  inbox.plans[charKey] = [plan, ...mine].slice(0, 8);
  writeInbox(s.p, inbox);
  return { saved: plan.goal, character: charKey, steps: list.length, withArrows: list.filter(x => x.wp).length, next: 'Press Sync on the Legwork bar (or type /lw sync) to load it in game.' };
}));

server.registerTool('list_plans', {
  title: 'List saved plans',
  description: 'Plans saved for each character, with step counts and how far along they are as of the last Sync.',
  inputSchema: {},
}, wrap(() => {
  const s = ctx(); const inbox = readInbox(s.p) || { plans: {} };
  const lw = readLegworkDB(s.game)?.db || {};
  const out = {};
  for (const [k, plans] of Object.entries(inbox.plans || {})) {
    out[k] = (Array.isArray(plans) ? plans : Object.values(plans)).map(p => {
      const pr = lw.progress?.[k]?.[p.id];
      return { id: p.id, goal: p.goal, steps: (p.steps || []).length, ticked: pr ? Object.keys(pr.manual || {}).length + Object.keys(pr.skipped || {}).length : 0, saved: ago(p.created) };
    });
  }
  return out;
}));

server.registerTool('archive_plan', {
  title: 'Remove a plan',
  description: 'Removes a saved plan from the game (takes effect on the next Sync).',
  inputSchema: { plan_id: z.string(), character: z.string().optional() },
}, wrap(({ plan_id, character }) => {
  const s = ctx(); const inbox = readInbox(s.p) || { plans: {} };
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

server.registerTool('doctor', {
  title: 'Check the setup',
  description: 'Checks the WoW folder, Questie data, both Legwork addon folders, TomTom and the latest character snapshots. Use when anything fails.',
  inputSchema: {},
}, wrap(() => {
  const r = { wowPathSetting: cfgPath || '(not set)' };
  try {
    const s = ctx();
    r.gameFolder = s.game;
    r.questieData = `ok, QuestieDB ${s.db.version}, ${s.db.ids('Quest').length} quests`;
    r.legworkAddon = fs.existsSync(path.join(s.p.legwork, 'Legwork.toc')) ? 'installed' : 'MISSING: copy the Legwork folder into Interface/AddOns';
    r.legworkInbox = fs.existsSync(path.join(s.p.inboxDir, 'Legwork_Inbox.toc')) ? 'installed' : 'MISSING: copy the Legwork_Inbox folder into Interface/AddOns, then restart the game once';
    r.tomtom = fs.existsSync(s.p.tomtom) ? 'installed (map arrows on)' : 'not installed (Legwork falls back to the built-in map pin)';
    const lw = readLegworkDB(s.game);
    r.snapshots = lw ? Object.fromEntries(Object.entries(lw.db.chars || {}).map(([k, c]) => [k, `level ${c.level}, ${ago(c.time)}`])) : 'none yet: log in and press Sync once';
    const inbox = readInbox(s.p);
    r.plans = inbox ? Object.fromEntries(Object.entries(inbox.plans || {}).map(([k, v]) => [k, (Array.isArray(v) ? v : Object.values(v)).map(p => p.goal)])) : 'none';
  } catch (e) { r.problem = String(e.message || e); }
  return r;
}));

await server.connect(new StdioServerTransport());
