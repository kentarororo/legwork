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
  findDungeon(q) {
    const s = q.toLowerCase();
    const seen = new Set(); const out = [];
    for (const d of this.dungeons.values()) {
      if (seen.has(d.id)) continue; seen.add(d.id);
      if (d.name.toLowerCase().includes(s)) out.push(d);
    }
    return out;
  }
}
