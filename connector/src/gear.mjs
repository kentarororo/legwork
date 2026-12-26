// Gear upgrades: for each slot, what the character could wear soon that beats what they wear now,
// and where it comes from (quest reward, drop, vendor), from Questie's item sources.
// Item stats come from the game itself (the addon reads them, account-wide cache), else from
// Polestar's item data when the player has Polestar installed.
import { bossesFor, dungeonWith } from './bosses.mjs';
import { SIM, SIM_SOURCE, SIM_URL } from './weights.mjs';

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

// ---------- one unit for hit, crit and the rest ----------
// The game gives these as rating (10 hit rating is 1%), Polestar's data as percent. Everything here works in
// percent: a "+10 hit" belt and a "1% hit" belt are the same belt. Forever's rates are the same at every
// level: hit, haste and expertise 10, crit 14, dodge 12 (classicwowforever.com/hit-cap and MythicSim, Dec
// 2026). Parry, block and defense are the level 60 rates of the rating system; Forever's aren't confirmed.
export const RATING = { hit: 10, crit: 14, haste: 10, expertise: 10, dodge: 12, parry: 15, block: 5, defense: 1.5 };
// Hit and crit are one stat on Forever, for melee, shots and spells; older item data still lists the spell half apart.
const TWIN = { spellHit: 'hit', spellCrit: 'crit', spellHaste: 'haste' };
export function percents(st, from) {
  const out = {};
  for (const [k, v] of Object.entries(st || {})) {
    if (typeof v !== 'number') continue;
    const key = TWIN[k] || k;
    if (!RATING[key]) { out[key] = v; continue; }
    const x = from === 'game' ? v / RATING[key] : v;
    if (Math.abs(x) > 15 && key !== 'defense') continue; // a potion or a test item, not a piece of gear
    out[key] = key in out ? Math.max(out[key], x) : x;
  }
  return out;
}

// How often an attack misses, by how far the enemy is above level 60: the hit that takes it away. Measured from
// combat logs by Ask Mr. Robot (askmrrobot.com/forever/mechanics/hit-cap, 15 Dec 2026).
export const HIT_CAP = {
  boss: { label: 'a raid boss (level 63)', physical: 8, spell: 17 },
  dungeon: { label: 'a level 62 dungeon boss', physical: 6, spell: 6 },
  even: { label: 'enemies of your own level', physical: 5, spell: 4 },
};
const SPELL_ROLES = new Set(['caster', 'healer']);

// Rough weights per role, per point (hit, crit, haste, expertise, dodge, parry, block: per 1%). Primary stat = 1.
// Weapon damage per second is "dps". They rank pieces while levelling and for tanks and healers; at level 60 a
// damage build uses simulated weights instead (weights.mjs). The player can pick a role in Settings.
export const WEIGHTS = {
  melee: { str: 1, agi: 0.6, sta: 0.4, ap: 0.5, crit: 9, hit: 9, haste: 7, expertise: 9, armor: 0.01, int: 0.1, spi: 0.05, dps: 6 },
  agile: { agi: 1, str: 0.5, sta: 0.4, ap: 0.5, crit: 9, hit: 9, haste: 7, expertise: 9, armor: 0.01, dps: 5 },
  ranged: { agi: 1, int: 0.3, sta: 0.4, rap: 0.45, ap: 0.15, crit: 9, hit: 9, haste: 6, str: 0.1, spi: 0.1, armor: 0.01, rdps: 6, dps: 0.5 },
  meleehunter: { agi: 1, str: 0.5, int: 0.3, sta: 0.4, ap: 0.45, crit: 10, hit: 8, haste: 7, expertise: 10, armor: 0.01, dps: 6, rdps: 0.5 },
  caster: { sp: 1, int: 0.6, spi: 0.4, sta: 0.5, crit: 8, hit: 8, haste: 7, mpr: 1.5, armor: 0.005, rdps: 1.5,
    spShadow: 0.5, spFire: 0.5, spFrost: 0.5, spArcane: 0.3, spNature: 0.3, spHoly: 0.2 },
  healer: { heal: 0.5, sp: 0.55, int: 0.8, spi: 0.5, mpr: 2, sta: 0.3, crit: 6, haste: 5, armor: 0.005 },
  tank: { sta: 1, armor: 0.06, defense: 1.5, dodge: 15, parry: 12, block: 6, blockValue: 0.3, str: 0.5, agi: 0.6, hit: 5, expertise: 5, dps: 2 },
};
const ROLE_NAMES = { melee: 'melee (Strength)', agile: 'melee (Agility)', ranged: 'ranged (Agility)', meleehunter: 'melee hunter', caster: 'caster', healer: 'healer', tank: 'tank' };
export const ROLES = ['auto', 'tank', 'healer', 'melee', 'agile', 'ranged', 'meleehunter', 'caster'];

