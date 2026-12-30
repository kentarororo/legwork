// Finds the WoW Forever install and reads the Legwork snapshot (SavedVariables) for a character.
import fs from 'fs';
import os from 'os';
import path from 'path';
import { parseAssignments } from './lua.mjs';

const TOC = path.join('Interface', 'AddOns', 'QuestieDB', 'QuestieDB_Forever.toc');

// Where World of Warcraft usually lives, per platform.
export function defaultWowPaths(platform = process.platform) {
  if (platform === 'darwin') return ['/Applications/World of Warcraft', path.join(os.homedir(), 'Applications', 'World of Warcraft'), '/Applications/Games/World of Warcraft'];
  if (platform === 'win32') {
    const out = [];
    for (const d of 'CDEFG') for (const f of ['Program Files (x86)\\', 'Program Files\\', '', 'Games\\', 'Battle.net\\', 'Blizzard\\']) out.push(`${d}:\\${f}World of Warcraft`);
    return out;
  }
  return [];
}

// The setting can arrive empty or as an unfilled "${user_config.wow_path}" template.
export function cleanSetting(v) { const s = String(v || '').trim(); return !s || s.includes('${') ? '' : s; }

// The game folder a path points into: its Interface, Interface/AddOns or WTF folder was picked instead of
// the game's own. Any other folder has nothing to do with the ones above it (a test folder in Downloads
// must never lead to an Interface folder that happens to lie in Downloads).
export function above(p) {
  const parent = path.dirname(p), name = path.basename(p).toLowerCase();
  if (name === 'interface' || name === 'wtf') return parent;
  if (name === 'addons' && path.basename(parent).toLowerCase() === 'interface') return path.dirname(parent);
  return null;
}
// The Forever folder at or in a folder, by its name; nothing is made.
export function foreverAt(folder) {
  const p = path.resolve(folder);
  for (const d of [p, path.join(p, '_forever_'), above(p)]) {
    try { if (d && /forever/i.test(path.basename(d)) && fs.statSync(d).isDirectory()) return d; } catch {}
  }
  return null;
}

function searchFrom(wowPath) {
  const p = path.resolve(wowPath);
  for (const c of [p, above(p)]) if (c && fs.existsSync(path.join(c, TOC))) return c;
  // Only look inside the folder itself for flavor folders (_forever_, _classic_...). Looking inside
  // its parents could pick up an unrelated install next to a wrong setting.
  for (const c of [p]) {
    let kids = []; try { kids = fs.readdirSync(c, { withFileTypes: true }).filter(d => d.isDirectory()); } catch {}
    // Prefer _forever_ when several flavors are installed.
    kids.sort((a, b) => (b.name.includes('forever') ? 1 : 0) - (a.name.includes('forever') ? 1 : 0));
    for (const d of kids) if (fs.existsSync(path.join(c, d.name, TOC))) return path.join(c, d.name);
  }
  return null;
}

// The flavor folder is the one that holds Interface/AddOns/QuestieDB/QuestieDB_Forever.toc.
// Tries the setting first, then the usual install folders for this computer. A setting with Forever in it is
// the player's choice, also before QuestieDB is there (every first install): no other folder is looked at then.
export function findGameDir(wowPath, { platform = process.platform, defaults } = {}) {
  const setting = cleanSetting(wowPath);
  const tried = [];
  for (const c of [setting, ...(defaults || defaultWowPaths(platform))].filter(Boolean)) {
    tried.push(c);
    const hit = searchFrom(c);
    if (hit) return hit;
    if (c === setting && foreverAt(c)) break;
  }
  throw new Error(`Couldn't find Questie's Forever database (looked in: ${tried.length > 4 ? `${tried.slice(0, 3).join('; ')} and ${tried.length - 3} other usual places` : tried.join('; ') || 'nothing set'}). Legwork installs QuestieDB by itself when it can find the game: set your World of Warcraft folder in the Legwork extension settings if the game isn't in the usual place, then restart your AI app.`);
}

