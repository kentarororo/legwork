// What a quest needs besides a place to go: how many of each item, what the steps after it will ask for
// (so nothing useful is left behind, sold or thrown away), and which door needs a key.
import { WINGS } from './zones.mjs';

const list = v => (Array.isArray(v) ? v : v && typeof v === 'object' ? Object.values(v) : []);
const at = (v, i) => (!v ? null : Array.isArray(v) ? v[i - 1] : v[i] ?? v[String(i)]);
const WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, fifteen: 15, twenty: 20 };
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// How many the quest asks for: the quest log's own line when it is in the log, else the quest's words
// ("4 Dark Runes and 8 Large Brilliant Shards"). undefined when neither says.
export function countOf(q, name, ch) {
  if (!name) return undefined;
  const n = String(name).toLowerCase();
  const line = list(ch?.log?.get(q.id)?.objectives).find(o => typeof o?.text === 'string' && o.text.toLowerCase().includes(n));
  if (Number(line?.need) > 0) return Number(line.need);
  const text = list(q.objectivesText).join(' ');
  // Any word of the name can carry the plural: "5 Skins of Shadow", "4 Dark Runes".
  const words = n.split(/[\s-]+/).map(w => `${esc(w.replace(/(?:es|s)$/, ''))}(?:e?s)?`).join('[\\s-]+');
  const m = new RegExp(`\\b(\\d{1,4}|${Object.keys(WORDS).join('|')})\\s+(?:\\w+\\s+of\\s+)?${words}(?![\\w'])`, 'i').exec(text);
  const v = m && (WORDS[m[1].toLowerCase()] || Number(m[1]));
  return v > 0 ? v : undefined;
}
export const held = (ch, id) => (ch.bags?.get(id) || 0) + (ch.bank?.get(id) || 0);
export const itemsOf = q => list(at(q?.objectives, 3)).map(o => Number(Array.isArray(o) ? o[0] : o)).filter(id => id && id !== q.sourceItemId);

// Items the quests after these ask for. from: quest ids to start at (the log, a plan). Every quest is followed
// to the ones it opens, as far as this character can do them. away: 0 for the quest itself, 1 for the next one.
// Returns [{ id, name, n, have, quest, questId, away }], nearest first.
export function neededLater(planner, ch, from = [...(ch.log?.keys() || [])], { far = 8, most = 80 } = {}) {
  const opens = planner.opens();
  const seen = new Set(), out = new Map();
  let edge = [...new Set(from.map(Number))].filter(id => !ch.completed.has(id));
  for (let away = 0; away <= far && edge.length && seen.size < most; away++) {
    const next = [];
    for (const id of edge) {
      if (seen.has(id) || ch.completed.has(id)) continue; seen.add(id);
      const q = planner.quest(id);
      if (!q || !planner.raceOk(q, ch) || !planner.classOk(q, ch)) continue;
      if (list(q.exclusiveTo).some(x => ch.completed.has(x) || ch.log.has(x))) continue;
      if (!ch.log.get(id)?.complete) for (const item of itemsOf(q)) {
        const name = planner.db.name('Item', item);
        // The same quest under another number (faction, class): once.
        if (!name || out.has(`${item}:${q.name}`)) continue;
        out.set(`${item}:${q.name}`, { id: item, name, n: countOf(q, name, ch) || 1, have: held(ch, item), quest: q.name, questId: id, away });
      }
      next.push(...(opens.get(id) || []));
    }
    edge = next;
  }
  return [...out.values()].sort((a, b) => a.away - b.away);
}
// Of the things they own (bags, bank, worn), the ones a quest will take: item id -> { name, n, quest, away }.
export function toKeep(planner, ch) {
  const worn = new Set(list(ch.raw?.gear).map(g => Number(g?.id)).filter(Boolean)), out = new Map();
  for (const x of neededLater(planner, ch)) if ((x.have || worn.has(x.id)) && !out.has(x.id)) out.set(x.id, x);
  return out;
}
export const awayText = n => (n <= 0 ? 'in your log' : n === 1 ? 'the next quest' : `${n} quests ahead`);