const topTree = ch => {
  const top = list(ch.raw?.talents).filter(t => t && t.name).sort((a, b) => (b.n || 0) - (a.n || 0))[0];
  return top && top.n > 0 ? top.name : null;
};
// Role from class, where the talent points went and how they really fight ("auto"), unless the player chose one.
export function roleFor(ch, chosen) {
  if (chosen && WEIGHTS[chosen]) return { role: chosen, why: 'chosen in Settings' };
  const top = topTree(ch), t = (top || '').toLowerCase();
  const c = ch.classFile;
  if (c === 'HUNTER' && ch.style?.role === 'meleehunter') return { role: 'meleehunter', why: ch.style.why };
  let role = { WARRIOR: 'melee', PALADIN: 'melee', HUNTER: 'ranged', ROGUE: 'agile', PRIEST: 'caster', SHAMAN: 'melee', MAGE: 'caster', WARLOCK: 'caster', DRUID: 'caster' }[c] || 'melee';
  if (/protection/.test(t) && (c === 'WARRIOR' || c === 'PALADIN')) role = 'tank';
  else if (/holy|discipline|restoration/.test(t) && /PRIEST|PALADIN|SHAMAN|DRUID/.test(c)) role = 'healer';
  else if (/feral/.test(t)) role = 'agile';
  else if (/elemental/.test(t)) role = 'caster';
  return { role, why: top ? `${c.toLowerCase()} with most talent points in ${top}` : `${(c || '').toLowerCase()} default` };
}

// The simulated build that fits this character, or null: level 60 only, and only for the role its talents play.
export function simFor(ch, role) {
  if ((ch.level || 0) < 60) return null;
  if (role === 'meleehunter') return ch.classFile === 'HUNTER' ? SIM['survival-hunter-melee'] : null;
  const tree = (topTree(ch) || '').toLowerCase();
  if (!tree || role !== roleFor({ ...ch, style: undefined }).role || role === 'tank' || role === 'healer') return null;
  return Object.values(SIM).find(x => x.cls === ch.classFile && tree.startsWith(x.tree)) || null;
}

// { w, sim, from }: the weights for a character in a role, and where they come from.
export function weighing(ch, role) {
  const sim = simFor(ch, role);
  const w = sim ? { ...sim.w } : { ...WEIGHTS[role] };
  if (sim) {
    // 14 attack power is one damage per second on the weapon, so a weapon's own damage is worth that much.
    w.dps = +((w.ap || 0) * 14).toFixed(1); w.rdps = +((w.rap || 0) * 14).toFixed(1);
    // Simulated with hit already full: below the cap a missed blow costs about what a critical one adds.
    if (!w.hit) w.hit = w.crit;
  }
  // Feral druids fight in cat or bear form, where the weapon's damage doesn't count: only its stats do.
  if (ch.classFile === 'DRUID' && (role === 'agile' || role === 'tank' || role === 'melee')) { w.dps = 0; w.rdps = 0; }
  return { w, sim, from: sim ? `${sim.label}: ${SIM_SOURCE}, ${SIM_URL}` : 'rough weights by role, not a simulation' };
}
export const weightsFor = (ch, role) => weighing(ch, role).w;

export function score(st, w, group) {
  if (!st) return 0;
  let s = 0;
  for (const [k, v] of Object.entries(st)) if (k !== 'dps' && w[k] && typeof v === 'number') s += w[k] * v;
  // An off-hand hits for half.
  const per = (group === 'ranged' ? w.rdps : w.dps * (group === 'offhand' ? 0.5 : 1)) || 0;
  if (st.dmin != null && st.dmax != null && st.speed) s += ((st.dmin + st.dmax) / 2) / (st.speed / 1000) * per;
  else if (typeof st.dps === 'number') s += st.dps * per;
  return s;
}

