// Finds the WoW Forever install and reads the Legwork snapshot (SavedVariables) for a character.
import fs from 'fs';
import path from 'path';
import { parseAssignments } from './lua.mjs';

const TOC = path.join('Interface', 'AddOns', 'QuestieDB', 'QuestieDB_Forever.toc');

// The flavor folder is the one that holds Interface/AddOns/QuestieDB/QuestieDB_Forever.toc.
export function findGameDir(wowPath) {
  if (!wowPath) throw new Error('Set your World of Warcraft folder in the Legwork connector settings.');
  const p = path.resolve(wowPath);
  const cands = [p, path.dirname(p), path.dirname(path.dirname(p))];
  for (const c of cands) if (fs.existsSync(path.join(c, TOC))) return c;
  for (const c of cands) {
    let kids = []; try { kids = fs.readdirSync(c, { withFileTypes: true }).filter(d => d.isDirectory()); } catch {}
    for (const d of kids) if (fs.existsSync(path.join(c, d.name, TOC))) return path.join(c, d.name);
  }
  throw new Error(`Couldn't find Questie's Forever database under "${wowPath}". Point the setting at your World of Warcraft folder (the one with _classic_ / _forever_ style folders inside), and make sure Questie is installed.`);
}

export function paths(gameDir) {
  return {
    game: gameDir,
    questieDb: path.join(gameDir, 'Interface', 'AddOns', 'QuestieDB'),
    toc: path.join(gameDir, TOC),
    legwork: path.join(gameDir, 'Interface', 'AddOns', 'Legwork'),
    inboxDir: path.join(gameDir, 'Interface', 'AddOns', 'Legwork_Inbox'),
    inbox: path.join(gameDir, 'Interface', 'AddOns', 'Legwork_Inbox', 'Inbox.lua'),
    tomtom: path.join(gameDir, 'Interface', 'AddOns', 'TomTom'),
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

export function loadCharacter(gameDir, who) {
  const r = readLegworkDB(gameDir);
  if (!r || !r.db.chars) throw new Error('No Legwork snapshot yet. Log in with Legwork enabled and press Sync (or type /lw sync) once.');
  const chars = r.db.chars;
  let key = null;
  if (who) {
    const w = who.toLowerCase().replace(/\s+/g, '');
    key = Object.keys(chars).find(k => k.toLowerCase() === w) || Object.keys(chars).find(k => k.toLowerCase().startsWith(w + '-') || k.toLowerCase().split('-')[0] === w.split('-')[0]);
    if (!key) throw new Error(`No snapshot for "${who}". Known: ${Object.keys(chars).join(', ')}`);
  } else key = r.db.lastChar && chars[r.db.lastChar] ? r.db.lastChar : Object.keys(chars)[0];
  return normalize(chars[key], key, r);
}

function asList(v) { return Array.isArray(v) ? v : v && typeof v === 'object' ? Object.values(v) : []; }

export function normalize(s, key, r = {}) {
  const completed = new Set(String(s.completed || '').split(',').filter(Boolean).map(Number));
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
    others: r.db ? Object.keys(r.db.chars || {}) : [],
  };
}
