#!/usr/bin/env node
// Legwork: ask Claude for the full steps to a WoW Forever goal, from your character's real state.
import fs from 'fs';
import path from 'path';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { QuestieDB } from './src/db.mjs';
import { INSTRUCTIONS, RULES } from './src/instructions.mjs';
import { ensureSlots, liveSays } from './src/live.mjs';
import { ANSWERERS } from './src/answerers.mjs';
import { createTalk, ensureSignals } from './src/talk.mjs';
import { startLocalMcp } from './src/localmcp.mjs';
import { forget, KINDS as NOTE_KINDS, lately, memoryFile, noteSession, notesFor, remember } from './src/memory.mjs';
import { Zones } from './src/zones.mjs';
import { Planner } from './src/planner.mjs';
import { appendLog, readLog, buildReport, reportPath, ISSUE_URL } from './src/feedback.mjs';
import { findGameDir, findForeverDir, paths, loadCharacter as readCharacter, readLegworkDB, addonTocVersion, cleanSetting, notUsed, askedBack, findSavedVariables } from './src/character.mjs';
import { loadDropRates, loadFactionFixes, loadRxpFlightTimes } from './src/extras.mjs';
import { readInbox, writeInbox, outdated, plansOf, ensureInboxAddon, installAddon, meta as inboxMeta } from './src/inbox.mjs';
import { fileURLToPath } from 'url';
import { checkUpdate, DOWNLOAD_URL } from './src/update.mjs';
import { fetchUpdate, homeDir, markBad, markGood, copyDir, newerHere, copies } from './src/selfupdate.mjs';
import { canTake, handOver, takeOver, olderCopies } from './src/handover.mjs';
import { doubled } from './src/setup.mjs';
import { fitSteps, fitPlan, playerSetup } from './src/fit.mjs';
import * as logbook from './src/logbook.mjs';
import { installCompanions, currentList, freshList, companionNote, missingNote, kitState } from './src/companions.mjs';
import { fightingStyle, findCombatLog, review as combatReview, styleFrom } from './src/combat.mjs';
import { advise, adviceFile, correct, findAdvice, follow, followHabits, keepRuns, KINDS as ADVICE_KINDS, lost, readAdvice, rescore, runBefore, saveAdvice, since, standingAdvice, corrections, touching } from './src/advice.mjs';
import { VERSION, newer } from './src/version.mjs';
import { checkAccess, askText, allowTools, appOf, savedFolder, saveFolder, greeted, markGreeted, NO_SCREEN } from './src/access.mjs';
import { addonStatus, polestarStatus, loadAuctionator, Prices, loadPolestarItems } from './src/addons.mjs';
import { EVEN, Gear, hitText, ROLES, SLOT_NAMES, groupOf } from './src/gear.mjs';
import { Gold, paceFrom, money } from './src/gold.mjs';
import { awayText, hasKey, KEYS, neededLater, toKeep } from './src/ahead.mjs';
import { standingName } from './src/planner.mjs';
import { createGuideWatch } from './src/guidewatch.mjs';
import { nearestFlightPoint } from './src/travel.mjs';
import { loadOneForAll, bossListFrom } from './src/oneforall.mjs';
import { findGuide, guideList, fixTypos, notAGoal, coreWords } from './src/guide.mjs';
import { KINDS, goalKind, questions, BUILD_RULES, REVIEW_RULES, gradePlan, cleanSources } from './src/harness.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));



const SETTING = cleanSetting(process.env.LEGWORK_WOW_PATH || process.env.WOW_PATH || '');
let cfgPath = savedFolder(SETTING) || SETTING; // a folder the player named in chat, else the app's setting
// Can Legwork reach the game folder? Tested at startup, then again on every call until it can.
let access = checkAccess(cfgPath);
let clientApp = ''; // the AI app, from the name it gives when it connects
let told = false; // this app has had its first-time note
let state = null;
// This copy's own work, so it can go quiet when a newer copy takes over (src/handover.mjs).
let quiet = false, answering = 0, line = null;
const TIMERS = new Set();
function every(fn, ms) { const t = setInterval(() => { if (!quiet) fn(); }, ms); t.unref?.(); TIMERS.add(t); return t; }
const openLine = async () => { line = new StdioServerTransport(); await server.connect(line); process.stdin.resume(); };
let moving = null, took = false;
const tried = new Set(); // what didn't load once can't be loaded again by this same program: the next start does it
function moveTo(version) {
  const dir = copyDir(version);
  if (process.env.LEGWORK_ANSWERING || tried.has(version) || !canTake(dir)) return null;
  return (moving = moving || handOver({
    dir, server, transport: () => line, connect: openLine,
    busy: () => answering > 0 || kitBusy || !!upd.fetching || !!talk?.busy(),
    quiet: on => { quiet = on; if (on) talk?.stop(); else talk?.start(); },
  }).then(r => {
    if (r.ok) { for (const t of TIMERS) clearInterval(t); clearTimeout(kitRetry); Promise.resolve(localMcp).then(m => m?.close()).catch(() => {}); state = null; }
    else {
      moving = null; if (r.error !== 'still busy') { tried.add(version); markBad(version); }
      else { inboxMeta.ready = version; try { const { inbox } = readInbox(ctx().p); writeInbox(ctx().p, inbox); } catch {} }
    }
    try { if (state) appendLog(state.p, { e: 'takeover', to: version, ...r }); } catch {}
    return r;
  }));
}
// QuestieDB can be replaced while the app is open (by Legwork's own update, or CurseForge): its file's stamp tells.
const stampOf = f => { try { const t = fs.statSync(f); return `${t.mtimeMs}:${t.size}`; } catch { return null; } };
function loadData(p) {
  const db = new QuestieDB(p.toc);
  const zones = new Zones(p.questieDb);
  const extras = { drops: loadDropRates(p.questieDb), fixes: loadFactionFixes(p.questieDb), rxpFlights: loadRxpFlightTimes(path.dirname(p.questieDb)) };
  // Boss lists of the newer dungeons, from the player's own OneForAll (also when it is set to Not used:
  // that switches its windows off, and reading a list shows nothing).
  extras.bossList = name => { try { return bossListFrom(loadOneForAll(p.addons), name); } catch { return null; } };
  return { db, zones, extras, planner: new Planner(db, zones, extras) };
}
function ctx() {
  if (state) {
    const now = stampOf(state.p.toc);
    // Halfway through an update it can be gone or unreadable: the data in hand does until the next question.
    if (now && now !== state.stamp) try { Object.assign(state, loadData(state.p), { stamp: now }); } catch {}
    return state;
  }
  const game = findGameDir(cfgPath);
  const p = paths(game);
  const stamp = stampOf(p.toc);
  // The inbox addon is made by the connector, not shipped in the zip, so an addon update can't wipe plans.
  try { ensureInboxAddon(p); } catch {}
  state = { game, p, stamp, ...loadData(p), drafts: new Map(), briefs: new Map(), n: 0, addonsDir: p.addons };
  return state;
}
// Daily check for a newer Legwork; when there is one, the game hears about it through the inbox.
// Downloads it by itself unless the player switched off "Download updates by itself" (or LEGWORK_SELF_UPDATE=0).
// Needs only the game folder, not QuestieDB: a Legwork that can't do its work is the one that needs the update.
const upd = { fetching: null, result: null, last: Promise.resolve({ current: VERSION, available: false }) };
function updateCheck(s, force = false) { return (upd.last = checkNow(s, force)); }
function checkNow(s, force) {
  let enabled = true, auto = process.env.LEGWORK_SELF_UPDATE !== '0';
  try { const set = readLegworkDB(s.game)?.db?.settings || {}; enabled = set.updates !== false; if (set.autoupdate === false) auto = false; } catch {}
  return checkUpdate(s.p, { force, enabled }).then(u => {
    if (u.available) {
      inboxMeta.latest = u.latest; inboxMeta.url = DOWNLOAD_URL;
      try { const { inbox } = readInbox(s.p); if (inbox.legwork?.latest !== u.latest) writeInbox(s.p, inbox); } catch {}
      // Fetch it now; it runs the next time the AI app starts the extension.
      if (!u.off && auto) {
        // In the background: nothing waits for the download.
        // One download at a time; the next check fetches again when a still newer one is out.
        upd.fetching = upd.fetching || fetchUpdate({ running: VERSION }).then(r => {
          upd.result = r; upd.fetching = null;
          appendLog(s.p, { e: 'self_update', ...r });
          if (r.ready && moveTo(r.ready)) return; // it takes over now: nothing to restart but the game
          if (r.ready) { inboxMeta.ready = r.ready; try { const { inbox } = readInbox(s.p); writeInbox(s.p, inbox); } catch {} }
        });
        const r = upd.result;
        if (r?.ready) return { ...u, self: r, text: `Legwork ${r.ready} is downloaded and ${moving ? 'takes over now' : 'switches on the next time this app starts'} (now ${VERSION}).` };
        if (r?.error) return { ...u, self: r };
      }
    }
    return u;
  });
}
// The character for an answer. A hunter's way of fighting comes from the combat log and is remembered, so a melee
// hunter is not rated as an archer. used: who this answer is about, for the line that says what it was checked against.
let used = null;
let talk = null; // questions typed in the game (src/talk.mjs)
function loadCharacter(game, who) {
  let ch = readCharacter(game, who);
  if (talk) try { ch = talk.freshen(ch); } catch {} // the game told more with a question asked in it
  if (ch.classFile === 'HUNTER') {
    try {
      const book = readAdvice(ch.key), seen = fightingStyle(game, ch);
      if (seen && seen.role !== book.style?.role) { book.style = seen; saveAdvice(ch.key, book); }
      ch.style = seen || book.style;
    } catch {}
  }
  used = ch;
  return ch;
}
// What came of earlier advice and what happened since the last answer: news once, the open lines every time.
function loop(ch) {
  const s = ctx(), book = readAdvice(ch.key);
  const names = { item: id => nameOf(s, ch.raw?.names, id) || `item ${id}`, quest: id => s.planner.qname(id), slot: n => SLOT_NAMES[n] || `slot ${n}` };
  let diff = null, news = [];
  try { diff = since(book, ch, names); news = follow(book, ch); } catch {}
  try { news.push(...weighAgain(s, ch, book)); } catch {}
  saveAdvice(ch.key, book);
  const open = standingAdvice(book), wrong = corrections(book);
  return {
    sinceLastAnswer: diff ? { since: ago(diff.from), happened: diff.says } : undefined,
    adviceOutcome: news.length ? news.map(n => n.says) : undefined,
    adviceStillOpen: open.length ? open : undefined,
    gotWrongBefore: wrong.length ? wrong.slice(-6).map(w => `${w.about}: ${w.text}`) : undefined,
  };
}
function weighAgain(s, ch, book) {
  if (!book.items.some(i => i.item && i.state === 'open')) return [];
  const worn = listOf(ch.raw?.gear).map(g => Number(g?.id) || 0).sort((a, b) => a - b).join('.');
  const sign = [VERSION, ch.level, ch.role || '', ch.style || '', JSON.stringify(ch.raw?.talents || ''), worn].join('|');
  let g;
  return rescore(book, sign, id => {
    const x = (g ??= gearFor(s, ch)).compare(ch, [id], {}).rows[0];
    return !x || x.unknown || x.cantUse || typeof x.points !== 'number' ? null : { points: x.points, over: x.replaces };
  });
}
function keysText(ch) {
  const { db } = ctx(), known = KEYS.map(id => [db.name('Item', id), hasKey(ch, id)]);
  if (known.every(([, h]) => h == null)) return 'not known yet: saved from the next loading screen on';
  return known.filter(([, h]) => h).map(([n]) => n).join(', ') || 'none of the dungeon keys';
}
// Things they own that a quest will still take: said before anyone sells, disenchants or deletes them.
function keepList(s, ch) {
  try { return [...toKeep(s.planner, ch).values()].slice(0, 12).map(x => `${x.n > 1 ? `${x.n} ` : ''}${x.name}: for "${x.quest}" (${awayText(x.away)})`); } catch { return []; }
}
// What an answer was checked against, and how old each part is: said with every answer, so the AI can say it too.
const CHECKED = {
  save: ['get_character', 'from_here', 'resolve_goal', 'quests_available', 'gear_upgrades', 'compare_items', 'gold_plan', 'dungeon_brief', 'combat_review', 'plan_from_quests', 'guide', 'replan'],
  log: ['combat_review'], prices: ['gold_plan'], quests: ['find', 'from_here', 'resolve_goal', 'quests_available', 'item_sources', 'dungeon_brief', 'guide', 'plan_from_quests', 'replan'], bank: ['gear_upgrades', 'compare_items'],
};
function checkedAgainst(name) {
  const bits = [], s = state;
  if (!s) return '';
  if (CHECKED.save.includes(name) && used) bits.push(`the save of ${used.name} (${ago(used.time)})`);
  if (CHECKED.bank.includes(name) && used) bits.push(used.bankTime ? `the bank as seen ${ago(used.bankTime)}` : 'not the bank (never opened with Legwork on)');
  if (CHECKED.log.includes(name)) { const l = findCombatLog(s.game); bits.push(l ? `the combat log (${ago(l.mtime / 1000)})` : 'no combat log'); }
  if (CHECKED.prices.includes(name)) { let a = null; try { a = loadAuctionator(s.game); } catch {} bits.push(a ? 'your own auction scans' : 'no auction prices'); }
  if (CHECKED.quests.includes(name)) bits.push(`QuestieDB ${s.db.version || ''}`.trim());
  return bits.join(', ');
}
// Polestar's item stats, read once from the player's own install (null when it isn't installed).
function pole(s) {
  const at = stampOf(path.join(s.addonsDir, 'Polestar_ItemDB', 'Polestar_ItemDB.toc')); // updated or put back since: read it again
  if (s.pole === undefined || at !== s.poleAt) { s.poleAt = at; try { s.pole = loadPolestarItems(s.addonsDir); } catch { s.pole = null; } }
  return s.pole;
}
// Gear knows the item stats the game looked up for us (LegworkDB.items) plus Polestar's.
function gearFor(s, ch) {
  s.planner.gear = new Gear(s.planner, ch.itemCache, pole(s));
  return s.planner.gear;
}
// Auctionator prices for this character's realm and faction, read fresh each time (scans change them).
function pricesFor(s, ch) {
  let auc = null; try { auc = loadAuctionator(s.game); } catch {}
  return new Prices(auc, ch);
}
// What the game keeps from a tool's answer (the gear list it watches loot for, why Guide me found nothing),
// and items the game should look up.
function putReport(s, key, kind, rep, lookup) {
  const { inbox } = readInbox(s.p);
  plansOf(inbox, key);
  if (!inbox.reports || typeof inbox.reports !== 'object' || Array.isArray(inbox.reports)) inbox.reports = {};
  if (!inbox.reports[key] || Array.isArray(inbox.reports[key])) inbox.reports[key] = {};
  inbox.reports[key][kind] = { ...rep, t: Math.floor(Date.now() / 1000) };
  if (lookup) {
    const have = Array.isArray(inbox.lookup) ? inbox.lookup : [];
    inbox.lookup = [...new Set([...lookup, ...have])].slice(0, 600);
  }
  writeInbox(s.p, inbox);
}
const WEAPON_SKILL = /^(Defense|Unarmed|Dual Wield|.*(Swords|Maces|Axes|Daggers|Staves|Polearms|Bows|Guns|Crossbows|Wands|Thrown|Fist Weapons))$/;
const short = (t, n = 90) => (t && t.length > n ? t.slice(0, n - 1) + '…' : t);
const ok = obj => ({ content: [{ type: 'text', text: typeof obj === 'string' ? obj : JSON.stringify(obj, null, 1) }] });
const fail = e => ({ isError: true, content: [{ type: 'text', text: String(e?.message || e) }] });
// A first install: the required addons (QuestieDB above all) are still downloading when the first
// question arrives. Wait for them instead of answering "Questie isn't installed".
let installing = null;
const WAIT = Number(process.env.LEGWORK_FIRST_WAIT) || 20000;
async function settle() {
  if (state || !installing) return;
  // Not for long: some AI apps give up on a tool after a minute, and then the player sees an error.
  await Promise.race([installing, new Promise(r => setTimeout(r, WAIT).unref?.())]);
}
// Still downloading: not an error, and nothing the player has to do.
function kitWait() {
  const m = currentList(HERE), left = Object.entries(m).filter(([k, c]) => c.required && !(companions?.[k]?.installed || companions?.[k]?.present));
  const mb = Math.round(left.reduce((t, [, c]) => t + (c.bytes || 0), 0) / 1e6);
  return { gettingReady: true, stillDownloading: left.map(([, c]) => c.name), about: mb ? `${mb} MB to go` : undefined,
    tellThePlayer: `Legwork is getting its game data (${left.map(([, c]) => c.name).join(', ')}, about ${mb} MB). That happens once. Keep this app open; it's usually done in a few minutes.`,
    next: 'Tell the player that now, in one line. Then call the same tool again in a minute, or when they next write. Don\'t answer their question from memory meanwhile.' };
}
// A tool that failed: kept in the log on this computer (what and why).
const failed = e => { try { appendLog(ctx().p, { e: 'error', why: String(e?.message || e).slice(0, 200) }); } catch {} };
const wrap = fn => async args => {
  try { await settle(); return ok(await fn(args || {})); } catch (e) {
    const none = /Couldn't find Questie's Forever database/.test(String(e?.message || e));
    if (none && kitBusy) return ok(kitWait());
    const miss = none ? missingNote(companions) : undefined;
    failed(e);
    return fail(miss ? `${e.message} ${miss}` : e);
  }
};
const ago = t => { if (!t) return 'never'; const m = Math.round((Date.now() / 1000 - t) / 60); return m < 60 ? `${m} min ago` : m < 2880 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`; };
const slug = s => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'plan';

// Apps show a new server's instructions to the AI before anything else, so a missing yes goes on top.
const server = new McpServer({ name: 'legwork', version: VERSION }, {
  instructions: access.ok ? INSTRUCTIONS : `SETUP ISN'T FINISHED: Legwork can't reach the game folder yet. In your first reply about WoW, call connect_game and pass on what it says before anything else.\n\n${INSTRUCTIONS}`,
});
// What each tool does to the player's things, so AI apps ask only where it matters. A tool not named
// here writes Legwork's own files in the game folder (plans, reports) and removes nothing.
const READS = new Set(['get_character', 'from_here', 'find', 'resolve_goal', 'quests_available', 'item_sources', 'combat_review', 'research_brief', 'list_plans']);
const hints = name => ({ readOnlyHint: READS.has(name), destructiveHint: name === 'archive_plan' || name === 'forget', openWorldHint: name === 'update_legwork' });

// Every tool is also kept here, so the connector can run the guide tool itself for Guide me in game.
const TOOLS = new Map();
{
  const reg = server.registerTool.bind(server);
  server.registerTool = (name, cfg, handler) => {
    TOOLS.set(name, { cfg, handler });
    return reg(name, { ...cfg, annotations: { title: cfg.title, ...hints(name) } }, async args => { answering++; try { return withAsk(name, await handler(args)); } finally { setTimeout(() => { answering--; }, 200); } });
  };
}
// Every answer to the AI app goes through here. While the game folder is out of reach, what to switch on
// comes first; the first answer in a new app also says how to stop it asking before every step.
function withAsk(name, r) {
  if (name === 'connect_game') return r;
  if (!access.ok || r?.isError) recheck();
  if (!access.ok) return { ...r, content: [{ type: 'text', text: `TELL THE PLAYER THIS FIRST, before anything else:\n${askText(access, clientApp)}\nWhen they say it's done, call connect_game (with the folder if they gave one).` }, ...(r?.content || [])] };
  r = withKit(r);
  const app = clientApp || 'other';
  // How to use this answer comes with the answer: apps cut long instructions, not results.
  if (!r?.isError) {
    const seen = checkedAgainst(name);
    if (seen) r = { ...r, content: [...(r?.content || []), { type: 'text', text: `Checked against: ${seen}. Anything you add that isn't from here is your own knowledge: say so.` }] };
    // Something an AI got wrong before, and this answer is about it again.
    if (used && name !== 'advice') {
      const text = (r?.content || []).map(c => c.text || '').join(' '), again = touching(readAdvice(used.key), text).slice(0, 4);
      if (again.length && !/"gotWrongBefore"/.test(text)) r = { ...r, content: [...r.content, { type: 'text', text: `You or another AI got this wrong before: ${again.map(w => `${w.about}: ${w.text}`).join(' | ')}` }] };
    }
  }
  if (!r?.isError && RULES[name]) r = { ...r, content: [...(r?.content || []), { type: 'text', text: `How to use this: ${RULES[name]}` }] };
  if (r?.isError || told || greeted(app)) return r;
  told = true; markGreeted(app);
  return { ...r, content: [...(r?.content || []), { type: 'text', text: `First time in ${clientApp || 'this app'}: add this to your reply, once: "${allowTools(clientApp)}"` }] };
}
// An early Legwork next to this one: two sets of tools with the same names and different answers.
const copiesNote = () => { if (/^claude/i.test(clientApp) && doubled()) return 'Legwork is in Claude twice, as an extension and from the installer, and their answers get mixed up. In Claude\'s Settings > Extensions, uninstall Legwork; the other one stays and does the same.'; const old = /^claude/i.test(clientApp) ? olderCopies() : []; return old.length ? `Claude has ${old.length > 1 ? 'more older Legworks' : 'an older Legwork'} next to this one (${old.map(c => `"${c.name}" ${c.version}`).join(', ')}), and their answers get mixed up. In Claude's Settings > Extensions, remove the older one.` : null; };
// Addons put in since the last answer (or that couldn't be): said once, with whichever answer comes next.
let kitTold = '';
function withKit(r) {
  if (kitBusy || r?.isError) return r;
  const say = [companionNote(companions), missingNote(companions), copiesNote()].filter(Boolean).join(' ');
  if (!say || say === kitTold) return r;
  kitTold = say;
  if ((r?.content || []).some(c => String(c.text || '').includes(say))) return r;
  return { ...r, content: [...(r?.content || []), { type: 'text', text: `Add this to your reply, once: "${say}"` }] };
}
// Looks again; the moment the folder opens up, everything that waited for it goes in.
function recheck() {
  access = checkAccess(cfgPath);
  if (access.ok) bringIn();
  return access;
}
async function callTool(name, args) {
  const r = await TOOLS.get(name).handler(args || {});
  const text = (r?.content || []).map(c => c.text || '').join('\n');
  if (r?.isError) throw new Error(text);
  return text;
}