// What a set bonus line adds, as stats, when it says so in a way we can read: "Improves your chance to hit by 2%",
// "+40 Attack Power", "Increases your critical strike rating by 14".
export function bonusStats(text) {
  const t = String(text || '').toLowerCase(), out = {};
  const n = re => { const m = re.exec(t); return m ? +m[1] : 0; };
  const hit = n(/chance to hit[^.]*? by (\d+(?:\.\d+)?)%/) || n(/hit rating by (\d+)/) / RATING.hit || n(/\+(\d+) hit rating/) / RATING.hit;
  const crit = n(/critical strike[^.]*? by (\d+(?:\.\d+)?)%/) || n(/critical strike rating by (\d+)/) / RATING.crit || n(/\+(\d+) critical strike rating/) / RATING.crit;
  if (hit) out.hit = hit;
  if (crit) out.crit = crit;
  if (!/undead|beast|demon|when|chance on|for \d+ sec/.test(t)) {
    const ap = n(/\+(\d+) (?:ranged )?attack power/) || n(/attack power by (\d+)/);
    if (ap) out[/ranged attack power/.test(t) ? 'rap' : 'ap'] = ap;
    const sp = n(/spells? (?:and effects )?by up to (\d+)/) || n(/\+(\d+) spell (?:power|damage)/);
    if (sp) out.sp = sp;
  }
  return out;
}
// The sets worn: [{ id, name, have, b: [{ n = pieces, x = text }] }], with the bonuses the game showed for them.
const setsOf = (ch, eq) => {
  const count = new Map(), known = ch.raw?.sets || {};
  for (const e of Object.values(eq)) if (e.set) count.set(e.set, (count.get(e.set) || 0) + 1);
  return [...count].map(([id, have]) => { const k = known[id] || known[String(id)]; return { id, have, name: k?.n || `set ${id}`, read: !!k?.b, b: list(k?.b).filter(b => b && b.n) }; });
};

// What a character's hit is now and what they need: { now, exact, cap, past(before, after) }.
// Hit past the cap does nothing for abilities and spells; only a dual wielder's white swings still gain (counted half).
export function hitFor(ch, role, eq, against = 'boss') {
  const spell = SPELL_ROLES.has(role), c = ch.raw?.combat;
  const cap = HIT_CAP[against] || HIT_CAP.boss, need = spell ? cap.spell : cap.physical;
  const read = c && (spell ? c.spellHit : role === 'ranged' ? c.rangedHit ?? c.hit : c.hit);
  const gear = Object.values(eq).reduce((t, e) => t + (e.st?.hit || 0), 0)
    + setsOf(ch, eq).flatMap(s => s.b.filter(b => b.n <= s.have)).reduce((t, b) => t + (bonusStats(b.x).hit || 0), 0);
  const now = typeof read === 'number' ? read : gear;
  const dual = !spell && eq[16] && eq[17]?.weapon;
  const over = x => Math.max(0, x - need) * (dual ? 0.5 : 1);
  return { now: +now.toFixed(1), exact: typeof read === 'number', cap: need, against: cap.label, dual: !!dual, past: (before, after) => over(after) - over(before) };
}

const PER_CENT = new Set(['hit', 'crit', 'haste', 'expertise', 'dodge', 'parry', 'block']);
const STAT_NAMES = { str: 'Strength', agi: 'Agility', sta: 'Stamina', int: 'Intellect', spi: 'Spirit', ap: 'attack power', rap: 'ranged attack power', sp: 'spell power', heal: 'healing',
  mpr: 'mana per 5 s', hit: 'hit', crit: 'crit', haste: 'haste', expertise: 'expertise', dodge: 'dodge', parry: 'parry', block: 'block', blockValue: 'block value', defense: 'defense', armor: 'armor',
  spShadow: 'shadow damage', spFire: 'fire damage', spFrost: 'frost damage', spArcane: 'arcane damage', spNature: 'nature damage', spHoly: 'holy damage' };
