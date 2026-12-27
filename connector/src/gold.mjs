// Gold: what to sell, what to gather or farm, and which crafts pay, priced with the player's own
// Auctionator scans. Pace (nodes or kills an hour) comes from the player's own play log once it
// has enough, else a stated estimate.
import { BOSSES } from './bosses.mjs';

const list = v => (Array.isArray(v) ? v : v && typeof v === 'object' ? Object.values(v) : []);
export const money = c => {
  c = Math.round(c || 0);
  const g = Math.floor(c / 10000), s = Math.floor((c % 10000) / 100), cu = c % 100;
  return g ? `${g}g ${s}s` : s ? `${s}s ${cu}c` : `${cu}c`;
};

// Gathering nodes and the skill each needs (game facts). Matched against Questie object names.
export const NODES = {
  Mining: [['Copper Vein', 1], ['Tin Vein', 65], ['Incendicite Mineral Vein', 65], ['Silver Vein', 75], ['Ooze Covered Silver Vein', 75],
    ['Lesser Bloodstone Deposit', 75], ['Iron Deposit', 125], ['Indurium Mineral Vein', 150], ['Gold Vein', 155], ['Ooze Covered Gold Vein', 155],
    ['Mithril Deposit', 175], ['Ooze Covered Mithril Deposit', 175], ['Truesilver Deposit', 230], ['Ooze Covered Truesilver Deposit', 230],
    ['Dark Iron Deposit', 230], ['Small Thorium Vein', 245], ['Ooze Covered Thorium Vein', 245], ['Rich Thorium Vein', 275], ['Ooze Covered Rich Thorium Vein', 275]],
  Herbalism: [['Peacebloom', 1], ['Silverleaf', 1], ['Earthroot', 15], ['Mageroyal', 50], ['Briarthorn', 70], ['Stranglekelp', 85], ['Bruiseweed', 100],
    ['Wild Steelbloom', 115], ['Grave Moss', 120], ['Kingsblood', 125], ['Liferoot', 150], ['Fadeleaf', 160], ['Goldthorn', 170], ["Khadgar's Whisker", 185],
    ['Wintersbite', 195], ['Firebloom', 205], ['Purple Lotus', 210], ["Arthas' Tears", 220], ['Sungrass', 230], ['Blindweed', 235], ['Ghost Mushroom', 245],
    ['Gromsblood', 250], ['Golden Sansam', 260], ['Dreamfoil', 270], ['Mountain Silversage', 280], ['Plaguebloom', 285], ['Icecap', 290], ['Black Lotus', 300]],
};
const NODE_SKILL = new Map(Object.entries(NODES).flatMap(([prof, l]) => l.map(([n, s]) => [n.toLowerCase(), { prof, skill: s }])));
// Skill colours: orange always gives a point; yellow usually; green rarely.
const CHANCE = { optimal: 1, medium: 0.7, easy: 0.25, trivial: 0 };

const FEW = 20, ROUGH = 60, GUESS = 60, RESPAWN = 330; // kills, kills, kills an hour, seconds
let bosses;
const bossNames = () => (bosses ??= new Set(Object.values(BOSSES).flatMap(d => d.bosses || []).map(n => String(n).toLowerCase())));

export class Gold {
  constructor(planner, prices) { this.p = planner; this.db = planner.db; this.pr = prices; }

  price(id) { return this.pr.get(id); }
  // What a stack is worth to the player: the auction price when it sells, else the vendor.
  value(id) {
    const a = this.price(id); const v = this.pr.vendorPrice(id);
    if (a && (!v || a.price > v)) return { each: a.price, where: 'auction', age: a.ageDays, seen: a.seen };
    if (v) return { each: v, where: 'vendor' };
    return null;
  }
  // Rough cost to buy an item: the auction price, else what a vendor sells it for (about 4x what it pays).
  cost(id) {
    const a = this.price(id); if (a) return { each: a.price, where: 'auction' };
    const it = this.db.item(id); const v = this.pr.vendorPrice(id);
    if (v && list(it?.vendors).length) return { each: v * 4, where: 'vendor' };
    return null;
  }

  // Items in the bags worth more at the auction house than at a vendor. keep: what a quest will still take (id -> { n }).
  sell(ch, limit = 12, keep = new Map()) {
    const out = [];
    for (const [id, all] of ch.bags) {
      const n = all - (keep.get(id)?.n || 0); if (n <= 0) continue;
      const a = this.price(id); if (!a) continue;
      const v = this.pr.vendorPrice(id) || 0;
      if (a.price < Math.max(v * 1.3, 50)) continue;
      out.push({ id, name: this.db.name('Item', id) || `item ${id}`, count: n, each: money(a.price), total: a.price * n, totalText: money(a.price * n),
        vendor: v ? money(v) : undefined, priceAge: a.ageDays, thinMarket: a.seen != null && a.seen < 3 ? 'few on the auction house: may sell slowly' : undefined });
    }
    out.sort((a, b) => b.total - a.total);
    return out.slice(0, limit);
  }

