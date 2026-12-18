// A small invented world (no Questie data) that mirrors the tricky cases seen in real plans.
import { normalize } from '../../src/character.mjs';

export class StubDB {
  constructor(t) { this.t = t; }
  get(kind, id) { const r = this.t[kind][id]; return r ? { id: Number(id), ...r } : null; }
  quest(id) { return this.get('Quest', id); }
  npc(id) { return this.get('Npc', id); }
  item(id) { return this.get('Item', id); }
  object(id) { return this.get('Object', id); }
  name(kind, id) { return this.t[kind][id]?.name ?? null; }
  ids(kind) { return Object.keys(this.t[kind]).map(Number); }
  search(kind, q, limit = 10) { const s = q.toLowerCase(); return this.ids(kind).filter(id => this.name(kind, id).toLowerCase().includes(s)).slice(0, limit).map(id => ({ id, name: this.name(kind, id) })); }
}

export class StubZones {
  constructor() {
    this.names = new Map([[100, 'Greenvale'], [200, 'Redrock'], [300, 'Capital'], [900, 'Bear Den']]);
    this.toMap = new Map([[100, 1000], [200, 2000], [300, 3000]]);
    const den = { id: 900, name: 'Bear Den', parentZone: 100, entrances: [{ zone: 100, x: 50, y: 50 }], alts: [] };
    this.dungeons = new Map([[900, den]]);
  }
  name(id) { return this.names.get(Number(id)) || `zone ${id}`; }
  uiMap(id) { return this.toMap.get(Number(id)) || null; }
  dungeon(id) { return this.dungeons.get(Number(id)) || null; }
  findDungeon(q) { return [...this.dungeons.values()].filter(d => d.name.toLowerCase().includes(q.toLowerCase())); }
}

const inside = { 900: [[-1, -1]] };
export const TABLES = {
  Npc: {
    1: { name: 'Nok', spawns: { 100: [[40, 20]] } },
    2: { name: 'Ekkal', spawns: { 100: [[42, 39]] } },
    3: { name: 'Unele', spawns: { 100: [[43, 18]] } },
    4: { name: 'Rexar', spawns: { 200: [[50, 50]] } },
    5: { name: 'Capital Clerk', spawns: { 300: [[30, 30]] } },
    6: { name: 'Withermaw', rank: 1, spawns: inside },
    7: { name: 'Mangy Wolf', spawns: { 200: [[60, 60]] } },
    8: { name: 'Old Wolf', spawns: { 200: [[20, 20]] } },
    9: { name: 'Alliance Giver', spawns: { 100: [[10, 10]] } },
    10: { name: 'Horde Giver', spawns: { 100: [[90, 90]] } },
    11: { name: 'Near Scout', spawns: { 200: [[52, 52]] } },
    12: { name: 'Far Scout', spawns: { 200: [[95, 95]] } },
  },
  Object: { 50: { name: 'Totem', spawns: inside } },
  Item: {
    5000: { name: 'Totem Shard', objectDrops: [50] },
    5001: { name: 'Lost Charm', npcDrops: [6] },
    5002: { name: 'Pouch', npcDrops: [6] },
    5003: { name: 'Wolf Pelt', npcDrops: [7, 8] },
  },
  Quest: {
    10: { name: 'Twin Totems', zoneOrSort: 900, requiredLevel: 47, questLevel: 55, startedBy: [[1]], finishedBy: [[1]], objectives: { 3: [[5000, null, 0]] } },
    11: { name: 'Pouches', zoneOrSort: 900, requiredLevel: 55, questLevel: 60, startedBy: [[2]], finishedBy: [[2]], objectives: { 3: [[5002, null, 0]] } },
    12: { name: 'Pouches', zoneOrSort: 900, requiredLevel: 55, questLevel: 60, startedBy: [[2]], finishedBy: [[2]], objectives: { 3: [[5002, null, 0]] }, preQuestSingle: [11] },
    13: { name: 'Lost Charm', zoneOrSort: 900, requiredLevel: 47, questLevel: 55, startedBy: { 3: [5001] }, finishedBy: [[3]], objectives: { 3: [[5001, null, 0]] } },
    14: { name: 'Feeding Time', zoneOrSort: 900, requiredLevel: 45, questLevel: 55 },
    15: { name: 'Prep Chain', zoneOrSort: 200, requiredLevel: 40, questLevel: 52, startedBy: [[4]], finishedBy: [[4]] },
    16: { name: 'After Prep', zoneOrSort: 900, requiredLevel: 45, questLevel: 55, startedBy: [[4]], finishedBy: [[4]], objectives: { 1: [[6]] }, preQuestSingle: [15] },
    17: { name: 'Ready Here', zoneOrSort: 100, startedBy: [[3]], finishedBy: [[3]] },
    18: { name: 'Ready Far', zoneOrSort: 300, startedBy: [[5]], finishedBy: [[5]] },
    19: { name: 'Rep Gated', zoneOrSort: 900, requiredLevel: 45, startedBy: [[1]], finishedBy: [[1]], requiredMinRep: [500, 3000] },
    20: { name: 'Faction Fixed', zoneOrSort: 100, requiredLevel: 1, startedBy: [[9]], finishedBy: [[9]] },
    21: { name: 'Pelts', zoneOrSort: 200, requiredLevel: 1, startedBy: [[4]], finishedBy: [[4]], objectives: { 3: [[5003, null, 0]] } },
    22: { name: 'Gated Goal', zoneOrSort: 200, requiredLevel: 56, startedBy: [[11]], finishedBy: [[11]], preQuestSingle: [21] },
    23: { name: 'Far Errand', zoneOrSort: 200, requiredLevel: 1, startedBy: [[12]], finishedBy: [[12]] },
    24: { name: 'Near Errand', zoneOrSort: 200, requiredLevel: 1, startedBy: [[11]], finishedBy: [[11]] },
  },
};

export const extras = {
  drops: { rate: (item, npc) => ({ '5003:7': 5, '5003:8': 40 })[`${item}:${npc}`] },
  fixes: { Horde: new Map([[20, { startedBy: [[10]] }]]), Alliance: new Map() },
};

// A level 54 Horde hunter standing in Redrock, with two finished quests in the log.
export function hunter(over = {}) {
  return normalize({
    name: 'Hunter', realm: 'Realm', level: 54, class: 'HUNTER', classId: 3, race: 'Orc', raceId: 2, faction: 'Horde',
    completed: '', bags: {}, map: 2000, x: 0.5, y: 0.5, zone: 'Redrock',
    log: [{ id: 17, title: 'Ready Here', complete: true }, { id: 18, title: 'Ready Far', complete: true }],
    reps: [{ id: 500, name: 'Bear Clan', value: 1000 }],
    ...over,
  }, 'Hunter-Realm');
}
