// Gear upgrades: for each slot, what the character could wear soon that beats what they wear now,
// and where it comes from (quest reward, drop, vendor), from Questie's item sources.
// Item stats come from the game itself (the addon reads them, account-wide cache), else from
// Polestar's item data when the player has Polestar installed.
const list = v => (Array.isArray(v) ? v : v && typeof v === 'object' ? Object.values(v) : []);

// Inventory type -> slot group (numeric ids from item data, INVTYPE_ names from the game).
const INV = {
  1: 'head', 2: 'neck', 3: 'shoulder', 5: 'chest', 20: 'chest', 6: 'waist', 7: 'legs', 8: 'feet', 9: 'wrist', 10: 'hands',
  11: 'finger', 12: 'trinket', 16: 'back', 13: 'onehand', 21: 'mainhand', 17: 'twohand', 14: 'offhand', 22: 'offhand', 23: 'offhand',
  15: 'ranged', 25: 'ranged', 26: 'ranged', 28: 'ranged',
};
const INVTYPE = {
  INVTYPE_HEAD: 1, INVTYPE_NECK: 2, INVTYPE_SHOULDER: 3, INVTYPE_CHEST: 5, INVTYPE_ROBE: 20, INVTYPE_WAIST: 6, INVTYPE_LEGS: 7,
  INVTYPE_FEET: 8, INVTYPE_WRIST: 9, INVTYPE_HAND: 10, INVTYPE_FINGER: 11, INVTYPE_TRINKET: 12, INVTYPE_CLOAK: 16,
  INVTYPE_WEAPON: 13, INVTYPE_WEAPONMAINHAND: 21, INVTYPE_2HWEAPON: 17, INVTYPE_SHIELD: 14, INVTYPE_WEAPONOFFHAND: 22,
  INVTYPE_HOLDABLE: 23, INVTYPE_RANGED: 15, INVTYPE_THROWN: 25, INVTYPE_RANGEDRIGHT: 26, INVTYPE_RELIC: 28,
};
export const invOf = loc => (typeof loc === 'number' ? loc : INVTYPE[loc] || 0);
export const groupOf = loc => INV[invOf(loc)] || null;
// Equipped slot ids per group (11/12 rings, 13/14 trinkets).
const SLOTS = { head: [1], neck: [2], shoulder: [3], chest: [5], waist: [6], legs: [7], feet: [8], wrist: [9], hands: [10],
  finger: [11, 12], trinket: [13, 14], back: [15], mainhand: [16], onehand: [16], twohand: [16], offhand: [17], ranged: [18] };
export const SLOT_NAMES = { 1: 'Head', 2: 'Neck', 3: 'Shoulder', 5: 'Chest', 6: 'Waist', 7: 'Legs', 8: 'Feet', 9: 'Wrist', 10: 'Hands',
  11: 'Ring', 12: 'Ring', 13: 'Trinket', 14: 'Trinket', 15: 'Back', 16: 'Main hand', 17: 'Off hand', 18: 'Ranged' };

// What each class can wear and wield (armor subclass ids, weapon subclass ids), and the skill names
// the game shows once it's learned. The character's own skill list wins when the snapshot has it.
const ARMOR = { 1: 'Cloth', 2: 'Leather', 3: 'Mail', 4: 'Plate Mail', 6: 'Shield', 7: 'Librams', 8: 'Idols', 9: 'Totems' };
const WEAPON = { 0: 'Axes', 1: 'Two-Handed Axes', 2: 'Bows', 3: 'Guns', 4: 'Maces', 5: 'Two-Handed Maces', 6: 'Polearms', 7: 'Swords',
  8: 'Two-Handed Swords', 10: 'Staves', 13: 'Fist Weapons', 15: 'Daggers', 16: 'Thrown', 18: 'Crossbows', 19: 'Wands' };
