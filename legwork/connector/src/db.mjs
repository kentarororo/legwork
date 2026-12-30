// Reads Questie's own Forever database (QuestieDB_Forever.toc) from the player's install.
// Format: "## X-<Entity>-<id>-S" holds the scalar fields, "## X-<Entity>-<id>-<field>" the table fields,
// each base64 CBOR. "X-<Entity>-IDS" is base64 zlib CBOR. A value "~N~" is split over keys "-1".."-N".
import fs from 'fs';
import zlib from 'zlib';
import { Decoder } from 'cbor-x';

const D = new Decoder({ mapsAsObjects: false, useRecords: false });
function norm(v) {
  if (v instanceof Map) {
    const ks = [...v.keys()];
    if (ks.length && ks.every((k, i) => k === i + 1)) return ks.map(k => norm(v.get(k)));
    const o = {}; for (const [k, x] of v) o[k] = norm(x); return o;
  }
  if (Array.isArray(v)) return v.map(norm);
  if (v instanceof Uint8Array) return Buffer.from(v).toString('utf8');
  if (typeof v === 'bigint') return Number(v);
  return v;
}
const decode = b => norm(D.decode(b));
// One field of an entity's scalar row, by its number from 1. A row whose first fields are all there is
// stored as a list, the others as a table by number: both must read the same, or a name lands in the next field.
const field = (row, f) => (Array.isArray(row) ? row[f - 1] : row?.[f] ?? row?.[String(f)]);

export const FIELDS = {
  Quest: ['name', 'startedBy', 'finishedBy', 'requiredLevel', 'questLevel', 'requiredRaces', 'requiredClasses',
    'objectivesText', 'triggerEnd', 'objectives', 'sourceItemId', 'preQuestGroup', 'preQuestSingle', 'childQuests',
    'inGroupWith', 'exclusiveTo', 'zoneOrSort', 'requiredSkill', 'requiredMinRep', 'requiredMaxRep',
    'requiredSourceItems', 'nextQuestInChain', 'questFlags', 'specialFlags', 'parentQuest', 'reputationReward',
    'breadcrumbForQuestId', 'breadcrumbs', 'extraObjectives', 'requiredSpell', 'requiredSpecialization',
    'requiredMaxLevel', 'availableUntilCompleted', 'availableStartingWith', 'requiredRanks', 'disabledByQuest'],
  Npc: ['name', 'minLevelHealth', 'maxLevelHealth', 'minLevel', 'maxLevel', 'rank', 'spawns', 'waypoints', 'zoneID',
    'questStarts', 'questEnds', 'factionID', 'friendlyToFaction', 'subName', 'npcFlags'],
  Item: ['name', 'npcDrops', 'objectDrops', 'itemDrops', 'startQuest', 'questRewards', 'flags', 'foodType',
    'itemLevel', 'requiredLevel', 'ammoType', 'class', 'subClass', 'vendors', 'relatedQuests', 'teachesSpell'],
  Object: ['name', 'questStarts', 'questEnds', 'spawns', 'zoneID', 'factionID', 'waypoints'],
};

// Quests the game has and Questie doesn't list yet, by what they ask for (seen in play, #5). Questie's own
// row wins as soon as it has one.
const MISSING = { Quest: {
  96087: { name: 'In Demand - Plague Records', startedBy: [[227853]], finishedBy: [[227853]], requiredLevel: 60, questLevel: 60,
    objectives: { 3: [[272023, null, 0], [272024, null, 0], [272025, null, 0]] }, exclusiveTo: [96075, 96076, 96088], zoneOrSort: 33, questFlags: 32768, specialFlags: 1 },
} };

export class QuestieDB {
  constructor(tocPath) {
    this.path = tocPath;
    const text = fs.readFileSync(tocPath, 'utf8');
    this.kv = new Map();
    for (const line of text.split(/\r?\n/)) {
      if (!line.startsWith('## ')) continue;
      const c = line.indexOf(':');
      if (c > 0) this.kv.set(line.slice(3, c), line.slice(c + 1).trimStart());
    }
    this.cache = { Quest: new Map(), Npc: new Map(), Item: new Map(), Object: new Map() };
    this.version = this.kv.get('Version');
    this.build = this.kv.get('X-BUILD-TIME');
  }
  raw(key) {
    const v = this.kv.get(key);
    if (v == null) return null;
    const m = /^~(\d+)~$/.exec(v);
    if (!m) return v;
    let s = ''; for (let i = 1; i <= +m[1]; i++) s += this.kv.get(`${key}-${i}`) ?? '';
    return s;
  }
  ids(entity) {
    this._ids ??= {};
    if (!this._ids[entity]) {
      const b = Buffer.from(this.raw(`X-${entity}-IDS`) || '', 'base64');
      let list; try { list = decode(zlib.inflateSync(b)); } catch { list = decode(zlib.inflateRawSync(b)); }
      if (MISSING[entity]) { const have = new Set(list); for (const id of Object.keys(MISSING[entity])) if (!have.has(+id)) list.push(+id); }
      this._ids[entity] = list;
    }
    return this._ids[entity];
  }
  get(entity, id) {
    id = Number(id);
    const c = this.cache[entity];
    if (c.has(id)) return c.get(id);
    const s = this.raw(`X-${entity}-${id}-S`);
    if (!s) { const m = MISSING[entity]?.[id]; const v = m ? { id, ...m } : null; c.set(id, v); return v; }
    const row = decode(Buffer.from(s, 'base64'));
    const out = { id };
    const names = FIELDS[entity];
    for (let f = 1; f <= names.length; f++) {
      let v = field(row, f);
      if (v === undefined) { const t = this.raw(`X-${entity}-${id}-${f}`); if (t) v = decode(Buffer.from(t, 'base64')); }
      if (v !== undefined && v !== null) out[names[f - 1]] = v;
    }
    // Zone-keyed tables whose only keys are 1..n (Dun Morogh is zone 1) decode as arrays: put the keys back.
    for (const k of ['spawns', 'waypoints']) {
      if (Array.isArray(out[k])) out[k] = Object.fromEntries(out[k].map((v, i) => [String(i + 1), v]));
    }
    c.set(id, out);
    return out;
  }
  quest(id) { return this.get('Quest', id); }
  npc(id) { return this.get('Npc', id); }
  item(id) { return this.get('Item', id); }
  object(id) { return this.get('Object', id); }
  name(entity, id) {
    const s = this.raw(`X-${entity}-${id}-S`);
    if (!s) return MISSING[entity]?.[id]?.name ?? null;
    const row = decode(Buffer.from(s, 'base64'));
    return field(row, 1) ?? null;
  }
  // Name index for searching, built on first use (about 50k rows).
  index(entity) {
    this._idx ??= {};
    if (!this._idx[entity]) {
      const list = [];
      for (const id of this.ids(entity)) { const n = this.name(entity, id); if (n) list.push([id, n, n.toLowerCase()]); }
      this._idx[entity] = list;
    }
    return this._idx[entity];
  }
  search(entity, q, limit = 10) {
    const s = q.toLowerCase().trim();
    const words = s.split(/\s+/).filter(Boolean);
    const scored = [];
    for (const [id, n, l] of this.index(entity)) {
      if (!words.every(w => l.includes(w))) continue;
      const score = (l === s ? 0 : l.startsWith(s) ? 1 : l.includes(s) ? 2 : 3) * 1000 + l.length;
      scored.push([score, id, n]);
    }
    scored.sort((a, b) => a[0] - b[0]);
    return scored.slice(0, limit).map(([, id, name]) => ({ id, name }));
  }
}