  // Gathering: for the player's gathering skills, the best nodes they can gather and the zones with the most of them.
  gather(ch, pace) {
    const skills = new Map(list(ch.skills).map(s => [String(s.name), s.rank || 0]));
    const out = [];
    const byItem = new Map(); // node name -> the items it gives and the objects that carry that name
    for (const id of this.db.ids('Item')) {
      const it = this.db.item(id);
      const objs = list(it?.objectDrops);
      if (!objs.length) continue;
      for (const o of objs) {
        const name = this.db.name('Object', o);
        const info = name && NODE_SKILL.get(name.toLowerCase());
        if (!info) continue;
        const k = name.toLowerCase();
        if (!byItem.has(k)) byItem.set(k, { name, ...info, items: new Set(), objs: new Set() });
        byItem.get(k).items.add(id); byItem.get(k).objs.add(o);
      }
    }
    for (const node of byItem.values()) {
      const have = skills.get(node.prof);
      if (have == null || have < node.skill) continue;
      // Value per node: the main item about twice, plus a small share of the extras (gems, motes).
      const vals = [...node.items].map(i => ({ id: i, v: this.value(i) })).filter(x => x.v && x.v.where === 'auction');
      if (!vals.length) continue;
      vals.sort((a, b) => b.v.each - a.v.each);
      const base = node.name.replace(/^(Ooze Covered|Small|Rich|Lesser) /i, '').replace(/ (Mineral Vein|Vein|Deposit)$/i, '').toLowerCase();
      const nm = x => (this.db.name('Item', x.id) || '').toLowerCase();
      const main = vals.find(x => nm(x) === node.name.toLowerCase()) || vals.find(x => nm(x).includes(base) && / ore$/.test(nm(x))) || vals.find(x => nm(x).includes(base)) || vals[0];
      const perNode = main.v.each * 2 + vals.filter(x => x !== main).reduce((s, x) => s + x.v.each * 0.05, 0);
      const spawnsBy = new Map();
      for (const o of node.objs) {
        const obj = this.db.object(o);
        for (const [z, pts] of Object.entries(obj?.spawns && !Array.isArray(obj.spawns) ? obj.spawns : {})) {
          if (!spawnsBy.has(+z)) spawnsBy.set(+z, []);
          spawnsBy.get(+z).push(...list(pts));
        }
      }
      const zones = [...spawnsBy].map(([zone, pts]) => ({ zone, n: pts.length, pts }))
        .filter(z => !this.p.z.dungeon(z.zone) && z.n > 0).sort((a, b) => b.n - a.n);
      if (!zones.length) continue;
      const best = zones[0];
      const own = pace?.nodes?.[this.p.z.uiMap(best.zone)];
      const perHour = own?.perHour || (best.n >= 40 ? 45 : best.n >= 15 ? 30 : 15);
      out.push({ node: node.name, profession: node.prof, skill: node.skill, item: this.db.name('Item', main.id), itemId: main.id,
        each: money(main.v.each), priceAge: main.v.age, perNode: Math.round(perNode),
        zone: this.p.z.name(best.zone), zoneId: best.zone, spawnPoints: best.n, otherZones: zones.slice(1, 3).map(z => `${this.p.z.name(z.zone)} (${z.n})`),
        perHour: Math.round(perNode * perHour), perHourText: `${money(perNode * perHour)}/h`, pace: own ? `your pace: ${own.perHour} nodes/h` : `estimate: ${perHour} nodes/h`,
        center: centerOf(best.pts) });
    }
    out.sort((a, b) => b.perHour - a.perHour);
    return out;
  }

