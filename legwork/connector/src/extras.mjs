// Extra Questie data read at runtime from the player's own install (never shipped with Legwork):
// drop rates for quest items, and the per-faction quest corrections Questie applies in game.
import fs from 'fs';
import path from 'path';
import { parseAssignments } from './lua.mjs';

function readIf(p) { try { return fs.readFileSync(p, 'utf8'); } catch { return ''; } }

// support/Forever/DropTables/classicItemDrops.lua: wowheadData = [[return { [item] = { [npc] = percent } }]]
export function loadDropRates(questieDbDir) {
  const text = readIf(path.join(questieDbDir, 'support', 'Forever', 'DropTables', 'classicItemDrops.lua'))
    || readIf(path.join(questieDbDir, 'support', 'DropTables', 'classicItemDrops.lua'));
  const rates = new Map();
  let item = null;
  for (const line of text.split(/\r?\n/)) {
    let m = /^\s*\[(\d+)\]\s*=\s*\{/.exec(line);
    // wowhead rates come first in the file; cmangos rates only fill items wowhead lacks.
    if (m) { item = rates.has(+m[1]) ? null : new Map(); if (item) rates.set(+m[1], item); continue; }
    m = /^\s*\[(\d+)\]\s*=\s*([\d.]+),?/.exec(line);
    if (m && item) item.set(+m[1], +m[2]);
    else if (/^\s*\},?\s*$/.test(line)) item = null;
  }
  return { size: rates.size, rate: (itemId, npcId) => rates.get(Number(itemId))?.get(Number(npcId)) };
}

// Questie's faction-specific quest corrections, only the fields the planner uses.
const KEYS = new Set(['startedBy', 'finishedBy', 'preQuestSingle', 'preQuestGroup', 'requiredRaces', 'requiredClasses', 'exclusiveTo']);
const FILES = [
  ['src', 'corrections', 'Forever', 'legacy', 'classicQuestFixes.lua'],
  ['src', 'corrections', 'Forever', 'traces', 'foreverQuestDynamicTraces.lua'],
  ['src', 'corrections', 'Forever', 'foreverQuestFixes.lua'], // hand-written fixes win
];
export function loadFactionFixes(questieDbDir) {
  const out = { Horde: new Map(), Alliance: new Map() };
  let count = 0;
  for (const f of FILES) {
    const text = readIf(path.join(questieDbDir, ...f));
    if (!text) continue;
    const h = text.indexOf('local questFixesHorde = {');
    const a = text.indexOf('local questFixesAlliance = {');
    if (h < 0 || a < 0) continue;
    const end = text.indexOf('UnitFactionGroup', a);
    for (const [faction, body] of [['Horde', text.slice(h, a)], ['Alliance', text.slice(a, end < 0 ? undefined : end)]]) {
      let id = null;
      for (const line of body.split(/\r?\n/)) {
        let m = /^\s*\[(\d+)\]\s*=\s*\{/.exec(line);
        if (m) { id = +m[1]; continue; }
        m = /^\s*\[questKeys\.(\w+)\]\s*=\s*(.+?),?\s*(--.*)?$/.exec(line);
        if (!m || id == null || !KEYS.has(m[1])) continue;
        let v;
        try { v = parseAssignments('v = ' + m[2].replace(/,\s*$/, '')).v; } catch { continue; }
        const map = out[faction];
        map.set(id, { ...(map.get(id) || {}), [m[1]]: v });
        count++;
      }
    }
  }
  out.count = count;
  return out;
}

// Lua tables with keys 1..n come back as arrays.
function luaEntries(v) { return Array.isArray(v) ? v.map((x, i) => [String(i + 1), x]) : Object.entries(v || {}); }

// RestedXP Guides keeps a table of flight times for Forever. If the player has it installed, read it
// from their own install (nothing of it is copied into Legwork). Returns { Horde: { "from>to": secs }, Alliance: {...} }.
export function loadRxpFlightTimes(addonsDir) {
  const file = path.join(addonsDir, 'RXPGuides', 'DB', 'forever', 'flightData.lua');
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch { return null; }
  const at = text.indexOf('addon.FPDB');
  if (at < 0) return null;
  let parsed;
  try { parsed = parseAssignments(text.slice(at).replace('addon.FPDB', 'FPDB')).FPDB; } catch { return null; }
  const out = {};
  let n = 0;
  for (const fac of ['Horde', 'Alliance']) {
    out[fac] = {};
    for (const [src, dests] of luaEntries(parsed?.[fac])) {
      for (const [dst, secs] of luaEntries(dests)) {
        if (dst === 'name' || typeof secs !== 'number') continue;
        out[fac][`${src}>${dst}`] = secs; n++;
      }
    }
  }
  return n ? Object.assign(out, { size: n }) : null;
}
