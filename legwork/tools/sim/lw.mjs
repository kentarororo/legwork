#!/usr/bin/env node
// Legwork play simulator: a pretend World of Warcraft Forever character that runs the REAL addon (through
// tools/sim/play.lua and the harness mocks) and the REAL connector, with quest data from a real Questie install.
// The world itself is simulated: you move, accept quests, make objective progress and hand in with
// commands, and the sim checks you're standing in the right place.
//
//   node tools/sim/lw.mjs new  <dir> <persona.json>       make a character (see tools/sim/personas/)
//   node tools/sim/lw.mjs look <dir>                      where you are, your quest log, bags
//   node tools/sim/lw.mjs do   <dir> <action> [args]      act in the world (see ACTIONS below)
//   node tools/sim/lw.mjs game <dir> [what] [arg]         a loading screen of the real addon: login, snapshot,
//                                                  then look | sync | ask "text" | button gear|gold|next|dungeon:<name>
//                                                  | replan | skip [n] | tick [n] | follow <planId> | slash "<cmd>"
//   node tools/sim/lw.mjs ai   <dir> <tool> ['{json}'] [<tool> '{json}' ...]   call connector tools as the player's AI
//                                                  would; "$draft" = the last draft_id (resolve_goal + save_plan in one call)
//   node tools/sim/lw.mjs ai   <dir> list                 the connector's tools
//   node tools/sim/lw.mjs app  <dir> [seconds]            keep the AI app open for a while (the connector answers
//                                                  buttons by itself, as in 0.9.0), then close it
// Needs LEGWORK_TEST_WOW (or /home/user/wow/raw) with Questie installed.
import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';
import { fileURLToPath } from 'url';
import { findGameDir, paths } from '../../connector/src/character.mjs';
import { QuestieDB } from '../../connector/src/db.mjs';
import { Zones } from '../../connector/src/zones.mjs';
import { Planner } from '../../connector/src/planner.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..', '..');
// The MCP client comes from the connector's own install (npm install in connector/ first).
const SDK = path.join(ROOT, 'connector', 'node_modules', '@modelcontextprotocol', 'sdk', 'dist', 'esm', 'client');
const { Client } = await import(path.join(SDK, 'index.js'));
const { StdioClientTransport } = await import(path.join(SDK, 'stdio.js'));
const REAL = findGameDir(process.env.LEGWORK_TEST_WOW || '/home/user/wow/raw', { defaults: [] });
let _w;
function world() {
  if (_w) return _w;
  const p = paths(REAL);
  const db = new QuestieDB(p.toc), zones = new Zones(p.questieDb);
  const planner = new Planner(db, zones, {});
  const mapName = new Map();
  // Classic's zone maps by name (GetRealZoneText); other maps take their lowest area id's name.
  const CLASSIC = ['Durotar', 'Mulgore', 'The Barrens', null, null, 'Alterac Mountains', 'Arathi Highlands', 'Badlands', 'Blasted Lands', 'Tirisfal Glades', 'Silverpine Forest', 'Western Plaguelands', 'Eastern Plaguelands', 'Hillsbrad Foothills', 'The Hinterlands', 'Dun Morogh', 'Searing Gorge', 'Burning Steppes', 'Elwynn Forest', 'Deadwind Pass', 'Duskwood', 'Loch Modan', 'Redridge Mountains', 'Stranglethorn Vale', 'Swamp of Sorrows', 'Westfall', 'Wetlands', 'Teldrassil', 'Darkshore', 'Ashenvale', 'Thousand Needles', 'Stonetalon Mountains', 'Desolace', 'Feralas', 'Dustwallow Marsh', 'Tanaris', 'Azshara', 'Felwood', "Un'Goro Crater", 'Moonglade', 'Silithus', 'Winterspring', 'Stormwind City', 'Orgrimmar', 'Ironforge', 'Thunder Bluff', 'Darnassus', 'Undercity'];
  CLASSIC.forEach((n, i) => { if (n) mapName.set(1411 + i, n); });
  for (const [area, map] of [...zones.toMap].sort((a, b) => a[0] - b[0])) if (!mapName.has(map)) mapName.set(map, zones.name(area));
  return (_w = { db, zones, planner, mapName });
}
const die = m => { console.error(m); process.exit(1); };
const files = dir => ({
  state: path.join(dir, 'sim-state.json'),
  sv: path.join(dir, 'WTF', 'Account', 'SIM', 'SavedVariables', 'Legwork.lua'),
  inbox: path.join(dir, 'Interface', 'AddOns', 'Legwork_Inbox', 'Inbox.lua'),
  journal: path.join(dir, 'sim-journal.txt'),
});
const load = dir => { try { return JSON.parse(fs.readFileSync(files(dir).state, 'utf8')); } catch { die(`No character in ${dir}. Run: lw new ${dir} <persona.json>`); } };
const save = (dir, st) => fs.writeFileSync(files(dir).state, JSON.stringify(st, null, 1));
const note = (dir, line) => fs.appendFileSync(files(dir).journal, `${new Date().toISOString().slice(11, 19)} ${line}\n`);
const RACE = { Human: 1, Orc: 2, Dwarf: 3, NightElf: 4, Scourge: 5, Tauren: 6, Gnome: 7, Troll: 8 };
const CLASS = { WARRIOR: 1, PALADIN: 2, HUNTER: 3, ROGUE: 4, PRIEST: 5, SHAMAN: 7, MAGE: 8, WARLOCK: 9, DRUID: 11 };
const zoneOf = map => world().mapName.get(Number(map)) || `map ${map}`;
const dist = (a, b) => (a && b && Number(a.m) === Number(b.m) ? Math.hypot(a.x - b.x, a.y - b.y) : Infinity);
const here = st => ({ m: st.map, x: st.x, y: st.y });
const NEAR = 0.045;

