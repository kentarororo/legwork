// Zone names, areaId -> uiMapId (for map arrows) and dungeon entrances, read from QuestieDB's support files.
import fs from 'fs';
import path from 'path';

function readIf(p) { try { return fs.readFileSync(p, 'utf8'); } catch { return ''; } }

export class Zones {
  constructor(questieDbDir) {
    const sup = path.join(questieDbDir, 'support');
    const forever = path.join(sup, 'Forever', 'Zones');
    const pick = f => readIf(path.join(forever, f)) || readIf(path.join(sup, 'Zones', f));
    this.toMap = new Map();
    this.names = new Map();
    const a2m = pick('areaIdToUiMapId.lua');
    // Main table first, then overrides win.
    const main = a2m.split('ZoneDB.private.areaIdToUiMapId =')[1] || a2m;
    const over = (a2m.split('ZoneDB.private.areaIdToUiMapIdOverride =')[1] || '').split(']]')[0];
    for (const block of [main, over]) {
      for (const m of block.matchAll(/\[(\d+)\]\s*=\s*(\d+),?\s*(?:--\s*([^\n]*))?/g)) {
        const id = +m[1], map = +m[2];
        if (map > 0) this.toMap.set(id, map);
        const label = (m[3] || '').split('->')[0].trim();
        if (label && block === main && !this.names.has(id)) this.names.set(id, label);
      }
    }
    // Enum names (STORMWIND_CITY = 1519) as a fallback, made readable.
    const en = readIf(path.join(questieDbDir, 'src', 'corrections', 'enum', 'zones.lua'));
    for (const m of en.matchAll(/^\s*([A-Z0-9_]+)\s*=\s*(\d+),/gm)) {
      const id = +m[2];
      if (!this.names.has(id)) this.names.set(id, m[1].toLowerCase().split('_').map(w => w[0].toUpperCase() + w.slice(1)).join(' ').replace(/\bOf\b/g, 'of').replace(/\bThe\b/g, 'the'));
    }
    // Dungeons: [areaId] = {"Name", {alts}, parentZone, {{zone, x, y}}}
    this.dungeons = new Map();
    const dg = pick('dungeons.lua');
    for (const m of dg.matchAll(/\[(\d+)\]\s*=\s*\{"([^"]+)",\s*(nil|\{[^}]*\}),\s*(\d+),\s*\{([^\n]*)\}\},?/g)) {
      const id = +m[1];
      const alts = m[3] === 'nil' ? [] : (m[3].match(/\d+/g) || []).map(Number);
      const entrances = [...m[5].matchAll(/\{(\d+),\s*([\d.]+),\s*([\d.]+)\}/g)].map(e => ({ zone: +e[1], x: +e[2], y: +e[3] }));
      const d = { id, name: m[2], parentZone: +m[4], entrances, alts };
      this.dungeons.set(id, d);
      this.names.set(id, m[2]);
      for (const a of alts) if (!this.dungeons.has(a)) this.dungeons.set(a, d);
    }
  }
  name(id) { return this.names.get(Number(id)) || (id ? `zone ${id}` : 'unknown zone'); }
  uiMap(id) { return this.toMap.get(Number(id)) || null; }
  dungeon(id) { return this.dungeons.get(Number(id)) || null; }
  // "SM", "sm library", "ZF", "BRD", "LBRS", "Scarlet Monastery Cathedral": a dungeon, and a wing when one is named.
  // Matches whole words only, so "sm" never finds Ragefire Chasm.
  findDungeon(q) {
    const { name, wing } = dungeonQuery(q);
    const all = []; const seen = new Set();
    for (const d of this.dungeons.values()) { if (!seen.has(d.id)) { seen.add(d.id); all.push(d); } }
    // Forever rebuilt a few old places under the same name (Hyjal Summit is a new raid in Mount Hyjal, not
    // the Caverns of Time one). The Forever area wins; the old one, with its old entrance, is left out.
    const rebuilt = new Set(all.filter(d => d.id >= FOREVER_AREAS).map(d => norm(d.name)));
    for (let i = all.length - 1; i >= 0; i--) if (all[i].id < FOREVER_AREAS && rebuilt.has(norm(all[i].name))) all.splice(i, 1);
    const words = s => norm(s).split(' ').filter(Boolean);
    const want = words(name);
    if (!want.length) return [];
    const hit = d => {
      const have = words(d.name);
      const full = norm(d.name);
      if (full === want.join(' ')) return 3;
      if (want.every(w => have.some(h => h === w || (w.length >= 4 && h.startsWith(w))))) return 2;
      if (want.length === 1 && want[0].length >= 2 && initials(d.name) === want[0]) return 1;
      return 0;
    };
    const found = all.map(d => [d, hit(d)]).filter(([, h]) => h > 0).sort((a, b) => b[1] - a[1]).map(([d]) => d);
    // Dire Maul is several areas with one name: one dungeon, all its areas.
    const byName = new Map();
    for (const d of found) {
      const k = d.name.toLowerCase();
      if (!byName.has(k)) byName.set(k, { ...d, alts: [...d.alts] });
      else { const m = byName.get(k); m.alts.push(d.id, ...d.alts); }
    }
    return [...byName.values()].map(d => (wing ? { ...d, wing } : d));
  }
}

