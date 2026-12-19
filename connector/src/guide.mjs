// "Guide me to X": OneForAll's hand-checked guides first, then Questie. Finds the guide and turns it into
// the ordered list that plan_from_quests builds a plan from (quest steps get targets, arrows and ticks).
// No AI and no route planning: the order is OneForAll's own.

const STOP = new Set(['how', 'do', 'i', 'get', 'the', 'a', 'an', 'to', 'for', 'my', 'me', 'guide', 'please', 'can', 'you', 'what', 'is',
  'key', 'keys', 'attunement', 'attune', 'attuned', 'access', 'into', 'enter', 'open', 'unlock', 'quest', 'quests', 'chain', 'line', 'of', 'in', 'on', 'with', 'steps', 'step', 'by', 'need', 'needs', 'want']);
// Everyday names for dungeons in OneForAll's key list.
const ALIASES = {
  "onyxia's lair": ['onyxia', 'ony', 'drakefire', 'drakefire amulet'],
  'upper blackrock spire': ['ubrs', 'seal of ascension'],
  'blackrock depths': ['brd', 'shadowforge key'],
  scholomance: ['scholo', 'skeleton key'],
  stratholme: ['strat', 'key to the city'],
  'dire maul: west': ['dm west', 'dmw', 'dire maul west'],
  'dire maul: north': ['dm north', 'dmn', 'dire maul north', 'tribute'],
  'scarlet monastery: armory': ['sm armory', 'armory', 'scarlet key'],
  'scarlet monastery: cathedral': ['sm cathedral', 'cathedral', 'cath'],
  gnomeregan: ['gnomer', 'workshop key'],
  maraudon: ['mara', 'scepter of celebras', 'celebras'],
};

const norm = s => String(s || '').toLowerCase().replace(/[’']/g, "'").replace(/[^a-z0-9' ]+/g, ' ').replace(/\s+/g, ' ').trim();
const words = s => norm(s).split(' ').filter(w => w && !STOP.has(w));
const ids = s => String(s || '').split('/').map(Number).filter(Boolean);

// How well a goal names a candidate: 3 exact, 2 every word inside, 0 no match.
function score(goal, name) {
  const g = norm(goal), n = norm(name);
  if (!n) return 0;
  if (g === n) return 3;
  const gw = words(goal);
  if (!gw.length) return 0;
  const nw = new Set(norm(name).split(' '));
  return gw.every(w => nw.has(w) || nw.has(w.replace(/s$/, ''))) ? 2 : 0;
}

const sideOf = ch => (ch.faction === 'Horde' ? 'H' : ch.faction === 'Alliance' ? 'A' : null);
const wpOf = m => (m && m.mapID && m.x != null ? { m: Number(m.mapID), x: +(m.x / 100).toFixed(4), y: +(m.y / 100).toFixed(4) } : undefined);

// Every guide OneForAll has that this character could follow, as candidates with names to match.
function candidates(ofa, ch, db) {
  const out = [];
  const d = ofa.data;
  for (const [dungeon, keys] of Object.entries(d.DUNGEON_KEYS || {})) {
    for (const k of keys || []) {
      const names = [dungeon, k.name, ...(ALIASES[norm(dungeon)] || [])];
      out.push({ kind: 'key', title: `${k.name} (${dungeon})`, names, dungeon, key: k });
    }
  }
  const cls = String(ch.classFile || '').toUpperCase();
  for (const m of d.CLASS_QUESTS?.milestones?.[cls] || []) {
    out.push({ kind: 'class', title: `${m[0]} (${cls.charAt(0)}${cls.slice(1).toLowerCase()} quest)`, names: [m[0]], quests: ids(m[3]), level: m[1] });
  }
  for (const c of d.SPECIAL_QUESTS?.chains || []) {
    if (c.side && c.side !== sideOf(ch)) continue;
    if (c.cls && c.cls !== cls) continue;
    const reward = db.name('Item', Number(c.n)) || `item ${c.n}`;
    const qs = ids(c.q);
    out.push({ kind: 'special', title: reward, names: [reward, ...qs.map(q => db.name('Quest', q)).filter(Boolean)], quests: qs, item: Number(c.n), level: c.lv, at: c.at });
  }
  return out;
}

// The list for plan_from_quests, from a OneForAll guide. Quests for the other faction or class are left out.
function itemsFor(c, ch, planner) {
  const items = [];
  const fits = id => { const q = planner.quest(id); return q && planner.raceOk(q, ch) && planner.classOk(q, ch); };
  if (c.kind === 'key') {
    for (const st of c.key.steps || []) {
      if (st.faction && ch.faction && st.faction !== ch.faction) continue;
      if (st.quest) { if (planner.quest(st.quest) && fits(st.quest)) items.push({ quest: Number(st.quest), action: 'all' }); continue; }
      items.push({ text: `${st.name}${st.objective ? ': ' + st.objective : ''}`.slice(0, 240), why: st.pickup ? `Where: ${st.pickup}.` : undefined, wp: wpOf(st.map) });
    }
    if (c.key.item) items.push({ text: `Have ${c.key.name}`, done: { t: 'item', id: Number(c.key.item) }, why: c.key.summary });
  } else {
    for (const id of c.quests) if (fits(id)) {
      const where = c.at?.[id] ? String(c.at[id]).split('|') : null; // an object to click, not an NPC: OneForAll knows where
      if (where && !planner.quest(id)) { items.push({ text: `Click ${where[0]}`, wp: { m: Number(where[1]), x: Number(where[2]) / 100, y: Number(where[3]) / 100 } }); continue; }
      items.push({ quest: id, action: 'all' });
    }
    if (c.item) items.push({ text: `Have ${c.title}`, done: { t: 'item', id: c.item } });
  }
  return items;
}

// Best OneForAll guide for a goal, or a quest chain OneForAll lists the lead-ins for. null when it has nothing.
export function findGuide(goal, { ofa, db, planner, ch }) {
  if (!ofa) return null;
  planner.use?.(ch);
  let best = null, bestScore = 0;
  for (const c of candidates(ofa, ch, db)) {
    const s = Math.max(...c.names.map(n => score(goal, n)));
    if (s > bestScore) { best = c; bestScore = s; }
  }
  if (best) {
    const items = itemsFor(best, ch, planner);
    if (items.length) return { source: `OneForAll ${ofa.version}`, kind: best.kind, title: best.title.slice(0, 48), items, summary: best.key?.summary };
  }
  // A quest OneForAll lists lead-ins for: the lead-ins in its order, then the quest.
  const chains = ofa.data.QUEST_PREREQ_CHAINS || {};
  const hit = db.search('Quest', String(goal), 8).find(r => chains[r.id] && score(goal, r.name) >= 2);
  if (hit) {
    const pre = (chains[hit.id] || []).filter(p => !p.optional).map(p => Number(p.id)).filter(id => planner.quest(id));
    const items = [...pre, hit.id].filter(id => { const q = planner.quest(id); return q && planner.raceOk(q, ch) && planner.classOk(q, ch); }).map(id => ({ quest: id, action: 'all' }));
    if (items.length) return { source: `OneForAll ${ofa.version}`, kind: 'chain', title: hit.name.slice(0, 48), items };
  }
  return null;
}

// What OneForAll can guide, for the agent and for "what can you guide me to?".
export function guideList(ofa, ch, db) {
  if (!ofa) return [];
  return candidates(ofa, ch, db).map(c => c.title);
}
