// "Guide me to X": OneForAll's ready-made guides first, then Questie. Finds the guide and turns it into
// the ordered list that plan_from_quests builds a plan from (quest steps get targets, arrows and ticks).
// No AI and no route planning: the order is OneForAll's own.

const STOP = new Set(['how', 'do', 'i', 'get', 'the', 'a', 'an', 'to', 'for', 'my', 'me', 'guide', 'please', 'can', 'you', 'what', 'is',
  'key', 'keys', 'attunement', 'attune', 'attuned', 'access', 'into', 'enter', 'open', 'unlock', 'quest', 'quests', 'chain', 'line', 'of', 'in', 'on', 'with', 'steps', 'step', 'by', 'need', 'needs', 'want']);
// Everyday names for dungeons in OneForAll's key list (looked up by the normalised dungeon name).
const ALIAS_LIST = {
  "onyxia's lair": ['onyxia', 'ony', 'drakefire', 'drakefire amulet', 'onyxia lair'],
  'upper blackrock spire': ['ubrs', 'seal of ascension', 'upper spire', 'ubrs key'],
  'blackrock depths': ['brd', 'shadowforge key', 'shadowforge'],
  scholomance: ['scholo', 'skeleton key', 'scholomance key'],
  stratholme: ['strat', 'key to the city'],
  'dire maul: west': ['dm west', 'dmw', 'dire maul west', 'crescent key', 'dm key'],
  'dire maul: north': ['dm north', 'dmn', 'dire maul north', 'tribute', 'gordok'],
  'scarlet monastery: armory': ['sm armory', 'armory', 'scarlet key', 'sm key', 'scarlet monastery key'],
  'scarlet monastery: cathedral': ['sm cathedral', 'cathedral', 'cath', 'sm cath'],
  gnomeregan: ['gnomer', 'workshop key', 'gnomer key'],
  maraudon: ['mara', 'scepter of celebras', 'celebras', 'mara portal'],
  "krol'dok stronghold": ['kroldok', 'krol dok', 'kroldok key', "krol'dok"],
  'city of dalaran': ['dalaran', 'dalaran sewer', 'dalaran key', 'sewer key'],
};

