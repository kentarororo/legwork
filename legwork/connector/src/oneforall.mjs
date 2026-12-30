// Reads OneForAll's guide data from the player's own install, at runtime. Nothing from OneForAll is
// bundled with Legwork (OneForAll is GPL-3).
//
// OneForAll keeps its data in Lua files that fill a table private to the addon (local _, FLT = ...),
// so in game no other addon can read it. Here the data files run in a Lua VM (fengari) with a small
// stub for the two WoW functions they touch, and the tables Legwork needs are copied out.
//
// The files come from the player's AddOns folder, so the VM is a sandbox: only the base, string,
// table and math libraries (no os, io, package or debug), no way to load more code (dofile,
// loadfile, load, loadstring and require are removed), text chunks only (no bytecode), and a cap on
// how many instructions the files may run.
import fs from 'fs';
import path from 'path';
import fengari from 'fengari';

const { lua, lauxlib, lualib, to_luastring, to_jsstring } = fengari;

// The tables Legwork uses. Everything else OneForAll has (art, maps, gear lists) is left in the VM.
export const OFA_KEYS = ['DUNGEON_KEYS', 'QUEST_PREREQ_CHAINS', 'QUEST_PREREQ_DETAILS', 'CLASS_QUESTS', 'SPECIAL_QUESTS', 'ATTUNE_PRE', 'QUEST_MISSABLE'];

const PRELUDE = `
dofile, loadfile, load, loadstring, require, collectgarbage = nil, nil, nil, nil, nil, nil
if string then string.dump = nil end
GetLocale = function() return "enUS" end
CreateFrame = function() return setmetatable({}, { __index = function() return function() end end }) end
unpack = unpack or table.unpack
`;

export function findOneForAll(addonsDir) {
  const dir = path.join(addonsDir || '', 'OneForAll');
  let toc;
  try { toc = fs.readdirSync(dir).find(f => /^OneForAll(_Forever)?\.toc$/i.test(f)); } catch { return null; }
  return toc ? { dir, toc: path.join(dir, toc) } : null;
}

// Copies a Lua value at the top of the stack into JS: arrays for 1..n tables, objects otherwise. Functions are dropped.
function toJS(L, idx, depth = 0) {
  const t = lua.lua_type(L, idx);
  if (t === lua.LUA_TNUMBER) return lua.lua_tonumber(L, idx);
  if (t === lua.LUA_TSTRING) return to_jsstring(lua.lua_tostring(L, idx));
  if (t === lua.LUA_TBOOLEAN) return lua.lua_toboolean(L, idx);
  if (t !== lua.LUA_TTABLE || depth > 12) return undefined;
  const abs = lua.lua_absindex(L, idx);
  const out = new Map();
  lua.lua_pushnil(L);
  while (lua.lua_next(L, abs) !== 0) {
    const kt = lua.lua_type(L, -2);
    const k = kt === lua.LUA_TNUMBER ? lua.lua_tonumber(L, -2) : kt === lua.LUA_TSTRING ? to_jsstring(lua.lua_tostring(L, -2)) : null;
    if (k !== null) { const v = toJS(L, -1, depth + 1); if (v !== undefined) out.set(k, v); }
    lua.lua_pop(L, 1);
  }
  const n = out.size;
  let isArr = n > 0;
  for (let i = 1; i <= n && isArr; i++) if (!out.has(i)) isArr = false;
  if (isArr) return Array.from({ length: n }, (_, i) => out.get(i + 1));
  return Object.fromEntries(out);
}