// Doors that need a key (game facts). need: nobody gets in without it, one key a group is enough unless "each".
// Forever kept these from Classic as far as players report; a door it dropped only costs a needless line.
const LOCKS = [
  { inst: 'Scholomance', key: 13704, door: 'the front door', pick: 280 },
  { inst: 'Blackrock Spire', wing: 'upper', key: 12344, door: 'the door to the upper half' },
  { inst: 'Dire Maul', wing: 'west', key: 18249, door: 'the west wing', pick: 300, at: [60, 30] },
  { inst: 'Dire Maul', wing: 'north', key: 18249, door: 'the north wing and its library', pick: 300, at: [63, 25] },
  { inst: 'Stratholme', wing: 'undead', key: 12382, door: 'the service entrance', pick: 300 },
  { inst: 'Scarlet Monastery', wing: 'armory', key: 7146, door: 'the armory', pick: 175 },
  { inst: 'Scarlet Monastery', wing: 'cathedral', key: 7146, door: 'the cathedral', pick: 175 },
  { inst: 'Blackrock Depths', key: 11000, door: 'the inner gates past the first halls', pick: 250, inner: true },
  { inst: 'Gnomeregan', key: 6893, door: 'the back door (the front one is open)', pick: 150, inner: true },
  { inst: "Onyxia's Lair", key: 16309, door: 'the lair', each: true },
];
export const KEYS = [...new Set(LOCKS.map(l => l.key))];
// Whether they have a key: true, false, or null when their save doesn't hold a key ring yet (older addon).
export function hasKey(ch, id) {
  if (held(ch, id) || list(ch.raw?.gear).some(g => Number(g?.id) === id)) return true;
  const k = ch.raw?.keys;
  if (!k || typeof k !== 'object') return null;
  return Object.keys(k).length || !Array.isArray(k) ? Number(k[id] ?? k[String(id)] ?? 0) > 0 : false;
}
// The locked doors on the way for these dungeons. visits: [{ inst, wing, who: [boss or mob names], place }]; a wing's
// door only counts when that wing is named, one of its bosses is a target, or the step goes in by its entrance.
// at: where that wing's own entrance is on the zone map.
export function locksFor(planner, ch, visits) {
  const out = [];
  for (const l of LOCKS) {
    const v = visits.filter(x => x.inst === l.inst);
    if (!v.length) continue;
    let sure = true;
    if (l.wing) {
      const bosses = new Set((WINGS[l.inst]?.[l.wing] || []).map(b => b.toLowerCase()));
      const by = x => { const m = /entrance: \D*(\d+), (\d+)/.exec(x.place || ''); return !!(m && l.at) && Math.abs(m[1] - l.at[0]) <= 1 && Math.abs(m[2] - l.at[1]) <= 1; };
      const named = v.some(x => x.wing === l.wing || by(x) || (x.who || []).some(w => bosses.has(String(w).toLowerCase())));
      const other = v.every(x => x.wing && x.wing !== l.wing);
      if (other || (!named && !v.some(x => x.whole))) continue;
      sure = named;
    }
    const name = planner.db.name('Item', l.key);
    if (!name) continue;
    const have = hasKey(ch, l.key);
    const s = have ? null : planner.itemSources(l.key, 1).sources[0];
    const rogue = ch.classFile === 'ROGUE' && l.pick && (list(ch.skills).find(x => /lockpicking/i.test(x?.name))?.rank || 0) >= l.pick;
    const twin = out.find(x => x.keyId === l.key && x.dungeon === l.inst);
    if (twin) { twin.say = twin.say.replace(twin.door, `${twin.door} and ${l.door}`); twin.door += ` and ${l.door}`; if (sure) twin.onlySome = undefined; continue; }
    out.push({ dungeon: l.inst, door: l.door, key: name, keyId: l.key, have: have == null ? 'not known yet' : have, canPick: rogue || undefined, onlySome: l.inner || !sure || undefined, eachNeedsIt: l.each || undefined,
      say: have ? `You have the ${name} for ${l.door}.`
        : `${have == null ? 'Check your key ring for' : 'Locked: you don\'t have'} the ${name} (${l.inst}: ${l.door}).${rogue ? ' You can pick this lock.' : ''}${l.each ? ' Everyone needs their own.' : ` One in the group is enough${l.pick ? `, or a rogue with ${l.pick} lockpicking` : ''}.`}${s ? ` To get it: ${s.kind === 'quest_reward' ? `the quest "${s.name}"` : planner.sourceText(s)}.` : ''}` });
  }
  return out;
}