// Under this many points two items are as good as each other: the weights aren't finer than that.
export const EVEN = 3;
function verdict(rows, x) {
  if (!rows.length) return undefined;
  const say = n => `${Math.abs(+n.toFixed(1))} points${x.sim ? `, about ${Math.abs(+(n * x.sim.dps).toFixed(1))} DPS` : ''}`;
  const [a, b] = rows;
  if (a.cantUse && a.cantUse.includes("can't")) return `None of these: ${a.cantUse}.`;
  const worn = a.have === 'wearing it';
  if (!b || b.cantUse) {
    if (worn) return `They wear ${a.name}.`;
    return a.points > EVEN ? `${a.name} is better than ${a.replaces}: +${say(a.points)}.` : a.points < -EVEN ? `Keep ${a.replaces}: ${a.name} is ${say(a.points)} worse.` : `Too close to matter: ${a.name} and ${a.replaces} are within ${say(a.points)}. Not worth effort or gold.`;
  }
  const gap = a.points - b.points, same = a.slot === b.slot;
  if (gap <= EVEN) return `Too close to matter: ${a.name} and ${b.name} are within ${say(gap)}. Not worth effort or gold; pick by what is already owned.`;
  return `${worn ? `Keep ${a.name}` : a.name}: ${say(gap)} ahead of ${b.name}${same ? '' : ` (${a.slot} against ${b.slot}: each compared with what it would replace)`}.${!worn && a.points <= EVEN ? ` But it is no real upgrade over ${a.replaces}.` : ''}`;
}
// "4% of the 8% you need against a raid boss (level 63)".
export function hitText(x) {
  const h = x.hit;
  if (!(x.w.hit > 0)) return undefined;
  const left = +(h.cap - h.now).toFixed(1);
  return `${h.now}% hit of the ${h.cap}% that never misses against ${h.against}${left > 0 ? `: ${left}% to go` : ': full, so more hit does ' + (h.dual ? 'little (only your white swings still gain)' : 'nothing')}.${h.exact ? '' : ' Counted from gear only: talents and set bonuses that add hit come on top.'}`;
}

// "Which dungeon holds most of my upgrades": per dungeon the best piece for each slot, how much they add up to, and
// how often a run drops at least one of them (from the drop chances that are known).
function whereToRun(places, x) {
  const rows = [...places].map(([dungeon, p]) => {
    const items = [...p.items.values()].sort((a, b) => b.gain - a.gain), bestPer = new Map();
    for (const i of items) if (!bestPer.has(i.slot)) bestPer.set(i.slot, i);
    const total = [...bestPer.values()].reduce((t, i) => t + i.gain, 0), known = items.filter(i => i.rate > 0);
    return { dungeon, raid: p.raid, slots: bestPer.size, points: +total.toFixed(1), aboutDps: x.sim ? +(total * x.sim.dps).toFixed(1) : undefined,
      somethingDrops: known.length ? `about ${Math.round((1 - known.reduce((t, i) => t * (1 - Math.min(100, i.rate) / 100), 1)) * 100)}% of runs` : undefined,
      best: [...bestPer.values()].slice(0, 5).map(i => `${i.name} (${i.slot}, +${+i.gain.toFixed(1)}): ${i.boss}${i.rate != null ? `, ${i.rate >= 10 ? Math.round(i.rate) : +i.rate.toFixed(1)}%` : ''}`) };
  });
  rows.sort((a, b) => !!a.raid - !!b.raid || b.points - a.points);
  return rows.length ? rows.slice(0, 6) : undefined;
}
const lossText = loses => (loses.length ? loses.map(s => (s.texts.length ? `${s.set} ${s.have} to ${s.after} pieces: ${s.texts.join('; ')}` : `${s.set} ${s.have} to ${s.after} pieces (${s.maybe.length ? `may lose, not counted: ${s.maybe.join('; ')}` : 'its bonuses aren\'t read yet'})`)).join(' / ') : undefined);

export class Gear {
  // planner: Planner (Questie access + quest checks); cache: LegworkDB.items; pole: Polestar item data or null
  constructor(planner, cache, pole) { this.p = planner; this.db = planner.db; this.cache = cache || {}; this.pole = pole; }