// Which files to run: the data files in the .toc's own order, and the dungeon registry they add to.
function dataFiles(found) {
  const lines = fs.readFileSync(found.toc, 'utf8').split(/\r?\n/).map(l => l.trim()).filter(l => l && !l.startsWith('#'));
  return lines.map(l => l.replace(/\\/g, '/')).filter(l => /\.lua$/i.test(l) && (/^Data\//i.test(l) || /^DungeonRegistry\.lua$/i.test(l)));
}

// Every data file together may run this many Lua instructions (OneForAll 6.8.1 needs about 2 million).
export const MAX_INSTRUCTIONS = 50_000_000;
const STEP = 100_000;

function sandbox() {
  const L = lauxlib.luaL_newstate();
  for (const [name, open] of [['_G', lualib.luaopen_base], ['string', lualib.luaopen_string], ['table', lualib.luaopen_table], ['math', lualib.luaopen_math]]) {
    lauxlib.luaL_requiref(L, to_luastring(name), open, 1);
    lua.lua_pop(L, 1);
  }
  let used = 0;
  lua.lua_sethook(L, (L2) => {
    used += STEP;
    if (used > MAX_INSTRUCTIONS) lauxlib.luaL_error(L2, to_luastring('OneForAll data ran too long'));
  }, lua.LUA_MASKCOUNT, STEP);
  if (lauxlib.luaL_dostring(L, to_luastring(PRELUDE)) !== lua.LUA_OK) throw new Error('OneForAll sandbox failed to start');
  return L;
}

const nameKey = s => String(s || '').toLowerCase().replace(/^the /, '').replace(/[^a-z0-9]/g, '');
// Each dungeon's bosses in OneForAll's order: names, npc ids, what they drop, and which are rare or optional.
function slimBosses(reg) {
  const out = new Map();
  if (!reg || typeof reg !== 'object') return out;
  for (const [name, d] of Object.entries(reg)) {
    if (!Array.isArray(d?.bosses)) continue;
    const bosses = d.bosses.filter(b => b && typeof b.name === 'string').map(b => ({
      name: b.name, id: Number(b.npcID) || undefined, extra: !!(b.rare || b.optional) || undefined,
      side: typeof b.factionOnly === 'string' ? b.factionOnly : undefined,
      drops: Array.isArray(b.loot) ? b.loot.map(l => Number(Array.isArray(l) ? l[0] : l?.[1])).filter(Boolean) : [],
    }));
    const lv = /(\d+)\s*-\s*(\d+)/.exec(String(d.level || ''));
    if (bosses.length) out.set(nameKey(name), { name, min: lv ? +lv[1] : undefined, max: lv ? +lv[2] : undefined, bosses });
  }
  return out;
}
// The boss list of one dungeon, or null when OneForAll isn't there or doesn't have it.
export const bossListFrom = (ofa, dungeon) => ofa?.bosses?.get(nameKey(dungeon)) || null;

const cache = new Map();
export function loadOneForAll(addonsDir, { keys = OFA_KEYS } = {}) {
  const found = findOneForAll(addonsDir);
  if (!found) return null;
  const mtime = fs.statSync(found.toc).mtimeMs;
  const hit = cache.get(found.dir);
  if (hit && hit.mtime === mtime) return hit.value;
  const version = (/^##\s*Version:\s*(.+)$/m.exec(fs.readFileSync(found.toc, 'utf8')) || [])[1]?.trim() || '?';
  const L = sandbox();
  lua.lua_newtable(L); lua.lua_setglobal(L, to_luastring('__FLT'));
  const failed = [];
  for (const rel of dataFiles(found)) {
    let src; try { src = fs.readFileSync(path.join(found.dir, rel)); } catch { failed.push(rel); continue; }
    if (lauxlib.luaL_loadbufferx(L, src, src.length, to_luastring('@' + rel), to_luastring('t')) !== lua.LUA_OK) { failed.push(rel); lua.lua_pop(L, 1); continue; }
    lua.lua_pushstring(L, to_luastring('OneForAll'));
    lua.lua_getglobal(L, to_luastring('__FLT'));
    if (lua.lua_pcall(L, 2, 0, 0) !== lua.LUA_OK) { failed.push(rel); lua.lua_pop(L, 1); }
  }
  const data = {};
  lua.lua_getglobal(L, to_luastring('__FLT'));
  for (const k of keys) { lua.lua_getfield(L, -1, to_luastring(k)); data[k] = toJS(L, -1); lua.lua_pop(L, 1); }
  lua.lua_getfield(L, -1, to_luastring('DUNGEON_REGISTRY'));
  const bosses = slimBosses(toJS(L, -1));
  lua.lua_pop(L, 2);
  const value = { version, dir: found.dir, data, bosses, failed };
  cache.set(found.dir, { mtime, value });
  return value;
}