const norm = s => String(s || '').toLowerCase().replace(/[’']/g, "'").replace(/[^a-z0-9' ]+/g, ' ').replace(/\s+/g, ' ').trim();
// 0.14.0 looked these up by norm(dungeon), which drops the colon, so "dire maul: west" never matched.
const ALIASES = Object.fromEntries(Object.entries(ALIAS_LIST).map(([k, v]) => [norm(k), v]));
const words = s => norm(s).split(' ').filter(w => w && !STOP.has(w));
const ids = s => String(s || '').split('/').map(Number).filter(Boolean);

// How well a goal names a candidate: 3 exact, 2 every word inside, 0 no match.
function score(goal, name) {
  goal = syn(goal);
  const g = norm(goal), n = norm(name);
  if (!n) return 0;
  if (g === n) return 3;
  const gw = words(goal);
  if (!gw.length) return 0;
  const nw = new Set(norm(name).split(' '));
  return gw.every(w => nw.has(w) || nw.has(w.replace(/s$/, ''))) ? 2 : 0;
}

// Words players use for the same thing.
const SYNONYMS = { attunment: 'attunement', atunement: 'attunement', onyxias: 'onyxia', ony: 'onyxia', scholo: 'scholomance', strat: 'stratholme', taming: 'tame', pet: 'beast' };
const syn = s => norm(s).split(' ').map(w => SYNONYMS[w] || w).join(' ');

const sideOf = ch => (ch.faction === 'Horde' ? 'H' : ch.faction === 'Alliance' ? 'A' : null);
const wpOf = m => (m && m.mapID && m.x != null ? { m: Number(m.mapID), x: +(m.x / 100).toFixed(4), y: +(m.y / 100).toFixed(4) } : undefined);

// Class weapons a player asks for by name that no quest hands out: they are put together from what the
// quests give, so Questie can't connect the name to the quests. Quest and item numbers are the game's own.
// OneForAll's own guide wins where it has one (6.8.1 had Rhok'delar, 6.19 dropped it).
const CLASS_WEAPONS = [
  { cls: 'HUNTER', names: ["Rhok'delar", "Rhok'delar, Longbow of the Ancient Keepers", "Lok'delar"], item: 18713, quests: [7632, 7633, 7634, 7635, 7636], level: 60 },
  { cls: 'PRIEST', names: ['Benediction', 'Anathema'], item: 18608, quests: [7621, 7622], level: 60,
    parts: [[18646, 'Get the Eye of Divinity from the Cache of the Firelord in Molten Core', true], [18665, 'Get the Eye of Shadow: Lord Kazzak, or the demons of Darkwhisper Gorge in Winterspring'], [18659, 'Have the Splinter of Nordrassil']],
    last: 'Use the Splinter of Nordrassil to make Benediction' },
];

// Every guide OneForAll has that this character could follow, as candidates with names to match.
function candidates(ofa, ch, db) {
  const out = [];
  const d = ofa?.data || {};
  for (const [dungeon, keys] of Object.entries(d.DUNGEON_KEYS || {})) {
    for (const k of keys || []) {
      const names = [dungeon, k.name, ...(ALIASES[norm(dungeon)] || [])];
      out.push({ kind: 'key', title: `${k.name} (${dungeon})`, names, dungeon, key: k });
    }
  }
  const cls = String(ch.classFile || '').toUpperCase();
  for (const m of d.CLASS_QUESTS?.milestones?.[cls] || []) {
    out.push({ kind: 'class', title: `${m[0]} (${cls.charAt(0)}${cls.slice(1).toLowerCase()} quest)`, names: [m[0]], quests: ids(m[3]), level: m[1], branches: true });
  }
  for (const c of d.SPECIAL_QUESTS?.chains || []) {
    if (c.side && c.side !== sideOf(ch)) continue;
    if (c.cls && c.cls !== cls) continue;
    const reward = db.name('Item', Number(c.n)) || `item ${c.n}`;
    const qs = ids(c.q);
    out.push({ kind: 'special', title: reward, names: [reward, ...qs.map(q => db.name('Quest', q)).filter(Boolean)], quests: qs, item: Number(c.n), level: c.lv, at: c.at });
  }
  for (const w of CLASS_WEAPONS) {
    if (w.cls !== cls || out.some(c => c.names.some(n => norm(n) === norm(w.names[0])))) continue;
    out.push({ kind: 'weapon', title: `${w.names[0]} (${cls.charAt(0)}${cls.slice(1).toLowerCase()} quest)`, names: w.names, quests: w.quests, level: w.level, item: w.item, parts: w.parts, last: w.last });
  }
  return out;
}

// A class milestone lists every race's version of the chain in one string ("1638/1639/.../1498/1502").
// OneForAll's own quest table gives each quest's lead-ins, so the list splits into separate chains;
// this picks the character's: one they've started, else the one that starts nearest, else the first.
function pickBranch(list, d, ch, fits) {
  const info = id => String(d.CLASS_QUESTS?.quests?.[id] || '').split('|');
  const set = new Set(list.filter(fits));
  if (set.size < 2) return [...set];
  const pre = id => ids(info(id)[3]).filter(p => set.has(p));
  const next = new Map();
  for (const id of set) for (const p of pre(id)) { if (!next.has(p)) next.set(p, []); next.get(p).push(id); }
  const chains = [];
  for (const start of set) {
    if (pre(start).length) continue;
    const chain = [start], seen = new Set([start]);
    let cur = start;
    for (;;) {
      const nx = (next.get(cur) || []).find(n => !seen.has(n));
      if (!nx) break;
      chain.push(nx); seen.add(nx); cur = nx;
    }
    chains.push(chain);
  }
  if (!chains.length) return [...set];
  const has = (s, id) => !!s && (s.has ? s.has(id) : !!s[id]);
  const started = c => c.some(id => has(ch.completed, id) || has(ch.log, id));
  const near = c => { const map = Number(info(c[0])[6]); return map && ch.map != null && map === Number(ch.map) ? 1 : 0; };
  chains.sort((a, b) => (started(b) - started(a)) || (near(b) - near(a)));
  return chains[0];
}

// A "Reach level N" step, for a guide or step the character is too low for.
const levelStep = (n, from) => ({ text: `Reach level ${n}`, done: { t: 'level', n }, why: `${from}: needs level ${n}.` });

// The list for plan_from_quests, from a OneForAll guide. Quests for the other faction or class are left
// out. OneForAll's notes stay on the steps, and level requirements become "Reach level N" steps.
function itemsFor(c, ch, planner, d = {}) {
  const items = [];
  const lvl = Number(ch.level) || 0;
  let gate = lvl || Infinity; // level unknown: no level steps
  const needs = n => { n = Number(n) || 0; if (n > gate) { items.push(levelStep(n, c.kind === 'weapon' ? 'Questie' : 'OneForAll')); gate = n; } };
  const fits = id => { const q = planner.quest(id); return q && planner.raceOk(q, ch) && planner.classOk(q, ch); };
  if (c.kind === 'key') {
    for (const st of c.key.steps || []) {
      if (st.faction && ch.faction && st.faction !== ch.faction) continue;
      if (st.quest) {
        if (planner.quest(st.quest) && fits(st.quest)) {
          needs(st.requires);
          const note = [st.objective, st.turnin && `Hand in: ${st.turnin}.`].filter(Boolean).join(' ');
          items.push({ quest: Number(st.quest), action: 'all', why: note ? `OneForAll: ${note}`.slice(0, 400) : undefined });
        }
        continue;
      }
      needs(st.requires);
      items.push({ text: `${st.name}${st.objective ? ': ' + st.objective : ''}`.slice(0, 240), why: st.pickup ? `Where: ${st.pickup}.` : undefined, wp: wpOf(st.map) });
    }
    if (c.key.item) items.push({ text: `Have ${c.key.name}`, done: { t: 'item', id: Number(c.key.item) }, why: c.key.summary });
  } else {
    needs(c.level);
    const part = ([id, text]) => items.push({ text, done: { t: 'item', id } });
    (c.parts || []).filter(p => p[2]).forEach(part);
    const list = c.branches ? pickBranch(c.quests, d, ch, fits) : c.quests;
    for (const id of list) if (fits(id)) {
      const where = c.at?.[id] ? String(c.at[id]).split('|') : null; // an object to click, not an NPC: OneForAll knows where
      if (where && !planner.quest(id)) { items.push({ text: `Click ${where[0]}`, wp: { m: Number(where[1]), x: Number(where[2]) / 100, y: Number(where[3]) / 100 } }); continue; }
      items.push({ quest: id, action: 'all' });
    }
    (c.parts || []).filter(p => !p[2]).forEach(part);
    if (c.item) items.push({ text: c.last || `Have ${c.kind === 'weapon' ? c.names[0] : c.title}`, done: { t: 'item', id: c.item } });
  }
  return items;
}

// Best OneForAll guide for a goal, or a quest chain OneForAll lists the lead-ins for. null when it has nothing.
export function findGuide(goal, { ofa, db, planner, ch }) {
  planner.use?.(ch);
  let best = null, bestScore = 0;
  for (const c of candidates(ofa, ch, db)) {
    const s = Math.max(...c.names.map(n => score(goal, n)));
    if (s > bestScore) { best = c; bestScore = s; }
  }
  if (best) {
    const items = itemsFor(best, ch, planner, ofa?.data);
    if (items.length) return { source: best.kind === 'weapon' ? `Questie ${db.version}` : `OneForAll ${ofa.version}`, kind: best.kind, title: best.title.slice(0, 48), items, summary: best.key?.summary };
  }
  // A quest OneForAll lists lead-ins for: the lead-ins in its order, then the quest.
  if (!ofa) return null;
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
  return candidates(ofa, ch, db).map(c => c.title);
}

// ---------- typos ----------
// "Altarac Valley quest" found nothing (#3). Each word that isn't a known word is swapped for the known
// word one letter away (two for long words), from zone, dungeon, quest and OneForAll guide names.
function close(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return false;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i]; let best = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      best = Math.min(best, cur[j]);
    }
    if (best > max) return false;
    prev = cur;
  }
  return prev[b.length] <= max;
}
const vocabs = new WeakMap();
function vocabFor(db, zones, extra) {
  let v = vocabs.get(db);
  if (!v) {
    v = new Map(); // word -> how many names use it
    const add = name => { for (const w of norm(name).split(' ')) if (w.length >= 3) v.set(w, (v.get(w) || 0) + 1); };
    for (const [, n] of db.index('Quest')) add(n);
    if (zones?.names) for (const n of zones.names.values()) add(n);
    vocabs.set(db, v);
  }
  if (extra) for (const n of extra) for (const w of norm(n).split(' ')) if (w.length >= 3 && !v.has(w)) v.set(w, 1);
  return v;
}
export function fixTypos(goal, { db, zones, names } = {}) {
  const v = vocabFor(db, zones, names);
  let changed = false;
  const out = norm(goal).split(' ').map(w => {
    if (w.length < 5 || v.has(w) || STOP.has(w) || SYNONYMS[w] || /\d/.test(w)) return w;
    const max = w.length >= 8 ? 2 : 1;
    let best = null, uses = 0;
    for (const [k, n] of v) if (n > uses && k[0] === w[0] && close(w, k, max)) { best = k; uses = n; }
    if (best) { changed = true; return best; }
    return w;
  });
  return changed ? out.join(' ') : null;
}
// The goal without filler words ("alterac valley quest" -> "alterac valley"), for the Questie search.
export function coreWords(goal) { const w = words(goal).join(' '); return w && w !== norm(goal) ? w : null; }
// A request Guide me can't build: a whole levelling guide from another addon.
export function notAGoal(goal) {
  if (/\b(rested ?xp|rxp|zygor|questie guide|leveling guide|levelling guide)\b/i.test(String(goal))) return 'levelling guide';
  return null;
}