const CLASS = {
  WARRIOR: { armor: [1, 2, 3, 4, 6], weapon: [0, 1, 2, 3, 4, 5, 6, 7, 8, 10, 13, 15, 16, 18], plateAt: 40 },
  PALADIN: { armor: [1, 2, 3, 4, 6, 7], weapon: [0, 1, 4, 5, 6, 7, 8], plateAt: 40 },
  HUNTER: { armor: [1, 2, 3], weapon: [0, 1, 2, 3, 6, 7, 8, 10, 13, 15, 16, 18], mailAt: 40 },
  ROGUE: { armor: [1, 2], weapon: [2, 3, 4, 7, 13, 15, 16, 18] },
  PRIEST: { armor: [1], weapon: [4, 10, 15, 19] },
  SHAMAN: { armor: [1, 2, 3, 6, 9], weapon: [0, 1, 4, 5, 10, 13, 15], mailAt: 40 },
  MAGE: { armor: [1], weapon: [7, 10, 15, 19] },
  WARLOCK: { armor: [1], weapon: [7, 10, 15, 19] },
  DRUID: { armor: [1, 2, 8], weapon: [4, 5, 10, 13, 15] },
};

const FISHING = /\bfishing (pole|rod)\b/i;
const EARNED_ITEM = /^(High Warlord|Grand Marshal|Field Marshal|Warlord|Marshal|General|Lieutenant General|Champion|Knight-Captain|Knight-Champion|Knight-Lieutenant|Lieutenant Commander|Commander|Legionnaire|Blood Guard|Centurion|Stone Guard|First Sergeant|Senior Sergeant|Sergeant Major|Master Sergeant|Sergeant|Scout|Private|Corporal|Grunt)'s /;
const EARNED_VENDOR = /quartermaster|supply officer|pvp|battlemaster|honor/i;

// Rough levelling weights per role, per point (primary stat = 1). Weapon damage per second is "dps".
// They rank pieces; they are not a simulation. The player can pick a role in Settings or pass their own.
export const WEIGHTS = {
  melee: { str: 1, agi: 0.6, sta: 0.4, ap: 0.5, crit: 9, hit: 9, armor: 0.01, int: 0.1, spi: 0.05, dps: 6 },
  agile: { agi: 1, str: 0.5, sta: 0.4, ap: 0.5, crit: 9, hit: 9, armor: 0.01, dps: 5 },
  ranged: { agi: 1, int: 0.3, sta: 0.4, rap: 0.45, ap: 0.15, crit: 9, hit: 9, str: 0.1, spi: 0.1, armor: 0.01, rdps: 6, dps: 0.5 },
  caster: { sp: 1, int: 0.6, spi: 0.4, sta: 0.5, spellCrit: 8, spellHit: 8, mpr: 1.5, armor: 0.005, rdps: 1.5,
    spShadow: 0.5, spFire: 0.5, spFrost: 0.5, spArcane: 0.3, spNature: 0.3, spHoly: 0.2 },
  healer: { heal: 0.5, sp: 0.55, int: 0.8, spi: 0.5, mpr: 2, sta: 0.3, spellCrit: 6, armor: 0.005 },
  tank: { sta: 1, armor: 0.06, defense: 1.5, dodge: 15, parry: 12, block: 6, blockValue: 0.3, str: 0.5, agi: 0.6, hit: 5, dps: 2 },
};
const ROLE_NAMES = { melee: 'melee (Strength)', agile: 'melee (Agility)', ranged: 'ranged (Agility)', caster: 'caster', healer: 'healer', tank: 'tank' };

// Role from class and where the talent points went ("auto"), unless the player chose one.
export function roleFor(ch, chosen) {
  if (chosen && WEIGHTS[chosen]) return { role: chosen, why: 'chosen in Settings' };
  const tabs = list(ch.raw?.talents).filter(t => t && t.name);
  const top = tabs.slice().sort((a, b) => (b.n || 0) - (a.n || 0))[0];
  const t = top && top.n > 0 ? top.name.toLowerCase() : '';
  const c = ch.classFile;
  let role = { WARRIOR: 'melee', PALADIN: 'melee', HUNTER: 'ranged', ROGUE: 'agile', PRIEST: 'caster', SHAMAN: 'melee', MAGE: 'caster', WARLOCK: 'caster', DRUID: 'caster' }[c] || 'melee';
  if (/protection/.test(t) && (c === 'WARRIOR' || c === 'PALADIN')) role = 'tank';
  else if (/holy|discipline|restoration/.test(t) && /PRIEST|PALADIN|SHAMAN|DRUID/.test(c)) role = 'healer';
  else if (/feral/.test(t)) role = 'agile';
  else if (/elemental/.test(t)) role = 'caster';
  return { role, why: top && top.n > 0 ? `${c.toLowerCase()} with most talent points in ${top.name}` : `${(c || '').toLowerCase()} default` };
}