  // Mobs the player has looted, ranked by what a kill is worth at today's prices (from the play log).
  // One lucky drop in five kills is not a farm: until FEW kills there is no gold per hour at all, and up to ROUGH
  // the drop chances lean on Questie's. The pace is the player's own when it was timed, and never more than what
  // respawns. A boss is no farm.
  farm(ch, loot) {
    const out = [];
    for (const [npcId, r] of Object.entries(loot || {})) {
      if (!r.kills || r.kills < 5) continue;
      const npc = this.db.npc(+npcId);
      if (npc?.rank === 3 || (npc && bossNames().has(String(npc.name).toLowerCase()))) continue;
      let worth = r.copper || 0;
      const items = [], lean = Math.max(0, ROUGH - r.kills);
      for (const [id, n] of Object.entries(r.items || {})) {
        const v = this.value(+id); if (!v) continue;
        const known = this.p.x?.drops?.rate(+id, +npcId);
        // Questie doesn't know the chance: a drop seen once or twice counts as rarer than it looked.
        const per = known != null ? (n + (known / 100) * lean) / (r.kills + lean) : n <= 2 ? n / (r.kills + lean) : n / r.kills;
        worth += v.each * per * r.kills;
        items.push({ name: this.db.name('Item', +id) || `item ${id}`, perKill: +per.toFixed(3), seen: n, each: money(v.each), where: v.where });
      }
      const perKill = worth / r.kills;
      const loc = this.p.where('npc', +npcId);
      const timed = r.timed >= 10 && r.secs > 0 ? (r.timed / r.secs) * 3600 : null;
      const respawn = loc?.spawns && !loc.instance ? loc.spawns * (3600 / RESPAWN) : Infinity;
      const hourly = Math.max(1, Math.round(Math.min(timed ?? GUESS, respawn)));
      const few = r.kills < FEW;
      const lvl = npc?.maxLevel || npc?.minLevel || 0;
      if (lvl && lvl < ch.level - 12) continue; // too low to be worth the time any more
      out.push({ mob: npc?.name || r.name || `NPC ${npcId}`, npcId: +npcId, kills: r.kills, perKill: money(perKill), perKillCopper: Math.round(perKill),
        perHour: few ? undefined : money(perKill * hourly), perHourCopper: few ? 0 : Math.round(perKill * hourly),
        pace: few ? undefined : `${hourly} kills an hour, ${hourly < (timed ?? GUESS) ? `all that respawn (${loc.spawns} of them)` : timed ? 'timed from your own kills' : 'a guess: not timed yet'}`,
        sample: few ? `only ${r.kills} kills: too few to say what it pays an hour` : `from ${r.kills} kills${r.kills < ROUGH ? ', so rough' : ''}`, where: loc ? this.p.placeText(loc).trim() : undefined,
        topLoot: items.sort((a, b) => b.perKill - a.perKill).slice(0, 3) });
    }
    out.sort((a, b) => b.perHourCopper - a.perHourCopper || b.perKillCopper - a.perKillCopper);
    return out.slice(0, 8);
  }

  // Crafts from the recipes the player has opened in game: profit per craft, and cheapest skill-ups.
  craft(ch, recipes) {
    const profits = [], skillUps = [];
    for (const [prof, rs] of Object.entries(recipes || {})) {
      for (const r of list(rs)) {
        if (!r || !r.item) continue;
        let cost = 0, known = true; const parts = [];
        for (const g of list(r.reagents)) {
          const c = this.cost(g.id); if (!c) { known = false; parts.push(`${g.n}x ${this.db.name('Item', g.id) || g.name || g.id} (no price)`); continue; }
          cost += c.each * g.n; parts.push(`${g.n}x ${this.db.name('Item', g.id) || g.name || g.id} ${money(c.each)}${c.where === 'vendor' ? ' (vendor)' : ''}`);
        }
        const made = r.n || 1;
        const sale = this.price(r.item);
        const name = this.db.name('Item', r.item) || r.name || `item ${r.item}`;
        if (known && sale) {
          const net = sale.price * made * 0.95 - cost; // 5% auction cut
          if (net > 0) profits.push({ profession: prof, recipe: name, cost: money(cost), sells: money(sale.price * made), profit: money(net), profitCopper: Math.round(net), priceAge: sale.ageDays, thinMarket: sale.seen != null && sale.seen < 3 || undefined, reagents: parts });
        }
        const chance = CHANCE[r.c] ?? 0;
        if (chance > 0 && known) {
          const back = sale ? sale.price * made * 0.95 : (this.pr.vendorPrice(r.item) || 0) * made;
          const perPoint = Math.max(0, cost - back * 0.5) / chance; // assume half of what you make can be sold back
          skillUps.push({ profession: prof, recipe: name, colour: r.c, costPerPoint: money(perPoint), perPointCopper: Math.round(perPoint), reagents: parts });
        }
      }
    }
    profits.sort((a, b) => b.profitCopper - a.profitCopper);
    skillUps.sort((a, b) => a.perPointCopper - b.perPointCopper);
    return { profits: profits.slice(0, 10), skillUps: skillUps.slice(0, 8) };
  }
}

function centerOf(pts) {
  const p = pts.filter(x => Array.isArray(x) && x[0] >= 0);
  if (!p.length) return null;
  const cx = p.reduce((s, x) => s + x[0], 0) / p.length, cy = p.reduce((s, x) => s + x[1], 0) / p.length;
  // The real spawn point nearest the middle, so the arrow lands on a node, not between two hills.
  let best = p[0], bd = Infinity;
  for (const x of p) { const d = (x[0] - cx) ** 2 + (x[1] - cy) ** 2; if (d < bd) { bd = d; best = x; } }
  return { x: best[0], y: best[1] };
}

// Gathering pace from the play log: nodes looted per hour in each zone, over stretches with no gap above 10 minutes.
export function paceFrom(journal) {
  const byZone = {};
  const rows = list(journal).filter(r => r && r.e === 'gather' && r.t);
  for (const r of rows) (byZone[r.m || 0] ||= []).push(r.t);
  const nodes = {};
  for (const [z, ts] of Object.entries(byZone)) {
    ts.sort((a, b) => a - b);
    let n = 0, secs = 0;
    for (let i = 1; i < ts.length; i++) { const gap = ts[i] - ts[i - 1]; if (gap <= 600) { secs += gap; n++; } }
    if (n >= 15 && secs > 600) nodes[z] = { perHour: Math.round((n / secs) * 3600), nodes: n };
  }
  return { nodes };
}