  // { group, inv, il, req, cls, sub, st, from } for an item id, or null when nothing knows its stats yet.
  info(id) {
    const c = this.cache[id] || this.cache[String(id)];
    if (c && c.loc) return { inv: invOf(c.loc), group: groupOf(c.loc), il: c.il, req: c.req, cls: c.cls, sub: c.sub, st: percents(c.st, 'game'), set: c.set, from: 'game' };
    const p = this.pole?.items.get(Number(id));
    if (p) return { inv: p.inv, group: INV[p.inv] || null, il: p.il, req: p.req, cls: p.cls, sub: p.sub, st: percents(p.st, 'Polestar'), classMask: p.classMask, from: 'Polestar' };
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
      const st = g.st && Object.keys(g.st).length ? percents(g.st, 'game') : inf.st || {};
      const group = groupOf(g.loc) || inf.group;
      const weapon = Number(slot) === 17 && (group === 'onehand' || (group === 'offhand' && invOf(g.loc || inf.inv) === 22));
      out[slot] = { id: g.id, name: this.db.name('Item', g.id) || g.n || g.name || `item ${g.id}`, group, il: g.il || inf.il, st, set: g.set || inf.set, weapon: weapon || undefined,
        score: score(st, w, Number(slot) === 17 ? 'offhand' : group) };
    }
    return out;
  }

  // What an item of this group would take the place of: { score, name, slot, note }. A two-hander takes
  // the place of both hands, so its gain counts the off-hand you'd put away (#5).
  replaces(eq, g) {
    const slots = SLOTS[g] || [];
    const worn = slots.map(s => eq[s]).filter(Boolean);
    const hit = (...e) => e.reduce((t, x) => t + (x?.st?.hit || 0), 0);
    if ((g === 'onehand' || g === 'mainhand') && eq[16]?.group === 'twohand') return { score: eq[16].score, hit: hit(eq[16]), out: [16], name: eq[16].name, slot: 16, note: 'replaces your two-hander (pair it with an off-hand)' };
    if (g === 'offhand' && eq[16]?.group === 'twohand') return { score: eq[16].score, hit: hit(eq[16]), out: [16], name: eq[16].name, slot: 17, note: 'needs a one-hander: you wear a two-hander now' };
    if (g === 'twohand') {
      const mh = eq[16], oh = eq[17];
      return { score: (mh?.score || 0) + (oh?.score || 0), hit: hit(mh, oh), out: [16, 17], name: [mh?.name, oh?.name].filter(Boolean).join(' + ') || 'nothing', slot: 16, note: oh ? `a two-hander: you would put away ${oh.name} too, and that is counted` : undefined };
    }
    if (!worn.length) return { score: 0, name: 'nothing', slot: slots[0] };
    if (worn.length < slots.length) return { score: 0, name: 'nothing', slot: slots.find(s => !eq[s]) };
    const low = worn.reduce((a, b) => (a.score <= b.score ? a : b));
    const slot = slots.find(s => eq[s] === low);
    return { score: low.score, hit: hit(low), out: [slot], name: low.name, slot };
  }

  // Everything a gain is worked out with, once per answer: the role, its weights, what is worn and the hit they have.
  weigh(ch, { role, weights, against } = {}) {
    const r = roleFor(ch, role ?? ch.role);
    if (role && role !== ch.role) r.why = 'as asked';
    const x = weighing(ch, r.role);
    const w = { ...x.w, ...(weights || {}) };
    const eq = this.equipped(ch, w);
    return { ch, role: r.role, roleText: `${ROLE_NAMES[r.role]} (${r.why})`, w, eq, sim: weights ? null : x.sim, from: x.from, hit: hitFor(ch, r.role, eq, against || ((ch.level || 0) >= 60 ? 'boss' : 'even')) };
  }
  // How much better an item is than what it would replace, in points: { gain, cur, now, then, loses }. A set bonus
  // that would go is counted when its text says what it gives, and hit past the cap is taken off.
  gain(x, inf) {
    const cur = this.replaces(x.eq, inf.group);
    const loses = this.setLoss(x.ch, x.eq, cur.out || [], inf);
    const gone = {};
    for (const b of loses.flatMap(l => l.texts)) for (const [k, v] of Object.entries(bonusStats(b))) gone[k] = (gone[k] || 0) + v;
    const now = x.hit.now, then = now - (cur.hit || 0) - (gone.hit || 0) + (inf.st?.hit || 0);
    return { cur, now, then: +then.toFixed(1), loses, gain: score(inf.st, x.w, inf.group) - cur.score - score(gone, x.w) - (x.w.hit || 0) * x.hit.past(now, then) };
  }
  dps(x, points) { return x.sim ? +(points * x.sim.dps).toFixed(1) : undefined; }
  // The set bonuses that go when these slots are emptied: [{ set, have, after, texts, read }].
  setLoss(ch, eq, slots, inf) {
    return setsOf(ch, eq).map(s => {
      const after = s.have - slots.filter(k => eq[k]?.set === s.id).length + (inf?.set === s.id ? 1 : 0);
      return { set: s.name, have: s.have, after, read: s.read, texts: s.b.filter(b => b.n > after && b.n <= s.have && !b.u).map(b => String(b.x)), maybe: s.b.filter(b => b.u).map(b => String(b.x)) };
    }).filter(s => s.after < s.have && (s.texts.length || s.maybe.length || !s.read));
  }

  // Better pieces the character already has, in bags or bank, by gain (#5). { list, lookup (ids with no stats yet) }
  owned(x) {
    const { ch, eq } = x, out = [], lookup = [];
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
      const { gain, cur, loses } = this.gain(x, inf);
      if (gain <= 0.5) continue;
      out.push({ id, name: it?.name || this.db.name('Item', id) || `item ${id}`, slot: SLOT_NAMES[cur.slot] || inf.group, where: ch.bags.has(id) ? 'in your bags' : 'in your bank',
        gain: +gain.toFixed(1), aboutDps: this.dps(x, gain), gainPct: cur.score > 0 ? Math.round((gain / cur.score) * 100) : null, replaces: cur.name, train: use.train, note: cur.note,
        losesSetBonus: lossText(loses) });
    }
    return { list: out.sort((a, b) => b.gain - a.gain), lookup };
  }

  // How the character gets an item: the easiest source they can use, with effort 1 (easy) .. 5 (hard).
  howToGet(ch, id) {
    const it = this.db.item(id);
    if (!it && !ch.stock?.has(Number(id))) return null;
    const best = [];
    // A vendor the player has stood at: the price in their own currency, and what they held then.
    for (const v of ch.stock?.get(Number(id)) || []) {
      const l = this.p.where?.('npc', v.npc);
      const price = v.cost.map(c => `${c.n} ${c.name}`).join(' + ');
      const held = c => (c.id ? (ch.bags?.get(Number(c.id)) || 0) + (ch.bank?.get(Number(c.id)) || 0) : 0) || c.have || 0;
      const short = v.cost.filter(c => held(c) < c.n).map(c => `${c.n - held(c)} ${c.name}`);
      best.push({ kind: 'vendor', id: v.npc, name: v.name, loc: l || undefined, effort: short.length ? 3 : 1, price, cost: v.cost.map(c => ({ ...c, have: held(c) })), seen: v.t,
        text: `sold by ${v.name}${l ? this.p.placeText(l) : v.zone ? ` in ${v.zone}` : ''} for ${price}${short.length ? ` (they need ${short.join(' and ')} more)` : ' (they have enough)'}` });
    }
    if (!it) return best;
    for (const qid of list(it.questRewards)) {
      if (ch.completed.has(qid)) continue;
      const q = this.p.quest(qid);
      if (!q || !this.p.raceOk(q, ch) || !this.p.classOk(q, ch)) continue;
      if ((q.requiredLevel || 0) > ch.level + 3 || (q.questLevel || 0) > ch.level + 5) continue;
      const blocked = this.p.blockers(q, ch).length > 0;
      const inLog = ch.log.has(qid);
      const dz = this.p.z.dungeon(q.zoneOrSort);
      const lvlGate = (q.requiredLevel || 0) > ch.level ? q.requiredLevel : null;
      // A reward far better than dungeon gear ends a raid or a very long chain, whatever the last quest looks like.
      const big = (it.itemLevel || 0) > 66 && !inLog;
      best.push({ kind: 'quest', id: qid, name: q.name, raid: big || undefined, effort: inLog ? 1 : big ? 5 : dz ? 4 : blocked ? 3 : 2, group: !!dz, inLog, level: lvlGate, text: `${inLog ? 'reward from' : 'quest reward:'} "${q.name}"${dz ? ` (${dz.name} quest)` : ''}${lvlGate ? `, from level ${lvlGate}` : ''}${big ? ' (raid or a very long chain)' : ''}` });
    }
    for (const v of list(it.vendors).slice(0, 6)) {
      if (best.some(b => b.id === Number(v) && b.price)) continue;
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
      // A boss the client lists in one dungeon is there, whatever its spawn data says (Gahz'ranka).
      let inst = l.instance;
      const home = inst && dungeonWith(l.name);
      if (home && !bossesFor(inst)?.bosses.includes(l.name)) inst = home;
      const raid = !!(inst && bossesFor(inst)?.raid);
      if (!inst && !boss && (rate == null || rate < 1)) continue; // a world drop with no known chance isn't a plan
      const r = rate != null ? `, ${rate >= 10 ? Math.round(rate) : +rate.toFixed(1)}% drop` : '';
      best.push({ kind: 'drop', id: n, name: l.name, loc: l, instance: inst, raid: raid || undefined, effort: raid ? 5 : inst ? (rate != null && rate >= 10 ? 3 : 4) : rate >= 20 ? 2 : 3, group: !!inst,
        rate, text: `drops from ${l.name}${inst ? ` in ${inst}` : ''}${r}${inst ? '' : this.p.placeText(l)}` });
    }
    best.sort((a, b) => a.effort - b.effort || (b.rate || 0) - (a.rate || 0));
    return best.length ? best : null;
  }

  // Which of a boss's drops beat what the player wears: [{ id, name, slot, gain, rate }].
  lootUpgrades(ch, itemIds, npcIds = [], role) {
    const x = this.weigh(ch, { role });
    const out = [], { eq } = x;
    const wornIds = new Set(Object.values(eq).map(e => e.id));
    for (const id of itemIds) {
      if (wornIds.has(Number(id)) || ch.bags?.has(Number(id)) || ch.bank?.has(Number(id))) continue; // already yours
      const it = this.db.item(id); const inf = this.info(id);
      if (!it || !inf || !inf.group || FISHING.test(it.name || '')) continue;
      if (!this.canUse(ch, inf, inf.cls ?? it.class, inf.sub ?? it.subClass).ok) continue;
      if ((inf.req || 0) > ch.level + 5) continue;
      const { gain, cur } = this.gain(x, inf);
      if (gain <= 0.5) continue;
      let rate;
      for (const n of npcIds) { const v = this.pole?.drops.get(Number(id))?.get(Number(n)) ?? this.p.x.drops?.rate(id, n); if (v != null) { rate = v >= 10 ? Math.round(v) : +v.toFixed(1); break; } }
      out.push({ id, name: it.name, slot: inf.group === 'twohand' ? 'Two-hand' : SLOT_NAMES[cur.slot] || inf.group, gain: +gain.toFixed(1), aboutDps: this.dps(x, gain), rate, note: cur.note });
    }
    return out.sort((a, b) => b.gain - a.gain);
  }

  // "This or that": each item against what is worn and against the others, best first. ids: item ids.
  compare(ch, ids, opts = {}) {
    const x = this.weigh(ch, opts);
    const lookup = [], rows = [];
    for (const id of ids) {
      const it = this.db.item(id), inf = this.info(id);
      const name = it?.name || this.db.name('Item', id) || `item ${id}`;
      const slot = Object.keys(x.eq).find(k => x.eq[k].id === id);
      if (!inf || !inf.group) { if (!slot) { lookup.push(id); rows.push({ id, name, unknown: true }); continue; } }
      const group = inf?.group || x.eq[slot].group, st = slot ? x.eq[slot].st : inf.st;
      const at = slot ? { cur: { name, slot: +slot, out: [+slot] }, now: x.hit.now, then: x.hit.now, loses: [], gain: 0 } : this.gain(x, inf);
      const use = inf ? this.canUse(ch, inf, inf.cls ?? it?.class, inf.sub ?? it?.subClass) : { ok: true };
      const req = inf?.req || it?.requiredLevel || 0;
      const have = slot ? 'wearing it' : ch.bags?.has(id) ? 'in your bags' : ch.bank?.has(id) ? 'in your bank' : undefined;
      rows.push({
        id, name, group, slot: group === 'twohand' ? 'Two-hand' : SLOT_NAMES[at.cur.slot] || group, points: +at.gain.toFixed(1), dps: this.dps(x, at.gain),
        replaces: slot ? undefined : at.cur.name, hitAfter: x.w.hit > 0 ? at.then : undefined, losesSetBonus: lossText(at.loses), note: at.cur.note,
        stats: Object.entries(st || {}).filter(([k]) => STAT_NAMES[k]).map(([k, v]) => `${+v.toFixed(2)}${PER_CENT.has(k) ? '%' : ''} ${STAT_NAMES[k]}`).join(', ') || undefined,
        have, howToGet: have ? undefined : this.howToGet(ch, id)?.[0]?.text,
        cantUse: use.ok ? (req > ch.level ? `from level ${req}` : use.later || (use.train ? `train ${use.train} first` : undefined)) : `a ${String(ch.classFile).toLowerCase()} can't use it`,
        effectsNotCounted: group === 'trinket' || group === 'finger' || (inf?.cls ?? it?.class) === 2 || undefined,
      });
    }
    const known = rows.filter(r => !r.unknown).sort((a, b) => !!a.cantUse - !!b.cantUse || b.points - a.points);
    return { x, rows: [...known, ...rows.filter(r => r.unknown)], lookup, verdict: verdict(known, x) };
  }

  // The upgrade list. opts: { role, weights, ahead (levels), limit, perSlot, noDungeons }
  upgrades(ch, opts = {}) {
    const x = this.weigh(ch, opts);
    const { w, eq } = x;
    const ahead = opts.ahead ?? 3;
    const hasGear = Object.keys(eq).length > 0;
    const yours = this.owned(x);
    const lookup = [...yours.lookup]; const out = [], places = new Map(); let considered = 0;
    for (const id of this.db.ids('Item')) {
      const it = this.db.item(id);
      if (!it || (it.class !== 2 && it.class !== 4)) continue;
      const req = it.requiredLevel || 0;
      if (req > ch.level + ahead) continue;
      if ((it.itemLevel || 0) < Math.max(5, ch.level - 12)) continue;
      if (FISHING.test(it.name || '')) continue; // a tool, not a weapon
      if (!list(it.questRewards).length && !list(it.npcDrops).length && !list(it.vendors).length && !ch.stock?.has(id)) continue;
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
      const { gain, cur, loses } = this.gain(x, inf);
      if (x.sim ? gain <= EVEN : gain <= 0.5 || (cur.score > 0 && gain / cur.score < 0.04)) continue;
      const how = this.howToGet(ch, id);
      if (!how) continue;
      const src = opts.noDungeons ? how.filter(x => !x.group) : how;
      if (!src.length) continue;
      const pick = src[0];
      for (const d of src) {
        if (d.kind !== 'drop' || !d.instance) continue;
        if (!places.has(d.instance)) places.set(d.instance, { raid: d.raid, items: new Map() });
        const has = places.get(d.instance).items;
        if (!has.has(id)) has.set(id, { name: it.name, slot: SLOT_NAMES[cur.slot] || inf.group, gain, boss: d.name, rate: d.rate });
      }
      out.push({
        id, name: it.name, slot: SLOT_NAMES[cur.slot] || inf.group, group: inf.group, il: inf.il, req,
        gain: +gain.toFixed(1), aboutDps: this.dps(x, gain), gainPct: cur.score > 0 ? Math.round((gain / cur.score) * 100) : null, replaces: cur.name,
        losesSetBonus: lossText(loses),
        how: pick.text, effort: pick.effort, src: pick, needsGroup: pick.group || undefined, raid: pick.raid, quest: pick.kind === 'quest' ? pick.id : undefined,
        alsoFrom: src.slice(1, 3).map(x => x.text), train: real.train, later: real.later || (req > ch.level ? `wearable at level ${req}` : undefined),
        note: cur.note, stats: inf.from,
      });
    }
    // Best value for the effort first: big gains that are easy to get. Raids and PvP ranks (5) far behind a dungeon.
    const worth = u => u.gain / (u.effort >= 5 ? 15 : u.effort + 1);
    out.sort((a, b) => worth(b) - worth(a));
    // For marks and tokens: what gives most per one of them.
    const spend = out.filter(u => u.src.cost?.length === 1).map(u => ({ item: u.name, slot: u.slot, price: u.src.price, have: u.src.cost[0].have, gain: u.gain, aboutDps: u.aboutDps, per100: +((u.gain / u.src.cost[0].n) * 100).toFixed(1) }))
      .sort((a, b) => b.per100 - a.per100).slice(0, 6);
    const perSlot = opts.perSlot ?? 2;
    const counts = {}; const picked = [];
    for (const u of out) { counts[u.slot] = (counts[u.slot] || 0) + 1; if (counts[u.slot] <= perSlot) picked.push(u); }
    return {
      role: x.roleText, weights: w, weightsFrom: x.from, hit: hitText(x), x,
      gearKnown: hasGear ? `${Object.keys(eq).length} equipped items` : 'none: press Load my plan in game once so Legwork can read your gear',
      alreadyYours: hasGear && yours.list.length ? yours.list.slice(0, 8) : undefined,
      whereToRun: whereToRun(places, x),
      bestForTokens: spend.length ? spend : undefined,
      upgrades: picked.slice(0, opts.limit ?? 15), considered,
      waitingForStats: lookup.length,
      lookup: lookup.slice(0, 400),
    };
  }
}