// Feral druids fight in cat or bear form, where the weapon's damage doesn't count: only its stats do.
export function weightsFor(ch, role) {
  const w = { ...WEIGHTS[role] };
  if (ch.classFile === 'DRUID' && (role === 'agile' || role === 'tank' || role === 'melee')) { w.dps = 0; w.rdps = 0; }
  return w;
}
export function score(st, w, group) {
  if (!st) return 0;
  let s = 0;
  for (const [k, v] of Object.entries(st)) if (w[k] && typeof v === 'number') s += w[k] * v;
  if (st.dmin != null && st.dmax != null && st.speed) {
    const dps = ((st.dmin + st.dmax) / 2) / (st.speed / 1000);
    s += dps * ((group === 'ranged' ? w.rdps : w.dps) || 0);
  } else if (typeof st.dps === 'number') s += st.dps * ((group === 'ranged' ? w.rdps : w.dps) || 0);
  return s;
}

export class Gear {
  // planner: Planner (Questie access + quest checks); cache: LegworkDB.items; pole: Polestar item data or null
  constructor(planner, cache, pole) { this.p = planner; this.db = planner.db; this.cache = cache || {}; this.pole = pole; }

  // { group, inv, il, req, cls, sub, st, from } for an item id, or null when nothing knows its stats yet.
  info(id) {
    const c = this.cache[id] || this.cache[String(id)];
    if (c && c.loc) return { inv: invOf(c.loc), group: groupOf(c.loc), il: c.il, req: c.req, cls: c.cls, sub: c.sub, st: c.st || {}, from: 'game' };
    const p = this.pole?.items.get(Number(id));
    if (p) return { inv: p.inv, group: INV[p.inv] || null, il: p.il, req: p.req, cls: p.cls, sub: p.sub, st: p.st, classMask: p.classMask, from: 'Polestar' };
    return null;
  }

  canUse(ch, it, cls, sub) {
    if (it.classMask && ch.classId && !(it.classMask & (2 ** (ch.classId - 1)))) return { ok: false };
    const def = CLASS[ch.classFile];
    if (!def) return { ok: true };
    const skills = new Set(list(ch.skills).map(s => String(s.name).toLowerCase()));
    // A snapshot can hold professions only, or weapon skills but no armour: then nothing says what's missing.
    const lists = names => Object.values(names).some(n => skills.has(n.toLowerCase()));
    if (cls === 4) {
      if (sub === 0) return { ok: true }; // rings, necks, trinkets, some cloaks
      if (!def.armor.includes(sub)) return { ok: false };
      const need = ARMOR[sub];
      if (sub === 4 && ch.level < (def.plateAt || 99)) return ch.level + 3 >= def.plateAt ? { ok: true, later: `Plate at level ${def.plateAt}` } : { ok: false };
      if (sub === 3 && def.mailAt && ch.level < def.mailAt) return ch.level + 3 >= def.mailAt ? { ok: true, later: `Mail at level ${def.mailAt}` } : { ok: false };
      if (need && lists(ARMOR) && [1, 2, 3, 4, 6].includes(sub) && !skills.has(need.toLowerCase())) return { ok: true, train: need };
      return { ok: true };
    }
    if (cls === 2) {
      if (sub === 20 || sub === 14) return { ok: false }; // fishing poles, misc
      if (!def.weapon.includes(sub)) return { ok: false };
      // Off-hand weapons need Dual Wield: rogues from the start, warriors and hunters from level 20.
      if (it.inv === 22 && !(ch.classFile === 'ROGUE' || ((ch.classFile === 'WARRIOR' || ch.classFile === 'HUNTER') && ch.level >= 20))) return { ok: false };
      const need = WEAPON[sub];
      if (need && lists(WEAPON) && !skills.has(need.toLowerCase())) return { ok: true, train: need };
      return { ok: true };
    }
    return { ok: false };
  }