// ---------- new ----------
function cmdNew(dir, personaFile) {
  const pe = JSON.parse(fs.readFileSync(personaFile, 'utf8'));
  const w = world();
  fs.mkdirSync(path.join(dir, 'Interface', 'AddOns'), { recursive: true });
  fs.mkdirSync(path.dirname(files(dir).sv), { recursive: true });
  const realAddons = path.join(REAL, 'Interface', 'AddOns');
  for (const a of fs.readdirSync(realAddons)) {
    if (/^Legwork/.test(a)) continue;
    const to = path.join(dir, 'Interface', 'AddOns', a);
    if (!fs.existsSync(to)) fs.symlinkSync(path.join(realAddons, a), to);
  }
  fs.cpSync(path.join(ROOT, 'addon', 'Legwork'), path.join(dir, 'Interface', 'AddOns', 'Legwork'), { recursive: true });
  const raceId = pe.raceId || RACE[pe.raceFile || pe.race] || 2, classId = pe.classId || CLASS[pe.class] || 3;
  const ch = { raceId, classId };
  const completed = new Set(pe.completed || []);
  if (pe.completedUpTo) {
    for (const id of w.db.ids('Quest')) {
      const q = w.db.quest(id);
      if (!q || !(q.questLevel > 0) || q.questLevel > pe.completedUpTo) continue;
      if (!w.planner.raceOk(q, ch) || !w.planner.classOk(q, ch)) continue;
      if ((pe.skipCompleted || []).includes(id)) continue;
      completed.add(id);
    }
  }
  const atId = typeof pe.at === 'string' ? w.db.search('Npc', pe.at, 1)[0]?.id : pe.at;
  if (pe.at && !atId) die(`No NPC called ${pe.at}`);
  const at = atId ? w.planner.wp(w.planner.where('npc', atId)) : null;
  const st = {
    persona: pe.persona || '', name: pe.name || 'Simchar', realm: 'Sim', class: pe.class || 'HUNTER', classId,
    race: pe.raceName || pe.race || 'Orc', raceFile: pe.raceFile || pe.race || 'Orc', raceId,
    faction: pe.faction || 'Horde', level: pe.level || 30, money: pe.money ?? 500000,
    map: at?.m ?? pe.map ?? 1411, x: at?.x ?? pe.x ?? 0.5, y: at?.y ?? pe.y ?? 0.5,
    completed: [...completed], log: [], objectives: {}, bags: pe.bags || [], bind: pe.bind || 'Orgrimmar',
    reps: pe.reps || {}, taxi: pe.taxi || [], played: 0, version: fs.readFileSync(path.join(ROOT, 'addon', 'Legwork', 'Legwork.toc'), 'utf8').match(/## Version:\s*(\S+)/)[1],
  };
  save(dir, st);
  for (const id of pe.log || []) accept(dir, st, id, true);
  for (const id of pe.logComplete || []) { accept(dir, st, id, true); const o = st.objectives[id] || []; o.forEach(x => { x.finished = true; x.numFulfilled = x.numRequired; }); st.log.find(l => l.id === id).complete = true; }
  save(dir, st);
  note(dir, `new character: level ${st.level} ${st.raceFile} ${st.class} in ${zoneOf(st.map)}; ${completed.size} quests done`);
  console.log(`Made ${st.name}, level ${st.level} ${st.raceFile} ${st.class}, ${st.faction}, in ${zoneOf(st.map)} (${(st.x * 100).toFixed(1)}, ${(st.y * 100).toFixed(1)}). ${completed.size} quests already done, ${st.log.length} in the log.\nNext: node tools/sim/lw.mjs game ${dir}   (logs in and takes the first snapshot)`);
}

// ---------- the world ----------
function objectivesFor(id) {
  const pl = world().planner.questPlaces(id);
  if (!pl) return [];
  const list = pl.objectives.map(o => ({ text: o.text.replace(/^Kill /, '').replace(/^Get /, '').replace(/^Use /, '') + ': 0/1', finished: false, numFulfilled: 0, numRequired: 1, wp: o.wp, sp: o.sp }));
  return list.length ? list : [];
}
function accept(dir, st, id, quiet) {
  const w = world();
  const q = w.db.quest(Number(id));
  if (!q) return `No quest ${id}.`;
  if (st.log.some(l => l.id === q.id)) return `${q.name} is already in your log.`;
  if (st.completed.includes(q.id)) return `You've already done ${q.name}.`;
  if (!quiet) {
    const pl = w.planner.questPlaces(q.id);
    if (pl?.giver?.wp && dist(here(st), pl.giver.wp) > NEAR) return `${pl.giver.name} isn't here. They're ${pl.giver.place}. You're in ${zoneOf(st.map)} (${(st.x * 100).toFixed(1)}, ${(st.y * 100).toFixed(1)}).`;
    if ((q.requiredLevel || 0) > st.level) return `${q.name} needs level ${q.requiredLevel}.`;
    const ch = { raceId: st.raceId, classId: st.classId };
    if (!w.planner.raceOk(q, ch) || !w.planner.classOk(q, ch)) return `${q.name} isn't offered to your race or class.`;
    for (const [fid, need] of Object.entries(st.repGates || {})) void fid, need;
  }
  if (st.log.length >= 20) return 'Your quest log is full (20).';
  const obj = objectivesFor(q.id);
  st.log.push({ id: q.id, title: q.name, complete: obj.length === 0 });
  st.objectives[q.id] = obj;
  return `Accepted ${q.name}${obj.length ? `: ${obj.map(o => o.text).join('; ')}` : ' (nothing to do but hand it in)'}.`;
}
function travel(st, to, label) {
  const from = here(st);
  const d = dist(from, to);
  const mins = d === Infinity ? 9 : Math.max(1, Math.round(d * 30));
  st.map = Number(to.m); st.x = to.x; st.y = to.y; st.played += mins;
  return `You travel to ${label || zoneOf(st.map)} in ${zoneOf(st.map)} (${(st.x * 100).toFixed(1)}, ${(st.y * 100).toFixed(1)}), about ${mins} min${d === Infinity ? ' (another zone: flights and riding included)' : ''}.`;
}
function act(dir, st, [a, ...args]) {
  const w = world();
  const qid = Number(args[0]);
  switch (a) {
    case 'goto': {
      const [what, x, y, z] = args;
      if (what === 'npc') {
        const id = Number(x) || w.db.search('Npc', [x, y, z].filter(Boolean).join(' '), 1)[0]?.id;
        const l = id && w.planner.where('npc', id); const wp = l && w.planner.wp(l);
        if (!wp) return `Can't find NPC ${x} on any map.`;
        return travel(st, wp, l.name);
      }
      if (what === 'giver' || what === 'ender') {
        const pl = w.planner.questPlaces(Number(x)); const who = pl?.[what];
        if (!who?.wp) return `Questie has no ${what} location for quest ${x}.`;
        return travel(st, who.wp, who.name);
      }
      if (what === 'objective') {
        const o = (st.objectives[Number(x)] || [])[(Number(y) || 1) - 1] || (w.planner.questPlaces(Number(x))?.objectives || [])[(Number(y) || 1) - 1];
        const spot = o?.wp || (o?.sp || [])[0];
        if (!spot) return `No known place for objective ${y || 1} of quest ${x}.`;
        return travel(st, spot, o.text);
      }
      if (what === 'xy') return travel(st, { m: Number(x), x: Number(y) / 100, y: Number(z) / 100 });
      if (what === 'zone') {
        const name = [x, y, z].filter(Boolean).join(' ').toLowerCase();
        const hit = [...w.mapName].find(([, n]) => n.toLowerCase() === name) || [...w.mapName].find(([, n]) => n.toLowerCase().includes(name));
        if (!hit) return `No zone called ${name}.`;
        return travel(st, { m: hit[0], x: 0.5, y: 0.5 }, hit[1]);
      }
      return 'goto npc <id|name> | giver <quest> | ender <quest> | objective <quest> [n] | xy <map> <x> <y> | zone <name>';
    }
    case 'accept': return accept(dir, st, qid);
    case 'progress': {
      const l = st.log.find(x => x.id === qid);
      if (!l) return `Quest ${qid} isn't in your log.`;
      const objs = st.objectives[qid] || [];
      const which = args[1] === 'all' || !args[1] ? objs.map((_, i) => i) : [Number(args[1]) - 1];
      const out = [];
      for (const i of which) {
        const o = objs[i]; if (!o) continue;
        const spots = [o.wp, ...(o.sp || [])].filter(Boolean);
        if (spots.length && !spots.some(s => dist(here(st), s) <= 0.07)) { out.push(`Nothing for "${o.text.replace(/: .*/, '')}" around here (nearest known spot: map ${spots[0].m} ${(spots[0].x * 100).toFixed(1)}, ${(spots[0].y * 100).toFixed(1)}).`); continue; }
        o.finished = true; o.numFulfilled = o.numRequired; o.text = o.text.replace(/: 0\/1$/, ': 1/1');
        st.played += 6;
        out.push(`Done: ${o.text}`);
      }
      if (objs.length && objs.every(o => o.finished)) { l.complete = true; out.push(`${l.title} is ready to hand in.`); }
      return out.join('\n');
    }
    case 'turnin': {
      const l = st.log.find(x => x.id === qid);
      if (!l) return `Quest ${qid} isn't in your log.`;
      if (!l.complete) return `${l.title} isn't finished yet.`;
      const pl = w.planner.questPlaces(qid);
      if (pl?.ender?.wp && dist(here(st), pl.ender.wp) > NEAR) return `${pl.ender.name} isn't here. They're ${pl.ender.place}.`;
      st.log = st.log.filter(x => x.id !== qid); delete st.objectives[qid]; st.completed.push(qid);
      return `Handed in ${l.title}.${(w.db.quest(qid)?.nextQuestInChain) ? ` It leads on to quest ${w.db.quest(qid).nextQuestInChain}.` : ''}`;
    }
    case 'abandon': st.log = st.log.filter(x => x.id !== qid); delete st.objectives[qid]; return `Abandoned ${qid}.`;
    case 'level': st.level = Number(args[0]); return `You are level ${st.level}.`;
    case 'bind': st.bind = args.join(' '); return `Hearthstone set to ${st.bind}.`;
    case 'rep': st.reps[args[0]] = Number(args[1]); return `Reputation ${args[0]} is now ${args[1]}.`;
    case 'loot': { const id = Number(args[0]), n = Number(args[1] || 1); const it = st.bags.find(b => b[0] === id); if (it) it[1] += n; else st.bags.push([id, n]); return `Looted ${n} x ${w.db.name('Item', id) || id}.`; }
    case 'wait': st.played += Number(args[0] || 5); return `Waited ${args[0] || 5} min.`;
    case 'combat': st.combat = args[0] !== 'off'; return `In combat: ${st.combat}.`;
    case 'instance': st.instance = args[0] === 'off' ? undefined : args.join(' '); return `Instance: ${st.instance || 'none'}.`;
    default: return 'actions: goto, accept <q>, progress <q> [n|all], turnin <q>, abandon <q>, level <n>, bind <place>, rep <factionId> <value>, loot <item> [n], wait <min>, combat on|off, instance <name>|off';
  }
}
function cmdLook(dir) {
  const st = load(dir);
  const lines = [`${st.name}: level ${st.level} ${st.raceFile} ${st.class} (${st.faction}), ${zoneOf(st.map)} (${(st.x * 100).toFixed(1)}, ${(st.y * 100).toFixed(1)}), map ${st.map}. Hearth: ${st.bind}. Played ${st.played} min.`];
  lines.push(`Quest log (${st.log.length}/20):`);
  for (const l of st.log) lines.push(`  ${l.id} ${l.title}${l.complete ? ' [ready to hand in]' : ''}${(st.objectives[l.id] || []).map(o => `\n      - ${o.text}`).join('')}`);
  if (st.bags.length) lines.push(`Bags: ${st.bags.map(([id, n]) => `${world().db.name('Item', id) || id} x${n}`).join(', ')}`);
  console.log(lines.join('\n'));
}

// ---------- the real addon ----------
function luaVal(v) {
  if (v === null || v === undefined) return 'nil';
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  if (typeof v === 'string') return JSON.stringify(v);
  if (Array.isArray(v)) return `{${v.map(luaVal).join(',')}}`;
  return `{${Object.entries(v).filter(([, x]) => x !== undefined).map(([k, x]) => `[${/^\d+$/.test(k) ? k : JSON.stringify(k)}]=${luaVal(x)}`).join(',')}}`;
}
function cmdGame(dir, what = 'look', arg) {
  const st = load(dir);
  const f = files(dir);
  const mock = { ...st, now: Math.floor(Date.now() / 1000), objectives: Object.fromEntries(Object.entries(st.objectives).map(([k, os]) => [k, os.map(o => ({ text: o.text, finished: o.finished, numFulfilled: o.numFulfilled, numRequired: o.numRequired }))])),
    zone: zoneOf(st.map), addons: { QuestieDB: 'installed', TomTom: 'loaded', Legwork_Inbox: fs.existsSync(f.inbox) ? 'loaded' : 'missing' } };
  const sl = path.join(dir, 'sim-state.lua');
  fs.writeFileSync(sl, `MOCK = ${luaVal(mock)}\n`);
  let out;
  try { out = execFileSync('lua5.1', [path.join(HERE, 'play.lua'), sl, f.sv, fs.existsSync(f.inbox) ? f.inbox : '-', what, arg || ''], { encoding: 'utf8' }); }
  catch (e) { die(`The addon errored: ${e.stderr || e.message}`); }
  note(dir, `game ${what}${arg ? ` "${arg}"` : ''}`);
  console.log(out.trim());
}

// ---------- the real connector ----------
async function connector(dir, extraEnv = {}) {
  const c = new Client({ name: 'Claude', version: 'sim' });
  await c.connect(new StdioClientTransport({ command: process.execPath, args: [path.join(ROOT, 'connector', 'server.mjs')], stderr: 'ignore',
    env: { ...process.env, LEGWORK_WOW_PATH: dir, LEGWORK_NO_UPDATE_CHECK: '1', LEGWORK_NO_SELF_UPDATE: '1', LEGWORK_NO_ADDON_INSTALL: '1', LEGWORK_ANSWER_WITH: 'off', ...extraEnv } }));
  return c;
}
// Several tool calls can share one connector process: ai <dir> tool1 'json1' tool2 'json2' ...
// Drafts live in the connector's memory, so resolve_goal and its save_plan go in the same call;
// "$draft" in a later call's JSON is replaced by the last draft_id returned.
async function cmdAi(dir, args) {
  load(dir);
  // You as the player's AI: no watcher of its own (that's the app command), so it can't mark the app closed.
  const c = await connector(dir, { LEGWORK_CHILD: '1' });
  try {
    if (args[0] === 'list') { for (const t of (await c.listTools()).tools) console.log(`${t.name}: ${t.description.slice(0, 160)}\n    args: ${Object.keys(t.inputSchema?.properties || {}).join(', ')}`); return; }
    let draft = null;
    for (let i = 0; i < args.length;) {
      const tool = args[i++];
      let json = args[i] && /^\s*\{/.test(args[i]) ? args[i++] : '{}';
      if (draft) json = json.replaceAll('$draft', draft);
      const r = await c.callTool({ name: tool, arguments: JSON.parse(json) });
      const text = r.content.map(x => x.text).join('\n');
      draft = (/"draft_id":\s*"([^"]+)"/.exec(text) || [])[1] || draft;
      console.log(`=== ${tool}${r.isError ? ' ERROR' : ''}\n${text}`);
      note(dir, `ai ${tool} ${json}`.slice(0, 200));
    }
  } finally { await c.close(); }
}
async function cmdApp(dir, secs = 8) {
  load(dir);
  const c = await connector(dir);
  await new Promise(r => setTimeout(r, Number(secs) * 1000));
  await c.close();
  const log = path.join(dir, 'WTF', 'Legwork-log.jsonl');
  const lines = fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n').slice(-6) : [];
  console.log(`The AI app was open for ${secs} s. Recent connector log:\n${lines.join('\n')}`);
}

const [cmd, dir, ...rest] = process.argv.slice(2);
if (!cmd || !dir) die(fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').slice(1, 17).map(l => l.replace(/^\/\/ ?/, '')).join('\n'));
const D = path.resolve(dir);
if (cmd === 'new') cmdNew(D, rest[0]);
else if (cmd === 'look') cmdLook(D);
else if (cmd === 'do') { const st = load(D); const r = act(D, st, rest); save(D, st); note(D, `do ${rest.join(' ')} -> ${String(r).split('\n')[0]}`); console.log(r); }
else if (cmd === 'game') cmdGame(D, rest[0], rest[1]);
else if (cmd === 'ai') await cmdAi(D, rest);
else if (cmd === 'app') await cmdApp(D, rest[0]);
else die(`Unknown command ${cmd}`);