const FOREVER_AREAS = 16000; // area ids new in Forever start above this
const norm = s => String(s || '').toLowerCase().replace(/['’]/g, '').replace(/[^a-z0-9]+/g, ' ').replace(/^the /, '').trim();
const initials = s => norm(s).split(' ').map(w => w[0]).join('');
// Short names players use (game facts).
const ALIASES = {
  rfc: 'Ragefire Chasm', wc: 'Wailing Caverns', dm: 'Deadmines', vc: 'Deadmines', sfk: 'Shadowfang Keep', bfd: 'Blackfathom Deeps',
  stocks: 'Stockade', stockade: 'Stockade', 'stormwind stockade': 'Stockade', gnomer: 'Gnomeregan', rfk: 'Razorfen Kraul', rfd: 'Razorfen Downs',
  sm: 'Scarlet Monastery', scarlet: 'Scarlet Monastery', uld: 'Uldaman', ulda: 'Uldaman', zf: "Zul'Farrak", mara: 'Maraudon',
  st: "Temple of Atal'Hakkar", 'sunken temple': "Temple of Atal'Hakkar", sunken: "Temple of Atal'Hakkar", 'temple of atal hakkar': "Temple of Atal'Hakkar", brd: 'Blackrock Depths', lbrs: 'Blackrock Spire', ubrs: 'Blackrock Spire',
  brs: 'Blackrock Spire', dme: 'Dire Maul', dmw: 'Dire Maul', dmn: 'Dire Maul', scholo: 'Scholomance', strat: 'Stratholme', strath: 'Stratholme',
  mc: 'Molten Core', ony: 'Onyxia', bwl: 'Blackwing Lair', zg: "Zul'Gurub", aq20: "Ruins of Ahn'Qiraj", aq40: "Ahn'Qiraj Temple", naxx: 'Naxxramas',
};
// Wings, by the bosses in each (game facts). The brief then covers that wing only.
export const WINGS = {
  'Scarlet Monastery': {
    graveyard: ['Interrogator Vishas', 'Bloodmage Thalnos'], gy: ['Interrogator Vishas', 'Bloodmage Thalnos'],
    library: ['Houndmaster Loksey', 'Arcanist Doan'], lib: ['Houndmaster Loksey', 'Arcanist Doan'],
    armory: ['Herod'], armoury: ['Herod'], arms: ['Herod'],
    cathedral: ['High Inquisitor Fairbanks', 'Scarlet Commander Mograine', 'High Inquisitor Whitemane'], cath: ['High Inquisitor Fairbanks', 'Scarlet Commander Mograine', 'High Inquisitor Whitemane'],
  },
  'Blackrock Spire': {
    lbrs: ['Highlord Omokk', 'Mor Grayhoof', "Shadow Hunter Vosh'gajin", 'War Master Voone', 'Mother Smolderweb', 'Urok Doomhowl', 'Quartermaster Zigris', 'Halycon', 'Gizrul the Slavener', 'Overlord Wyrmthalak'],
    lower: ['Highlord Omokk', 'Mor Grayhoof', "Shadow Hunter Vosh'gajin", 'War Master Voone', 'Mother Smolderweb', 'Urok Doomhowl', 'Quartermaster Zigris', 'Halycon', 'Gizrul the Slavener', 'Overlord Wyrmthalak'],
    ubrs: ['Pyroguard Emberseer', 'Warchief Rend Blackhand', 'The Beast', 'General Drakkisath', 'Lord Valthalak'],
    upper: ['Pyroguard Emberseer', 'Warchief Rend Blackhand', 'The Beast', 'General Drakkisath', 'Lord Valthalak'],
  },
  // Two halves with a gate each; groups run one side at a time (#5).
  Stratholme: {
    living: ['Hearthsinger Forresten', 'The Unforgiven', 'Timmy the Cruel', 'Malor the Zealous', 'Cannon Master Willey', 'Crimson Hammersmith', 'Ezra Grimm', 'Postmaster Malown', 'Skul', 'Jarien and Sothos', 'Archivist Galford', 'Balnazzar'],
    undead: ['Baroness Anastari', "Nerub'enkan", 'Maleki the Pallid', 'Black Guard Swordsmith', 'Stonespine', 'Magistrate Barthilas', 'Ramstein the Gorger', 'Baron Rivendare'],
  },
  'Dire Maul': {
    east: ['Zevrim Thornhoof', 'Hydrospawn', 'Lethtendris', 'Pusillin', 'Alzzin the Wildshaper', 'Isalien'], dme: ['Zevrim Thornhoof', 'Hydrospawn', 'Lethtendris', 'Pusillin', 'Alzzin the Wildshaper', 'Isalien'],
    west: ['Tendris Warpwood', 'Illyanna Ravenoak', 'Magister Kalendris', "Immol'thar", 'Prince Tortheldrin', "Tsu'zee", 'Lord Hel\'nurath'], dmw: ['Tendris Warpwood', 'Illyanna Ravenoak', 'Magister Kalendris', "Immol'thar", 'Prince Tortheldrin', "Tsu'zee"],
    north: ["Guard Mol'dar", 'Stomper Kreeg', 'Guard Fengus', "Guard Slip'kik", 'Captain Kromcrush', "Cho'Rush the Observer", 'King Gordok'], dmn: ["Guard Mol'dar", 'Stomper Kreeg', 'Guard Fengus', "Guard Slip'kik", 'Captain Kromcrush', "Cho'Rush the Observer", 'King Gordok'],
  },
};
// Creatures that are one of those bosses under another name: the disguise they fight in first, or one of a pair.
export const BOSS_ALSO = { 'grand crusader dathrohan': 'balnazzar', jarien: 'jarien and sothos', sothos: 'jarien and sothos' };
const WING_CANON = { gy: 'graveyard', lib: 'library', armoury: 'armory', arms: 'armory', cath: 'cathedral', lbrs: 'lower', ubrs: 'upper', dme: 'east', dmw: 'west', dmn: 'north', live: 'living', alive: 'living', scarlet: 'living', ud: 'undead', dead: 'undead', baron: 'undead', service: 'undead' };
for (const [short, full] of Object.entries(WING_CANON)) if (WINGS.Stratholme[full]) WINGS.Stratholme[short] = WINGS.Stratholme[full];
// The wings of a dungeon under their full names only: { living: [...], undead: [...] }, or null.
// Dungeon quests that belong to one side, where no boss says so (game facts).
export const WING_QUESTS = { Stratholme: { living: ['The Medallion of Faith', 'Houses of the Holy'], undead: ['The Active Agent'] } };
export const wingsOf = name => (WINGS[name] ? Object.fromEntries(Object.entries(WINGS[name]).filter(([k]) => !WING_CANON[k])) : null);
// Split a player's words into a dungeon name and a wing: "sm lib" -> Scarlet Monastery, library.
export function dungeonQuery(q) {
  const r = splitQuery(q);
  if (r.wing) r.wing = WING_CANON[r.wing] || r.wing;
  return r;
}
function splitQuery(q) {
  let s = norm(q).replace(/\b(wing|side|entrance|gate|dungeon|instance|run|prep)\b/g, ' ').replace(/\s+/g, ' ').trim();
  let wing;
  const tokens = s.split(' ');
  // A whole alias first ("temple of atal hakkar"), then the first word ("sm graveyard").
  if (ALIASES[s]) { const name = ALIASES[s]; return { name, wing: WINGS[name]?.[s] ? s : undefined }; }
  if (ALIASES[tokens[0]]) {
    let name = ALIASES[tokens[0]];
    const rest = tokens.slice(1).join(' ');
    const last = tokens[tokens.length - 1];
    // "DM north" is Dire Maul; plain "DM" is the Deadmines.
    if (tokens[0] === 'dm' && ['north', 'east', 'west', 'n', 'e', 'w'].includes(last)) {
      return { name: 'Dire Maul', wing: { n: 'north', e: 'east', w: 'west' }[last] || last };
    }
    if (WINGS[name]?.[tokens[0]]) wing = tokens[0];
    if (rest && WINGS[name]?.[rest]) wing = rest;
    else if (tokens.length > 1 && WINGS[name]?.[last]) wing = last;
    return { name, wing };
  }
  for (const [name, wings] of Object.entries(WINGS)) {
    const n = norm(name);
    if (s.startsWith(n)) { const rest = s.slice(n.length).trim(); if (wings[rest]) return { name, wing: rest }; }
  }
  return { name: s, wing };
}