  // Current gear: { slotId: { id, name, group, st, il, score } }
  equipped(ch, w) {
    const out = {};
    // The addon writes gear as a list of { s = slot, id, loc, il, st }.
    const raw = ch.raw?.gear || {};
    const pairs = Array.isArray(raw) ? raw.map(g => [g?.s, g]) : Object.entries(raw).map(([k, g]) => [g?.s ?? k, g]);
    for (const [slot, g] of pairs) {
      if (!g || !g.id || !slot) continue;
      const inf = this.info(g.id) || {};
      const st = g.st && Object.keys(g.st).length ? g.st : inf.st || {};
      const group = groupOf(g.loc) || inf.group;
      out[slot] = { id: g.id, name: this.db.name('Item', g.id) || g.name || `item ${g.id}`, group, il: g.il || inf.il, st, score: score(st, w, group) };
    }
    return out;
  }

  // What an item of this group would take the place of: { score, name, slot, note }. A two-hander takes
  // the place of both hands, so its gain counts the off-hand you'd put away (#5).
  replaces(eq, g) {
    const slots = SLOTS[g] || [];
    const worn = slots.map(s => eq[s]).filter(Boolean);
    if ((g === 'onehand' || g === 'mainhand') && eq[16]?.group === 'twohand') return { score: eq[16].score, name: eq[16].name, slot: 16, note: 'replaces your two-hander (pair it with an off-hand)' };
    if (g === 'offhand' && eq[16]?.group === 'twohand') return { score: eq[16].score, name: eq[16].name, slot: 17, note: 'needs a one-hander: you wear a two-hander now' };
    if (g === 'twohand') {
      const mh = eq[16], oh = eq[17];
      return { score: (mh?.score || 0) + (oh?.score || 0), name: [mh?.name, oh?.name].filter(Boolean).join(' + ') || 'nothing', slot: 16, note: oh ? `a two-hander: you would put away ${oh.name} too, and that is counted` : undefined };
    }
    if (!worn.length) return { score: 0, name: 'nothing', slot: slots[0] };
    if (worn.length < slots.length) return { score: 0, name: 'nothing', slot: slots.find(s => !eq[s]) };
    const low = worn.reduce((a, b) => (a.score <= b.score ? a : b));
    return { score: low.score, name: low.name, slot: slots.find(s => eq[s] === low) };
  }

  // Better pieces the character already has, in bags or bank, by gain (#5). { list, lookup (ids with no stats yet) }
  owned(ch, eq, w) {
    const out = [], lookup = [];
    const wornIds = new Set(Object.values(eq).map(e => e.id));
    for (const id of new Set([...ch.bags.keys(), ...ch.bank.keys()])) {
      if (wornIds.has(id)) continue;
      const it = this.db.item(id);
      if (it && it.class !== 2 && it.class !== 4) continue;
      const inf = this.info(id);
      if (!inf) { if (it) lookup.push(id); continue; }
      if (!inf.group || (inf.req || it?.requiredLevel || 0) > ch.level) continue;
      const use = this.canUse(ch, inf, inf.cls ?? it?.class, inf.sub ?? it?.subClass);
      if (!use.ok || use.later) continue;
      const cur = this.replaces(eq, inf.group);
      const gain = score(inf.st, w, inf.group) - cur.score;
      if (gain <= 0.5) continue;
      out.push({ id, name: it?.name || this.db.name('Item', id) || `item ${id}`, slot: SLOT_NAMES[cur.slot] || inf.group, where: ch.bags.has(id) ? 'in your bags' : 'in your bank',
        gain: +gain.toFixed(1), gainPct: cur.score > 0 ? Math.round((gain / cur.score) * 100) : null, replaces: cur.name, train: use.train, note: cur.note });
    }
    return { list: out.sort((a, b) => b.gain - a.gain), lookup };
  }