// The Forever folder even before Questie is installed, so a first install can put the Legwork addon in
// place straight away: the Questie folder if there is one, else a _forever_ folder (its AddOns folder is
// made if the game hasn't made it yet). Returns null when there's no Forever install to be found.
export function findForeverDir(wowPath, { platform = process.platform, defaults } = {}) {
  try { return findGameDir(wowPath, { platform, defaults }); } catch {}
  const setting = cleanSetting(wowPath);
  for (const c of [setting, ...(defaults || defaultWowPaths(platform))].filter(Boolean)) {
    const d = foreverAt(c);
    if (d) try { fs.mkdirSync(path.join(d, 'Interface', 'AddOns'), { recursive: true }); return d; } catch { if (c === setting) return null; }
  }
  return null;
}

export function paths(gameDir) {
  return {
    game: gameDir,
    questieDb: path.join(gameDir, 'Interface', 'AddOns', 'QuestieDB'),
    toc: path.join(gameDir, TOC),
    legwork: path.join(gameDir, 'Interface', 'AddOns', 'Legwork'),
    inboxDir: path.join(gameDir, 'Interface', 'AddOns', 'Legwork_Inbox'),
    inbox: path.join(gameDir, 'Interface', 'AddOns', 'Legwork_Inbox', 'Inbox.lua'),
    addons: path.join(gameDir, 'Interface', 'AddOns'),
    // Backup of every saved plan, outside AddOns so reinstalling the addon can't wipe it.
    mirror: path.join(gameDir, 'WTF', 'Legwork-plans.json'),
  };
}

// Account-wide SavedVariables/Legwork.lua; the newest one wins if there are several accounts.
export function findSavedVariables(gameDir) {
  const acc = path.join(gameDir, 'WTF', 'Account');
  let best = null;
  let accounts = []; try { accounts = fs.readdirSync(acc); } catch {}
  for (const a of accounts) {
    const f = path.join(acc, a, 'SavedVariables', 'Legwork.lua');
    try { const st = fs.statSync(f); if (!best || st.mtimeMs > best.mtime) best = { file: f, mtime: st.mtimeMs }; } catch {}
  }
  return best;
}

export function readLegworkDB(gameDir) {
  const sv = findSavedVariables(gameDir);
  if (!sv) return null;
  const vars = parseAssignments(fs.readFileSync(sv.file, 'utf8'));
  return { db: vars.LegworkDB || {}, file: sv.file, mtime: sv.mtime };
}

// Addon folders the player set to Not used in Legwork's Settings (LegworkDB.settings.unlinked): Legwork
// neither installs them, nor builds from them, nor asks for them. Empty when nothing is saved yet.
export function notUsed(gameDir) {
  try {
    const u = readLegworkDB(gameDir)?.db?.settings?.unlinked;
    if (!u || typeof u !== 'object') return [];
    return Object.entries(u).filter(([k, v]) => v === true && typeof k === 'string' && /^[\w!.-]{1,64}$/.test(k)).map(([k]) => k).sort();
  } catch { return []; }
}

// Addons the player asked Legwork to put (back) in, by a click in game: { folder: when } (LegworkDB.kitWant, Kit.lua).
export function askedBack(gameDir) {
  try {
    const w = readLegworkDB(gameDir)?.db?.kitWant;
    if (!w || typeof w !== 'object') return {};
    return Object.fromEntries(Object.entries(w).filter(([k, v]) => /^[\w!.-]{1,64}$/.test(k) && Number(v) > 0).map(([k, v]) => [k, Number(v)]));
  } catch { return {}; }
}

export function loadCharacter(gameDir, who) {
  const r = readLegworkDB(gameDir);
  if (!r || !r.db.chars) throw new Error('No Legwork snapshot yet. Log in with Legwork enabled and press Load my plan once (orc icon by the minimap, then the Guides tab).');
  const chars = r.db.chars;
  let key = null;
  if (who) {
    const w = who.toLowerCase().replace(/\s+/g, '');
    key = Object.keys(chars).find(k => k.toLowerCase() === w) || Object.keys(chars).find(k => k.toLowerCase().startsWith(w + '-') || k.toLowerCase().split('-')[0] === w.split('-')[0]);
    if (!key) throw new Error(`No snapshot for "${who}". Known: ${Object.keys(chars).join(', ')}`);
  } else key = r.db.lastChar && chars[r.db.lastChar] ? r.db.lastChar : Object.keys(chars)[0];
  return normalize(chars[key], key, r);
}