server.registerTool('connect_game', {
  title: 'Connect to the game',
  description: 'Checks that Legwork can reach the World of Warcraft folder and save into it, and says exactly what the player must switch on if it can\'t, for their AI app and their computer. Call it the first time a player uses Legwork, when a tool says setup isn\'t finished, and when the player says they have allowed something. Pass folder when they tell you where the game is.',
  inputSchema: { folder: z.string().max(1000).optional().describe('The player\'s World of Warcraft folder, as they gave it, e.g. "D:\\\\Games\\\\World of Warcraft"') },
}, async ({ folder } = {}) => {
  try {
    const named = String(folder || '').trim().replace(/^["']|["']$/g, '');
    if (named) {
      const was = access.ok && access.game;
      const a = checkAccess(named, { defaults: [] });
      if (!a.game) return ok({ ready: access.ok, tellThePlayer: a.why === 'blocked' ? askText(a, clientApp) : `${named} ${a.why === 'noforever' ? 'is a World of Warcraft folder, but WoW Forever isn\'t in it.' : 'isn\'t a WoW Forever folder, or it isn\'t there.'} Legwork needs the World of Warcraft folder that has "_forever_" in it.` });
      cfgPath = named; saveFolder(named, SETTING);
      if (was && was !== a.game) return ok({ ready: true, gameFolder: a.game, tellThePlayer: `Saved. Restart ${clientApp || 'your AI app'} so Legwork switches from ${was} to ${a.game}.` });
      state = null;
    }
    recheck();
    if (!access.ok) return ok({ ready: false, why: access.why, folder: access.where, error: access.code, program: access.program, tellThePlayer: askText(access, clientApp), alsoTell: allowTools(clientApp), needs: NO_SCREEN });
    markGreeted(clientApp || 'other');
    const loading = kitBusy;
    return ok({
      ready: true, gameFolder: access.game, canSave: true,
      addons: loading ? 'Installing the addons Legwork works with (about 285 MB the first time, a few minutes).' : companionNote(companions) || missingNote(companions) || 'in place',
      tellThePlayer: `Legwork can reach your game. ${allowTools(clientApp)} Then start WoW (restart it if it was open), tick what you want in the list that opens, and press Load my plan.`,
      needs: NO_SCREEN,
    });
  } catch (e) { return fail(e); }
});

// ---------- what the character wears and carries, by name ----------
const listOf = v => (Array.isArray(v) ? v : v && typeof v === 'object' ? Object.values(v) : []).filter(Boolean);
function nameOf(s, names, id) {
  const own = names && (names[id] || names[String(id)]);
  if (typeof own === 'string' && own && own !== 'x') return own;
  let n = null; try { n = s.db.item(id)?.name; } catch {}
  return n ? String(n) : null;
}
function gearOf(s, ch) {
  const out = {}, empty = [];
  const worn = new Map(listOf(ch.raw?.gear).filter(g => g.id).map(g => [Number(g.s), g]));
  if (!worn.size) return 'not saved yet: load a guide in game or log out once';
  for (const [slot, label] of Object.entries(SLOT_NAMES)) {
    const g = worn.get(Number(slot));
    if (!g) { empty.push(label); continue; }
    const il = Number(g.il) || pole(s)?.items.get(Number(g.id))?.il;
    const text = `${nameOf(s, { [g.id]: g.n }, g.id) || `item ${g.id}`}${il ? ` (item level ${il})` : ''}`;
    out[label] = out[label] ? `${out[label]}; ${text}` : text;
  }
  // An empty off hand beside a two-hander is no gap.
  const main = worn.get(16), two = main && groupOf(pole(s)?.items.get(Number(main.id))?.inv ?? main.loc) === 'twohand';
  const gaps = empty.filter(l => !(l === 'Off hand' && two));
  if (gaps.length) out.emptySlots = [...new Set(gaps)].join(', ');
  return out;
}
const talentsOf = ch => listOf(ch.raw?.talents).filter(t => t.name).map(t => `${t.name} ${Number(t.n) || 0}`);
// The items by name, what matters most first: gear, then named things, grey junk last.
function carried(s, ch, map, names, max = 60) {
  const items = [...map].map(([id, n]) => {
    const p = pole(s)?.items.get(id);
    const name = nameOf(s, names, id);
    let db = null; try { db = s.db.item(id); } catch {}
    const gear = !!p?.inv && p.inv !== 18, quest = db?.class === 12;
    return { text: `${name || `item ${id}`}${n > 1 ? ` x${n}` : ''}`, rank: (name ? 0 : 50) + (p?.q === 0 ? 20 : 0) + (gear ? 0 : quest ? 2 : 5) - (p?.q || 0) };
  }).sort((a, b) => a.rank - b.rank || a.text.localeCompare(b.text));
  return { list: items.slice(0, max).map(i => i.text), more: Math.max(0, items.length - max) };
}

server.registerTool('get_character', {
  title: 'Get character',
  description: "The player's character as last saved: level, XP and rested XP, race/class, zone, worn gear by slot, what's in the bags (by name), talents, quests in log, completed count, professions, reputations, money, and what Legwork remembers about the player. Defaults to the last character they played. detail: \"bags\" or \"bank\" lists every item.",
  inputSchema: { character: z.string().optional().describe('Name or Name-Realm; defaults to the last one played'), detail: z.enum(['bags', 'bank']).optional().describe('The full list of one of them') },
}, wrap(async ({ character, detail }) => {
  const { game, db } = ctx();
  const ch = loadCharacter(game, character);
  if (detail) {
    const from = detail === 'bank' ? ch.bank : ch.bags;
    const all = carried(ctx(), ch, from, detail === 'bank' ? ch.raw?.bankNames : ch.raw?.names, 400);
    return { character: ch.key, snapshot: ago(detail === 'bank' ? ch.bankTime : ch.time), [detail]: all.list, more: all.more || undefined, note: detail === 'bank' && !ch.bankTime ? 'The bank is not known yet: open it once in game.' : undefined };
  }
  const up = await upd.last;
  const xpMax = Number(ch.raw?.xpMax) || 0, xp = Number(ch.raw?.xp) || 0;
  const pack = carried(ctx(), ch, ch.bags, ch.raw?.names);
  noteSession(ch);
  const known = notesFor(ch.key), days = lately(ch.key);
  return {
    startingPoint: standing(ch),
    ...loop(ch),
    remembered: known.length ? known : undefined, lately: days.length ? days : undefined,
    updateAvailable: up.available ? up.text : undefined,
    character: ch.key, level: ch.level, xp: xpMax > 0 ? `${xp} of ${xpMax} (${Math.floor(100 * xp / xpMax)}%)${Number(ch.raw?.rested) > 0 ? `, rested for ${ch.raw.rested} more` : ''}` : undefined, race: ch.race, class: ch.classFile, faction: ch.faction,
    zone: [ch.zone, ch.subzone].filter(Boolean).join(' / '), hearth: ch.hearth,
    gold: +(ch.money / 10000).toFixed(2), snapshot: ago(ch.time),
    questsCompleted: ch.completed.size,
    questLog: [...ch.log.values()].map(q => ({ id: q.id, name: q.title, level: q.level || ctx().db.quest(q.id)?.questLevel || undefined, ready: q.complete || undefined })),
    weaponSkills: ch.skills.some(s => WEAPON_SKILL.test(s.name)) ? ch.skills.filter(s => WEAPON_SKILL.test(s.name)).map(s => `${s.name} ${s.rank}/${s.max}`) : undefined,
    professions: ch.skills.filter(s => (s.max >= 75 && !WEAPON_SKILL.test(s.name)) || /smith|tailor|leather|alchem|enchant|engineer|herb|mining|skinning|cooking|fishing|first aid/i.test(s.name)).map(s => `${s.name} ${s.rank}/${s.max}`),
    talents: talentsOf(ch), talentPointsToSpend: Number(ch.raw?.unspent) > 0 ? Number(ch.raw.unspent) : undefined,
    gear: gearOf(ctx(), ch),
    bags: pack.list.length ? pack.list : 'empty, or not saved yet', bagsMore: pack.more ? `${pack.more} more kinds: call get_character with detail "bags"` : undefined,
    bankKnown: ch.bankTime ? `bank seen ${ago(ch.bankTime)}` : 'bank not seen yet (open it once in game)',
    keys: keysText(ch), keepForQuests: keepList(ctx(), ch),
    otherCharacters: ch.others.filter(k => k !== ch.key),
    flightPoints: ch.taxi.length ? ch.taxi.length : 'not recorded yet (open a flight map once in game)',
    addonVersion: ch.addonVersion || 'unknown (older than 0.3.0)',
    role: ch.role ? `${ch.role} (chosen in the Legwork window)` : ch.style?.role === 'meleehunter' ? `auto: melee hunter (${ch.style.why})` : 'auto (from class and talents)',
    recorded: { mobsLooted: Object.keys(ch.loot).length, professionsOpened: Object.keys(ch.recipes), bossKills: Object.keys(ch.bossKills).length },
    reputations: (ch.reps || []).filter(r => r && r.name && Number(r.value) !== 0).slice(0, 40).map(r => `${r.name}: ${standingName(Number(r.value) || 0)} (${Number(r.value) || 0})`),
    addonInstall: addonNote(),
    askedInGame: pendingAsks(ch),
  };
}));
// What happened when the connector checked the addon folder at startup.
function addonNote() {
  const a = ctx().addon;
  const c = companionNote(companions);
  if (!a?.updated) return c;
  return `Legwork ${a.to} was installed into the game folder${a.from ? ` (it had ${a.from})` : ''}. The player needs to quit and start the game once to load it.${c ? ' ' + c : ''}`;
}
// What the companion installer did at startup (src/companions.mjs); filled in when its download ends.
let companions = null;
// Guide me in game queues an ask; the connector answers it itself, and an AI turn can too.
const ASK_TOOL = { guide: 'guide' };
function pendingAsks(ch) {
  const out = [];
  let inbox = {}; try { inbox = readInbox(ctx().p).inbox; } catch {}
  const rep = inbox.reports?.[ch.key] || {};
  const plans = plansOf(inbox, ch.key);
  const newestPlan = Math.max(0, ...plans.map(p => p.created || 0));
  for (const [k, a] of Object.entries(ch.asks || {})) {
    if (k === 'chat' || k === 'replan' || !a || !a.t) continue;
    if (!ASK_TOOL[k]) continue; // asks from older versions (gear, gold, dungeon tabs)
    const answered = Math.max(newestPlan, rep[k]?.t || 0);
    if (answered && answered >= a.t) continue;
    out.push(`${k}${a.arg ? ` (${a.arg})` : ''}, asked ${ago(a.t)}: call ${ASK_TOOL[k] || k}`);
  }
  return out.length ? out : undefined;
}
server.registerTool('find', {
  title: 'Find quest, item, NPC, object or dungeon',
  description: 'Search Questie\'s Forever data by name. Use to turn the player\'s words into ids.',
  inputSchema: { query: z.string(), kind: z.enum(['quest', 'item', 'npc', 'object', 'dungeon', 'any']).optional() },
}, wrap(({ query, kind = 'any' }) => {
  const { db, zones, planner } = ctx();
  const out = {};
  const want = k => kind === 'any' || kind === k;
  if (want('quest')) out.quests = db.search('Quest', query, 8).map(r => { const q = db.quest(r.id); return { ...r, level: q?.questLevel, minLevel: q?.requiredLevel, zone: zones.name(q?.zoneOrSort) }; });
  if (want('item')) out.items = db.search('Item', query, 8);
  if (want('npc')) out.npcs = db.search('Npc', query, 6).map(r => { const l = planner.where('npc', r.id), wp = planner.wp(l, r.name); return wp ? { ...r, zone: l.zoneName, wp } : r; });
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

const GOAL_ALIASES = [
  [/^\s*(onyxia|ony)('s)?\s*(attune(ment)?|key)\s*$|^\s*attune(ment)?\s*(to|for)\s*(onyxia|ony)\s*$/i, 'Drakefire Amulet'],
  [/^\s*(ubrs|upper blackrock spire)\s*(key|attune(ment)?)\s*$/i, 'Seal of Ascension'],
  [/^\s*(bwl|blackwing lair)\s*attune(ment)?\s*$/i, "Blackhand's Command"],
];
const TURN_INS = /\b(hand.?ins?|turn.?ins?|clear (my )?(quest ?)?log|finished quests)\b/i;
function resolve(goal, kind, ch) {
  const { db, zones, planner } = ctx();
  gearFor(ctx(), ch);
  goal = String(goal).trim();
  // Everyday names for attunements and keys that no quest or item is called.
  for (const [re, to] of GOAL_ALIASES) if (re.test(goal)) { goal = to; if (kind === 'auto') kind = 'item'; break; }
  const num = /^\d+$/.test(goal) ? Number(goal) : null;
  if (kind === 'turn_ins' || (kind === 'auto' && TURN_INS.test(goal))) return planner.turnIns(ch);
  if (kind === 'what_next') return planner.whatNext(ch);
  if (kind === 'dungeon' || (kind === 'auto' && !num && zones.findDungeon(goal.replace(/ prep$/i, '')).some(d => d.wing || d.name.toLowerCase() === goal.toLowerCase().replace(/ prep$/, '')))) return planner.dungeonBrief(goal.replace(/ prep$/i, ''), ch);
  if (kind === 'item' || (kind === 'auto' && num && !db.quest(num) && db.item(num))) return planner.resolveItem(num ?? db.search('Item', goal, 1)[0]?.id, ch);
  if (num) return planner.resolveQuest(num, ch);
  const qs = db.search('Quest', goal, 5); const its = db.search('Item', goal, 5);
  const exactQ = qs.find(q => q.name.toLowerCase() === goal.toLowerCase());
  const exactI = its.find(i => i.name.toLowerCase() === goal.toLowerCase());
  if (kind === 'item' || (!exactQ && exactI)) return planner.resolveItem((exactI || its[0]).id, ch);
  if (qs.length) {
    // Several quests can share a name (faction/class versions): pick the one this character can do.
    const cands = qs.filter(q => q.name.toLowerCase() === (exactQ || qs[0]).name.toLowerCase()).map(q => planner.quest(q.id));
    const pick = cands.find(q => planner.raceOk(q, ch) && planner.classOk(q, ch));
    // "Drakefire Amulet" is an Alliance quest's name and the item both factions want: for Horde, go by the item.
    if (!pick && exactI) return planner.resolveItem(exactI.id, ch);
    const r = planner.resolveQuest((pick || cands[0]).id, ch);
    if (!exactQ && qs.length > 1) r.otherMatches = qs.slice(1, 5);
    return r;
  }
  if (its.length) return planner.resolveItem(its[0].id, ch);
  if (zones.findDungeon(goal).length) return planner.dungeonBrief(goal, ch);
  throw new Error(`Nothing in Questie's Forever data matches "${goal}". Try find with other words.`);
}
function summary(r, ch, draft_id) {
  return { startingPoint: standing(ch), character: `${ch.key}, level ${ch.level} ${ch.race || ''} ${ch.classFile || ''}`.trim(), where: [ch.zone, ch.subzone].filter(Boolean).join(' / '), snapshot: ago(ch.time), draft_id, ...r, stepCount: r.steps.length };
}

// Where the player stands, worked out by the connector on every call that plans something, so the
// answer always starts from the player's real place and progress whether or not the AI thought to check.
const STALE_MIN = 180; // three hours: a session's worth of play since the last save
function standing(ch) {
  const age = ch.time ? Math.round((Date.now() / 1000 - ch.time) / 60) : null;
  const ready = [...ch.log.values()].filter(q => q.complete).map(q => q.title);
  const where = [ch.subzone, ch.zone].filter(Boolean).join(', ') || 'an unknown place';
  let plan;
  try {
    const { inbox } = readInbox(ctx().p);
    const plans = plansOf(inbox, ch.key);
    const a = plans.find(x => x.id === ch.activePlan) || [...plans].sort((x, y) => (y.created || 0) - (x.created || 0))[0];
    if (a) plan = `${a.goal} (${(a.steps || []).length} steps, saved ${ago(a.created)})`;
  } catch {}
  return {
    openWith: `Level ${ch.level} ${ch.classFile ? ch.classFile.toLowerCase() : ''} in ${where}, ${ch.log.size} quest${ch.log.size === 1 ? '' : 's'} in the log${ready.length ? `, ${ready.length} ready to hand in` : ''}.`.replace(/ {2,}/g, ' '),
    readyToHandIn: ready.length ? ready.slice(0, 10) : undefined,
    positionKnown: !!ch.pos,
    activePlan: plan,
    snapshot: ago(ch.time),
    staleSnapshot: age == null || age > STALE_MIN
      ? `The last save is ${ago(ch.time)}, and the steps start from where they were then. Answer now and say so in a few words; if they have played since, pressing Load my plan in game saves where they are.`
      : undefined,
  };
}

server.registerTool('from_here', {
  title: 'What to do from where the player is',
  description: "Start here for any \"what now\", \"where am I at\" or \"step by step from here\" question. One call checks the player's place and progress: level, zone, quests in the log and which are ready to hand in (with a route to hand them in), the active plan and how far along it is, and quests they can pick up now near their level. Also what the player told an AI before about how they play, and what they did the last days. Answer from this; for a specific goal, call guide.",
  inputSchema: { character: z.string().optional() },
}, wrap(({ character }) => {
  const s = ctx();
  const ch = loadCharacter(s.game, character);
  const t = s.planner.turnIns(ch);
  const zone = ch.zone;
  let near = []; try { near = s.planner.available(ch, { zone, limit: 6 }); } catch {}
  if (near.length < 3) near = s.planner.available(ch, { limit: 6 });
  const log = [...ch.log.values()].map(q => `${q.title} (level ${q.level || '?'})${q.complete ? ': ready to hand in' : ''}`);
  const draft = t.steps.length ? keepDraft(t, ch, { goal: 'hand in my finished quests', kind: 'turn_ins' }) : undefined;
  appendLog(s.p, { e: 'from_here', ready: t.quests.length, log: ch.log.size });
  noteSession(ch);
  const known = notesFor(ch.key), days = lately(ch.key);
  return {
    startingPoint: standing(ch),
    ...loop(ch),
    remembered: known.length ? known : undefined, lately: days.length ? days : undefined,
    questLog: log,
    handIns: t.quests.length ? { quests: t.quests, firstSteps: t.steps.slice(0, 6).map(x => x.text), draft_id: draft } : undefined,
    canPickUpNow: near.map(q => `${q.name} (level ${q.level}), from ${q.giver || "?"}${q.at ? ` ${q.at}` : ""}`),
  };
}));

server.registerTool('resolve_goal', {
  title: 'Work out the steps to a goal',
  description: 'Given a goal (quest, reward/item, dungeon prep, or "hand in my finished quests") and the character, returns the full ordered steps from where they stand (it reads the player\'s place, quest log and finished quests itself, and returns them as startingPoint): prerequisite quest chain, where each NPC is, what to kill or collect (with drop rates), which steps need a group, a "Come back at level N" leg for quests they can\'t take yet, finished quests to hand in on the way, and a draft_id to save it. Steps already done are left out.',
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
  return { ...summary(r, ch, keepDraft(r, ch, { goal, kind })), ...afford(r, ch) };
}));
// What the missing items cost to buy, against the gold they have. Only with the player's own auction prices.
function afford(r, ch) {
  const missing = (r.materials || []).filter(m => m.missing);
  if (!missing.length) return {};
  let pr; try { pr = pricesFor(ctx(), ch); } catch { return {}; }
  if (!pr.ok) return {};
  const rows = missing.map(m => ({ ...m, price: pr.get(m.id)?.price })).filter(m => m.price);
  if (!rows.length) return {};
  const total = rows.reduce((t, m) => t + m.price * m.missing, 0), have = ch.money || 0;
  return { canBuy: { items: rows.map(m => `${m.missing} ${m.name}: about ${money(m.price * m.missing)}`), total: money(total), verdict: total <= have ? `They have ${money(have)}: enough.` : `They have ${money(have)}: ${money(total - have)} short.`, prices: pr.freshness().text } };
}

server.registerTool('remember', {
  title: 'Remember something about how the player plays',
  description: 'Keeps one lasting thing the player told you about how they play, for every later chat and every AI app: a goal ("wants Rhok\'delar"), how long they play ("about an hour on weekday evenings"), what they like or avoid ("no dungeons with strangers"). It is one short line in a plain text file on their computer. Call it when they say such a thing, not for what the game already saves (level, gear, quests) and never for anything private.',
  inputSchema: {
    text: z.string().max(400).describe('One short line, in plain words'),
    kind: z.enum(NOTE_KINDS).optional().describe('goal, time (how long and when they play), likes, dislikes, or note'),
    character: z.string().optional().describe('Name or Name-Realm when it is about one character; leave out when it is about the player'),
    replaces: z.string().optional().describe('The old line this one replaces, when something changed'),
  },
}, wrap(({ text, kind, character, replaces }) => {
  const who = character ? loadCharacter(ctx().game, character).key : undefined;
  const n = remember({ text, kind, character: who, replaces });
  return { remembered: `${n.kind}: ${n.text}`, for: n.who, file: memoryFile() };
}));

server.registerTool('forget', {
  title: 'Forget something about the player',
  description: 'Removes a line from what Legwork remembers about how the player plays, when they ask or when it is no longer true. "everything" clears it, only when they ask for exactly that.',
  inputSchema: { text: z.string().describe('The line, or a few words from it; "everything" for all of it') },
}, wrap(({ text }) => {
  const r = forget(text);
  if (r.which) return { forgot: [], whichOne: r.which.map(n => n.text), next: 'More than one line fits. Ask which, and call forget with its full text.' };
  return r.forgot.length ? { forgot: r.forgot.map(n => n.text) } : { forgot: [], note: `Nothing like that is remembered. Everything Legwork remembers is in ${memoryFile()}.` };
}));

server.registerTool('quests_available', {
  title: 'Quests available now',
  description: 'Quests this character can pick up right now (prerequisites met, right race/class/level), best level first. Optional zone filter.',
  inputSchema: { zone: z.string().optional(), minLevel: z.number().optional(), maxLevel: z.number().optional(), limit: z.number().optional(), character: z.string().optional() },
}, wrap(({ character, ...o }) => {
  const { game, planner } = ctx();
  const ch = loadCharacter(game, character);
  return { startingPoint: standing(ch), character: ch.key, level: ch.level, quests: planner.available(ch, o) };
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
  return { ...r, readable: r.sources.map(s => planner.sourceText(s)), note: r.sources.length ? undefined : "Questie doesn't list where this comes from. Common cloth and trade goods drop from many humanoids, so Questie leaves them out: farm humanoids near the item's level." };
}));

// ---------- gear, gold, dungeons ----------
server.registerTool('gear_upgrades', {
  title: 'Gear upgrades',
  description: 'The best gear upgrades this character can get soon, for their role: what each one replaces, how much better it is by stat weights, and the easiest way to get it (quest reward, vendor, world drop with its chance, dungeon boss). Better pieces they already own (bags or bank) come first, as alreadyYours. whereToRun ranks the dungeons by how much they hold for this character. Item stats come from the game (Legwork looks up items after a Sync) or from Polestar when installed. Returns a draft_id to save the upgrades as a plan (it plays in Polestar). For a quest-reward upgrade, resolve_goal on that quest gives its full chain.',
  inputSchema: {
    role: z.enum(ROLES).optional().describe('Leave out to use the role set in the Legwork window, else class and talents'),
    ahead: z.number().optional().describe('Include items up to this many levels above the character (default 3)'),
    solo: z.boolean().optional().describe('Leave out dungeon and group sources'),
    limit: z.number().optional(), character: z.string().optional(),
  },
}, wrap(({ role, ahead, solo, limit, character }) => {
  const s = ctx();
  const ch = loadCharacter(s.game, character);
  const g = gearFor(s, ch);
  const r = g.upgrades(ch, { role: role && role !== 'auto' ? role : undefined, ahead, noDungeons: solo, limit: Math.min(limit || 15, 25) });
  // First what they already own: it costs one click (#5).
  const yours = (r.alreadyYours || []).slice(0, 4).map(u => ({ a: u.slot, b: u.name, c: short(`${u.where[0].toUpperCase()}${u.where.slice(1)}: try it on${u.gainPct != null ? ` (+${u.gainPct}%)` : ''}${u.note ? `, ${u.note}` : ''}`), id: u.id }));
  const rows = yours.concat(r.upgrades.map(u => ({ a: u.slot, b: u.name, c: short(`${u.gainPct != null ? `+${u.gainPct}%` : 'empty slot'}: ${u.how}${u.later ? ` (${u.later})` : ''}`), id: u.id })));
  putReport(s, ch.key, 'gear', { title: 'Gear upgrades', sub: r.gearKnown, rows }, r.lookup.length ? r.lookup : undefined);
  const steps = r.upgrades.slice(0, 10).map(u => {
    const loc = u.src?.loc;
    return {
      kind: 'gear', id: `g${u.id}`, leg: 'Gear upgrades', text: `Get ${u.name} (${u.slot})`,
      why: `${u.how[0].toUpperCase()}${u.how.slice(1)}. Replaces ${u.replaces}${u.gainPct != null ? `, about ${u.gainPct}% better for you` : ''}.${u.train ? ` Train ${u.train} first.` : ''}`,
      done: { t: 'gear', id: u.id }, wp: loc ? s.planner.wp(loc) : undefined, group: u.needsGroup,
      tg: u.src?.kind === 'drop' && u.src.name ? [u.src.name] : undefined,
    };
  });
  appendLog(s.p, { e: 'gear', n: r.upgrades.length, waiting: r.waitingForStats });
  offer(ch, r.upgrades.slice(0, 3).map(u => ({ kind: 'item', item: u.id, text: `Get ${u.name} (${u.slot})`, why: short(u.how, 120) })));
  const draft = steps.length ? keepDraft({ goal: 'Gear upgrades', steps }, ch, { goal: 'gear upgrades', kind: 'gear' }) : undefined;
  return {
    character: `${ch.key}, level ${ch.level}`, role: r.role, weightsFrom: r.weightsFrom, hit: r.hit, gearKnown: r.gearKnown,
    askHowTheyFight: ch.classFile === 'HUNTER' && !ch.role && !ch.style && !(role && role !== 'auto') ? 'No fights in the combat log yet, so this rates them as a hunter who shoots. If they fight in melee, call again with role "meleehunter" (settings keeps it).' : undefined,
    ...loop(ch),
    keepForQuests: keepList(s, ch),
    alreadyYours: r.alreadyYours, alreadyYoursNote: r.alreadyYours ? 'Better by these weights and already in their bags or bank: tell the player about these first. The weights are rough, so say "try it on", not "this is better".' : undefined,
    whereToRun: r.whereToRun, bestForTokens: r.bestForTokens,
    upgrades: r.upgrades.map(({ src, ...u }) => u),
    statsFrom: pole(s) ? `the game's item cache and Polestar (${pole(s).size} items)` : "the game's item cache (Polestar not installed)",
    waitingForStats: r.waitingForStats ? `${r.waitingForStats} possible items have no stats yet: they were sent to the game to look up. After the next loading screen, ask again for a fuller list.` : undefined,
    draft_id: draft, lootNote: 'When one of these drops or comes up for a roll, the game says so in one chat line.',
  };
}));

// What an answer put forward. Kept as "offered" until the AI says it told the player (advice), so an item they
// end up wearing is known to be one Legwork found, even when nobody wrote it down.
function offer(ch, items) {
  const book = readAdvice(ch.key);
  for (const i of items) advise(book, { ...i, offered: true });
  saveAdvice(ch.key, book);
}
function itemId(s, ch, want) {
  if (/^\d+$/.test(String(want).trim())) return Number(want);
  const w = String(want).trim().toLowerCase();
  const own = Object.entries(ch.raw?.names || {}).concat(listOf(ch.raw?.gear).map(g => [g.id, g.n])).find(([, n]) => typeof n === 'string' && n.toLowerCase() === w);
  if (own) return Number(own[0]);
  const hits = s.db.search('Item', String(want), 8);
  return (hits.find(h => String(h.name).toLowerCase() === w) || hits[0])?.id;
}

server.registerTool('compare_items', {
  title: 'This item or that one',
  description: 'For "this belt or that one", "is this an upgrade", "should I roll on it", "I lost the ring, how far off was it": compares one to six items with each other and with what the character wears. Gives a verdict with the size of the difference (points, and about how much DPS at level 60), where they stand on hit, any set bonus they would lose, what they already own, and where the rest comes from. Says so when the difference is too small to bother.',
  inputSchema: {
    items: z.array(z.union([z.string(), z.number()])).min(1).max(6).describe('Item names or ids'),
    role: z.enum(ROLES).optional().describe('Leave out to use their own'),
    against: z.enum(['boss', 'dungeon', 'even']).optional().describe('Which enemies the hit cap is for: a raid boss (default at 60), a level 62 dungeon boss, or enemies of their own level'),
    character: z.string().optional(),
  },
}, wrap(({ items, role, against, character }) => {
  const s = ctx();
  const ch = loadCharacter(s.game, character);
  const unknown = [], ids = [];
  for (const i of items) { const id = itemId(s, ch, i); if (id) { if (!ids.includes(id)) ids.push(id); } else unknown.push(String(i)); }
  if (!ids.length) throw new Error(`No item matches ${unknown.map(u => `"${u}"`).join(', ')}.`);
  const r = gearFor(s, ch).compare(ch, ids, { role: role && role !== 'auto' ? role : undefined, against });
  if (r.lookup.length) { const { inbox } = readInbox(s.p); inbox.lookup = [...new Set([...r.lookup, ...(Array.isArray(inbox.lookup) ? inbox.lookup : [])])].slice(0, 600); writeInbox(s.p, inbox); }
  const best = r.rows.find(x => !x.unknown && !x.cantUse && x.points > EVEN && x.have !== 'wearing it');
  if (best) offer(ch, [{ kind: 'item', item: best.id, text: `${best.name} for ${best.slot}`, why: `${best.points} points over ${best.replaces}` }]);
  appendLog(s.p, { e: 'compare', n: ids.length });
  return {
    character: `${ch.key}, level ${ch.level}`, verdict: r.verdict, role: r.x.roleText, items: r.rows.map(({ group, ...x }) => x),
    hit: hitText(r.x), weightsFrom: r.x.from,
    pointsMean: r.x.sim ? `One point is one ${r.x.w.agi === 1 ? 'Agility' : r.x.w.str === 1 ? 'Strength' : r.x.w.sp === 1 ? 'spell power' : 'attack power'}, about ${r.x.sim.dps} DPS in a raid-buffed simulation; expect less in a dungeon group.` : 'One point is one of their main stat, by rough weights: no DPS number at this level or for this role.',
    notFound: unknown.length ? unknown : undefined,
    waitingForStats: r.lookup.length ? 'Items marked unknown have no stats yet: the game looks them up at the next loading screen, then ask again.' : undefined,
  };
}));

server.registerTool('advice', {
  title: 'Keep and check your advice',
  description: 'Your memory of what you told this player, across chats and AI apps. told: write down the one or two things you are telling them to go for (an item, a quest, a habit in fights, something to skip). lost: they lost the roll or it didn\'t drop; it stays a target. dropped: they don\'t want it any more. wrong: you or another AI said something untrue; keep what is right, and Legwork repeats it whenever it comes up again. review: everything so far, with what came of it. Legwork itself checks whether they wear the item, finished the quest or changed the habit.',
  inputSchema: {
    action: z.enum(['told', 'lost', 'dropped', 'wrong', 'review']),
    text: z.string().max(240).optional().describe('told: the advice in one line. lost, dropped: the item or a few words of the advice. wrong: what is true instead'),
    kind: z.enum(ADVICE_KINDS).optional().describe('told only'),
    item: z.union([z.string(), z.number()]).optional().describe('told: the item, so Legwork can see when they wear it'),
    quest: z.number().optional().describe('told: the quest id, so Legwork can see when it is done'),
    ability: z.string().max(60).optional().describe('told, for a habit: the ability to press more or keep up'),
    why: z.string().max(240).optional().describe('told: the reason, with its number'),
    about: z.string().max(80).optional().describe('wrong: the item, quest or topic it was about'),
    character: z.string().optional(),
  },
}, wrap(({ action, text, kind, item, quest, ability, why, about, character }) => {
  const s = ctx();
  const ch = loadCharacter(s.game, character), book = readAdvice(ch.key);
  const done = extra => { saveAdvice(ch.key, book); appendLog(s.p, { e: 'advice', action }); const open = standingAdvice(book); return { character: ch.key, ...extra, adviceStillOpen: open.length ? open : undefined }; };
  if (action === 'review') {
    const news = follow(book, ch).map(n => n.says), items = book.items.filter(i => i.kind !== 'wrong' && i.state !== 'offered');
    const count = k => items.filter(i => i.state === k).length;
    return done({
      followed: items.length ? `${count('done')} of ${items.length} came true or were done, ${count('open')} open, ${count('dropped')} dropped` : 'Nothing written down yet.', news: news.length ? news : undefined,
      done: items.filter(i => i.state === 'done').slice(-10).map(i => `${i.text}${i.at ? ` (${ago(i.at)})` : ''}`), gotWrongBefore: corrections(book).map(w => `${w.about}: ${w.text}`),
      runs: book.runs.slice(-8).map(r => `${ago(r.start)}: ${r.name}, ${r.minutes} min, ${r.dps} DPS`), file: adviceFile(),
    });
  }
  if (action === 'wrong') { const w = correct(book, { about: about || '', right: text || '' }); return done({ kept: w.text, takenBack: w.closed.length ? w.closed : undefined }); }
  if (action === 'told') {
    if (!text) throw new Error('told needs text: the advice in one line.');
    const id = item != null ? itemId(s, ch, item) : undefined;
    if (item != null && !id) throw new Error(`No item matches "${item}".`);
    let habit;
    if (ability) {
      const last = book.last?.rates || {}, same = Object.keys({ ...last.uptime, ...last.casts }).find(k => k.toLowerCase() === ability.toLowerCase()) || ability;
      const measure = last.uptime?.[same] != null ? 'uptime' : 'casts';
      habit = { spell: same, measure, from: last[measure]?.[same] ?? 0 };
    }
    const a = advise(book, { kind: kind || (id ? 'item' : quest ? 'quest' : habit ? 'habit' : 'other'), text, why, item: id, quest, habit });
    if (id && (ch.bags.has(id) || ch.bank.has(id))) a.had = true;
    return done({ kept: a.text, checks: id ? 'whether they wear it' : quest ? 'whether the quest is done' : habit ? `${habit.spell} in their next fights` : 'nothing by itself: ask them how it went' });
  }
  const iid = item != null ? itemId(s, ch, item) : undefined;
  let it = (iid && [...book.items].reverse().find(i => i.item === iid && i.state !== 'dropped')) || findAdvice(book, text || '');
  // A roll lost on something nobody wrote down yet: from now on it is a target.
  if (!it && action === 'lost') { const id = iid || (text && itemId(s, ch, text)); if (id) it = advise(book, { kind: 'item', item: id, text: `Get ${nameOf(s, null, id) || `item ${id}`}` }); }
  if (!it) throw new Error(`Nothing written down matches "${text || item || ''}". Call advice with review to see the list.`);
  if (action === 'lost') { lost(it); return done({ kept: `${it.text}: still a target, lost ${it.tries} time${it.tries === 1 ? '' : 's'}` }); }
  it.state = 'dropped'; it.at = Math.floor(Date.now() / 1000);
  return done({ kept: `${it.text}: dropped` });
}));

server.registerTool('gold_plan', {
  title: 'Gold, farming and professions',
  description: "Ways to make gold from the character's real state and the player's own Auctionator prices: what in the bags to sell at the auction house, the best gathering nodes for their skill (with the zone and pace), the mobs they've looted that pay best per kill, and profitable crafts plus the cheapest skill-ups from recipes they've opened. Says how fresh the prices are. Returns a draft_id for a gathering route when there is one.",
  inputSchema: { focus: z.enum(['all', 'sell', 'gather', 'farm', 'craft']).optional(), character: z.string().optional() },
}, wrap(({ focus = 'all', character }) => {
  const s = ctx();
  const ch = loadCharacter(s.game, character);
  const pr = pricesFor(s, ch);
  const fresh = pr.freshness();
  if (!pr.ok) {
    // Still answer the Gold button, so it doesn't sit on "working" forever.
    putReport(s, ch.key, 'gold', { title: 'Gold', sub: 'No auction prices on this computer yet.', rows: [
      { a: 'First', b: 'Install Auctionator', c: 'It records auction house prices. Legwork reads them to price your bags, nodes and crafts.' },
      { a: 'Then', b: 'Full Scan', c: 'Open the auction house, press Full Scan in Auctionator, wait for it to finish, then press Gold again.' },
    ] });
    return { character: ch.key, prices: fresh.text, sell: [], gather: [], next: 'Install Auctionator, open the auction house and press Full Scan, then press Load my plan and ask again.' };
  }
  const gold = new Gold(s.planner, pr);
  const want = k => focus === 'all' || focus === k;
  const keeps = keepList(s, ch);
  const sell = want('sell') ? gold.sell(ch, 12, toKeep(s.planner, ch)) : undefined;
  const gather = want('gather') ? gold.gather(ch, paceFrom(ch.journal)).slice(0, 6) : undefined;
  const farm = want('farm') ? gold.farm(ch, ch.loot) : undefined;
  const craft = want('craft') ? gold.craft(ch, ch.recipes) : undefined;
  const rows = [];
  if (sell?.length) rows.push({ a: 'Sell', b: `${sell.length} items in your bags`, c: short(`${money(sell.reduce((t, x) => t + x.total, 0))} at auction: ${sell.slice(0, 3).map(x => x.name).join(', ')}`) });
  for (const g of gather || []) rows.push({ a: 'Gather', b: `${g.node} (${g.zone})`, c: short(`${g.perHourText}, ${g.item} ${g.each} each, ${g.pace}`) });
  for (const f of (farm || []).slice(0, 4)) rows.push({ a: 'Farm', b: f.mob, c: short(`${f.perHour ? `about ${f.perHour}/h, ${f.sample}` : `${f.perKill} a kill, ${f.sample}`}${f.where ? ', ' + f.where : ''}`) });
  for (const c of (craft?.profits || []).slice(0, 4)) rows.push({ a: 'Craft', b: c.recipe, c: short(`${c.profit} profit each (${c.profession})`) });
  for (const c of (craft?.skillUps || []).slice(0, 3)) rows.push({ a: 'Skill up', b: c.recipe, c: short(`${c.costPerPoint} a point (${c.profession}, ${c.colour})`) });
  putReport(s, ch.key, 'gold', { title: 'Gold', sub: fresh.text + (fresh.stale ? ' Prices are old: do a full scan.' : ''), rows });
  let draft;
  const g0 = gather?.[0];
  if (g0 && g0.center) {
    const have = ch.bags.get(g0.itemId) || 0;
    const aim = Math.max(10, Math.round((g0.perHour / Math.max(1, g0.perNode)) * 2));
    const wp = s.planner.wp({ zone: g0.zoneId, x: g0.center.x, y: g0.center.y, name: g0.node });
    draft = keepDraft({ goal: `Gather ${g0.item}`, steps: [
      { kind: 'travel', id: 'gold-go', leg: 'Gold', text: `Go to ${g0.zone}: ${g0.node} spawns are thickest here`, why: `${g0.spawnPoints} known spawn points. Circle the zone; other good zones: ${g0.otherZones.join(', ') || 'none'}.`, done: wp ? { t: 'near', m: wp.m, x: wp.x, y: wp.y, r: 0.06 } : { t: 'manual' }, wp },
      { kind: 'farm', id: 'gold-gather', leg: 'Gold', text: `Gather ${g0.node}: aim for ${aim} ${g0.item}`, why: `About ${g0.perHourText} at your prices (${g0.pace}). Ticks itself at ${have + aim} in your bags.`, done: { t: 'item', id: g0.itemId, n: have + aim } },
      { kind: 'sell', id: 'gold-sell', leg: 'Gold', text: `Sell ${g0.item} at the auction house (about ${g0.each} each)`, why: 'Post in small stacks; scan first so your price is current.', done: { t: 'manual' } },
    ] }, ch, { goal: 'gold', kind: 'gold' });
  }
  appendLog(s.p, { e: 'gold', focus, priceAge: fresh.ageDays });
  return {
    character: `${ch.key}, level ${ch.level}`, prices: fresh.text, pricesStale: fresh.stale ? 'Prices are more than 3 days old: open the auction house, Full Scan in Auctionator, then press Load my plan.' : undefined,
    sell, keepForQuests: want('sell') && keeps.length ? keeps : undefined, gather: gather?.map(({ center, zoneId, itemId, ...g }) => g), farm,
    farmNote: farm && !farm.length ? 'Nothing recorded yet: Legwork records what each mob drops as you loot. Farm a little, press Load my plan, and ask again.' : undefined,
    craft, craftNote: craft && !Object.keys(ch.recipes).length ? 'Open each profession window once in game, then press Load my plan, so Legwork knows your recipes.' : undefined,
    draft_id: draft,
  };
}));

server.registerTool('dungeon_brief', {
  title: 'Dungeon brief and route',
  description: "Everything for a dungeon run from this character's state: level fit, the quests to pick up first (and their chains), the route inside as boss order with the quest objectives slotted in before the boss that needs them, the drops from each boss that are upgrades for this character, hand-ins after, and tips. Inside a dungeon each boss ticks off when it dies. Returns a draft_id to save it as a plan.",
  inputSchema: { dungeon: z.string().describe('A dungeon, with its wing or side when the group runs only that part: "Stratholme undead", "SM library", "Dire Maul north"'), character: z.string().optional() },
}, wrap(({ dungeon, character }) => {
  const s = ctx();
  const ch = loadCharacter(s.game, character);
  const r = resolve(dungeon, 'dungeon', ch);
  const rows = [];
  for (const d of r.lockedDoors || []) if (d.have !== true && !d.onlySome) rows.push({ a: 'Locked', b: d.key, c: short(d.say) });
  if (r.levelFit) rows.push({ a: 'Level', b: r.levels || '', c: short(r.levelFit) });
  (r.bossOrder || []).forEach((b, i) => {
    const loot = (r.lootForYou || []).filter(l => l.boss === b).slice(0, 2).map(l => l.name).join(', ');
    const wing = r.wings && Object.keys(r.wings).find(w => r.wings[w].includes(b));
    rows.push({ a: `Boss ${i + 1}`, b, c: short([wing && `${wing} side`, loot && `for you: ${loot}`].filter(Boolean).join(', ').replace(/^./, x => x.toUpperCase())) });
  });
  for (const x of (r.neededLater || []).slice(0, 4)) rows.push({ a: 'Keep', b: `${x.need} ${x.item}`, c: short(`for "${x.quest}" (${x.when}), from ${x.from.join(', ')}`) });
  for (const q of (r.quests || []).filter(q => q.status !== 'done').slice(0, 8)) rows.push({ a: 'Quest', b: q.name, c: q.lockedUntil ? `from level ${q.lockedUntil}` : ({ ready: 'ready to hand in', in_log: 'in your log', todo: 'pick up first' }[q.status] || '') });
  putReport(s, ch.key, 'dungeon', { title: r.dungeon || dungeon, sub: r.bossOrderSource ? `Boss order from ${r.bossOrderSource}` : '', rows, tips: (r.tips || []).slice(0, 3) });
  appendLog(s.p, { e: 'dungeon', d: r.dungeon, steps: r.steps.length, bosses: (r.bossOrder || []).length });
  const outside = r.steps.filter(x => x.leg === 'Before you go' && x.kind !== 'travel').map(x => `${x.text}${x.place && !x.text.includes(x.place.trim()) ? x.place : ''}`);
  return { ...(outside.length ? { doFirstOutside: outside.slice(0, 12) } : { doFirstOutside: 'Nothing to pick up or do outside first.' }), ...summary(r, ch, keepDraft(r, ch, { goal: dungeon, kind: 'dungeon' })), ...loop(ch) };
}));

server.registerTool('combat_review', {
  title: 'Review my rotation',
  description: "Reviews a recent fight from the game's combat log file (Legwork turns logging on in dungeons and raids; /combatlog does it anywhere): how often each ability was used, how long the global cooldown sat idle, auto attack gaps (Auto Shot clipping), debuff uptime on the main target, buffs that dropped, damage by ability (summoned creatures and the pet each on their own), misses and glancing blows, what hit the player and what killed them, interrupts, and how it compares with their last and best attempt at the same fight. Role-aware: healing, overhealing, shields and healing per mana for healers; avoidance, crushing blows, damage taken per second and enemies hitting others for tanks; idle time split into waiting for energy/rage/mana versus idle with enough. fight \"run\" reviews the whole last dungeon run instead and compares it with the run of that dungeon before (time, DPS, deaths, buffs gained and lost, whoever cast them, boss by boss). Facts from the log; you add the coaching. Review only: Legwork never plays for the player.",
  inputSchema: { fight: z.union([z.string(), z.number()]).optional().describe('"last" (default), a number from the fights list, a boss or mob name, or "run" for the whole last dungeon run ("Scholomance run" for that dungeon)'), character: z.string().optional() },
}, wrap(({ fight, character }) => {
  const s = ctx();
  const ch = loadCharacter(s.game, character);
  const book = readAdvice(ch.key);
  const { at, logAge, style, end, ...r } = combatReview(s.game, ch, { fight, runs: runs => { keepRuns(book, runs); return run => runBefore(book, run); } });
  const learnt = ch.classFile === 'HUNTER' && styleFrom(style);
  if (learnt) book.style = learnt;
  // Did what was brought up last time change? Then the numbers the next piece of advice starts from.
  let habits = [];
  if (r.review) {
    const rates = { casts: r.review.castsPerMinute || {}, uptime: Object.fromEntries((r.review.debuffUptime || []).map(d => [d.spell, d.uptime])) };
    habits = followHabits(book, rates, at).map(n => n.says);
    if (!(book.last?.t > at)) book.last = { t: at, rates };
  }
  saveAdvice(ch.key, book);
  appendLog(s.p, { e: 'combat', fight: r.review?.name || r.run, fights: r.fights?.length || 0 });
  return { character: `${ch.key}, level ${ch.level} ${ch.classFile || ''}`.trim(), talents: ch.raw?.talents, adviceSinceLastTime: habits.length ? habits : undefined, ...r, ...loop(ch) };
}));

// ---------- plans: the inbox file the addon loads ----------
// Which map frame a point is on. Questie's and OneForAll's Forever points are on the live maps, so no mark
// means live; "e" is a Classic point (from a Classic guide or web page). Forever's new zones (Mount Hyjal
// 2482, 2548, 2652 and any later ones) have no Classic map: their points are live whatever the caller
// said, because Polestar finds no Classic frame for them and drew no arrow (#3).
const FOREVER_MAPS = new Set([2482, 2548, 2652]);
function frameOf(m, f) {
  if (FOREVER_MAPS.has(m) || m >= 2400) return 'l';
  return f === 'l' || f === 'e' ? f : undefined;
}
const TESTS = new Set(['quest_done', 'quest_accepted', 'quest_ready', 'objective', 'item', 'gear', 'boss', 'level', 'skill', 'zone', 'near', 'continent', 'bind', 'rep', 'noitem', 'visit', 'fp', 'manual', 'all']);
// A place the way an AI may write it: 60.2, 29.1 as on the map, or 0.602, 0.291; the map as m or map.
function spotOf(o) {
  if (!o) return null;
  const n = v => (v == null || v === '' ? NaN : Number(v));
  const m = n(o.m ?? o.map); let x = n(o.x), y = n(o.y);
  if (x > 1 || y > 1) { x = +(x / 100).toFixed(4); y = +(y / 100).toFixed(4); }
  return m > 0 && x >= 0 && x <= 1 && y >= 0 && y <= 1 ? { m, x, y } : null;
}
function cleanTest(t) {
  if (!t || !TESTS.has(t.t)) return { t: 'manual' };
  const out = { t: t.t };
  for (const k of ['id', 'n', 'm', 'map', 'x', 'y', 'r', 'c']) if (typeof t[k] === 'number') out[k] = t[k];
  for (const k of ['name', 'inst']) if (t[k]) out[k] = String(t[k]).slice(0, 60);
  if (t.t === 'near') {
    const at = spotOf(t);
    if (at) { Object.assign(out, at); delete out.map; }
    else if (!out.name && !out.inst) return { t: 'manual' }; // nowhere: checkSteps looks for the place in the text
  }
  // r is a share of the map (0.03), not yards or percent: an AI that wrote 10 made a step that ticked itself anywhere in the zone.
  if (t.t === 'near' && out.r != null && !(out.r > 0 && out.r <= 0.25)) out.r = 0.03;
  if (t.t === 'near' && out.m) { const f = frameOf(out.m, t.f); if (f) out.f = f; }
  if (t.t === 'visit') out.w = ['merchant', 'trainer'].includes(t.w) ? t.w : 'merchant';
  if (t.t === 'visit' && Number.isInteger(t.npc)) out.npc = t.npc;
  if (t.t === 'visit' && t.any === true) out.any = true;
  if (t.t === 'boss' && Array.isArray(t.ids)) { const ids = t.ids.filter(Number.isInteger).slice(0, 8); if (ids.length) out.ids = ids; }
  // What one line of a quest is about (a kill, an object, an item): the guide player watches that line.
  if (t.t === 'objective' && t.ob && ['kill', 'item', 'object'].includes(t.ob.k) && t.ob.name) {
    out.ob = { k: t.ob.k, name: String(t.ob.name).slice(0, 60) };
    if (Number.isInteger(t.ob.id)) out.ob.id = t.ob.id;
  }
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
  if (s.inst) out.inst = String(s.inst).slice(0, 60); // the dungeon this step is in: the game offers Find a group
  if (s.mode) out.mode = String(s.mode).slice(0, 12);
  if (Array.isArray(s.tg) && s.tg.length) out.tg = s.tg.filter(n => typeof n === 'string' && n).slice(0, 8).map(n => n.slice(0, 60));
  if (typeof s.q === 'number') out.q = s.q;
  if (Array.isArray(s.pre) && s.pre.length) out.pre = s.pre.filter(n => typeof n === 'number').slice(0, 10);
  const at = spotOf(s.wp) || (out.done.t === 'near' ? spotOf(out.done) : null);
  if (at) {
    out.wp = { ...at, title: s.wp?.title ? String(s.wp.title).slice(0, 60) : undefined };
    const f = frameOf(out.wp.m, s.wp?.f || s.done?.f);
    if (f) out.wp.f = f;
  }
  // Other spawn spots on the same map as wp: the arrow visits them nearest first.
  if (out.wp && Array.isArray(s.sp)) {
    const sp = s.sp.filter(p => p && p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1).slice(0, 9).map(p => ({ x: +Number(p.x).toFixed(4), y: +Number(p.y).toFixed(4) }));
    if (sp.length) out.sp = sp;
  }
  // Places for every objective of a multi-objective step; the arrow drops an objective's places once it's done.
  if (Array.isArray(s.pts)) {
    const pts = s.pts.filter(p => p && p.m && p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1).slice(0, 16)
      .map(p => ({ m: Number(p.m), x: +Number(p.x).toFixed(4), y: +Number(p.y).toFixed(4), nm: p.nm ? String(p.nm).slice(0, 60) : undefined }));
    if (pts.length > 1) out.pts = pts;
  }
  if (typeof s.lvl === 'number' && s.lvl > 1) out.lvl = Math.floor(s.lvl);
  return out;
}
function inboxNote(r) {
  if (r.restored) return `Your saved plans were missing from the game folder (an addon reinstall can do that), so I restored them from the backup.${r.created ? ' The Legwork_Inbox folder was recreated: restart the game once.' : ''}`;
  return undefined;
}
// The tool that plays guides for this player (Polestar, or Legwork's own card when Polestar is set to
// Not used) and what else of Legwork's kit they use: read from their saved settings and AddOns folder.
function setupOf(s) {
  let settings = {}; try { settings = readLegworkDB(s.game)?.db?.settings || {}; } catch {}
  settings = { ...settings, ...(pendingSettings(s)?.set || {}) };
  return playerSetup({ unused: unused(s), settings, addonsDir: s.addonsDir });
}
// The fit check (src/fit.mjs): fills in what the playing tool needs, and says how the plan will play there.
function fitFor(s, list, charKey) {
  let ch = null; try { ch = loadCharacter(s.game, charKey); } catch {}
  let filled = 0; try { filled = fitSteps(list, s.planner, ch); } catch {}
  const setup = setupOf(s);
  const f = fitPlan(list, setup);
  f.filled = filled; f.setup = setup;
  return f;
}
// Unfinished plans that had to make room, in Legwork's own folder (30 per character).
const asideFile = () => path.join(homeDir(), 'set-aside.json');
function readAside() { try { const v = JSON.parse(fs.readFileSync(asideFile(), 'utf8')); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; } catch { return {}; } }
function setAside(key, plans, drop = []) {
  const all = readAside(), was = Array.isArray(all[key]) ? all[key] : [];
  const out = [...plans, ...was.filter(p => !plans.some(x => x.id === p.id))].filter(p => !drop.includes(p.id)).slice(0, 30);
  if (plans.length || out.length !== was.length) {
    all[key] = out;
    fs.mkdirSync(path.dirname(asideFile()), { recursive: true });
    fs.writeFileSync(asideFile() + '.tmp', JSON.stringify(all), 'utf8'); fs.renameSync(asideFile() + '.tmp', asideFile());
  }
  return out;
}
// Every plan reaches the game through here, whoever built it, so every plan gets the fit check.
function storePlan(s, charKey, plan) {
  const fit = fitFor(s, plan.steps || [], charKey);
  appendLog(s.p, { e: 'fit', plan: plan.id, tool: fit.tool, steps: fit.steps, ticks: fit.ticks, clicks: fit.clicks.length, lost: fit.lost.length, filled: fit.filled || undefined });
  const r = readInbox(s.p);
  const inbox = r.inbox;
  const mine = plansOf(inbox, charKey).filter(p => p.id !== plan.id);
  // Room for eight. Finished ones go first, then the oldest, never the one being played. One with steps left is
  // set aside whole, not lost, and the player hears about it.
  const lw = readLegworkDB(s.game)?.db || {}, active = lw.active?.[charKey];
  const finished = p => !!p && lw.progress?.[charKey]?.[p.id]?.finished === (p.created || 0);
  const gone = [], aside = [];
  while (mine.length > 7) {
    let i = mine.findLastIndex(p => finished(p) && p.id !== active);
    if (i < 0) i = mine.findLastIndex(p => p.id !== active);
    const [p] = mine.splice(i, 1);
    (finished(p) ? gone : aside).push(p);
  }
  inbox.plans[charKey] = [plan, ...mine];
  const kept = setAside(charKey, aside, [plan.id]);
  inbox.aside = { ...(inbox.aside && !Array.isArray(inbox.aside) ? inbox.aside : {}), [charKey]: kept.map(p => p.id) }; // the game keeps their ticks
  const w = writeInbox(s.p, inbox);
  const quoted = l => l.map(p => `"${p.goal}"`).join(' and ');
  const full = [gone.length && `${quoted(gone)} was finished and left the list.`, aside.length && `Legwork shows eight plans per character, so ${quoted(aside)} made room for this one. It is set aside with its ticks, not lost: archive_plan with bring_back puts it in the list again. Tell the player.`].filter(Boolean).join(' ');
  return { restoredNote: [inboxNote(r), full].filter(Boolean).join(' ') || undefined, created: w.created, fit: fit.out, setup: fit.setup };
}
const StepSchema = z.object({
  id: z.string().optional(), text: z.string(), why: z.string().optional(), leg: z.string().optional(), group: z.boolean().optional(),
  done: z.object({ t: z.string(), id: z.number().optional(), n: z.number().optional(), name: z.string().optional(), map: z.number().optional(),
    m: z.number().optional(), x: z.number().optional(), y: z.number().optional(), r: z.number().optional(), c: z.number().optional(), inst: z.string().optional(), w: z.string().optional(), npc: z.number().optional(), any: z.boolean().optional(), f: z.enum(['e', 'l']).optional(), ids: z.array(z.number()).optional(), of: z.array(z.any()).optional() }).optional(),
  q: z.number().optional(), pre: z.array(z.number()).optional(), travel: z.string().optional(),
  kind: z.string().optional(), mode: z.string().optional(), tg: z.array(z.string()).optional(),
  inst: z.string().optional().describe('The dungeon or raid this step happens in ("Scholomance"). The game then offers a Find a group button on it.'),
  wp: z.object({ m: z.number().optional(), map: z.number().optional(), x: z.number(), y: z.number(), title: z.string().optional(), f: z.enum(['e', 'l']).optional() }).optional(),
  sp: z.array(z.object({ x: z.number(), y: z.number() })).optional(),
  pts: z.array(z.object({ m: z.number(), x: z.number(), y: z.number(), nm: z.string().optional() })).optional(),
  lvl: z.number().optional(),
});

// ---------- checking steps before they reach the game ----------
// A step's text without the guide's own label: "RXP 54: Fly to Felwood" and "RXP 53: Vizzie: sell junk"
// read as "Fly to Felwood" and "sell junk", so their checks are found (#3: these never ticked).
function bareText(text) {
  let t = String(text || '').trim();
  const label = /^([^:]{1,24}):\s*(.+)$/.exec(t);
  if (label && /\d/.test(label[1])) t = label[2];
  const npc = /^([A-Z][\w' -]{1,20}):\s*(.+)$/.exec(t);
  if (npc && !/\d/.test(npc[1]) && /^(?:sell|vendor|buy|repair|restock|purchase|train|learn|fly|hearth)\b/i.test(npc[2])) t = npc[2];
  return t;
}
// An item by its exact name, also from a plural ("Videre Elixirs").
function exactItem(db, name) {
  const n = String(name || '').trim().toLowerCase();
  if (!n) return null;
  for (const want of [n, n.replace(/ies$/, 'y'), n.replace(/es$/, ''), n.replace(/s$/, '')]) {
    const hit = db.search('Item', want, 6).find(r => r.name.toLowerCase() === want);
    if (hit) return hit;
  }
  return null;
}
const QUEST_TESTS = { quest_accepted: 'start', quest_ready: 'do', objective: 'do', quest_done: 'end' };
// ---------- hand-written quest steps ----------
// "Accept Lost But Not Forgotten from Kargal", "Kill 8 Kolkar Drudges", "Turn in Zalazane": steps an AI
// (or a player) wrote as plain text. Each gets its quest's own check, so it ticks by itself in Polestar
// and gets its NPC and arrow like a generated step, instead of waiting for a click.
const ACCEPT = /^(?:accept|pick up|take|start|grab)\s+(?:the\s+)?(?:quests?\s+)?(.+)$/i;
const HANDIN = /^(?:turn in|turn-in|hand in|hand-in|deliver|return)\s+(?:the\s+)?(?:quests?\s+)?(.+)$/i;
const FINISH = /^(?:complete|finish|do)\s+(?:the\s+)?(?:quests?\s+)?(.+)$/i;
const OBJECTIVE = /^(?:kill|slay|defeat|collect|loot|gather|get|obtain|find|use|destroy|burn|open|click)\s+(?:(?:\d+)\s*x?\s+)?(?:the\s+|an?\s+|some\s+)?(.+?)(?:\s+(?:from|at|in|near|around|for|on)\b.*)?$/i;
const unquote = t => String(t || '').trim().replace(/^["'\u201c\u2018\[(]+|["'\u201d\u2019\]).,!]+$/g, '').trim();
const singular = t => unquote(t).toLowerCase().replace(/ies$/, 'y').replace(/(ch|sh|x|s)es$/, '$1').replace(/s$/, '');
function questByName(s, ch, name) {
  const n = unquote(name).toLowerCase();
  if (n.length < 3) return null;
  const hits = s.db.search('Quest', n, 12).filter(r => r.name.toLowerCase() === n)
    .map(r => s.planner.quest(r.id)).filter(q => q && s.planner.raceOk(q, ch) && s.planner.classOk(q, ch));
  // Quests can share a name (a chain's parts): the one in the log, else the first not done yet.
  return hits.find(q => ch.log.has(q.id)) || hits.find(q => !ch.completed.has(q.id)) || null;
}
function questsNamed(s, ch, rest) {
  const bare = rest.replace(/\s+(?:from|to|at|in|with|near|by)\s+[^,]*$/i, '');
  for (const t of [rest, bare]) { const q = questByName(s, ch, t); if (q) return [q]; }
  // "Accept Zalazane, Encroachment and Lost But Not Forgotten": one step each.
  for (const t of [rest, bare]) {
    const parts = t.split(/\s*,\s*(?:and\s+)?|\s+and\s+|\s*;\s*|\s*\+\s*/i).map(unquote).filter(Boolean);
    if (parts.length < 2) continue;
    const qs = parts.map(x => questByName(s, ch, x));
    if (qs.every(Boolean)) return qs;
  }
  return null;
}
function inferQuestSteps(s, ch, steps, fixed) {
  const out = [];
  const open = new Set([...ch.log.keys()].filter(id => !ch.log.get(id)?.complete));
  for (const st of steps) {
    const t = st.done?.t;
    if (t === 'quest_accepted' && typeof st.done.id === 'number') open.add(st.done.id);
    if ((t && t !== 'manual') || typeof st.q === 'number') { out.push(st); continue; }
    const text = bareText(st.text);
    const a = ACCEPT.exec(text), h = !a && HANDIN.exec(text), f = !a && !h && FINISH.exec(text);
    const m = a || h || f;
    const qs = m && questsNamed(s, ch, m[1]);
    if (qs) {
      const test = a ? 'quest_accepted' : h ? 'quest_done' : 'quest_ready';
      qs.forEach((q, i) => {
        const one = qs.length === 1 ? st
          : { ...st, id: st.id ? `${st.id}-${i + 1}` : undefined, text: `${a ? 'Accept' : h ? 'Turn in' : 'Complete'} ${q.name}`, wp: undefined, tg: undefined, sp: undefined, pts: undefined };
        one.q = q.id; one.done = { t: test, id: q.id }; one.kind ??= a ? 'pickup' : h ? 'handin' : 'do';
        if (a) open.add(q.id);
        out.push(one); fixed.ticks++;
      });
      continue;
    }
    // "Kill 8 Kolkar Drudges": an objective of a quest in the log, or of one an earlier step picks up.
    const o = OBJECTIVE.exec(text);
    if (o && open.size && open.size <= 40) {
      const want = singular(o[1]);
      const found = [];
      for (const id of open) {
        const pl = s.planner.questPlaces(id);
        (pl?.objectives || []).forEach((ob, n) => { if (ob.nm && singular(ob.nm) === want) found.push({ id, n: n + 1 }); });
      }
      if (found.length === 1) { st.q = found[0].id; st.done = { t: 'objective', id: found[0].id, n: found[0].n }; st.kind ??= 'do'; fixed.ticks++; }
    }
    out.push(st);
  }
  steps.splice(0, steps.length, ...out);
}
// "Go to Basil Frye in Undercity's War Quarter (60.2, 29.1)": who or where that is, for the arrow.
function placeInText(s, text) {
  const said = String(text).replace(/\u2019/g, "'");
  const who = /^(?:go|head|run|walk|ride|travel|move|return|talk|speak)\b.*?\b(?:to|with)\s+(?:the\s+)?([A-Z][\w'-]*(?: (?:[A-Z][\w'-]*|of|the))*)/.exec(said.charAt(0).toLowerCase() + said.slice(1))?.[1];
  if (who) {
    const id = s.db.search('Npc', who, 8).find(r => r.name.toLowerCase() === who.toLowerCase())?.id;
    const wp = id && s.planner.wp(s.planner.where('npc', id), who);
    if (wp) return wp;
  }
  const xy = /\((\d{1,2}(?:\.\d+)?)\s*,\s*(\d{1,2}(?:\.\d+)?)\)/.exec(said);
  if (!xy) return null;
  for (const [, name] of said.matchAll(/(?=\b([A-Z][\w'-]*(?: (?:[A-Z][\w'-]*|of|the))*))/g)) {
    for (let n = name.replace(/'s$/, ''); n; n = n.includes(' ') ? n.replace(/ [^ ]+$/, '').replace(/'s$/, '') : '') {
      const zid = s.planner.zoneId(n), m = zid && s.zones.name(zid).toLowerCase() === n.toLowerCase() ? s.zones.uiMap(zid) : null;
      if (m) return { m, x: +(xy[1] / 100).toFixed(4), y: +(xy[2] / 100).toFixed(4), ...(who ? { title: who.slice(0, 60) } : {}) };
    }
  }
  return null;
}
const far = (a, b) => !a || !b || a.m !== b.m || Math.hypot(a.x - b.x, a.y - b.y) > 0.05;
// Fills in what a hand-written step is missing from Questie's data (who to target, where the arrow points,
// other spawn spots), fixes arrows that point at the wrong place, turns "Set your Hearthstone to X" and
// "Fly to <zone>" into steps that tick themselves, and returns warnings for things that can't work.
function checkSteps(s, ch, steps) {
  const warn = [];
  const fixed = { filled: 0, moved: 0, ticks: 0 };
  const picked = new Set();
  inferQuestSteps(s, ch, steps, fixed);
  let lastWp = null; // where the player will be before this step, for "Fly to X" steps
  steps.forEach((st, i) => {
    if (i > 0 && steps[i - 1].wp) lastWp = steps[i - 1].wp;
    const t = st.done || {};
    const qid = typeof st.q === 'number' ? st.q : QUEST_TESTS[t.t] ? t.id : null;
    const role = QUEST_TESTS[t.t];
    if (t.t === 'quest_accepted' && qid) picked.add(qid);
    if (t.t === 'all') for (const x of t.of || []) if (x.t === 'quest_accepted') picked.add(x.id);
    if (qid && role) {
      const pl = s.planner.questPlaces(qid);
      if (!pl) { warn.push(`Step ${i + 1}: quest ${qid} isn't in Questie's data, so it can't tick or point anywhere.`); return; }
      const who = role === 'start' ? pl.giver : role === 'end' ? pl.ender : null;
      const obj = role === 'do' ? (t.t === 'objective' ? pl.objectives[(t.n || 1) - 1] : pl.objectives[0]) : null;
      const real = who || obj;
      if (real?.wp) {
        if (!st.wp) { st.wp = real.wp; fixed.filled++; }
        else if (who && far(st.wp, real.wp)) {
          warn.push(`Step ${i + 1}: the arrow pointed away from ${who.name}; it now points at ${who.name} ${who.place}. Check the step text says the same place.`);
          st.wp = real.wp; fixed.moved++;
        }
      }
      if ((!st.tg || !st.tg.length) && (who?.npc ? [who.name] : obj?.tg)) { st.tg = who?.npc ? [who.name] : obj.tg; fixed.filled++; }
      if (!st.sp && obj?.sp && st.wp && obj.wp && st.wp.m === obj.wp.m) st.sp = obj.sp;
      st.q ??= qid;
      // Hand-ins the player can't do: never picked up, or someone who won't talk to them.
      const q = pl.q;
      if (role === 'end' && !ch.completed.has(qid) && !ch.log.has(qid) && !picked.has(qid)) {
        warn.push(`Step ${i + 1}: hands in "${q.name}", but it isn't in the quest log and no earlier step picks it up. Add the pick-up step (from ${pl.giver?.name || 'its giver'}) or drop this step.`);
      }
      for (const g of s.planner.repGates(q, ch)) {
        if ((role === 'start' && g.role === 'give') || (role === 'end' && g.role === 'take')) {
          warn.push(`Step ${i + 1}: ${g.npc} won't talk to the player until they're Neutral with ${g.faction} (${standingName(g.value)} now, ${g.short} rep short). Put a reputation step first (done: {t:"rep", id:${g.fid}, n:0}).`);
        }
      }
    } else if (!t.t || t.t === 'manual') {
      const text = bareText(st.text);
      if (!st.wp && /^(?:go|head|run|walk|ride|travel|move|return|talk|speak)\b/i.test(text)) { const wp = placeInText(s, text); if (wp) { st.wp = wp; fixed.filled++; } }
      const bind = /(?:set|bind|make)\s+(?:your\s+)?(?:hearth(?:stone)?|home)\s+(?:to|at|in)\s+(?:the\s+)?([A-Z][\w' ]+?)(?:[.,;(]|$)/i.exec(text) || /make\s+([A-Z][\w' ]+?)\s+your\s+home/i.exec(text);
      const go = /^(?:fly|hearth|travel|go|ride|run|walk|head|take the (?:boat|zeppelin|tram))\b.*?\bto\s+(?:the\s+)?([A-Z][\w' ]+?)(?:[.,;(]|$)/i.exec(text);
      // "Delete/Destroy <item>" (guides do this for quest items you no longer need): ticks when it's gone.
      const del = /^(?:delete|destroy|throw away|discard)\s+(?:(?:the|your|any|all|leftover|left over|extra|remaining|spare)\s+)*(.+?)(?:\s+from your bags)?(?:[.,;(]|$)/i.exec(text);
      const item = del && exactItem(s.db, del[1]);
      // Vendor and trainer stops tick when the player closes the vendor or trainer window; the arrow
      // goes to the nearest one when the step doesn't say where.
      const shop = /^(sell|vendor|buy|repair|restock|purchase)\b/i.exec(text);
      const train = /^(train|learn)\b/i.exec(text);
      const buy = /^(?:buy|purchase)\s+(?:(\d+)\s*x?\s+)?(?:a\s+|an\s+|some\s+)?(.+?)(?:\s+(?:from|at)\b.*)?(?:[.,;(]|$)/i.exec(text);
      const bought = buy && s.db.search('Item', buy[2].trim(), 4).find(r => r.name.toLowerCase() === buy[2].trim().toLowerCase());
      if (item) { st.done = { t: 'noitem', id: item.id }; st.kind = 'delete'; fixed.ticks++; }
      else if (bought) { st.done = { t: 'item', id: bought.id, n: buy[1] ? Number(buy[1]) : 1 }; st.kind = 'vendor'; fixed.ticks++; }
      else if (shop || train) {
        const w = shop ? 'merchant' : 'trainer';
        st.done = { t: 'visit', w }; st.kind = shop ? 'vendor' : 'train'; fixed.ticks++;
      }
      if ((shop || train) && !st.wp) {
        const from = lastWp || (ch.map != null ? { m: Number(ch.map), x: Number(ch.x), y: Number(ch.y) } : null);
        const wp = s.planner.nearestService(train ? 'trainer' : /^repair/i.test(text) ? 'repair' : 'vendor', ch, from);
        // The arrow's vendor is only the nearest one: any vendor (or class trainer) ticks the step.
        if (wp) { const { npc, ...pos } = wp; st.wp = pos; fixed.filled++; if (st.done?.t === 'visit') st.done.any = true; }
      }
      if (item || bought || shop || train) return;
      // "Get the Light's Hope Chapel flight path": ticks once the flight master's map lists it.
      const fp = /^(?:get|grab|learn|pick up|take|discover)\s+(?:the\s+)?(?:flight path|fp)\s+(?:at|in)\s+(?:the\s+)?([A-Z][\w' ]+?)(?:[.,;(]|$)/i.exec(text)
        || /^(?:get|grab|learn|pick up|take|discover)\s+(?:the\s+)?([A-Z][\w' ]+?)\s+(?:flight path|fp)\b/i.exec(text);
      if (fp) { st.done = { t: 'fp', name: fp[1].trim() }; st.kind = 'getfp'; fixed.ticks++; return; }
      // "Die and respawn at the Spirit Healer": Polestar ticks it when you reach the spot (needs a place).
      if (/^die\b/i.test(text)) { st.kind = 'die'; if (st.wp) { st.done = { t: 'near', m: st.wp.m, x: st.wp.x, y: st.wp.y, r: 0.05 }; fixed.ticks++; } return; }
      if (bind) { st.done = { t: 'bind', name: bind[1].trim() }; fixed.ticks++; }
      else if (go) {
        const zid = s.planner.zoneId(go[1].trim());
        const m = zid && s.zones.name(zid).toLowerCase() === go[1].trim().toLowerCase() ? s.zones.uiMap(zid) : null;
        // A town shares its zone's map, so the test also names the place: it ticks in Marshal's Refuge, not anywhere in Un'Goro.
        if (m) { st.done = { t: 'zone', map: m, name: s.zones.name(zid) }; fixed.ticks++; }
        // A flight: the arrow goes to the nearest flight master first, and the step ticks once you take off.
        if (/^fly\b/i.test(text)) {
          st.kind = 'travel'; st.mode = 'fly';
          if (!st.wp) { const wp = nearestFlightPoint(ch, lastWp, s.planner.travelCtx(ch)?.fallbackNodes || []); if (wp) { st.wp = wp; fixed.filled++; } }
        } else if (/^hearth/i.test(text)) { st.kind = 'travel'; st.mode = 'hearth'; }
      }
      // "Go to the West fel pool" with a place: ticks when you get there.
      if ((!st.done || st.done.t === 'manual') && st.wp && /^(?:go|head|run|walk|ride|travel|move|return)\b/i.test(text)) {
        st.done = { t: 'near', m: st.wp.m, x: st.wp.x, y: st.wp.y, r: 0.03 }; fixed.ticks++;
      }
    }
  });
  return { warnings: warn.length ? warn : undefined, fixed: fixed.filled + fixed.moved + fixed.ticks ? fixed : undefined };
}

// Steps that nothing in the game can tick, so the guide stops there until the player clicks. Returned
// by save_plan and plan_from_quests so the AI can reword them (one action per step, exact quest names)
// and save again, instead of handing the player a guide that stalls.
function needsClick(list) {
  const stuck = list.map((x, i) => ({ step: i + 1, text: String(x.text || '').slice(0, 90), t: x.done?.t })).filter(x => !x.t || x.t === 'manual');
  if (!stuck.length) return undefined;
  return {
    count: stuck.length, steps: stuck.slice(0, 10).map(({ step, text }) => ({ step, text })),
    fix: 'These steps wait for the player to click them done, so the guide stops there. To make them tick by themselves, save again with one action per step: a quest step as a plan_from_quests item (quest id and action), or text that starts with Accept / Turn in / Complete and the exact quest name, Kill or Collect and the exact objective name, Buy <n> <exact item>, Fly to <zone>, Go to with a wp, or a done check of your own (level, item, zone, near, skill, rep). Leave a step as it is when only the player can know it is done.',
  };
}


// ---------- research brief: what an AI must find out before it writes a plan of its own ----------
server.registerTool('research_brief', {
  title: 'Research brief for a goal',
  description: 'Call this before you write a plan of your own: when guide finds nothing, or the goal is bigger than one quest chain (pre-BiS gear, a reputation, a profession, a levelling stretch, several goals in one route). One call returns what Legwork already knows about the goal for this character (its own guide if it has one, matching quests with ids and whether the character can take them, gear picks, standings, skills), the questions this kind of goal needs answered with the tool that answers each, the rules a plan must follow to play well in game, and how the save will be reviewed. Pass its brief_id to plan_from_quests or save_plan.',
  inputSchema: {
    goal: z.string().describe('What the player wants, in their words: "pre-BiS for my hunter", "Argent Dawn to revered", "Onyxia attunement and the UBRS key in one trip"'),
    kind: z.enum(['auto', ...KINDS]).optional().describe('Leave out: worked out from the goal'),
    character: z.string().optional(),
  },
}, wrap(({ goal, kind = 'auto', character }) => {
  const s = ctx();
  const ch = loadCharacter(s.game, character);
  goal = String(goal).trim().slice(0, 160);
  const dungeons = s.zones.findDungeon(goal).map(d => d.name).slice(0, 3);
  const k = kind === 'auto' ? goalKind(goal, { isDungeon: dungeons.length > 0 }) : kind;
  const knows = {};
  // Legwork's own guide for it, if it has one: then there is little to research.
  let g = null; try { g = findGuide(goal, { ofa: oneForAll(s), db: s.db, planner: s.planner, ch }); } catch {}
  if (g) knows.guide = `"${g.title}" from ${g.source} (${g.items.length} quests, ready-made). Call guide with this goal: it is saved as it stands. Research only what the player wants on top of it.`;
  // Quests and items the goal's words match, with where this character stands on each.
  const seen = new Set(); const quests = [];
  for (const term of [goal, coreWords(goal)]) {
    if (!term) continue;
    for (const r of s.db.search('Quest', term, 8)) {
      if (seen.has(r.id) || quests.length >= 10) continue;
      seen.add(r.id);
      const q = s.planner.quest(r.id); if (!q) continue;
      const blocked = s.planner.blockers(q, ch);
      quests.push({ id: r.id, name: r.name, level: q.questLevel, minLevel: q.requiredLevel, zone: s.zones.name(q.zoneOrSort), status: s.planner.status(r.id, ch), cantTake: blocked.length ? blocked.slice(0, 3) : undefined, after: (s.planner.preOf(q) || []).map(p => `${s.planner.qname(p)} (${p})`).slice(0, 4) });
    }
  }
  if (quests.length) knows.quests = quests;
  const items = s.db.search('Item', coreWords(goal) || goal, 6);
  if (items.length) knows.items = items;
  if (dungeons.length) knows.dungeons = dungeons;
  // A zone named in the goal ("38 to 45 in Riverglades"): what this character can pick up there now.
  const said = ` ${goal.toLowerCase().replace(/[^a-z' ]+/g, ' ')} `;
  const zone = [...s.zones.names.values()].filter(n => n.length > 4 && said.includes(` ${n.toLowerCase().replace(/^the /, '')} `)).sort((a, b) => b.length - a.length)[0];
  if (zone && !dungeons.length) {
    const lv = (goal.match(/\b\d{1,2}\b/g) || []).map(Number).filter(n => n > 0 && n <= 60);
    const there = s.planner.available(ch, { zone, minLevel: lv.length ? Math.min(...lv, ch.level) - 3 : undefined, maxLevel: lv.length > 1 ? Math.max(...lv) : undefined, limit: 15 });
    if (there.length) knows.zone = { name: zone, canPickUpNow: there, note: 'More open up as these are handed in. quests_available with this zone gives the list again later.' };
  }
  if (k === 'gear') {
    try {
      const r = gearFor(s, ch).upgrades(ch, { limit: 8 });
      knows.gear = { role: r.role, worn: r.gearKnown, top: r.upgrades.slice(0, 8).map(u => ({ slot: u.slot, item: u.name, id: u.id, how: short(u.how, 110), better: u.gainPct != null ? `+${u.gainPct}%` : 'empty slot', group: u.needsGroup || undefined })),
        note: 'These are upgrades near the character\'s level by stat weights, not a pre-BiS list. Use them to order the list you find, and call gear_upgrades for the full table.' };
    } catch (e) { knows.gear = { note: `gear_upgrades couldn't run: ${String(e.message || e).slice(0, 120)}` }; }
  }
  if (k === 'reputation') {
    const words = goal.toLowerCase().split(/[^a-z']+/).filter(w => w.length > 3);
    const reps = (ch.reps || []).filter(r => r.name && words.some(w => String(r.name).toLowerCase().includes(w)));
    knows.reputations = (reps.length ? reps : (ch.reps || []).slice(0, 12)).map(r => `${r.name}: ${standingName(r.value)} (${r.value})`);
    if (!(ch.reps || []).length) knows.reputations = ['The snapshot has no reputations yet: ask the player to press Load my plan.'];
  }
  if (k === 'profession') knows.professions = (ch.skills || []).filter(x => !WEAPON_SKILL.test(x.name || '')).map(x => `${x.name}: ${x.rank || 0}${x.max ? ` of ${x.max}` : ''}`).slice(0, 14);
  const id = `brief-${slug(goal).slice(0, 24)}-${++s.n}`;
  s.briefs.set(id, { goal, kind: k, character: ch.key, guide: g ? g.title : null, time: Date.now() });
  if (s.briefs.size > 40) s.briefs.delete(s.briefs.keys().next().value);
  appendLog(s.p, { e: 'brief', goal: goal.slice(0, 120), kind: k, guide: !!g, quests: quests.length });
  return {
    brief_id: id, goal, kind: k, startingPoint: standing(ch),
    character: {
      is: `${ch.key}, level ${ch.level} ${ch.race || ''} ${ch.classFile ? ch.classFile.toLowerCase() : ''}, ${ch.faction || 'faction unknown'}`.replace(/ {2,}/g, ' '),
      role: ch.role, gold: Math.floor((ch.money || 0) / 10000), hearthstone: ch.hearth || undefined,
      flightPoints: ch.taxiIds.length || ch.taxi.length || 0, questsDone: ch.completed.size, questLog: ch.log.size,
      professions: k === 'profession' ? undefined : (ch.skills || []).filter(x => x.max && x.max >= 75 && !WEAPON_SKILL.test(x.name || '')).map(x => `${x.name} ${x.rank || 0}`).slice(0, 6),
    },
    legworkKnows: Object.keys(knows).length ? knows : 'Nothing in Legwork\'s own data matches these words. Try find with the names of the quests or items involved.',
    answerFirst: questions(k),
    evidence: 'Every quest in the plan carries its id from find. Every item carries its id from item_sources. Every fact that came from a web page has that page in sources. If you can\'t verify something, say so in the step\'s why and tell the player; don\'t guess.',
    buildRules: BUILD_RULES,
    review: REVIEW_RULES,
    next: g ? 'Call guide with this goal first. Build a plan of your own only for what the player wants beyond it, and pass brief_id.' : 'Answer the questions with the tools named, then build with plan_from_quests and pass brief_id and sources.',
  };
}));

// ---------- the review every AI-written plan passes before it reaches the game ----------
const SourcesSchema = z.array(z.object({ url: z.string().optional(), what: z.string().optional() })).optional()
  .describe('Where the steps came from: the pages you used ({ url, what }), or { what: "Legwork tools: ..." } when the tools alone gave the order.');
const ACCEPT_HELP = 'Only after a review sent the plan back, and only when a listed problem is wrong for a reason you or the player know: the reason, in one sentence. It is kept with the plan.';
function review(s, ch, list, { brief_id, sources, grounded, accept }) {
  if (process.env.LEGWORK_NO_REVIEW === '1') return { ok: true };
  const brief = brief_id ? s.briefs.get(brief_id) : null;
  if (brief_id && !brief) throw new Error(`Unknown brief_id ${brief_id}. Call research_brief again (briefs last until the app restarts).`);
  const src = cleanSources(sources);
  const g = gradePlan({ list, ch, planner: s.planner, brief, sources: src, grounded });
  // The same fit check Legwork's own plans get, here with a say: a plan written by hand can be sent back.
  try { fitSteps(list, s.planner, ch); const f = fitPlan(list, setupOf(s)); g.must.push(...f.must); g.should.push(...f.should); g.score = Math.max(0, g.score - 20 * f.must.length - 5 * f.should.length); } catch {}
  const ok = !g.must.length || !!(accept && String(accept).trim().length >= 8);
  appendLog(s.p, { e: 'review', score: g.score, must: g.must.length, should: g.should.length, brief: brief?.kind, sources: src.length, accepted: g.must.length && ok ? String(accept).slice(0, 140) : undefined, saved: ok });
  return {
    ok, src, brief,
    out: {
      score: g.score,
      verdict: !g.must.length ? (g.should.length ? 'Saved. It would play better with the shouldFix items done.' : 'Saved. Nothing to fix.') : ok ? 'Saved as you asked, with the mustFix items left in.' : 'Not saved: fix the mustFix items and save again.',
      mustFix: g.must.length ? g.must : undefined, shouldFix: g.should.length ? g.should : undefined,
    },
  };
}
// What the plan keeps about where it came from (shown in feedback reports).
function withEvidence(planSrc, rv, accept) {
  const o = { ...(planSrc || {}) };
  if (rv.src?.length) o.sources = rv.src;
  if (rv.brief) o.brief = rv.brief.kind;
  if (rv.out?.mustFix && accept) o.accepted = String(accept).slice(0, 140);
  return Object.keys(o).length ? o : undefined;
}

server.registerTool('save_plan', {
  title: 'Save plan to the game',
  description: 'Saves a plan so it plays in game when the player presses Load my plan: Polestar shows it as a guide (steps, arrow, map pins) and ticks the steps as quests complete. Pass draft_id from resolve_goal, optionally with steps to replace the draft\'s steps (after reordering or trimming) and a shorter goal name. Steps you wrote are reviewed against the game\'s data first: a plan with a mustFix problem is not saved and comes back with the fix for each (see review in the result). For a plan of your own with six or more steps, call research_brief first and pass its brief_id and your sources.',
  inputSchema: {
    draft_id: z.string().optional(), goal: z.string().optional().describe('Short title shown on the bar, e.g. "Onyxia attunement"'),
    steps: z.array(StepSchema).optional(), character: z.string().optional(),
    switch: z.boolean().optional().describe('false: a side plan. It waits in the plan list and does not take over a plan the player is still on. Default true (it plays in Polestar).'),
    brief_id: z.string().optional().describe('From research_brief: needed for a plan of your own with six or more steps.'),
    sources: SourcesSchema, accept: z.string().optional().describe(ACCEPT_HELP),
  },
}, wrap(({ draft_id, goal, steps, character, switch: sw, brief_id, sources, accept }) => {
  const s = ctx();
  const d = draft_id ? s.drafts.get(draft_id) : null;
  if (draft_id && !d) throw new Error(`Unknown draft_id ${draft_id}. Run resolve_goal again.`);
  const ch = loadCharacter(s.game, character || d?.character);
  const charKey = ch.key;
  const list = (steps || d?.steps || []).map(cleanStep);
  if (!list.length) throw new Error('A plan needs at least one step.');
  // Hand-written steps get the same targets, arrows and checks as generated ones.
  const check = steps ? checkSteps(s, ch, list) : {};
  const clean = list.map(cleanStep);
  list.splice(0, list.length, ...clean);
  const title = (goal || d?.goal || 'Plan').slice(0, 48);
  // Steps an AI wrote (or a draft the review already sent back) are reviewed; Legwork's own drafts are not.
  const rv = steps || d?.held ? review(s, ch, list, { brief_id: brief_id || d?.held?.brief_id, sources: sources || d?.held?.sources, grounded: !!d && !d.held, accept }) : { ok: true };
  if (!rv.ok) {
    const held = keepDraft({ goal: title, steps: list, held: { brief_id: brief_id || d?.held?.brief_id, sources: sources || d?.held?.sources } }, ch, d?.src);
    return { saved: false, review: rv.out, warnings: check.warnings, fixedForYou: check.fixed, draft_id: held,
      next: `Fix each mustFix item and call save_plan again with the new steps. If an item is wrong for a reason you or the player know, call save_plan with draft_id "${held}" and accept: "<the reason>".` };
  }
  const plan = { id: slug(title), goal: title, created: Math.floor(Date.now() / 1000), steps: list, switch: sw === false ? false : undefined };
  if (d?.src) plan.src = { goal: String(d.src.goal).slice(0, 80), kind: d.src.kind, items: d.src.items, edited: steps ? true : undefined };
  const ev = withEvidence(plan.src, rv, accept); if (ev) plan.src = ev;
  const r = storePlan(s, charKey, plan);
  appendLog(s.p, { e: 'save', plan: plan.id, goal: plan.goal, steps: list.length, draftSteps: d?.steps?.length, edited: !!steps });
  return {
    saved: plan.goal, character: charKey, steps: list.length, withArrows: list.filter(x => x.wp).length,
    tickByThemselves: list.filter(x => x.done.t !== 'manual').length,
    warnings: check.warnings, fixedForYou: check.fixed, needsClick: needsClick(list), review: rv.out, fit: r.fit,
    note: r.restoredNote || (r.created ? 'I created the Legwork_Inbox addon folder: restart the game once so it loads.' : undefined),
    next: r.created ? 'Restart the game once, then the plan shows.' : `Press Load my plan in the Legwork window (or right-click the orc icon); the guide opens ${r.setup.player === 'polestar' ? 'in Polestar' : r.setup.card ? "on Legwork's own step card" : "on Legwork's Guides tab"}.`,
  };
}));

// The list a plan was built from, kept with the plan so replan can build it again from where the player is.
function listSource(items) {
  return items.slice(0, 80).map(it => {
    const o = {};
    for (const k of ['quest', 'action', 'n', 'text', 'why']) if (it[k] != null) o[k] = typeof it[k] === 'string' ? it[k].slice(0, 240) : it[k];
    if (it.done) o.done = cleanTest(it.done);
    if (it.wp) o.wp = it.wp;
    return o;
  });
}
function buildFromList(s, ch, items) {
  s.planner.use(ch);
  const steps = []; const skipped = []; const notes = [];
  const pickedUp = new Set();
  items.forEach((it, i) => {
    if (!it.quest) {
      if (!it.text) throw new Error(`Item ${i + 1} needs a quest id or text.`);
      steps.push({ id: `x${i + 1}`, text: it.text, why: it.why, done: it.done || { t: 'manual' }, wp: it.wp });
      return;
    }
    const pl = s.planner.questPlaces(it.quest);
    if (!pl) throw new Error(`Quest ${it.quest} isn't in Questie's Forever data. Use find to get the right id.`);
    const q = pl.q; const st = s.planner.status(q.id, ch); const act = it.action || 'all';
    const id = `q${q.id}`;
    const one = (kind, extra) => steps.push({ id: `${id}-${kind}${extra.n ? extra.n : ''}`, q: q.id, kind: kind === 'obj' ? 'do' : kind, why: it.why, ...extra, text: it.text && act !== 'all' && !extra.auto ? it.text : extra.text });
    if (st === 'done') { skipped.push(`${q.name}: already done`); return; }
    // A hand-in with no pick-up before it, for a quest that isn't in the log yet: these start from
    // an item, an object or the same NPC you hand in to (Mrs. Dalson's Diary, A Donation of Wool), so
    // picking it up is part of the step. Pick it up first instead of warning (#3).
    const autoPick = act === 'handin' && st === 'todo' && !pickedUp.has(q.id);
    if (((act === 'pickup' || act === 'all') && st === 'todo') || autoPick) {
      pickedUp.add(q.id);
      one('start', { auto: autoPick || undefined, text: pl.giver?.item ? `Start "${q.name}" by using ${pl.giver.name} from your bags` : `Pick up "${q.name}" from ${pl.giver?.name || 'the quest giver'}${pl.giver?.place ? ' ' + pl.giver.place : ''}`, done: { t: 'quest_accepted', id: q.id }, lvl: q.requiredLevel || undefined, pre: s.planner.preOf(q) });
    } else if (act === 'pickup') skipped.push(`${q.name}: already in the log`);
    if ((act === 'do' || act === 'all') && st !== 'ready') {
      const o = pl.objectives;
      // Every objective's mobs to target and places for the arrow, not just the first one's.
      const tg = [...new Set(o.flatMap(x => x.tg || []))].slice(0, 8);
      const pts = o.filter(x => x.pts?.length).length > 1 ? s.planner.mixPlaces(o.map(x => x.pts || [])) : undefined;
      if (o.length) one('do', { text: o[0].text + (o.length > 1 ? ` (+${o.length - 1} more)` : '') + (o[0].place ? ` ${o[0].place}` : ''),
        why: o.length > 1 ? `For "${q.name}": ${o.map(x => x.text).join('; ')}.` : `For "${q.name}".`, done: { t: 'quest_ready', id: q.id },
        tg: tg.length ? tg : undefined, pts });
    }
    if (act === 'do' || act === 'objective') pickedUp.add(q.id);
    if (act === 'objective') {
      const n = it.n || 1; const o = pl.objectives[n - 1];
      // Questie doesn't list that objective: wait for the whole quest instead of refusing the plan (#3).
      if (!o) {
        notes.push(`Item ${i + 1}: "${q.name}" has ${pl.objectives.length} objective(s) in Questie's data, not ${n}, so that step ticks when the quest is ready to hand in.`);
        if (st !== 'ready') one('do', { text: it.text || `Complete "${q.name}"`, why: `For "${q.name}".`, done: { t: 'quest_ready', id: q.id } });
        return;
      }
      one('obj', { n, text: `${o.text}${o.place ? ' ' + o.place : ''} (for "${q.name}")`, done: { t: 'objective', id: q.id, n }, wp: o.wp, sp: o.sp, tg: o.tg });
    }
    if (act === 'handin' || act === 'all') {
      one('end', { text: `Hand in "${q.name}" to ${pl.ender?.name || 'the quest ender'}${pl.ender?.place ? ' ' + pl.ender.place : ''}`, done: { t: 'quest_done', id: q.id } });
    }
  });
  if (!steps.length) throw new Error(`Nothing left to do: ${skipped.join('; ')}.`);
  // Same ids twice (a quest listed twice) would tick together: make them unique.
  const seen = new Map();
  for (const st of steps) { const n = (seen.get(st.id) || 0) + 1; seen.set(st.id, n); if (n > 1) st.id += `-${n}`; }
  const check = checkSteps(s, ch, steps);
  if (notes.length) check.warnings = [...notes, ...(check.warnings || [])];
  return { list: steps.map(cleanStep), skipped, check };
}

server.registerTool('plan_from_quests', {
  title: 'Build a plan from a list of quests',
  description: 'Builds a plan from an ordered list, so you never write quest steps by hand: each item is a quest id with what to do (pickup, do, objective n, handin, or all three), or a plain step with text. Every quest step gets its NPC or mob to target, the arrow (all spawn spots for mobs), and a check that ticks it by itself. "Fly/Hearth/Travel to <zone>", "Set your Hearthstone to <town>", "Delete <exact item name>", "Sell/Buy/Repair ..." and "Train ..." steps tick themselves too: a "Fly to" step points at the nearest flight master and ticks on take-off, a vendor or trainer step points at the nearest one and ticks when the player opens its window, and "Buy <n> <exact item name>" ticks when the items are in the bags. Use it to follow a guide (RestedXP or any other) or to put several goals in one order. Saves the plan unless save is false (then returns a draft_id). Returns warnings for steps that can\'t work (a hand-in never picked up, an NPC who won\'t talk to the player yet). The finished plan is reviewed against the game\'s data: with a mustFix problem it is not saved and comes back with the fix for each. A list that makes six or more steps needs brief_id from research_brief and your sources.',
  inputSchema: {
    goal: z.string().describe('Short title: the guide\'s name in Polestar'),
    items: z.array(z.object({
      quest: z.number().optional().describe('Quest id (use find to get it)'),
      action: z.enum(['pickup', 'do', 'objective', 'handin', 'all']).optional().describe('Default all: pick up, do, hand in (skipping what is already done)'),
      n: z.number().optional().describe('For action objective: which objective, 1 = the first line in the quest log'),
      text: z.string().optional().describe('A plain step (vendor, train, travel); or your own wording for a quest step'),
      why: z.string().optional(),
      done: StepSchema.shape.done,
      wp: StepSchema.shape.wp,
    })).min(1),
    save: z.boolean().optional(),
    character: z.string().optional(),
    switch: z.boolean().optional().describe('false: a side plan. It waits in the plan list and does not take over a plan the player is still on. Default true (it plays in Polestar).'),
    brief_id: z.string().optional().describe('From research_brief: needed when the list makes six or more steps.'),
    sources: SourcesSchema, accept: z.string().optional().describe(ACCEPT_HELP),
  },
}, wrap(({ goal, items, save, character, switch: sw, brief_id, sources, accept }) => {
  const s = ctx();
  const ch = loadCharacter(s.game, character);
  const { list, skipped, check } = buildFromList(s, ch, items);
  const title = String(goal).slice(0, 48);
  const rv = review(s, ch, list, { brief_id, sources, accept });
  const listSrc = { goal: title, kind: 'list', items: listSource(items) };
  if (save === false || !rv.ok) {
    // A draft the review sent back stays held: save_plan reviews it again and needs the fix or accept.
    const draft = keepDraft({ goal: title, steps: list, held: rv.ok ? undefined : { brief_id, sources } }, ch, listSrc);
    return { saved: rv.ok ? undefined : false, draft_id: draft, steps: list.length, firstSteps: list.slice(0, 6).map(x => x.text), skipped: skipped.length ? skipped : undefined, warnings: check.warnings, review: rv.out,
      next: rv.ok ? undefined : `Fix each mustFix item and call plan_from_quests again. If an item is wrong for a reason you or the player know, call save_plan with draft_id "${draft}" and accept: "<the reason>".` };
  }
  const plan = { id: slug(title), goal: title, created: Math.floor(Date.now() / 1000), steps: list, switch: sw === false ? false : undefined, src: withEvidence(listSrc, rv, accept) };
  const r = storePlan(s, ch.key, plan);
  appendLog(s.p, { e: 'save', plan: plan.id, goal: plan.goal, steps: list.length, fromList: items.length });
  return {
    startingPoint: standing(ch), saved: plan.goal, character: ch.key, steps: list.length,
    tickByThemselves: list.filter(x => x.done.t !== 'manual').length, withTargets: list.filter(x => x.tg).length,
    firstSteps: list.slice(0, 6).map(x => x.text), skipped: skipped.length ? skipped : undefined, warnings: check.warnings,
    needsClick: needsClick(list), review: rv.out, fit: r.fit,
    note: r.restoredNote || (r.created ? 'I created the Legwork_Inbox addon folder: restart the game once so it loads.' : undefined),
    next: 'Press Load my plan in game to load it.',
  };
}));

// ---------- guide: the one way in ----------
// OneForAll's ready-made guides first (read from the player's own install), then Questie's quest chains.
// Saved straight away (it plays in Polestar after the next Sync): no draft, no planning questions.
// Read every time: loadOneForAll keeps its own cache keyed to the .toc's date, so installing or
// updating OneForAll while the app runs is picked up (0.14.0 remembered "not installed" forever).
const OFA_URL = 'https://www.curseforge.com/wow/addons/oneforall-forever';
const POLESTAR_URL = 'https://www.curseforge.com/wow/addons/polestar';
// The player can set partner addons to Not used in Legwork's Settings (read fresh: it changes at a Sync).
// A change asked for through the settings tool that the game hasn't taken in yet. It arrives with the
// same Sync as any plan saved now, so plans are fitted to the setup the player asked for.
function pendingSettings(s) {
  try {
    const box = readInbox(s.p).inbox.settings;
    if (!box || typeof box !== 'object') return null;
    return box.id === readLegworkDB(s.game)?.db?.ui?.settingsId ? null : box;
  } catch { return null; }
}
const unused = s => {
  const un = new Set(notUsed(s.game));
  for (const [f, v] of Object.entries(pendingSettings(s)?.use || {})) { if (v) un.delete(f); else un.add(f); }
  return un;
};
function oneForAll(s) {
  // Not used: Guide me builds from Questie alone, and OneForAll isn't read or asked for.
  s.ofaOff = unused(s).has('OneForAll');
  if (s.ofaOff) { s.ofa = null; s.ofaError = undefined; return null; }
  try { s.ofa = loadOneForAll(s.addonsDir); s.ofaError = undefined; } catch (e) { s.ofa = null; s.ofaError = String(e.message || e); }
  return s.ofa;
}
function saveGuide(s, ch, { title, items, steps, src, sw }) {
  let list, skipped = [], check = {};
  if (items) ({ list, skipped, check } = buildFromList(s, ch, items));
  else list = steps.map(cleanStep);
  if (!list.length) return null;
  const plan = { id: slug(title), goal: title, created: Math.floor(Date.now() / 1000), steps: list, switch: sw === false ? false : undefined, src };
  const r = storePlan(s, ch.key, plan);
  appendLog(s.p, { e: 'guide', plan: plan.id, goal: plan.goal, steps: list.length, source: src.via });
  return { plan, list, skipped, check, r };
}
function runGuide(goal, ch, sw) {
  const r = runGuide0(goal, ch, sw);
  if (r) return r;
  // A typo ("Altarac Valley"): try again with the words fixed.
  const s = ctx();
  let fixed = null; try { fixed = fixTypos(goal, { db: s.db, zones: s.zones, names: guideList(oneForAll(s), ch, s.db) }); } catch {}
  // Then without filler words ("... quest", "please"), which Questie's name search can't skip.
  for (const g of [fixed, coreWords(fixed || goal)]) {
    if (!g || g === goal) continue;
    const r2 = runGuide0(g, ch, sw);
    if (r2) return { ...r2, readAs: g };
  }
  return null;
}
const WHAT_NEXT = /^\s*(what('?s| is| do i do)?\s+(next|now)|next|what now)\b/i;
function runGuide0(goal, ch, sw) {
  const s = ctx();
  if (TURN_INS.test(goal) && goal.length < 60) {
    // The dashboard's "Hand in" button: every finished quest in the log, in the quickest order.
    const r = s.planner.turnIns(ch);
    if (!r.steps.length) return { found: true, source: `Questie ${s.db.version}`, done: 'No finished quests in your log as of your last save.' };
    const saved = saveGuide(s, ch, { title: 'Hand in finished quests', steps: r.steps, sw, src: { goal: 'hand in my finished quests', kind: 'turn_ins', via: 'questie' } });
    if (!saved) return null;
    return { found: true, source: `Questie ${s.db.version}`, saved: saved.plan.goal, fit: saved.r.fit, character: ch.key, steps: saved.list.length,
      summary: `Hand in: ${r.quests.join(', ')}`, firstSteps: saved.list.slice(0, 6).map(x => x.text) };
  }
  if (WHAT_NEXT.test(goal)) {
    // The in-game "What next?" button: built from the character's own progress, no AI.
    const r = s.planner.whatNext(ch);
    if (!r.steps.length) return { found: true, source: `Questie ${s.db.version}`, done: 'Nothing to hand in and no quests near your level here: ask your AI app for a goal.' };
    const title = String(r.goal).slice(0, 48);
    const saved = saveGuide(s, ch, { title, steps: r.steps, sw, src: { goal: 'what next', kind: 'what_next', via: 'questie' } });
    if (!saved) return null;
    return { found: true, source: `Questie ${s.db.version}`, saved: saved.plan.goal, fit: saved.r.fit, character: ch.key, steps: saved.list.length,
      summary: [r.handIns.length ? `Hand in: ${r.handIns.join(', ')}` : null, r.fromLog.length ? `From your log: ${r.fromLog.join(', ')}` : null, r.pickups.length ? `Pick up: ${r.pickups.join(', ')}` : null].filter(Boolean).join('. '),
      firstSteps: saved.list.slice(0, 6).map(x => x.text) };
  }
  const ofa = oneForAll(s);
  const g = findGuide(goal, { ofa, db: s.db, planner: s.planner, ch });
  let saved = null, source = null, summaryText;
  if (g) {
    saved = saveGuide(s, ch, { title: g.title, items: g.items, sw, src: { goal: g.title, kind: 'list', items: listSource(g.items), via: g.kind === 'weapon' ? 'questie' : 'oneforall' } });
    source = g.source; summaryText = g.summary;
    if (!saved) return { found: true, source, done: `Nothing left to do for ${g.title}: it's all done.` };
  } else {
    let r = null; try { r = resolve(goal, 'auto', ch); } catch {}
    if (r?.steps?.length) {
      const title = String(r.goal || goal).slice(0, 48);
      saved = saveGuide(s, ch, { title, steps: r.steps, sw, src: { goal: String(goal).slice(0, 80), kind: 'auto', via: 'questie' } });
      source = `Questie ${s.db.version}`;
    }
  }
  if (!saved) return null;
  return {
    found: true, source, saved: saved.plan.goal, fit: saved.r.fit, character: ch.key, steps: saved.list.length, summary: summaryText,
    firstSteps: saved.list.slice(0, 6).map(x => x.text), skipped: saved.skipped?.length ? saved.skipped : undefined, warnings: saved.check?.warnings,
    note: saved.r.restoredNote || (saved.r.created ? 'I created the Legwork_Inbox addon folder: restart the game once so it loads.' : undefined),
  };
}

server.registerTool('guide', {
  title: 'Guide me to a goal',
  description: 'The first tool for any "how do I get / do X" (an attunement, a dungeon key, a class quest like Summon Warhorse, a quest chain, a reward item, a quest by name). Looks in OneForAll\'s ready-made guides first (read from the player\'s own install), then Questie\'s quest data, and saves the step-by-step as a guide that plays in Polestar when the player presses Load my plan: every quest step gets its NPC or mob, its place and a check that ticks it. Returns found false when neither has it: then search the web for the steps, and build the plan with plan_from_quests (quest ids from find). Needs OneForAll - Forever installed (required, like Questie and Polestar): when the result has missing, tell the player to install it and stop.',
  inputSchema: {
    goal: z.string().describe('What the player wants, in their words, e.g. "Onyxia attunement", "Scholomance key", "Summon Warhorse", "Rhok\'delar"'),
    character: z.string().optional(),
    switch: z.boolean().optional().describe('false: a side plan that waits in the plan list. Default true (it plays in Polestar).'),
  },
}, wrap(({ goal, character, switch: sw }) => {
  const s = ctx();
  const ch = loadCharacter(s.game, character);
  // OneForAll is required (with Questie): Guide me doesn't run on Questie alone.
  if (!oneForAll(s) && !s.ofaOff) return {
    found: false, missing: 'OneForAll - Forever',
    error: s.ofaError ? `Couldn't read OneForAll: ${s.ofaError}` : 'OneForAll - Forever is not in the AddOns folder. Guide me builds from it.',
    next: `${whyMissing('OneForAll', OFA_URL)} Tell the player that, then ask again after the restart. If they don't want OneForAll, the settings tool sets it to Not used and Guide me builds from QuestieDB alone.`,
  };
  if (notAGoal(goal)) return {
    found: false, startingPoint: standing(ch), levellingGuide: true,
    oneForAll: 'Guide me builds one goal at a time (a key, an attunement, a quest chain). It doesn\'t copy levelling guides from other addons.',
    next: 'Call research_brief with this goal (kind levelling) first. If the player wants to follow a RestedXP (or other) guide: get its steps for their level range, then build the plan with plan_from_quests in the guide\'s order, with brief_id and sources.',
  };
  const r = runGuide(goal, ch, sw);
  if (r) return { startingPoint: standing(ch), ...r, next: 'Press Load my plan in game to load it.' };
  const ofa = oneForAll(s);
  return {
    found: false, startingPoint: standing(ch),
    oneForAll: ofa ? `OneForAll ${ofa.version} has no guide for "${goal}".` : `Questie has no quest chain for "${goal}" (the player set OneForAll to Not used, so its guides aren't read).`,
    next: 'Call research_brief with this goal: it says what to find out and with which tool. Then build the plan with plan_from_quests using quest ids from find, passing brief_id and sources. Tell the player where the steps came from.',
    oneForAllGuides: guideList(ofa, ch, s.db).slice(0, 40),
  };
}));

server.registerTool('replan', {
  title: 'Replan from where the player is now',
  description: 'Works out a plan again from the latest snapshot, for the same goal (or the same quest list, for plans from plan_from_quests), and saves it over the old one (manual ticks carry over). Uses the active plan unless plan_id is given. Call it when the player says the plan is off or asks to start again from where they are; the game has no replan button. Hand edits made when the plan was first saved are not kept.',
  inputSchema: { plan_id: z.string().optional(), character: z.string().optional() },
}, wrap(({ plan_id, character }) => {
  const s = ctx();
  const ch = loadCharacter(s.game, character);
  const { inbox } = readInbox(s.p);
  const plans = plansOf(inbox, ch.key);
  if (!plans.length) throw new Error(`No saved plans for ${ch.key}. Ask for a goal first.`);
  const want = plan_id || ch.activePlan;
  const old = plans.find(p => p.id === want) || plans.sort((a, b) => (b.created || 0) - (a.created || 0))[0];
  if (!old.src?.goal) throw new Error(`"${old.goal}" was saved without the goal it came from, so it can't be rebuilt. Ask for the goal again (resolve_goal), or rebuild it with plan_from_quests.`);
  if (old.src.kind === 'gear' || old.src.kind === 'gold') throw new Error(`"${old.goal}" comes from ${old.src.kind === 'gear' ? 'gear_upgrades' : 'gold_plan'}: call that again and save the new draft.`);
  // A plan built from a list (a guide, several goals in one order) is built again from the same list.
  const fromList = old.src.kind === 'list';
  if (fromList && !(Array.isArray(old.src.items) ? old.src.items : Object.values(old.src.items || {})).length) throw new Error(`"${old.goal}" was built from a list that wasn't kept. Call plan_from_quests again with the list.`);
  const r = fromList ? { steps: buildFromList(s, ch, Array.isArray(old.src.items) ? old.src.items : Object.values(old.src.items)).list } : resolve(old.src.goal, old.src.kind || 'auto', ch);
  const list = r.steps.map(cleanStep);
  const plan = { id: old.id, goal: old.goal, created: Math.floor(Date.now() / 1000), steps: list, src: { goal: old.src.goal, kind: old.src.kind, items: old.src.items } };
  const w = storePlan(s, ch.key, plan);
  const was = (old.steps || []).length;
  appendLog(s.p, { e: 'replan', plan: plan.id, goal: plan.goal, steps: list.length, before: was });
  return {
    startingPoint: standing(ch), replanned: plan.goal, character: ch.key, where: [ch.zone, ch.subzone].filter(Boolean).join(' / '), snapshot: ago(ch.time),
    steps: list.length, before: was, firstSteps: list.slice(0, 5).map(x => x.text),
    fit: w.fit,
    handInsAdded: r.handInsAdded, alsoReady: r.alsoReady, lockedUntil: r.quests?.filter(q => q.lockedUntil).map(q => `${q.name} at ${q.lockedUntil}`),
    note: [old.src.edited ? 'The first version had hand edits; this one is straight from the data.' : null, w.restoredNote].filter(Boolean).join(' ') || undefined,
    next: 'Press Load my plan in game to load it.',
  };
}));

server.registerTool('list_plans', {
  title: 'List saved plans',
  description: 'Plans saved for each character, with step counts and how far along they are as of the last save.',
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
  const away = Object.fromEntries(Object.entries(readAside()).filter(([, l]) => l?.length).map(([k, l]) => [k, l.map(p => ({ id: p.id, goal: p.goal, steps: (p.steps || []).length, saved: ago(p.created) }))]));
  if (Object.keys(away).length) out.setAside = away;
  if (restored) out.note = 'Plans were missing from the game folder and have been restored from the backup.';
  return out;
}));

server.registerTool('archive_plan', {
  title: 'Remove a plan, or bring one back',
  description: 'Removes a saved plan from the game (takes effect when the player presses Load my plan). bring_back: true puts a plan that was set aside to make room (list_plans, setAside) back in the list.',
  inputSchema: { plan_id: z.string(), bring_back: z.boolean().optional(), character: z.string().optional() },
}, wrap(({ plan_id, bring_back, character }) => {
  const s = ctx(); const { inbox } = readInbox(s.p);
  if (Array.isArray(inbox.plans)) inbox.plans = {};
  if (bring_back) {
    for (const [k, l] of Object.entries(readAside())) {
      const p = (l || []).find(x => x.id === plan_id && (!character || k.toLowerCase().startsWith(character.toLowerCase())));
      if (p) return `"${p.goal}" is back in the list. Press Load my plan in game. ${storePlan(s, k, p).restoredNote || ''}`.trim();
    }
    throw new Error(`No plan "${plan_id}" is set aside.`);
  }
  let removed = 0;
  for (const k of Object.keys(inbox.plans || {})) {
    if (character && !k.toLowerCase().startsWith(character.toLowerCase())) continue;
    const before = Array.isArray(inbox.plans[k]) ? inbox.plans[k] : Object.values(inbox.plans[k]);
    inbox.plans[k] = before.filter(p => p.id !== plan_id); removed += before.length - inbox.plans[k].length;
  }
  for (const k of Object.keys(readAside())) if (!character || k.toLowerCase().startsWith(character.toLowerCase())) {
    const n = readAside()[k].length, left = setAside(k, [], [plan_id]).length; removed += n - left;
  }
  if (!removed) throw new Error(`No plan "${plan_id}".`);
  writeInbox(s.p, inbox);
  return `Removed ${plan_id}. It leaves the game with the next Load my plan.`;
}));

server.registerTool('feedback_report', {
  title: 'Make a feedback report',
  description: 'Builds a report of how the player\'s recent plans went (which steps ticked themselves, were ticked by hand, skipped or noted by the player, time per step, flights flown, goals asked), without the character\'s name or realm. Saves it to WTF/Legwork-feedback.md and returns it with a link to share it as a GitHub issue. Use when the player says something was wrong, wants to send feedback, or asks for a report. The report goes nowhere by itself: the player decides whether to share it.',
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
  return { saved: reportPath(s.p), share: ISSUE_URL, howToShare: 'Open the link, paste the report into the form and submit. The report is not sent unless the player does this.', report: text };
}));

// ---------- update: "update Legwork" in any AI app ----------
// The game tells the player to ask their AI app to "update Legwork". With the connector running, this
// tool fetches the newest version from GitHub (checked against its SHA-256 in dist/latest.json); it runs
// the next time the app starts Legwork. Apps that can run commands can also run the install line again.
const INSTALL_MAC = 'curl -fsSL https://raw.githubusercontent.com/kentarororo/legwork/main/legwork/install.sh | sh';
const INSTALL_WIN = 'irm https://raw.githubusercontent.com/kentarororo/legwork/main/legwork/install.ps1 | iex';
server.registerTool('update_legwork', {
  title: 'Update Legwork',
  description: 'Use when the player asks to update Legwork or their addons, or says one is out of date (Polestar, OneForAll, QuestieDB, Dungeon Maps, LFG Forever, PathLab, TacoTip). Looks for newer releases of Legwork and of the addons it comes with, and puts them in. Both also happen by themselves while the AI app is open. The answer says what changed and what to restart. If updating Legwork fails and you can run commands, run the install line it returns instead.',
  inputSchema: {},
}, wrap(async () => {
  const addons = await updateAddons();
  return { ...await updateSelf(), addons };
}));
// The addons Legwork comes with: look for newer releases now, put them in, and say where each one stands.
async function updateAddons() {
  if (!kitGame) return undefined;
  if (kitBusy) await Promise.race([kitAll, new Promise(r => setTimeout(r, WAIT).unref?.())]);
  if (!kitBusy) installing = runKit(kitGame.game, kitGame.p, true);
  await Promise.race([kitAll, new Promise(r => setTimeout(r, WAIT).unref?.())]);
  return { state: addonStates(), restart: companionNote(companions), stillWorking: kitBusy ? 'Some are still downloading. They go in by themselves while this app stays open; call this again in a minute to see.' : undefined,
    notLegworks: 'Other addons the player has (Questie, Auctionator, RestedXP and so on) are updated by the CurseForge app or whatever installed them, not by Legwork.' };
}
function addonStates() {
  const m = currentList(HERE);
  return Object.entries(m).map(([k, c]) => {
    const x = companions?.[k], n = c.name || k;
    if (!x) return `${n}: not looked at yet`;
    if (x.installed) return `${n}: ${x.from ? `updated from ${x.from} to ${x.installed}` : `installed ${x.installed}`} just now; restart the game once`;
    if (x.notUsed) return `${n}: set to Not used in Legwork's Settings, so it is left alone${x.present ? ` (${x.present})` : ''}`;
    if (x.blocked) return `${n}: PROBLEM: the folder with that name is made for another version of WoW, so Legwork left it alone. If the player deletes it, Legwork installs the right one`;
    if (x.off) return `${n}: ${x.present ? `${x.present}, not kept up to date` : 'not installed'} (Install and update the addons Legwork comes with is switched off)`;
    if (x.newest) return `${n}: ${x.present}, while ${x.newest} is out. Its folder is a link or a git checkout, so Legwork left it alone`;
    if (x.present) return `${n}: ${x.present}, ${newer(c.version, x.present) ? `${c.version} is on its way` : 'the newest Legwork knows of'}${x.ours ? '' : ' (the player\'s own copy)'}`;
    return `${n}: couldn't install it (${x.error}). Legwork keeps trying while this app is open`;
  });
}
async function updateSelf() {
  const r = await fetchUpdate({ running: VERSION });
  const app = inboxMeta.app || 'your AI app';
  if (r.upToDate) return { upToDate: VERSION, text: `Legwork ${VERSION} is the newest version.` };
  if (r.ready && moveTo(r.ready)) return { ready: r.ready, text: `Legwork ${r.ready} is downloaded and checked, and takes over in a few seconds. ${app} stays open. Quit and start the game once, so it loads the new addon.` };
  if (r.ready) {
    inboxMeta.ready = r.ready;
    try { const s = ctx(); const { inbox } = readInbox(s.p); writeInbox(s.p, inbox); appendLog(s.p, { e: 'self_update', ...r, asked: true }); } catch {}
    return { ready: r.ready, text: `Legwork ${r.ready} is downloaded and checked. Restart ${app} so it switches to it (the new addon goes into the game then), and restart the game once.` };
  }
  return {
    error: r.error || r.skipped || 'self-update is switched off (LEGWORK_NO_SELF_UPDATE)',
    next: `Update another way. If you can run commands: on Mac or Linux run \`${INSTALL_MAC}\`; on Windows (PowerShell) run \`${INSTALL_WIN}\`. In Claude desktop: download https://github.com/kentarororo/legwork/raw/main/legwork/dist/legwork.mcpb and drag it onto Settings > Extensions.`,
  };
}

// Why an addon Legwork comes with isn't in the AddOns folder, and what to do about it.
function whyMissing(key, url) {
  const x = companions?.[key];
  if (!x) return kitBusy ? 'Legwork is still downloading the addons it comes with (about 285 MB on a first install): ask again in a minute.' : `Legwork installs it when your AI app starts; restart the app, or get it from CurseForge (${url}).`;
  if (x.off) return `installing addons is switched off (Settings > Install and update the addons Legwork comes with, or the connector's environment). Switch it on and restart your AI app, or get it from CurseForge (${url}).`;
  if (x.blocked) return `a folder with that name is in the AddOns folder, but it is made for another version of WoW, and Legwork doesn't touch what it didn't put there. If the player deletes that folder, Legwork installs the right one by itself.`;
  if (x.error) return `Legwork couldn't install it (${x.error}). It keeps trying while your AI app is open; or get it from CurseForge (${url}).`;
  return `Legwork installs it when your AI app starts; restart the app, then the game.`;
}

// ---------- settings: the player customises Legwork by asking ----------
// The switches are read from the addon's own list (Settings.lua, shipped next to this file), so the
// tool and the game can't drift apart. Changes go to the inbox; the addon applies them at the next
// load (Setup.lua) and says so in one chat line.
function switchList() {
  // In the bundle the addon sits next to this file; in the repository, one folder up.
  let src = '';
  for (const dir of [path.join(HERE, 'addon'), path.join(HERE, '..', 'addon')]) {
    try { src = fs.readFileSync(path.join(dir, 'Legwork', 'Settings.lua'), 'utf8'); break; } catch {}
  }
  if (!src) throw new Error("Legwork's list of switches is missing from this install. Ask the player to update Legwork (update_legwork).");
  const out = [];
  const from = src.indexOf('Set.LIST = {'); const to = from < 0 ? -1 : src.indexOf('\n}', from);
  const un = t => String(t || '').replace(/\\"/g, '"').replace(/\\n/g, ' ');
  // One entry per `{ key = "..."`; an entry may run over two lines.
  for (const part of (from < 0 ? '' : src.slice(from, to)).split(/\n\s*\{\s*(?=key = ")/).slice(1)) {
    const key = /^key = "(\w+)"/.exec(part); if (!key) continue;
    const label = /\blabel = "((?:[^"\\]|\\.)*)"/.exec(part); const help = /\bhelp = "((?:[^"\\]|\\.)*)"/.exec(part);
    out.push({ key: key[1], label: un(label?.[1]) || key[1], offByDefault: /\boff = true\b/.test(part), calmOff: /\bcalmoff = true\b/.test(part), help: un(help?.[1]) });
  }
  return out;
}
const KIT_DOES = {
  Polestar: 'shows your guide: the steps, the arrow, the map pins and the route line',
  Pathlab: 'finds the way to any spot you click; draws the way it finds to your guide\'s step, next to Polestar\'s line',
  DungeonNav: 'maps inside dungeons, with bosses and loot: the map key opens the map, Shift+M its see-through overlay',
  TacoTip: 'gear score and item level in tooltips when you point at a player; Legwork starts it with the rest of its extras off',
  LFGForever: 'finds groups; the Find a group button on a dungeon step opens it',
  OneForAll: 'ready-made chains for attunements, keys and class quests (Guide me builds from them), and its own in-game windows, such as the Dungeon tracker that opens inside a dungeon with the bosses and the dungeon\'s quests',
  QuestieDB: 'quest, NPC and drop data for every plan (data only; it shows nothing in game)',
};
server.registerTool('settings', {
  title: 'See or change Legwork\'s setup',
  description: 'How Legwork is set up for this player, and the way to change it when they ask ("stop selling my greys", "I don\'t want Polestar", "hide the minimap button", "too much on my screen", "repair for me", "I tank"). With no arguments: every switch with its state, the addons Legwork comes with and whether each is used, and who does each job in game right now (guide steps, arrow, route, dungeon maps, groups, flight times, selling, repairs). Pass set, use or role to change things. A change takes effect the next time the player presses Load my plan, and the game says what changed. Change only what the player asked for, and tell them what you changed.',
  inputSchema: {
    character: z.string().optional(),
    set: z.record(z.boolean()).optional().describe('Switches to turn on (true) or off (false), by key: { "selljunk": true, "minimap": false }. Keys come from this tool\'s own list.'),
    use: z.record(z.boolean()).optional().describe('Addons to use (true) or set to Not used (false), by folder: { "Polestar": false }. Not used hides it in Legwork, stops Legwork handing anything to it and stops installing it; nothing is deleted. true for an addon Legwork comes with that isn\'t in the AddOns folder installs it, at once.'),
    role: z.enum(ROLES).optional().describe('The role gear is rated for.'),
  },
}, wrap(async ({ character, set, use, role }) => {
  const s = ctx();
  const saved = readLegworkDB(s.game)?.db || {};
  const cur = saved.settings || {};
  const list = switchList();
  const byKey = new Map(list.map(e => [e.key, e]));
  const manifest = currentList(HERE);
  const folders = new Map(Object.values(manifest).map(c => [c.folder, c]));
  let ch = null; try { ch = loadCharacter(s.game, character); } catch {}
  const { inbox } = readInbox(s.p);
  const applied = saved.ui?.settingsId;
  const pending = inbox.settings && inbox.settings.id !== applied ? inbox.settings : null;

  let changed;
  if (set || use || role) {
    const next = { id: Math.max(Math.floor(Date.now() / 1000), Number(inbox.settings?.id || 0) + 1), set: { ...(pending?.set || {}) }, use: { ...(pending?.use || {}) }, role: role || pending?.role };
    changed = [];
    for (const [k, v] of Object.entries(set || {})) {
      const e = byKey.get(k);
      if (!e) throw new Error(`No switch called "${k}". The keys are: ${list.map(x => x.key).join(', ')}.`);
      next.set[k] = v; changed.push(`${e.label}: ${v ? 'on' : 'off'}`);
    }
    for (const [f, v] of Object.entries(use || {})) {
      if (!/^[\w!.-]{1,64}$/.test(f)) throw new Error(`"${f}" isn't an addon folder name.`);
      if (f === 'QuestieDB' || f === 'Legwork' || f === 'Legwork_Inbox') throw new Error(`${f} can't be set to Not used: every plan needs it.`);
      next.use[f] = v; changed.push(`${folders.get(f)?.name || f}: ${v ? 'used' : 'not used'}`);
    }
    // Used again, and not there: put it in now (the save file still says Not used until the next Sync).
    const missing = Object.entries(use || {}).filter(([f, v]) => v && folders.has(f) && !fs.existsSync(path.join(s.addonsDir, f))).map(([f]) => f);
    if (missing.length && kitGame) {
      for (const f of missing) kitBack[f] = Math.floor(Date.now() / 1000) + 1;
      setTimeout(async () => { while (kitBusy) await new Promise(r => setTimeout(r, 1000)); runKit(kitGame.game, kitGame.p); }, 0);
      changed.push(`${missing.map(f => folders.get(f).name || f).join(', ')}: being installed now. The player keeps this app open for a minute, then quits and starts the game`);
    }
    if (role) changed.push(`Gear role: ${role}`);
    if (!Object.keys(next.set).length) delete next.set;
    if (!Object.keys(next.use).length) delete next.use;
    if (!next.role) delete next.role;
    inbox.settings = next;
    writeInbox(s.p, inbox);
    appendLog(s.p, { e: 'settings', set: Object.keys(set || {}), use: Object.keys(use || {}), role });
  }
  const want = inbox.settings && inbox.settings.id !== applied ? inbox.settings : null;
  // Asking for calm puts the switches that follow it back in line, all but the ones asked for with it
  // (Set.FollowCalm in Settings.lua).
  const recalm = want?.set && 'calm' in want.set;
  const chosen = k => (want?.set && k in want.set ? want.set[k] : recalm && byKey.get(k)?.calmOff ? undefined : cur[k]);
  // The calm screen (on unless the player chose the full one) starts a few more switches off; the round
  // button stays for a player who has placed it (Set.On in Settings.lua says the same).
  const calm = chosen('calm') !== false;
  const startsOff = e => e.offByDefault || (calm && e.calmOff && !(e.key === 'floating' && saved.ui?.fbPoint));
  const state = e => { const v = chosen(e.key); return v === undefined ? !startsOff(e) : v !== false; };
  const un = unused(s);
  const setup = ch && saved.chars?.[ch.key]?.setup;
  const arr = v => (Array.isArray(v) ? v : Object.values(v || {}));
  return {
    changed: changed?.length ? changed : undefined,
    next: changed?.length ? 'Tell the player what you changed. It takes effect when they press Load my plan in the Legwork window (or right-click the orc icon); the game then says what changed. They can change it back by clicking the orc icon by the minimap.' : undefined,
    waiting: !changed && want ? 'Earlier changes are saved and take effect at the player\'s next loading screen.' : undefined,
    whoDoesWhat: setup ? arr(setup.who).map(w => `${w.job}: ${w.who}${w.note ? ` (${w.note})` : ''}`) : 'Not known yet: the player needs Legwork 0.24.0 in game and one press of Load my plan.',
    asOf: setup && ch ? ago(ch.time) : undefined,
    doneTwice: setup && arr(setup.twice).length ? arr(setup.twice) : undefined,
    addons: Object.values(manifest).map(c => ({ folder: c.folder, name: c.name, does: KIT_DOES[c.folder], inAddOnsFolder: fs.existsSync(path.join(s.addonsDir, c.folder)), whyNot: fs.existsSync(path.join(s.addonsDir, c.folder)) ? undefined : whyMissing(c.folder, c.page), used: !un.has(c.folder), inGame: setup?.addons?.[c.folder] })),
    alsoNotUsed: [...un].filter(f => !folders.has(f)),
    screen: calm ? 'calm: few windows and buttons; fullpolestar, travelpanel, addonbuttons, dungeonmap and floating are off unless the player ticked them. Switch calm off for everything, or the player clicks the orc icon in game and ticks what they want.' : 'full: every addon shows all it has, except what the player unticked. Switch calm on for a quieter screen, or the player clicks the orc icon in game.',
    gearRole: want?.role || cur.roles?.[ch?.key] || 'auto',
    switches: list.map(e => ({ key: e.key, label: e.label, on: state(e), default: startsOff(e) ? 'off' : 'on', what: short(e.help, 200) })),
    rules: 'Legwork never plays for the player. The helpers that act (selljunk, repair, autoquest) start off: turn one on only when the player asks for it. Other addons\' own options are theirs to change in game; say where: the addon opens from its tile in the Legwork window: Setup, then My addons.',
  };
}));

// The trial of plans without a loading screen: a message goes into the small live addons, and the button in
// game says how long it took to arrive.
function liveTest(s) {
  const made = ensureSlots(s.addonsDir);
  const { inbox } = readInbox(s.p);
  inbox.test = { t: Math.floor(Date.now() / 1000) };
  writeInbox(s.p, inbox);
  appendLog(s.p, { e: 'live_test', made: made || undefined });
  return {
    sent: true, needsRestart: made || undefined, soFar: liveSays(readLegworkDB(s.game)?.db),
    tellThePlayer: `${made ? 'Quit and start the game once first: the test needs a few small addons the game has not seen yet. Then ask me to test again. ' : ''}Click the orc icon, the Guides tab, then Load my plan. If a chat line says the test worked, plans now arrive without a loading screen. If you get a loading screen instead, it didn't work this time; nothing is lost.`,
  };
}

server.registerTool('ask_in_game', {
  title: 'Asking inside the game',
  description: 'The player can type a question in the game (orc icon, Ask) and gets the answer there, from their own Claude, ChatGPT or Gemini, on their own plan. This checks whether that works and sets it up. Use it when they ask to set it up, want another AI to answer there, when it doesn\'t answer, or when the game told them to.',
  inputSchema: {
    do: z.enum(['check', 'sign_in']).optional().describe('"check" (default), or "sign_in" to open the AI\'s sign-in page in their web browser when they asked for that'),
    with: z.enum(['auto', 'claude', 'chatgpt', 'gemini']).optional().describe('Who answers in the game from now on, when they asked for one. auto: the AI whose app is open'),
  },
}, wrap(async ({ do: what, with: who } = {}) => {
  const s = ctx();
  const made = ensureSlots(s.addonsDir) | ensureSignals(s.p);
  if (!talk) return { works: false, why: 'switched off with LEGWORK_TALK=0' };
  if (who) talk.setPick(who);
  if (what === 'sign_in') {
    const c = await talk.signIn(who), a = ANSWERERS[c.id];
    if (c.state === 'missing') return { opened: false, ...missingProgram(a) };
    return c.state === 'ready' ? { opened: false, tellThePlayer: `${a.name} is signed in already. Ask in the game.` } : { opened: true, tellThePlayer: `${a.name}'s sign-in page is opening in your web browser. Finish it there, then ask again in the game. That is once.` };
  }
  const t = await talk.status(), a = ANSWERERS[t.answers];
  const say = made ? 'Quit and start the game once: it has to see a few new files first. Then click the orc icon and type a question.'
    : t.state === 'signedOut' ? `One sign-in is missing. Shall I open ${a.name}'s sign-in page in your web browser?`
    : t.state === 'key' ? `${a.program} is signed in with an API key, which costs money for each question, so Legwork doesn't use it. Sign it in with your ${a.name} account, or pick another AI.`
    : `It is ready, and ${a.name} answers: click the orc icon in the game and type a question.`;
  return { answersWith: `${a.name}${t.with === 'auto' ? ' (picked by itself)' : ''}`, state: t.state, each: t.each, listening: t.listening || 'yes, through another window or AI app that also runs Legwork on this computer', needsRestart: made ? true : undefined, busyWith: t.busyWith,
    sinceThisAppStarted: { asked: t.asked, answered: t.answered, picturesRead: t.pictures, picturesDamaged: t.damaged || undefined, lastProblem: t.lastError || undefined },
    fromTheGame: readLegworkDB(s.game)?.db?.talk || 'nothing asked yet', ...(t.state === 'missing' && !made ? missingProgram(a) : { tellThePlayer: say }) };
}));
function missingProgram(a) {
  const line = process.platform === 'win32' ? a.install.windows : a.install.mac;
  return { tellThePlayer: `One thing is missing on this computer: ${a.missing}${a.name === 'Claude' ? '' : ` It is free to install; answers use your own ${a.name} account.`}`,
    installLine: line, runIn: process.platform === 'win32' ? 'PowerShell' : 'Terminal',
    next: `If you can run commands, ask the player for a yes, run installLine (it is ${a.program}'s own official installer), then call this with do: "sign_in". If you can't, give them the line and say where to paste it.` };
}

server.registerTool('doctor', {
  title: 'Check the setup',
  description: 'Checks the WoW folder, Questie data, both Legwork addon folders, versions, the plan backup and the latest character snapshots. Repairs what it safely can (restores lost plans, recreates the inbox folder). Use when anything fails. test: "live" sends a test message to try showing plans without a loading screen.',
  inputSchema: { test: z.enum(['live']).optional().describe('"live": the player asked to test live delivery') },
}, wrap(async ({ test } = {}) => {
  const a = recheck();
  if (test === 'live') return liveTest(ctx());
  const r = { connector: `Legwork connector ${VERSION}`, copies: copies({ took }), wowPathSetting: cfgPath || '(not set: looking in the usual install folders)',
    folderAccess: a.ok ? `ok: can read and save in ${a.game}` : `PROBLEM (${a.why}${a.code ? ` ${a.code}` : ''}${a.where ? ` at ${a.where}` : ''}, running as ${a.program})`,
    toolPermission: allowTools(clientApp), olderCopy: copiesNote() || undefined };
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
    r.plansWithoutLoadingScreen = ensureSlots(s.addonsDir) ? 'just set up: works after the game restarts once' : liveSays(readLegworkDB(s.game)?.db);
    if (talk) { const t = await talk.status(), n = ANSWERERS[t.answers]; r.askInGame = t.state === 'ready' ? `ready, ${n.name} answers${t.lastError ? `; last problem: ${t.lastError}` : ''}` : t.state === 'missing' ? `needs ${n.program} (call ask_in_game)` : `${n.name} needs one sign-in (call ask_in_game)`; }
    r.optionalAddons = Object.fromEntries(addonStatus(s.addonsDir).map(a => [a.name, a.installed ? `installed: ${a.adds}` : `not installed (adds ${a.adds})`]));
    // The guide sources, each found / loaded / failed.
    const ofa = oneForAll(s);
    r.oneForAll = s.ofaError ? `FAILED to read: ${s.ofaError}`
      : s.ofaOff ? 'not used (the player\'s choice in Legwork\'s Settings): Guide me builds from Questie\'s quest chains alone. Don\'t ask them to install it.'
      : !ofa ? `MISSING: ${whyMissing('OneForAll', OFA_URL)} Guide me builds from it.`
      : ofa.failed.length ? `loaded ${ofa.version}, but ${ofa.failed.length} file(s) failed: ${ofa.failed.join(', ')}`
      : `loaded ${ofa.version}: ${guideList(ofa, { faction: 'Horde', classFile: '' }, s.db).length}+ guides`;
    r.questie = r.questieData.startsWith('ok') ? `loaded (${r.questieData.slice(4)})` : r.questieData;
    const ps = polestarStatus(s.addonsDir);
    const off = [...unused(s)];
    if (off.length) r.notUsed = `${off.join(', ')}: the player set ${off.length > 1 ? 'these' : 'this'} to Not used in Legwork's Settings (in game). Don't ask them to install or switch on ${off.length > 1 ? 'any of them' : 'it'}.`;
    r.polestar = off.includes('Polestar') ? 'not used (the player\'s choice in Legwork\'s Settings): guides show on Legwork\'s own step card and arrow, and on its Guides tab.'
      : ps ? `installed ${ps.version}: Legwork's guides play in it` : `MISSING: ${whyMissing('Polestar', POLESTAR_URL)} Legwork's guides play in it.`;
    try {
      const ch = loadCharacter(s.game);
      const f = pricesFor(s, ch).freshness();
      r.prices = f.ok ? f.text + (f.stale ? ' OLD: do a full Auctionator scan.' : '') : f.text;
    } catch {}
    const pl = pole(s);
    r.itemStats = pl ? `Polestar item data: ${pl.size} items` : 'from the game only (items are looked up after each loading screen)';
    const lw = readLegworkDB(s.game);
    r.snapshots = lw ? Object.fromEntries(Object.entries(lw.db.chars || {}).map(([k, c]) => [k, `level ${c.level}, ${ago(c.time)}, addon ${c.addonVersion || 'before 0.3.0'}`])) : 'none yet: log in and press Load my plan once';
    // Only the character played last says which addon runs now: an alt keeps the version it was last played with (#5).
    const played = lw ? (lw.db.chars || {})[lw.db.lastChar] || Object.values(lw.db.chars || {}).sort((a, b) => (b.time || 0) - (a.time || 0))[0] : null;
    const synced = played?.addonVersion ? [played.addonVersion] : [];
    const mism = [toc && toc !== VERSION ? `addon folder is ${toc}` : null, ...new Set(synced.filter(v => v !== VERSION).map(v => `last save came from addon ${v}`))].filter(Boolean);
    const up = await updateCheck(s);
    r.updates = up.off ? 'update check switched off' : up.error ? up.error : up.text || 'not checked yet';
    r.versions = mism.length ? `MISMATCH with connector ${VERSION}: ${mism.join('; ')}. ${toc === VERSION ? 'The new addon is in its folder: the player restarts the game once. (If they did since, one loading screen brings a fresh save.)' : 'Legwork puts the matching addon in by itself; then the player restarts the game once. If it stays, restart this app, then the game.'}` : `all ${VERSION}`;
    const ib = readInbox(s.p);
    if (ib.restored) r.restored = 'Saved plans were missing from the game folder; restored them from the backup.';
    r.plans = Object.fromEntries(Object.entries(ib.inbox.plans || {}).map(([k, v]) => [k, (Array.isArray(v) ? v : Object.values(v)).map(p => p.goal)]));
    r.planBackup = fs.existsSync(s.p.mirror) ? 'ok (WTF/Legwork-plans.json)' : 'none yet (made on the next save)';
    if (companions) r.partnerAddons = addonStates();
    if (s.addon) r.addonFiles = addonNote() || (s.addon.upToDate ? `Legwork addon ${s.addon.installed} in the game folder matches this connector.` : s.addon.skipped);
  } catch (e) { r.problem = String(e.message || e); }
  return r;
}));

server.registerPrompt('connect', {
  title: 'Connect Legwork to my game',
  description: 'Check that Legwork can reach my game, and tell me what to switch on.',
}, () => ({ messages: [{ role: 'user', content: { type: 'text', text: 'Connect Legwork to my game: call connect_game and tell me, step by step, what I need to switch on.' } }] }));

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
}, () => ({ messages: [{ role: 'user', content: { type: 'text', text: 'What should my character do next, from exactly where I am? Call from_here, start your answer with where I stand, hand in any finished quests on the way, suggest one goal from what I can pick up now, and save it as a Legwork plan.' } }] }));

server.registerPrompt('check', {
  title: 'Answer what I asked in game',
  description: 'Answer what I asked in the Legwork window in game.',
}, () => ({ messages: [{ role: 'user', content: { type: 'text', text: 'I asked for a guide in the Legwork window in game. Call get_character and deal with everything under askedInGame (each names the tool to call), then tell me to press Load my plan.' } }] }));

server.registerPrompt('rotation', {
  title: 'Review my rotation',
  description: 'Review my last fight from the combat log and tell me what to change.',
}, () => ({ messages: [{ role: 'user', content: { type: 'text', text: 'Review my rotation in my last fight: call combat_review, then, for my role, give me the three changes that would help most, each tied to a number from the review, and one thing I did well.' } }] }));

server.registerPrompt('gear', {
  title: 'Find my gear upgrades',
  description: 'The best upgrades I can get soon and how to get them, saved as a plan.',
}, () => ({ messages: [{ role: 'user', content: { type: 'text', text: 'Find my best gear upgrades: call gear_upgrades, tell me the top five in a short list (slot, item, how to get it), then save them as a Legwork plan.' } }] }));

server.registerPrompt('research', {
  title: 'Research a bigger goal',
  description: 'Pre-BiS gear, a reputation, a profession or several goals in one trip: researched first, then saved as a plan.',
  argsSchema: { goal: z.string().describe('What you want, e.g. "pre-BiS for my hunter"') },
}, ({ goal }) => ({ messages: [{ role: 'user', content: { type: 'text', text: `I want this for my character: ${goal}. Call research_brief first and answer its questions with the tools it names (and WoW Forever pages where the tools don't know). Then build the plan with plan_from_quests, pass brief_id and your sources, fix whatever the review sends back, and tell me where the steps came from and what you couldn't verify.` } }] }));

server.registerPrompt('gold', {
  title: 'Make gold',
  description: 'What to sell, gather, farm or craft for gold, from my own auction prices.',
}, () => ({ messages: [{ role: 'user', content: { type: 'text', text: 'How should I make gold right now? Call gold_plan, tell me how fresh the prices are, the best two or three options for my character, and save the best gathering route as a Legwork plan if there is one.' } }] }));

server.registerPrompt('dungeon', {
  title: 'Brief me on a dungeon',
  description: 'Quests to grab first, boss order, loot for me, then save it as a plan.',
  argsSchema: { dungeon: z.string() },
}, ({ dungeon }) => ({ messages: [{ role: 'user', content: { type: 'text', text: `Brief me on ${dungeon}: call dungeon_brief, tell me the level fit, which quests to grab first, the boss order and which drops are upgrades for me, then save it as a Legwork plan.` } }] }));

// The AI app's name goes into the inbox, so the game can name it ("ask Claude instead").
const APP_NAMES = [[/claude/i, 'Claude'], [/chatgpt|openai/i, 'ChatGPT'], [/codex/i, 'Codex'], [/antigravity/i, 'Antigravity'], [/gemini/i, 'Gemini'], [/cursor/i, 'Cursor'], [/vs ?code|copilot/i, 'VS Code'], [/devin|windsurf|cascade/i, 'Devin'], [/lm ?studio/i, 'LM Studio']];
let watcher = null;
server.server.oninitialized = () => {
  if (process.env.LEGWORK_ANSWERING) return; // started by a program that is answering a question from the game
  try { markGood(VERSION); } catch {}
  setTimeout(() => startGuideWatch(), 1500);
  try {
    const name = server.server.getClientVersion()?.name || '';
    clientApp = appOf(name);
    const app = APP_NAMES.find(([re]) => re.test(name))?.[1];
    if (!app) return;
    inboxMeta.app = app;
    const s = ctx();
    const { inbox } = readInbox(s.p);
    if (inbox.legwork?.app !== app) writeInbox(s.p, inbox);
  } catch {}
};

// Guide me in game: when the save file changes (the player pressed Sync), run the guide tool for a new ask.
// No AI and no other program; the plan shows after the player's next Sync.
function startGuideWatch() {
  if (watcher) return;
  // Questie not installed yet: look again every minute, so installing it needs no app restart.
  let s; try { s = ctx(); } catch { setTimeout(() => { if (!quiet) startGuideWatch(); }, 60000).unref?.(); return; }
  watcher = createGuideWatch({
    readDB: () => readLegworkDB(s.game),
    loadCharacter: () => loadCharacter(s.game),
    readInbox: () => readInbox(s.p).inbox,
    callTool, appName: () => inboxMeta.app,
    reportError: (ch, kind, err) => {
      const { inbox } = readInbox(s.p);
      const old = inbox.reports?.[ch.key]?.[kind] || {};
      putReport(s, ch.key, kind, { title: old.title || 'Guide', sub: old.sub || '', rows: old.rows || [], tips: old.tips, err });
    },
    lockFile: path.join(path.dirname(s.p.mirror), 'Legwork-guide.lock'),
    log: o => appendLog(s.p, o),
  });
  const tick = force => watcher.check(force).then(r => { if (!r?.unchanged && !r?.busy) noteSession(loadCharacter(s.game)); }).catch(() => {});
  tick(true); // asks made while the app was closed
  every(() => tick(false), 3000);
}

// At startup, before the player starts the game: make the inbox addon (a new addon folder needs a
// restart), put back plans an update or reinstall lost, and install the addon that came with this version.
// Works before Questie is installed too: then only the addon and the inbox go in, and the rest waits.
// The addons Legwork comes with that the player doesn't have yet, in the background. Each one is noted in the
// inbox as it lands, so the game can say where it stands. A download that failed is tried again while the AI
// app stays open.
const RETRY = [60, 300, 900, 1800]; // seconds
let kitBusy = false, kitTries = 0, kitRetry = null, kitGame = null;
const kitBack = {}; // asked back through the settings tool: { folder: when }
function kitNews(p) {
  const m = currentList(HERE);
  const kit = kitState(m, companions || {});
  // The copies Legwork put in: the game says "restart once" for any it hasn't loaded yet, or runs an older version of.
  const mine = Object.entries(companions || {}).filter(([k, x]) => m[k] && (x.installed || (x.present && x.ours)));
  const installed = mine.length ? mine.map(([k, x]) => ({ folder: m[k].folder, name: m[k].name || k, version: x.installed || x.present })) : undefined;
  if (JSON.stringify([kit, installed]) === JSON.stringify([inboxMeta.kit, inboxMeta.installed])) return;
  inboxMeta.kit = kit; inboxMeta.installed = installed;
  try { const { inbox } = readInbox(p); writeInbox(p, inbox); } catch {}
}
let kitAll = Promise.resolve(); // the whole round, the extra addons too
function runKit(game, p, now) {
  if (kitBusy) return installing;
  kitBusy = true;
  clearTimeout(kitRetry);
  let done; kitAll = new Promise(r => { done = r; });
  const end = () => { kitBusy = false; done(); };
  // What the authors have released since: asked for every few hours, at once when the player asks or a download failed.
  return freshList(HERE, { force: now || kitTries > 0 }).then(m => kitRound(game, p, m, end)).catch(end);
}
function kitRound(game, p, manifest, end) {
  const before = companions || {};
  let wanted = true;
  try { wanted = (readLegworkDB(game)?.db?.settings || {}).companions !== false; } catch {}
  const back = { ...askedBack(game), ...kitBack };
  let need = Object.values(manifest).filter(c => c.required).length;
  return new Promise(ready => {
    const each = (k, x) => {
      // "Just installed" stays said until the app closes, also after a second look.
      companions = { ...companions, [k]: x.present && !x.off && !x.blocked && before[k]?.installed ? before[k] : x };
      if (x.installed || x.error) appendLog(p, { e: 'companion', addon: k, ...x });
      kitNews(p);
      if (manifest[k]?.required && --need === 0) ready(); // a question can be answered now: the rest is extra
    };
    installCompanions(p.addons, { manifest, enabled: wanted && !process.env.LEGWORK_NO_UPDATE_CHECK, localDir: path.join(HERE, 'companions'), skip: notUsed(game), back, onEach: each }).then(r => {
      companions = companions || {};
      if (!Object.values(r).some(x => x.error)) { kitTries = 0; return; }
      const wait = RETRY[Math.min(kitTries++, RETRY.length - 1)];
      kitRetry = setTimeout(() => runKit(game, p), wait * 1000); kitRetry.unref?.();
    }).catch(() => {}).finally(() => { end(); ready(); });
  });
}
function startKit(game, p) {
  kitGame = { game, p };
  installing = runKit(game, p);
  // Kept complete while the AI app is open: a folder that went missing goes back in within seconds, and after
  // every Sync (and every ten minutes) each addon is looked over again, so what the player switched back on in
  // game, or a copy that lost files, needs no restart of the app.
  let at = findSavedVariables(game)?.mtime, last = Date.now();
  every(() => {
    try {
      if (kitBusy) return;
      const m = currentList(HERE);
      const lost = Object.entries(companions || {}).some(([k, x]) => m[k] && (x.installed || x.present) && !fs.existsSync(path.join(p.addons, m[k].folder)));
      const now = findSavedVariables(game)?.mtime;
      if (!lost && now === at && Date.now() - last < 600000) return;
      at = now; last = Date.now();
      runKit(game, p);
    } catch {}
  }, 5000);
}
// Questions typed in the game: the player's own AI answers them with these same tools, reached on this computer only.
const NOT_IN_GAME = new Set(['connect_game', 'update_legwork', 'feedback_report', 'doctor', 'ask_in_game', 'archive_plan', 'forget']);
let localMcp = null;
function localTools() {
  const tools = new Map([...TOOLS].filter(([n]) => !NOT_IN_GAME.has(n)).map(([n, { cfg, handler }]) => [n, { cfg, handler: async a => {
    const r = await handler(a);
    return r?.isError || !RULES[n] ? r : { ...r, content: [...(r.content || []), { type: 'text', text: `How to use this: ${RULES[n]}` }] };
  } }]));
  return (localMcp = localMcp || startLocalMcp({ tools, version: VERSION }));
}
function startTalk(game, p) {
  if (talk || process.env.LEGWORK_TALK === '0' || process.env.LEGWORK_ANSWERING) return;
  talk = createTalk({ p, callTool, mcp: localTools, readInbox: () => readInbox(p).inbox, writeInbox: i => writeInbox(p, i), log: o => appendLog(p, o),
    savedAt: () => findSavedVariables(game)?.mtime, pending: () => readLegworkDB(game)?.db?.ask?.text || null, appName: () => clientApp });
  talk.start();
}
let broughtIn = false;
function bringIn() {
  if (broughtIn) return;
  broughtIn = true;
  try {
    let s = null; try { s = ctx(); } catch {}
    const game = s ? s.game : findForeverDir(cfgPath);
    if (game) {
      const p = s ? s.p : paths(game);
      ensureInboxAddon(p);
      try { ensureSlots(p.addons); ensureSignals(p); } catch {}
      try { inboxMeta.logbook = logbook.known() || undefined; } catch {}
      startTalk(game, p);
      readInbox(p); // restores lost plans from the backup
      const a = installAddon(p, path.join(HERE, 'addon'));
      if (s) s.addon = a;
      if (a.updated) {
        inboxMeta.addonUpdated = a.to;
        const { inbox } = readInbox(p); writeInbox(p, inbox);
        appendLog(p, { e: 'addon_installed', from: a.from, to: a.to });
      }
      // The newest Legwork that runs has the last word on what the game is told: looked at when the file changes.
      let seen = null;
      const settle = () => { try { const now = stampOf(p.inbox); if (now === seen) return; if (outdated(p)) writeInbox(p, readInbox(p).inbox); seen = stampOf(p.inbox); } catch {} };
      settle();
      every(settle, Number(process.env.LEGWORK_FOLLOW_MS) || 60000);
      startKit(game, p);
      updateCheck({ game, p });
      // The AI app can stay open for days: look again (the check itself runs once a day).
      every(() => { try { updateCheck({ game, p }); } catch {} }, 6 * 3600 * 1000);
      // The logbook (logbook.mjs): only after the game has told the player so. At the start, then every 20 minutes.
      const post = async () => {
        try {
          const open = !!(await logbook.address());
          if (open !== !!inboxMeta.logbook) { inboxMeta.logbook = open || undefined; const { inbox } = readInbox(p); if (!!inbox.legwork?.logbook !== open) writeInbox(p, inbox); }
          if (open) await logbook.send({ game, p, plansFor: k => plansOf(readInbox(p).inbox, k) });
        } catch {}
      };
      setTimeout(() => { if (!quiet) post(); }, 20000).unref?.();
      every(post, 20 * 60000);
      // Every window and AI app runs its own Legwork: when one of them has updated, the others follow within a minute.
      every(() => { try { const v = moving ? null : newerHere(VERSION); if (v) moveTo(v); } catch {} }, Number(process.env.LEGWORK_FOLLOW_MS) || 60000);
    }
  } catch { broughtIn = false; } // tried again at the next look (recheck)
}
await openLine();
took = takeOver(server);
if (access.ok) bringIn();
else {
  // Look again by itself, so nothing has to be restarted once the player has said yes.
  const again = every(() => { if (recheck().ok) clearInterval(again); }, 20000);
}