  // How the character gets an item: the easiest source they can use, with effort 1 (easy) .. 5 (hard).
  howToGet(ch, id) {
    const it = this.db.item(id);
    if (!it) return null;
    const best = [];
    for (const qid of list(it.questRewards)) {
      if (ch.completed.has(qid)) continue;
      const q = this.p.quest(qid);
      if (!q || !this.p.raceOk(q, ch) || !this.p.classOk(q, ch)) continue;
      if ((q.requiredLevel || 0) > ch.level + 3 || (q.questLevel || 0) > ch.level + 5) continue;
      const blocked = this.p.blockers(q, ch).length > 0;
      const inLog = ch.log.has(qid);
      const dz = this.p.z.dungeon(q.zoneOrSort);
      const lvlGate = (q.requiredLevel || 0) > ch.level ? q.requiredLevel : null;
      best.push({ kind: 'quest', id: qid, name: q.name, effort: inLog ? 1 : dz ? 4 : blocked ? 3 : 2, group: !!dz, inLog, level: lvlGate, text: `${inLog ? 'reward from' : 'quest reward:'} "${q.name}"${dz ? ` (${dz.name} quest)` : ''}${lvlGate ? `, from level ${lvlGate}` : ''}` });
    }
    for (const v of list(it.vendors).slice(0, 6)) {
      const npc = this.db.npc(v);
      const fr = String(npc?.friendlyToFaction || '');
      if (fr && ch.faction && !fr.includes(ch.faction[0])) continue;
      const l = this.p.where('npc', v);
      if (!l) continue;
      // Rank and reputation vendors: Questie knows who sells it, not what they ask for.
      const gate = EARNED_ITEM.test(it.name || '') ? 'needs a PvP rank' : EARNED_VENDOR.test(npc?.subName || '') ? 'may need honor, a PvP rank or reputation' : null;
      best.push({ kind: 'vendor', id: v, name: l.name, loc: l, effort: gate ? 5 : 1, gate: gate || undefined, text: `sold by ${l.name}${this.p.placeText(l)}${gate ? ` (${gate}: check in game)` : ''}` });
    }
    for (const n of list(it.npcDrops).slice(0, 30)) {
      const npc = this.db.npc(n);
      if (!npc) continue;
      const lvl = npc.maxLevel || npc.minLevel || 0;
      if (lvl && lvl > ch.level + 4) continue;
      const l = this.p.where('npc', n);
      if (!l) continue;
      const rate = this.pole?.drops.get(Number(id))?.get(Number(n)) ?? this.p.x.drops?.rate(id, n);
      const boss = npc.rank === 3 || npc.rank === 1;
      const inst = l.instance;
      if (!inst && !boss && (rate == null || rate < 1)) continue; // a world drop with no known chance isn't a plan
      const r = rate != null ? `, ${rate >= 10 ? Math.round(rate) : +rate.toFixed(1)}% drop` : '';
      best.push({ kind: 'drop', id: n, name: l.name, loc: l, instance: inst, effort: inst ? (rate != null && rate >= 10 ? 3 : 4) : rate >= 20 ? 2 : 3, group: !!inst,
        rate, text: `drops from ${l.name}${inst ? ` in ${inst}` : ''}${r}${inst ? '' : this.p.placeText(l)}` });
    }
    best.sort((a, b) => a.effort - b.effort || (b.rate || 0) - (a.rate || 0));
    return best.length ? best : null;
  }

  // Which of a boss's drops beat what the player wears: [{ id, name, slot, gain, rate }].
  lootUpgrades(ch, itemIds, npcIds = [], role) {
    const r = roleFor(ch, role ?? ch.role);
    const w = weightsFor(ch, r.role);
    const eq = this.equipped(ch, w);
    const out = [];
    const wornIds = new Set(Object.values(eq).map(e => e.id));
    for (const id of itemIds) {
      if (wornIds.has(Number(id)) || ch.bags?.has(Number(id)) || ch.bank?.has(Number(id))) continue; // already yours
      const it = this.db.item(id); const inf = this.info(id);
      if (!it || !inf || !inf.group || FISHING.test(it.name || '')) continue;
      if (!this.canUse(ch, inf, inf.cls ?? it.class, inf.sub ?? it.subClass).ok) continue;
      if ((inf.req || 0) > ch.level + 5) continue;
      const s = score(inf.st, w, inf.group);
      const cur = this.replaces(eq, inf.group);
      const gain = s - cur.score;
      if (gain <= 0.5) continue;
      let rate;
      for (const n of npcIds) { const v = this.pole?.drops.get(Number(id))?.get(Number(n)) ?? this.p.x.drops?.rate(id, n); if (v != null) { rate = v >= 10 ? Math.round(v) : +v.toFixed(1); break; } }
      out.push({ id, name: it.name, slot: inf.group === 'twohand' ? 'Two-hand' : SLOT_NAMES[cur.slot] || inf.group, gain: +gain.toFixed(1), rate, note: cur.note });
    }
    return out.sort((a, b) => b.gain - a.gain);
  }