// Version of the installed addon, from its .toc.
export function addonTocVersion(gameDir) {
  try { return /^## Version:\s*(.+)$/m.exec(fs.readFileSync(path.join(gameDir, 'Interface', 'AddOns', 'Legwork', 'Legwork.toc'), 'utf8'))[1].trim(); } catch { return null; }
}

function asList(v) { return Array.isArray(v) ? v : v && typeof v === 'object' ? Object.values(v) : []; }

// What vendors ask in marks, tokens and other currencies, as the addon saw it: item id -> [{ npc, name, zone, t,
// cost: [{ n, name, have }], money (copper) }]. have is what the player held at that visit.
function stockOf(vendors) {
  const out = new Map();
  for (const [npc, v] of Object.entries(vendors || {})) for (const i of asList(v?.items)) {
    if (!i?.id) continue;
    const cost = asList(i.c).filter(c => c && c.n > 0).map(c => ({ n: Number(c.n), name: c.name || (c.id ? `item ${c.id}` : 'currency'), id: c.id, have: c.have }));
    if (!cost.length) continue;
    if (!out.has(Number(i.id))) out.set(Number(i.id), []);
    out.get(Number(i.id)).push({ npc: Number(npc), name: v.n || 'a vendor', zone: v.zone, t: v.t, cost, money: Number(i.g) || 0 });
  }
  return out;
}

export function normalize(s, key, r = {}) {
  const completed = new Set(String(s.completed || '').split(',').filter(Boolean).map(Number));
  // Quests the game flags as done when asked one by one (the bulk list can come back partial).
  for (const id of String(s.flagged || '').split(',').filter(Boolean).map(Number)) completed.add(id);
  const log = new Map();
  for (const q of asList(s.log)) if (q && q.id) log.set(Number(q.id), q);
  const bags = new Map();
  for (const [id, n] of Object.entries(s.bags || {})) bags.set(Number(id), Number(n));
  const bank = new Map();
  for (const [id, n] of Object.entries(s.bank || {})) bank.set(Number(id), Number(n));
  return {
    key, raw: s, name: s.name, realm: s.realm, level: s.level || 1, classFile: s.class, classId: s.classId,
    race: s.race, raceId: s.raceId, faction: s.faction, money: s.money || 0,
    map: s.map, x: s.x, y: s.y, zone: s.zone, subzone: s.subzone, hearth: s.hearth,
    completed, log, bags, bank, bankTime: s.bankTime,
    reps: asList(s.reps), skills: asList(s.skills), time: s.time,
    taxi: asList(s.taxi), addonVersion: s.addonVersion,
    world: r.db?.world || null,
    // Travel: where the player stands in world yards, the flight network (per faction, from the
    // flight map), the flight points this character knows, flight times from their own flights,
    // and the Hearthstone (where it goes, when it's ready).
    pos: s.wc != null && s.wx != null ? { c: Number(s.wc), x: Number(s.wx), y: Number(s.wy) } : null,
    taxiNodes: r.db?.taxiNodes?.[s.faction] || null,
    taxiIds: asList(s.taxiIds).map(Number),
    flightTimes: r.db?.flightTimes?.[s.faction] || {},
    hearthReady: s.hearthReady ?? null,
    hearthPos: s.hearthPos || null,
    journal: asList(r.db?.journal?.[key]),
    replan: r.db?.replan?.[key] || null,
    activePlan: r.db?.active?.[key] || null,
    progress: r.db?.progress?.[key] || {},
    others: r.db ? Object.keys(r.db.chars || {}) : [],
    // 0.5.0: settings from the Legwork window, the item stat cache, and what the addon records for gold
    // and dungeon plans (loot per mob, recipes per profession, boss kills), plus asks from the window.
    settings: r.db?.settings || {},
    role: (r.db?.settings?.roles?.[key] && r.db.settings.roles[key] !== 'auto') ? r.db.settings.roles[key] : undefined,
    itemCache: r.db?.items || {},
    stock: stockOf(r.db?.vendors),
    loot: r.db?.loot?.[key] || {},
    recipes: r.db?.recipes?.[key] || {},
    bossKills: r.db?.bossKills?.[key] || {},
    asks: r.db?.asks?.[key] || {},
  };
}