  // The upgrade list. opts: { role, weights, ahead (levels), limit, perSlot, noDungeons }
  upgrades(ch, opts = {}) {
    const r = roleFor(ch, opts.role ?? ch.role);
    const w = { ...weightsFor(ch, r.role), ...(opts.weights || {}) };
    const ahead = opts.ahead ?? 3;
    const eq = this.equipped(ch, w);
    const hasGear = Object.keys(eq).length > 0;
    const yours = this.owned(ch, eq, w);
    const lookup = [...yours.lookup]; const out = []; let considered = 0;
    for (const id of this.db.ids('Item')) {
      const it = this.db.item(id);
      if (!it || (it.class !== 2 && it.class !== 4)) continue;
      const req = it.requiredLevel || 0;
      if (req > ch.level + ahead) continue;
      if ((it.itemLevel || 0) < Math.max(5, ch.level - 12)) continue;
      if (FISHING.test(it.name || '')) continue; // a tool, not a weapon
      if (!list(it.questRewards).length && !list(it.npcDrops).length && !list(it.vendors).length) continue;
      if (ch.bags.has(id) || ch.bank.has(id) || Object.values(eq).some(e => e.id === id)) continue;
      const use = this.canUse(ch, {}, it.class, it.subClass);
      if (!use.ok) continue;
      const inf = this.info(id);
      if (!inf) { lookup.push(id); continue; }
      const real = this.canUse(ch, inf, inf.cls ?? it.class, inf.sub ?? it.subClass);
      if (!real.ok || !inf.group) continue;
      // Item level far above what the item asks for: placeholder or event gear, not a levelling piece.
      if ((inf.il || 0) > Math.max(inf.req || 0, req, 1) + 20) continue;
      considered++;
      const s = score(inf.st, w, inf.group);
      const cur = this.replaces(eq, inf.group);
      const gain = s - cur.score;
      if (gain <= 0.5 || (cur.score > 0 && gain / cur.score < 0.04)) continue;
      const how = this.howToGet(ch, id);
      if (!how) continue;
      const src = opts.noDungeons ? how.filter(x => !x.group) : how;
      if (!src.length) continue;
      const pick = src[0];
      out.push({
        id, name: it.name, slot: SLOT_NAMES[cur.slot] || inf.group, group: inf.group, il: inf.il, req,
        gain: +gain.toFixed(1), gainPct: cur.score > 0 ? Math.round((gain / cur.score) * 100) : null, replaces: cur.name,
        how: pick.text, effort: pick.effort, src: pick, needsGroup: pick.group || undefined, quest: pick.kind === 'quest' ? pick.id : undefined,
        alsoFrom: src.slice(1, 3).map(x => x.text), train: real.train, later: real.later || (req > ch.level ? `wearable at level ${req}` : undefined),
        note: cur.note, stats: inf.from,
      });
    }
    // Best value for the effort first: big gains that are easy to get.
    out.sort((a, b) => b.gain / (b.effort + 1) - a.gain / (a.effort + 1));
    const perSlot = opts.perSlot ?? 2;
    const counts = {}; const picked = [];
    for (const u of out) { counts[u.slot] = (counts[u.slot] || 0) + 1; if (counts[u.slot] <= perSlot) picked.push(u); }
    return {
      role: `${ROLE_NAMES[r.role]} (${r.why})`, weights: w,
      gearKnown: hasGear ? `${Object.keys(eq).length} equipped items` : 'none: press Load my plan in game once so Legwork can read your gear',
      alreadyYours: hasGear && yours.list.length ? yours.list.slice(0, 8) : undefined,
      upgrades: picked.slice(0, opts.limit ?? 15), considered,
      waitingForStats: lookup.length,
      lookup: lookup.slice(0, 400),
    };
  }
}
