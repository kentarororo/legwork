// Works out the steps to a goal from Questie's data and the character snapshot.
//
// Every step carries structured fields the scheduler and merger use; the text is only for people:
//   kind  'start' | 'do' | 'end' | 'level' | 'enter' | 'look' | 'item'
//   q, qn quest id and name          npc   who you talk to (start/end)
//   zone  outdoor zone name          inst  instance name when the step is inside a dungeon
//   place readable " in Zone (x, y)" text for the spot
// cleanStep() in the server keeps only what the addon needs (text, why, leg, done, wp, group, q, pre, travel).

const RACE_BIT = { 95: 2 ** 32, 96: 2 ** 33 };
const raceBit = id => RACE_BIT[id] ?? (id ? 2 ** (id - 1) : 0);
const hasBit = (mask, bit) => bit > 0 && Math.floor(mask / bit) % 2 === 1;
// Stand-ins of the game's own ("PvP Mine Credit Marker", "Pat's Firework Guy"): nobody you can meet.
const MARKER = /\b(credit|trigger|marker|dnt|test|firework guy|invisible|bunny)\b|\[/i;
const RANK = { 1: 'elite', 2: 'rare elite', 3: 'boss', 4: 'rare' };
const STANDING = [[42000, 'Exalted'], [21000, 'Revered'], [9000, 'Honored'], [3000, 'Friendly'], [0, 'Neutral'], [-3000, 'Unfriendly'], [-6000, 'Hostile'], [-Infinity, 'Hated']];
export const standingName = v => STANDING.find(([min]) => v >= min)[1];
// Faction templates of NPCs that belong to a reputation faction (template -> faction). Questie only has
// the template, and many Forever NPCs have none: for those the quest's reputation reward names the faction.
const TEMPLATE_FACTION = { 414: 576 };

// Questie tables come back as arrays when keys are 1..n and objects otherwise.
const at = (t, i) => (t == null ? undefined : Array.isArray(t) ? t[i - 1] : t[i] ?? t[String(i)]);
const list = v => (Array.isArray(v) ? v.filter(x => x != null) : v == null ? [] : typeof v === 'object' ? Object.values(v).filter(x => x != null) : [v]);
import { addTravel, toWorld as worldOf } from './travel.mjs';
import { bossesFor } from './bosses.mjs';
import { WINGS, WING_QUESTS, BOSS_ALSO, wingsOf } from './zones.mjs';
import { awayText, countOf, held, itemsOf, locksFor, neededLater } from './ahead.mjs';

const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const NEAR_YARDS = 60;

export class Planner {
  // extras: { drops: { rate(itemId, npcId) }, fixes: { Horde: Map, Alliance: Map } }
  constructor(db, zones, extras = {}) { this.db = db; this.z = zones; this.x = extras; this.cx = { notes: [], gaps: [] }; }

  // Start of every public entry: remembers the character for faction fixes and collects notes.
  use(ch, prefer) { this.cx = { ch, notes: [], gaps: [], prefer, fix: this.x.fixes?.[ch?.faction] }; return this.cx; }

  // A quest with this character's faction corrections applied (Questie's per-faction tables).
  quest(id) {
    const q = this.db.quest(id);
    const f = q && this.cx?.fix?.get(Number(id));
    return this.withPeople(f ? { ...q, ...f } : q);
  }
  // Who gives or takes a quest where Questie's row leaves it out: the NPC or object that lists the quest
  // itself, else whoever takes the quest before it (true for nine in ten quests in a chain). guessed says which.
  withPeople(q) {
    if (!q || (has(q.startedBy) && has(q.finishedBy))) return q;
    const id = Number(q.id), out = { ...q };
    const said = (field, was) => { const m = this.people()[field].get(id); return m ? { 1: m.npc, 2: m.obj } : was; };
    if (!has(q.finishedBy)) out.finishedBy = said('ends', q.finishedBy);
    if (!has(q.startedBy)) {
      out.startedBy = said('starts', q.startedBy);
      if (!has(out.startedBy)) {
        const pre = [...list(q.preQuestSingle), ...list(q.preQuestGroup)].map(x => this.db.quest(Math.abs(x))).filter(Boolean);
        const who = pre.map(x => list(at(x.finishedBy, 1))[0]);
        if (who.length && who[0] && who.every(x => x === who[0])) { out.startedBy = { 1: [who[0]] }; out.guessed = 'giver'; }
      }
    }
    return out;
  }
  people() {
    if (this._people) return this._people;
    const starts = new Map(), ends = new Map();
    const add = (m, q, k, id) => { q = Number(q); if (!m.has(q)) m.set(q, { npc: [], obj: [] }); m.get(q)[k].push(id); };
    for (const [entity, k] of [['Npc', 'npc'], ['Object', 'obj']]) for (const id of this.db.ids(entity) || []) {
      const e = this.db.get ? this.db.get(entity, id) : k === 'npc' ? this.db.npc(id) : this.db.object(id);
      for (const q of list(e?.questStarts)) add(starts, q, k, id);
      for (const q of list(e?.questEnds)) add(ends, q, k, id);
    }
    return (this._people = { starts, ends });
  }
  // quest -> the quests it opens.
  opens() {
    if (this._opens) return this._opens;
    const m = new Map();
    for (const id of this.db.ids('Quest')) {
      const q = this.db.quest(id);
      for (const p of [...list(q?.preQuestSingle), ...list(q?.preQuestGroup)].map(Math.abs)) { if (!m.has(p)) m.set(p, []); m.get(p).push(Number(id)); }
    }
    return (this._opens = m);
  }
  // What the quest's own words say about where to look: dungeons and zones it names (not the place to hand in),
  // and whether they name a creature. They beat every statistic: ogres "inside Dire Maul" are not the ones outside.
  saysOf(q) {
    this._says ??= new Map();
    if (this._says.has(q.id)) return this._says.get(q.id);
    const all = ` ${list(q.objectivesText).join(' ').toLowerCase()} `;
    const task = all.replace(/\b(?:return|bring|take|deliver|report|speak|talk)\b[^.]*?\b(?:to|at)\b[^.]*/g, ' ').replace(/\breturn\b[^.]*/g, ' ');
    const insts = new Set(), zones = new Set();
    for (const [name, id, inst] of this.placeNames()) if (task.includes(name) && new RegExp(`(?<![\\w'])${name.replace(/[^\w ']/g, '.')}(?![\\w])`).test(task)) { if (inst) insts.add(inst); else zones.add(id); }
    // The creature the quest has you kill is the one to loot, when it can drop the item too.
    const kills = new Set(list(at(q.objectives, 1)).map(o => Number(Array.isArray(o) ? o[0] : o)).filter(Boolean));
    const v = { all, insts, zones, kills, any: insts.size + zones.size > 0 };
    this._says.set(q.id, v);
    return v;
  }
  placeNames() {
    if (this._places) return this._places;
    const out = [], seen = new Set();
    const add = (name, id, inst) => { const n = String(name || '').toLowerCase().replace(/^the /, ''); if (n.length < 5 || seen.has(n)) return; seen.add(n); out.push([n, Number(id), inst]); };
    for (const d of this.z.dungeons?.values?.() || []) add(d.name, d.id, d.name);
    for (const [id, n] of this.z.names || []) if (this.z.uiMap(id) && !this.z.dungeon(id)) add(n, id);
    return (this._places = out);
  }

  // ---------- eligibility ----------
  raceOk(q, ch) { const m = q.requiredRaces || 0; return !m || !ch.raceId || hasBit(m, raceBit(ch.raceId)); }
  classOk(q, ch) { const m = q.requiredClasses || 0; return !m || !ch.classId || hasBit(m, 2 ** (ch.classId - 1)); }
  status(id, ch) {
    if (ch.completed.has(id)) return 'done';
    const l = ch.log.get(id);
    if (l) return l.complete ? 'ready' : 'in_log';
    return 'todo';
  }
  repValue(ch, factionId) {
    const r = (ch.reps || []).find(r => Number(r.id) === Number(factionId));
    return r ? { name: r.name, value: Number(r.value) || 0 } : null;
  }
  // The reputation faction an NPC belongs to, when it isn't friendly to the player's side
  // (Timbermaw Hold, for one). Such NPCs won't talk to you below Neutral.
  npcFaction(npcId, q, ch) {
    const n = npcId ? this.db.npc(npcId) : null;
    if (!n || !ch?.faction) return null;
    const side = ch.faction === 'Alliance' ? 'A' : 'H';
    if (String(n.friendlyToFaction || '').includes(side)) return null;
    let fid = TEMPLATE_FACTION[n.factionID];
    if (!fid) {
      const rewards = list(q?.reputationReward).filter(r => Array.isArray(r) && r[1] > 0).sort((a, b) => b[1] - a[1]);
      fid = rewards[0]?.[0];
    }
    return fid ? { fid, npc: n.name } : null;
  }
  // Who has to talk to you for this quest, and the standing they need (Neutral = 0).
  repGates(q, ch) {
    const st = this.status(q.id, ch); const out = [];
    if (st === 'done' || !(ch.reps || []).length) return out;
    const sNpc = list(at(q.startedBy || [], 1)), fNpc = list(at(q.finishedBy || [], 1));
    const who = [...(st === 'todo' ? sNpc.slice(0, 1).map(id => ['give', id]) : []), ...fNpc.slice(0, 1).map(id => ['take', id])];
    for (const [role, id] of who) {
      const f = this.npcFaction(id, q, ch);
      if (!f) continue;
      const r = this.repValue(ch, f.fid);
      if (!r || r.value >= 0) continue;
      out.push({ ...f, role, faction: r.name, value: r.value, short: -r.value });
    }
    return out;
  }
  // Quests that raise a faction's reputation and that you can take now from someone who will talk to you.
  repSources(fid, ch, limit = 5) {
    const out = [];
    for (const id of this.db.ids('Quest')) {
      if (ch.completed.has(id)) continue;
      const q = this.quest(id);
      const gain = q && list(q.reputationReward).find(r => Array.isArray(r) && r[0] === fid && r[1] > 0);
      if (!gain || (q.requiredLevel || 0) > ch.level || !this.raceOk(q, ch) || !this.classOk(q, ch)) continue;
      if (this.repGates(q, ch).length) continue;
      const pre = list(q.preQuestGroup).map(Math.abs);
      if (pre.some(p => !ch.completed.has(p))) continue;
      const single = list(q.preQuestSingle).map(Math.abs);
      if (single.length && !single.some(p => ch.completed.has(p))) continue;
      const sNpc = list(at(q.startedBy || [], 1));
      if (!sNpc.length && !ch.log.has(id)) continue;
      const giver = sNpc.length ? this.where('npc', sNpc[0]) : null;
      out.push({ id, name: q.name, rep: gain[1], inLog: ch.log.has(id) || undefined, giver: giver?.name, at: this.placeText(giver).trim() || undefined });
    }
    out.sort((a, b) => (b.inLog ? 1 : 0) - (a.inLog ? 1 : 0) || b.rep - a.rep);
    return out.slice(0, limit);
  }
  // One "get to Neutral" step per faction that gates a quest in the plan, with the fastest sources.
  repSteps(ch) {
    const out = [];
    for (const g of this.cx.repNeeds?.values() || []) {
      const src = this.repSources(g.fid, ch);
      g.fastest = src;
      out.push({ kind: 'rep', id: `rep${g.fid}`, text: `Get to Neutral with ${g.faction} (${g.short.toLocaleString('en-US')} rep to go)`,
        why: `${g.npcs.join(' and ')} won't talk to you until you're Neutral with ${g.faction}; you're ${standingName(g.value)}.` +
          (src.length ? ` Fastest: ${src.slice(0, 3).map(x => `"${x.name}" (+${x.rep})`).join(', ')}.` : ' Killing their enemies raises it too.'),
        done: { t: 'rep', id: g.fid, n: 0 } });
    }
    return out;
  }
  repNeeded() {
    const v = [...(this.cx?.repNeeds?.values() || [])];
    return v.length ? v.map(g => ({ faction: g.faction, factionId: g.fid, npcs: g.npcs, standing: standingName(g.value), value: g.value, short: g.short, fastest: g.fastest })) : undefined;
  }
  blockers(q, ch) {
    const out = [];
    for (const g of this.repGates(q, ch)) {
      out.push(`${g.npc} won't talk to you below Neutral with ${g.faction} (you're ${standingName(g.value)}, ${g.short.toLocaleString('en-US')} rep short)`);
      if (this.cx) {
        this.cx.repNeeds ??= new Map();
        const have = this.cx.repNeeds.get(g.fid) || { fid: g.fid, faction: g.faction, value: g.value, short: g.short, npcs: [] };
        if (!have.npcs.includes(g.npc)) have.npcs.push(g.npc);
        this.cx.repNeeds.set(g.fid, have);
      }
    }
    if (!this.raceOk(q, ch)) out.push('wrong race/faction');
    if (!this.classOk(q, ch)) out.push('wrong class');
    if (q.requiredMaxLevel && ch.level > q.requiredMaxLevel) out.push(`only up to level ${q.requiredMaxLevel}`);
    for (const x of list(q.exclusiveTo)) if (ch.completed.has(x)) out.push(`locked out: you did ${this.qname(x)}`);
    // Reputation: only judged when the snapshot has reputations at all.
    if ((ch.reps || []).length) {
      const [fid, min] = list(q.requiredMinRep);
      if (fid) {
        const r = this.repValue(ch, fid);
        if ((r ? r.value : 0) < min) out.push(`needs ${standingName(min)} with ${r?.name || 'faction ' + fid} (you're ${r ? standingName(r.value) : 'not known to them'})`);
      }
      const [mid, max] = list(q.requiredMaxRep);
      if (mid) { const r = this.repValue(ch, mid); if (r && r.value >= max) out.push(`only below ${standingName(max)} with ${r.name}`); }
    }
    if (q.requiredSkill) {
      const [sid, val] = list(q.requiredSkill);
      out.push(`needs skill ${sid} at ${val}`); // reported, not enforced (skill ids are not names)
    }
    return out;
  }
  qname(id) { return this.db.name('Quest', id) || `quest ${id}`; }

  // A second copy of a quest with the same name, giver and objective that requires the first: a repeat.
  repeatOf(q) {
    for (const p of [...list(q.preQuestSingle), ...list(q.preQuestGroup)].map(Math.abs)) {
      const b = this.quest(p);
      if (b && b.name === q.name && same(b.startedBy, q.startedBy) && same(b.objectives, q.objectives)) return b.id;
    }
    return null;
  }

  // ---------- vendors and trainers ----------
  // Vendors, repairers and the player's class trainers on their side, for "Sell junk" and "Train" steps.
  // Questie's npcFlags use the classic bits: 4 vendor, 16 trainer, 0x4000 repair.
  serviceNpcs(kind, ch) {
    this._svc ??= {};
    const fac = ch?.faction === 'Alliance' ? 'A' : 'H';
    const cls = String(ch?.classFile || '').toLowerCase();
    const key = `${kind}:${fac}:${cls}`;
    if (this._svc[key]) return this._svc[key];
    const out = [];
    for (const id of this.db.ids('Npc')) {
      const n = this.db.npc(id);
      if (!n || !String(n.friendlyToFaction || '').includes(fac)) continue;
      const f = Number(n.npcFlags) || 0;
      if (kind === 'repair' && !(f & 0x4000)) continue;
      if (kind === 'vendor' && !(f & 4)) continue;
      if (kind === 'trainer' && (!(f & 16) || !cls || String(n.subName || '').toLowerCase() !== `${cls} trainer`)) continue;
      const l = this.where('npc', id);
      const wp = l && !l.instance ? this.wp(l, n.subName ? `${n.name} (${n.subName})` : n.name) : null;
      if (wp) out.push({ ...wp, npc: Number(id) });
    }
    return (this._svc[key] = out);
  }
  // The nearest one to a map position (the step before), on the same continent.
  nearestService(kind, ch, from) {
    const list = this.serviceNpcs(kind, ch);
    if (!list.length || !from) return null;
    const world = ch?.world;
    const a = world ? worldOf(from, world) : null;
    let best = null, bd = Infinity;
    for (const wp of list) {
      let d;
      if (a) { const b = worldOf(wp, world); if (!b || b.c !== a.c) continue; d = Math.hypot(a.x - b.x, a.y - b.y); }
      else { if (wp.m !== from.m) continue; d = Math.hypot(wp.x - from.x, wp.y - from.y); }
      if (d < bd) { bd = d; best = wp; }
    }
    return best;
  }

  // ---------- travel ----------
  // Questie's flight masters, used as flight points until the addon has recorded the real network.
  flightMasters() {
    if (this._fms) return this._fms;
    const out = [];
    for (const id of this.db.ids('Npc')) {
      const n = this.db.npc(id);
      if (!n || !(Number(n.npcFlags) & 8) || !/master|handler|flight/i.test(n.subName || '')) continue;
      const l = this.where('npc', id);
      if (l?.x == null) continue;
      out.push({ id: `npc${id}`, name: n.name, fac: String(n.friendlyToFaction || ''), zoneName: l.zoneName, wp: this.wp(l) });
    }
    return (this._fms = out);
  }
  // Known flight points matched to a flight master: "Crossroads, The Barrens" -> the one Horde flight master in The Barrens.
  fallbackNodes(ch) {
    if (!ch?.world || !(ch.taxi || []).length) return [];
    const fac = ch.faction === 'Alliance' ? 'A' : 'H';
    const fms = this.flightMasters().filter(f => f.fac.includes(fac));
    const out = [];
    for (const name of ch.taxi) {
      const zone = String(name).split(',').pop().trim();
      const hits = fms.filter(f => f.zoneName === zone || (f.zoneName === String(name).split(',')[0].trim()));
      if (hits.length !== 1) continue;
      const w = worldOf(hits[0].wp, ch.world);
      if (w) out.push({ id: hits[0].id, n: String(name), ...w });
    }
    return out;
  }
  travelCtx(ch) {
    if (!ch || ch.settings?.travel === false) return null;
    if (this.cx.travelFor !== ch) { this.cx.travelFor = ch; this.cx.travelOpts = { fallbackNodes: (ch.taxiNodes ? [] : this.fallbackNodes(ch)), rxpTimes: this.x.rxpFlights?.[ch.faction] || null, notes: this.cx.notes }; }
    return this.cx.travelOpts;
  }

  // ---------- locations ----------
  // Pick a spawn for an NPC/object: outdoor first; inside an instance point at its entrance.
  where(entity, id) {
    const e = entity === 'npc' ? this.db.npc(id) : this.db.object(id);
    if (!e) return null;
    const spawns = e.spawns && !Array.isArray(e.spawns) ? e.spawns : {};
    let best = null;
    // When planning a quest, a spawn in the quest's own zone beats the first one listed.
    const near = this.cx?.near;
    const zids = Object.keys(spawns).map(Number);
    // The quest's words name the dungeon: the spawn in there, not one that wandered out of it.
    const told = near?.says?.insts?.size ? zids.find(z => near.says.insts.has(this.z.dungeon(z)?.name)) : null;
    if (near) zids.sort((a, b) => (near.zones.has(b) || near.maps.has(this.z.uiMap(b))) - (near.zones.has(a) || near.maps.has(this.z.uiMap(a))));
    for (const zid of told ? [told] : zids) {
      const pts = list(spawns[zid]).filter(p => Array.isArray(p));
      const d = this.z.dungeon(zid);
      const outdoor = pts.find(p => p[0] >= 0);
      if (!d && outdoor) { best = { zone: zid, x: outdoor[0], y: outdoor[1], count: pts.length }; break; }
      if (d && !best) best = { zone: zid, instance: d, count: pts.length };
    }
    if (!best && e.zoneID) { const d = this.z.dungeon(e.zoneID); best = { zone: e.zoneID, instance: d || undefined }; }
    if (!best) return { name: e.name, rank: RANK[e.rank] };
    const out = { name: e.name, rank: RANK[e.rank], zone: best.zone, zoneName: this.z.name(best.zone) };
    if (best.instance) {
      const d = best.instance; const ent = d.entrances[0];
      out.instance = d.name;
      if (ent) Object.assign(out, { entrance: { zone: ent.zone, zoneName: this.z.name(ent.zone), x: ent.x, y: ent.y } });
    } else { out.x = best.x; out.y = best.y; out.spawns = best.count; }
    return out;
  }
  wp(loc, title) {
    if (!loc) return undefined;
    const p = loc.entrance ? loc.entrance : loc;
    if (p.x == null) return undefined;
    const m = this.z.uiMap(p.zone);
    if (!m) return undefined;
    return { m, x: +(p.x / 100).toFixed(4), y: +(p.y / 100).toFixed(4), title: title || loc.name };
  }
  // Every spawn spot of these mobs on the waypoint's map, grouped into camps, nearest first is the addon's job.
  // Returns { sp: [{x,y}] (other camps, not the waypoint itself), camps, rare, patrol }.
  spotsFor(npcIds, wp, entity = 'npc') {
    if (!wp || !npcIds.length) return null;
    const cells = new Map(); let rares = 0, seen = 0, patrol = false;
    for (const id of npcIds) {
      const n = entity === 'object' ? this.db.object(id) : this.db.npc(id);
      if (!n) continue;
      seen++; if (entity === 'npc' && (n.rank === 4 || n.rank === 2)) rares++;
      const add = (zid, pts) => {
        if (this.z.uiMap(Number(zid)) !== wp.m) return;
        for (const p of list(pts)) {
          if (!Array.isArray(p) || p[0] < 0) continue;
          const x = p[0] / 100, y = p[1] / 100;
          const k = `${Math.round(x / 0.03)}:${Math.round(y / 0.03)}`; // ~3% of the map per camp
          const c = cells.get(k) || { x: 0, y: 0, n: 0 };
          c.x += x; c.y += y; c.n++; cells.set(k, c);
        }
      };
      const spawns = n.spawns && !Array.isArray(n.spawns) ? n.spawns : {};
      for (const zid of Object.keys(spawns)) add(zid, spawns[zid]);
      const way = n.waypoints && !Array.isArray(n.waypoints) ? n.waypoints : {};
      for (const zid of Object.keys(way)) {
        for (const path of list(way[zid])) { const pts = list(path); if (pts.length > 1) { patrol = true; add(zid, pts.filter((_, i) => i % 4 === 0)); } }
      }
    }
    const camps = [...cells.values()].map(c => ({ x: +(c.x / c.n).toFixed(4), y: +(c.y / c.n).toFixed(4), n: c.n })).sort((a, b) => b.n - a.n);
    const sp = camps.filter(c => Math.hypot(c.x - wp.x, c.y - wp.y) > 0.02).slice(0, 9).map(({ x, y }) => ({ x, y }));
    return { sp: sp.length ? sp : undefined, camps: Math.min(camps.length, sp.length + 1), rare: seen > 0 && rares === seen, patrol };
  }
  // One creature of a quest's objectives. Questie lists it as [id, line] or, when any one of several counts,
  // as [[ids], one of them, line, icon]. The icon says what you do there: most are killed, some are talked to,
  // freed or caught. Returns { id, ids, name, names, line, verb, loc }: loc is the one closest to the quest.
  creature(o, k) {
    const row = Array.isArray(o) ? o : [o];
    const ids = (k === 5 ? list(row[0]) : [row[0]]).map(Number).filter(Boolean);
    const line = (k === 5 ? row[2] : row[1]) || null, icon = Number(k === 5 ? row[3] : row[2]) || 0;
    const near = this.cx?.near;
    const spots = ids.map(id => ({ id, l: this.where('npc', id) })).filter(x => x.l?.name);
    const far = x => (x.l.zone == null ? 2 : near && !near.zones.has(Number(x.l.zone)) && !near.maps.has(this.z.uiMap(x.l.zone)) ? 1 : 0);
    spots.sort((a, b) => far(a) - far(b));
    const real = spots.filter(x => !MARKER.test(x.l.name));
    const names = [...new Set(real.map(x => x.l.name))];
    const best = real[0] || spots[0];
    const name = names.length ? (names.length > 3 ? `${names.slice(0, 3).join(', ')} or another of ${names.length}` : names.join(' or ')) : null;
    return { id: best?.id ?? ids[0], ids, name, names, line, verb: icon === 5 ? 'talk to' : icon === 3 || icon === 4 || icon === 17 ? 'find' : 'kill', loc: best?.l || null };
  }
  // What to do there, in words. A line of the quest log ("Flame of Uzel charged") is quoted as it stands.
  doing(line, name, many) {
    const what = name && !MARKER.test(name) ? name : null;
    if (line && line !== name) return ['finish', `"${line}"${what ? ` at ${what}` : ''}`];
    return [null, `${many > 1 ? `${many} ` : ''}${what || line || 'what the quest names'}`];
  }
  // Everyone who drops it around the first source: same dungeon, or same map. They all count.
  droppers(sources) {
    const s = sources[0];
    if (s?.kind !== 'drop') return [];
    const map = x => (x.instance ? `i${x.instance}` : `m${this.z.uiMap(x.zone)}`);
    return sources.filter(x => x.kind === 'drop' && x.name && (x === s || (x.zone != null && map(x) === map(s))) && (x === s || (s.rank !== 'boss' && x.rank !== 'boss')) && (x === s || !(x.rate != null && s.rate != null && x.rate < s.rate / 10)));
  }
  // A place the quest wants you to walk to ("Scout through the Fargodeep Mine").
  exploring(q) {
    const text = at(q.triggerEnd, 1), spots = at(q.triggerEnd, 2);
    if (typeof text !== 'string' || !text) return null;
    const pts = Object.entries(spots && !Array.isArray(spots) ? spots : {}).flatMap(([z, l]) => list(l).filter(Array.isArray).map(p => ({ zone: Number(z), x: p[0], y: p[1] })));
    const p = pts.find(x => x.x >= 0 && this.z.uiMap(x.zone)) || pts[0];
    const d = p && this.z.dungeon(p.zone);
    const ent = d?.entrances?.[0];
    const loc = !p ? null : d ? { name: d.name, zone: p.zone, zoneName: this.z.name(p.zone), instance: d.name, ...(ent ? { entrance: { zone: ent.zone, zoneName: this.z.name(ent.zone), x: ent.x, y: ent.y } } : {}) }
      : { name: text, zone: p.zone, zoneName: this.z.name(p.zone), ...(p.x >= 0 ? { x: p.x, y: p.y } : {}) };
    return { text: text.replace(/\.$/, ''), loc };
  }
  extras(q) {
    return list(q.extraObjectives).filter(x => typeof at(x, 3) === 'string').map(x => {
      const [kind, id] = list(list(at(x, 5))[0]);
      const loc = id ? this.where(kind === 'object' ? 'object' : 'npc', Number(id)) : this.exploring({ triggerEnd: [at(x, 3), at(x, 1)] })?.loc || null;
      return { text: at(x, 3).replace(/\.$/, ''), loc, names: kind === 'monster' && loc?.name ? [loc.name] : undefined };
    });
  }
  // Every place for one objective, for the addon's arrow: the waypoint plus the other camps, each tagged
  // with the objective's name so the arrow drops them once that objective is done.
  placesFor(nm, wp, spots) {
    if (!wp) return [];
    return [{ m: wp.m, x: wp.x, y: wp.y, nm }, ...(spots?.sp || []).map(p => ({ m: wp.m, x: p.x, y: p.y, nm }))];
  }
  placeText(loc) {
    if (!loc) return '';
    if (loc.instance) return ` inside ${loc.instance}` + (loc.entrance ? ` (entrance: ${loc.entrance.zoneName} ${loc.entrance.x.toFixed(0)}, ${loc.entrance.y.toFixed(0)})` : '');
    if (loc.x != null) return ` in ${loc.zoneName} (${loc.x.toFixed(1)}, ${loc.y.toFixed(1)})`;
    return loc.zoneName ? ` in ${loc.zoneName}` : '';
  }
  // Structured place fields for a step.
  at(loc) {
    if (!loc) return {};
    return { zone: loc.instance ? loc.entrance?.zoneName : loc.zoneName, inst: loc.instance, place: this.placeText(loc) };
  }

  // Where an item comes from: drops, containers, vendors, quest rewards.
  // Prefers sources inside the dungeon being planned, then known drop rates, then bosses and vendors.
  itemSources(itemId, max = 4) {
    const it = this.db.item(itemId);
    if (!it) return { id: itemId, name: `item ${itemId}`, sources: [] };
    const src = [];
    for (const n of list(it.npcDrops).slice(0, 40)) {
      const l = this.where('npc', n);
      if (!l?.name) continue;
      const rate = this.x.drops?.rate(itemId, n);
      src.push({ kind: 'drop', ...l, id: n, rate: rate != null ? +rate.toFixed(1) : undefined });
    }
    for (const o of list(it.objectDrops).slice(0, 20)) { const l = this.where('object', o); if (l?.name) src.push({ kind: 'object', ...l, id: o }); }
    for (const v of list(it.vendors).slice(0, 20)) { const l = this.where('npc', v); if (l) src.push({ kind: 'vendor', ...l, id: v }); }
    for (const q of list(it.questRewards).slice(0, 10)) src.push({ kind: 'quest_reward', id: q, name: this.qname(q) });
    const prefer = this.cx.prefer;
    // Near the quest first: a source in the quest's own zone beats a better drop rate three zones away.
    const near = this.cx.near;
    const kindScore = s => (s.kind === 'drop' && s.rank === 'boss' ? (prefer ? 0 : 3) : s.kind === 'vendor' ? 1 : 2);
    const nearScore = s => {
      // Another quest's one-time reward comes after whoever drops it, also when they are in the next zone.
      if (near && s.kind === 'quest_reward') return 2.5e5;
      if (!near || s.zone == null) return 0;
      if (near.zones.has(Number(s.zone)) || (s.entrance && near.zones.has(Number(s.entrance.zone)))) return 0;
      const m = this.z.uiMap(s.instance ? s.entrance?.zone : s.zone);
      return m && near.maps.has(m) ? 0 : 2e5;
    };
    const bossPenalty = s => (!prefer && s.kind === 'drop' && (s.rank === 'boss' || s.instance) ? 3e5 : 0);
    // A single rare or elite with a slightly better rate loses to the common mob that drops it too.
    const rarePenalty = s => (s.kind === 'drop' && (s.rank === 'rare' || s.rank === 'rare elite' || (s.rank === 'elite' && s.spawns === 1)) ? 400 : 0);
    // The quest's own words first: the dungeon or zone they name, then the creature they name.
    const says = near?.says;
    const placed = s => !!says?.any && ((s.instance && says.insts.has(s.instance)) || says.zones.has(Number(s.zone)) || (!s.instance && says.zones.size > 0 && [...says.zones].some(z => this.z.uiMap(z) && this.z.uiMap(z) === this.z.uiMap(s.zone))));
    const byName = s => !!says && s.kind === 'drop' && s.name?.length > 4 && says.all.includes(s.name.toLowerCase());
    const place = src.some(placed), named = src.filter(byName);
    const top = Math.max(0, ...src.map(s => s.rate || 0));
    const target = s => s.kind === 'drop' && !!says?.kills?.has(Number(s.id));
    const saidSo = s => target(s) || (named.includes(s) && !(s.rate != null && s.rate < top / 4));
    const wordScore = s => (place ? (placed(s) ? 0 : 8e5) : nearScore(s)) + (src.some(saidSo) ? (saidSo(s) ? 0 : 5e4) : 0) + ((place && placed(s)) || saidSo(s) ? 0 : bossPenalty(s));
    const score = s => (prefer && s.instance === prefer ? 0 : 1e6) + (s.zone == null && s.kind !== 'quest_reward' ? 5e5 : 0) + wordScore(s) + rarePenalty(s) + (s.rate != null ? 1000 - s.rate * 10 : 2000) + kindScore(s);
    src.sort((a, b) => score(a) - score(b));
    return { id: itemId, name: it.name, sources: src.slice(0, max), totalSources: src.length };
  }
  sourceText(s) {
    if (!s) return '';
    const rate = s.rate != null ? `, ${s.rate >= 10 ? Math.round(s.rate) : s.rate}% drop` : '';
    if (s.kind === 'drop') return `drops from ${s.name}${s.rank ? ` (${s.rank}${rate})` : rate ? ` (${rate.slice(2)})` : ''}${this.placeText(s)}`;
    if (s.kind === 'object') return `from ${s.name}${this.placeText(s)}`;
    if (s.kind === 'vendor') return `sold by ${s.name}${this.placeText(s)}`;
    if (s.kind === 'quest_reward') return `reward from "${s.name}"`;
    return '';
  }

  // ---------- prerequisite tree ----------
  // Returns quests in do-order (prereqs first), with how each was chosen.
  chain(goalId, ch) {
    const order = []; const seen = new Set(); const notes = []; const deps = new Map();
    const dep = (child, parent) => { if (!deps.has(child)) deps.set(child, []); deps.get(child).push(parent); };
    const visit = id => {
      if (seen.has(id)) return; seen.add(id);
      const q = this.quest(id);
      if (!q) { notes.push(`quest ${id} is not in Questie's Forever data`); return; }
      if (ch.completed.has(id)) return; // done: its prereqs don't matter
      for (const p of list(q.preQuestGroup)) { visit(Math.abs(p)); dep(id, Math.abs(p)); }
      const single = list(q.preQuestSingle).map(Math.abs);
      if (single.length && !single.some(p => ch.completed.has(p))) {
        // Pick the option this character can actually do: in log > eligible > any.
        const ok = single.map(p => this.quest(p)).filter(Boolean);
        const pick = ok.find(p => ch.log.has(p.id)) || ok.find(p => this.raceOk(p, ch) && this.classOk(p, ch)) || ok[0];
        if (pick) { if (single.length > 1) notes.push(`"${q.name}" needs one of ${single.length} quests; using "${pick.name}" (fits your race/class)`); visit(pick.id); dep(id, pick.id); }
      }
      order.push(q);
    };
    visit(Number(goalId));
    return { quests: order, notes, deps };
  }

  // ---------- steps ----------
  // The quest's own zone and its giver's, so item sources near the quest win over a better rate far away.
  nearOf(q) {
    const zones = new Set(), maps = new Set();
    const add = z => { z = Number(z); if (!(z > 0)) return; zones.add(z); const m = this.z.uiMap(z); if (m) maps.add(m); };
    add(q.zoneOrSort);
    const sb = q.startedBy || [];
    for (const id of list(at(sb, 1)).slice(0, 2)) { const l = this.where('npc', id); add(l?.instance ? l.entrance?.zone : l?.zone); }
    for (const id of list(at(sb, 2)).slice(0, 1)) { const l = this.where('object', id); add(l?.instance ? l.entrance?.zone : l?.zone); }
    const says = this.saysOf(q);
    return zones.size || says.any || says.all.trim() ? { zones, maps, says } : null;
  }
  withNear(q, fn) {
    const prev = this.cx.near;
    this.cx.near = this.nearOf(q);
    try { return fn(); } finally { this.cx.near = prev; }
  }
  // Quests that must be done before this one can be picked up (all of a group; a lone single prereq).
  preOf(q) {
    const single = list(q.preQuestSingle).map(Math.abs);
    const pre = [...list(q.preQuestGroup).map(Math.abs), ...(single.length === 1 ? single : [])];
    return pre.length ? pre : undefined;
  }
  // Round-robin the places of several objectives so each gets some of the arrow's stops.
  mixPlaces(lists, max = 16) {
    const out = [];
    for (let i = 0; out.length < max; i++) {
      let any = false;
      for (const l of lists) if (l[i]) { any = true; if (out.length < max) out.push(l[i]); }
      if (!any) break;
    }
    return out;
  }
  stepsForQuest(q, ch) { return this.withNear(q, () => this.stepsForQuest0(q, ch)); }
  stepsForQuest0(q, ch) {
    const steps = []; const st = this.status(q.id, ch);
    const dz = this.z.dungeon(q.zoneOrSort);
    const group = !!dz || undefined;
    const blocked = this.blockers(q, ch);
    const base = { q: q.id, qn: q.name };
    const sb = q.startedBy || []; const fb = q.finishedBy || [];
    const sNpc = list(at(sb, 1)), sObj = list(at(sb, 2)), sItem = list(at(sb, 3));
    const fNpc = list(at(fb, 1)), fObj = list(at(fb, 2));

    // No giver and no ender in Questie's data: one optional "look for it" step.
    if (!sNpc.length && !sObj.length && !sItem.length && !fNpc.length && !fObj.length) {
      this.cx.gaps.push(`"${q.name}" has no quest giver or ender in Questie's data`);
      if (st === 'todo') {
        const where = dz ? ` inside ${dz.name}` : this.z.names?.has?.(Number(q.zoneOrSort)) ? ` in ${this.z.name(q.zoneOrSort)}` : '';
        steps.push({ ...base, kind: 'look', id: `q${q.id}-look`, inst: dz?.name, zone: dz ? undefined : this.z.name(q.zoneOrSort),
          text: `Optional: look out for "${q.name}"${where}`,
          why: `Questie has no quest giver for it yet, so it may start from something${where}. Shift-click to tick it off if you don't find it.`,
          done: { t: 'quest_accepted', id: q.id }, group });
      }
      for (const s of steps) s.leg = legName(s);
      return { steps, status: st, blocked };
    }

    if (q.requiredLevel && ch.level < q.requiredLevel && st === 'todo') {
      steps.push({ ...base, kind: 'level', id: `q${q.id}-lvl`, text: `Reach level ${q.requiredLevel}`, why: `"${q.name}" unlocks at ${q.requiredLevel}; you're ${ch.level}.`, done: { t: 'level', n: q.requiredLevel } });
    }
    // 1. Pick up
    let startItem = null;
    if (st === 'todo') {
      if (sItem.length) {
        startItem = Number(sItem[0]);
        const src = this.itemSources(startItem, 60); const s = src.sources[0], from = [...new Set(this.droppers(src.sources).map(x => x.name))];
        steps.push({ ...base, kind: 'start', via: 'item', id: `q${q.id}-start`, ...this.at(s), tg: from.length ? from.slice(0, 8) : undefined, text: `Get ${src.name} to start "${q.name}"`, why: s ? `It ${this.sourceText(s)}${from.length > 1 ? `, also from ${from.slice(1, 4).join(', ')}` : ''}. Right-click it to start the quest.` : `Questie doesn't say where it drops${dz ? `; the quest belongs to ${dz.name}, so it most likely drops from the mobs in there` : ''}. Right-click it to start the quest.`, ...(!s && dz ? { inst: dz.name, zone: this.z.name(dz.entrances[0]?.zone) } : {}), done: { t: 'quest_accepted', id: q.id }, wp: this.wp(s, src.name) || (!s && dz?.entrances[0] ? this.wp({ zone: dz.entrances[0].zone, x: dz.entrances[0].x, y: dz.entrances[0].y, name: dz.name }) : undefined), group: s?.instance || (!s && dz) ? true : group, lvl: q.requiredLevel || undefined, pre: this.preOf(q) });
      } else {
        const giver = sNpc.length ? this.where('npc', sNpc[0]) : sObj.length ? this.where('object', sObj[0]) : null;
        if (!giver) this.cx.gaps.push(`"${q.name}" has no quest giver in Questie's data`);
        steps.push({ ...base, kind: 'start', id: `q${q.id}-start`, npc: giver?.name, ...this.at(giver), text: `Pick up "${q.name}" from ${giver?.name || 'the quest giver'}${this.placeText(giver)}`, why: q.guessed === 'giver' && giver ? `Questie doesn't list who gives it. ${giver.name} takes the quest before it, so most likely ${giver.name} gives this one too.` : undefined, done: { t: 'quest_accepted', id: q.id }, wp: this.wp(giver, giver?.name), tg: sNpc.length && giver?.name ? [giver.name] : undefined, lvl: q.requiredLevel || undefined, pre: this.preOf(q) });
      }
    }
    // 2. Objectives
    const obj = q.objectives;
    const parts = []; const brief = []; const tg = []; let firstLoc = null; let needsGroup = false; const mobIds = []; const placeLists = [];
    if (obj && st !== 'done' && st !== 'ready') {
      for (const k of [1, 2, 3, 5]) {
        for (const o of list(at(obj, k))) {
          const oid = Array.isArray(o) ? o[0] : o; const label = Array.isArray(o) ? o[1] : null;
          if (!oid) continue;
          if (k === 1 || k === 5) {
            const c = this.creature(o, k), l = c.loc;
            mobIds.push(...c.ids); tg.push(c.names);
            const many = countOf(q, c.names[0], ch); const [verb, what] = this.doing(c.line, c.name, many);
            brief.push([verb || c.verb, what, l]);
            parts.push(`${verb || c.verb} ${what}${l?.rank ? ` (${l.rank})` : ''}${this.placeText(l)}`); firstLoc ??= l; if (l?.instance || (l?.rank && c.verb === 'kill')) needsGroup = true;
            const w = this.wp(l, c.line || c.name); placeLists.push(this.placesFor(c.line || c.name, w, this.spotsFor(c.ids, w)));
          }
          else if (k === 2) { const l = this.where('object', oid); const [verb, what] = this.doing(label, l?.name); brief.push([verb || 'use', what, l]); parts.push(`${verb || 'use'} ${what}${this.placeText(l)}`); firstLoc ??= l; const w = this.wp(l, label || l?.name); placeLists.push(this.placesFor(label || l?.name, w, this.spotsFor([oid], w, 'object'))); }
          else if (k === 3) {
            // The item that starts the quest is often also what you hand in: you already have it.
            if (Number(oid) === startItem) continue;
            const have = (ch.bags.get(oid) || 0) + (ch.bank.get(oid) || 0);
            const src = this.itemSources(oid, 60); const s = src.sources[0], from = this.droppers(src.sources);
            const also = [...new Set(from.map(x => x.name))].filter(n => n !== s?.name);
            const many = countOf(q, src.name, ch); brief.push(['get', `${many > 1 ? `${many} ` : ''}${src.name}`, src.sources[0]]);
            parts.push(`get ${many > 1 ? `${many} ` : ''}${src.name}${have ? ` (you have ${have})` : ''}${s ? `, ${this.sourceText(s)}` : ''}${also.length ? `, also from ${also.slice(0, 3).join(', ')}` : ''}`);
            firstLoc ??= s; if (s?.instance || s?.rank === 'boss') needsGroup = true;
            const dropIds = from.map(x => x.id).filter(Boolean);
            tg.push([...new Set(from.map(x => x.name))]); mobIds.push(...dropIds);
            const w = this.wp(s); placeLists.push(this.placesFor(src.name, w, dropIds.length ? this.spotsFor(dropIds, w) : s?.kind === 'object' ? this.spotsFor([s.id], w, 'object') : null));
          }
        }
      }
    }
    // A place to walk to, on its own or next to the rest.
    const walk = st !== 'done' && st !== 'ready' ? this.exploring(q) : null;
    if (walk) {
      brief.push(['', walk.text, walk.loc]); parts.push(`${walk.text}${this.placeText(walk.loc)}`); firstLoc ??= walk.loc;
      if (walk.loc?.instance) needsGroup = true;
      placeLists.push(this.placesFor(walk.text, this.wp(walk.loc, walk.text)));
    }
    // What Questie says to do besides ("Use the cannon"): in the reason of the step, or of the hand-in when the
    // quest log asks for nothing else (such a quest counts as ready the moment you take it).
    const extra = st !== 'done' && st !== 'ready' ? this.extras(q) : [];
    if (parts.length) {
      const known = placeLists.flat()[0];
      const wp = this.wp(firstLoc) || (known && { m: known.m, x: known.x, y: known.y, title: known.nm });
      const spots = this.spotsFor([...new Set(mobIds)], wp);
      const names = [...new Set(this.mixPlaces(tg, 12))].slice(0, 8);
      let where = extra.length ? ` Also: ${extra.map(x => x.text).join('; ')}.` : '';
      if (spots && spots.camps > 1) where += ` The arrow walks you through the ${spots.camps} busiest spots where they are, nearest first.`;
      if (spots?.rare) where += ' It\'s a rare spawn: it may not be up, so check each spot and move on.';
      else if (spots?.patrol) where += ' It patrols, so it may be between spots.';
      steps.push({ ...base, kind: 'do', id: `q${q.id}-do`, ...this.at(firstLoc), text: parts.length > 1 ? cap(briefText(brief, loc => this.placeText(loc))) : cap(parts[0]), why: `For "${q.name}": ` + parts.map(cap).join('; ') + '.' + where, done: { t: 'quest_ready', id: q.id }, wp, sp: spots?.sp, group: needsGroup || group, tg: names.length ? names : undefined, pts: placeLists.filter(l => l.length).length > 1 ? this.mixPlaces(placeLists) : undefined });
    }
    // 3. Hand in
    const ender = fNpc.length ? this.where('npc', this.enderOf(q, fNpc)) : fObj.length ? this.where('object', fObj[0]) : null;
    if (!ender) this.cx.gaps.push(`"${q.name}" has no quest ender in Questie's data`);
    steps.push({ ...base, kind: 'end', id: `q${q.id}-end`, why: !parts.length && extra.length ? `First: ${extra.map(x => x.text + this.placeText(x.loc)).join('; ')}.` : undefined, npc: ender?.name, ...this.at(ender), text: `Hand in "${q.name}" to ${ender?.name || 'the quest ender'}${this.placeText(ender)}`, done: { t: 'quest_done', id: q.id }, wp: this.wp(ender, ender?.name), group: ender?.instance ? true : undefined, tg: fNpc.length && ender?.name ? [ender.name] : undefined });
    for (const s of steps) s.leg = legName(s);
    return { steps, status: st, blocked };
  }

  // Where a quest's people and objectives are, for filling in and checking steps someone wrote by hand.
  // objectives: one entry per objective, in quest log order as far as Questie knows it. ob: what the
  // objective is (a kill, an object, an item) with its id and name, so the guide player that shows the
  // step can watch that one line of the quest log.
  questPlaces(id) {
    this.cx ??= { notes: [], gaps: [] };
    const q = this.quest(id);
    if (!q) return null;
    return this.withNear(q, () => this.questPlaces0(q));
  }
  questPlaces0(q) {
    const sb = q.startedBy || [], fb = q.finishedBy || [];
    const sNpc = list(at(sb, 1)), sObj = list(at(sb, 2)), fNpc = list(at(fb, 1)), fObj = list(at(fb, 2));
    const who = (npcs, objs) => {
      const l = npcs.length ? this.where('npc', npcs.length > 1 && npcs === fNpc ? this.enderOf(q, npcs) : npcs[0]) : objs.length ? this.where('object', objs[0]) : null;
      return l ? { name: l.name, wp: this.wp(l, l.name), place: this.placeText(l).trim(), npc: npcs.length > 0 } : null;
    };
    const objectives = [];
    for (const k of [1, 2, 3, 5]) {
      for (const o of list(at(q.objectives, k))) {
        const oid = Array.isArray(o) ? o[0] : o; const label = Array.isArray(o) ? o[1] : null;
        if (!oid) continue;
        if (k === 1 || k === 5) {
          const c = this.creature(o, k), l = c.loc; const wp = this.wp(l, c.line || c.name);
          const sp = this.spotsFor(c.ids, wp);
          const nm = c.line || c.name;
          const [verb, what] = this.doing(c.line, c.name, countOf(q, c.names[0], this.cx?.ch));
          objectives.push({ text: cap(`${verb || c.verb} ${what}${l?.rank ? ` (${l.rank})` : ''}`), place: this.placeText(l).trim(), wp, sp: sp?.sp, tg: c.names.length ? c.names : undefined, nm, pts: this.placesFor(nm, wp, sp), ob: nm ? { k: 'kill', id: c.id, name: nm } : undefined });
        } else if (k === 2) {
          const l = this.where('object', oid); const nm = label || l?.name; const wp = this.wp(l, nm);
          const sp = this.spotsFor([oid], wp, 'object');
          const [verb, what] = this.doing(label, l?.name);
          objectives.push({ text: cap(`${verb || 'use'} ${what}`), place: this.placeText(l).trim(), wp, sp: sp?.sp, nm, pts: this.placesFor(nm, wp, sp), ob: nm ? { k: 'object', id: oid, name: nm } : undefined });
        } else {
          const src = this.itemSources(oid, 60); const s0 = src.sources[0]; const wp = this.wp(s0);
          const from = this.droppers(src.sources), ids = from.map(x => x.id).filter(Boolean);
          const sp = ids.length ? this.spotsFor(ids, wp) : s0?.kind === 'object' ? this.spotsFor([s0.id], wp, 'object') : null;
          const many = countOf(q, src.name, this.cx?.ch);
          objectives.push({ text: `Get ${many > 1 ? `${many} ` : ''}${src.name}`, place: s0 ? this.sourceText(s0) : '', wp, sp: sp?.sp, tg: from.length ? [...new Set(from.map(x => x.name))].slice(0, 8) : undefined, nm: src.name, pts: this.placesFor(src.name, wp, sp), ob: src.name ? { k: 'item', id: oid, name: src.name } : undefined });
        }
      }
    }
    const walk = this.exploring(q);
    if (walk) { const wp = this.wp(walk.loc, walk.text); objectives.push({ text: walk.text, place: this.placeText(walk.loc).trim(), wp, nm: walk.text, pts: this.placesFor(walk.text, wp) }); }
    // A quest that starts from an item in your bags (no NPC or object to go to).
    const sItem = list(at(sb, 3));
    const itemGiver = !sNpc.length && !sObj.length && sItem.length ? { name: this.db.name('Item', sItem[0]) || `item ${sItem[0]}`, item: sItem[0] } : null;
    return { q, giver: who(sNpc, sObj) || itemGiver, ender: who(fNpc, fObj), objectives };
  }

  // Hand-in steps for every finished quest in the log, except the ones listed.
  readyHandIns(ch, exclude = new Set()) {
    const out = [];
    for (const [id, l] of ch.log) {
      if (!l.complete || exclude.has(id)) continue;
      const q = this.quest(id);
      if (!q) continue;
      out.push(...this.stepsForQuest(q, ch).steps.filter(s => s.kind === 'end'));
    }
    return out;
  }
  // Splits ready hand-ins into the ones on maps the plan already visits and the rest.
  splitReady(ready, maps) {
    const on = [], off = [];
    for (const s of ready) (s.wp && maps.has(s.wp.m) ? on : off).push(s);
    return { on, alsoReady: off.length ? off.map(s => `${s.qn}: hand in to ${s.npc || 'the quest ender'}${s.place || ''}`) : undefined };
  }

  resolveQuest(goalId, ch) {
    this.use(ch);
    const goal = this.quest(goalId);
    if (!goal) throw new Error(`Quest ${goalId} not found in Questie's Forever data.`);
    if (!ch.completed.has(goal.id) && (!this.raceOk(goal, ch) || !this.classOk(goal, ch))) {
      // Another quest with the same name this character can take (faction and class versions): use that.
      const alt = this.db.search('Quest', goal.name, 12).map(r => this.quest(r.id))
        .find(q => q && q.id !== goal.id && q.name === goal.name && this.raceOk(q, ch) && this.classOk(q, ch));
      if (alt) return this.resolveQuest(alt.id, ch);
      const why = !this.raceOk(goal, ch) ? `${ch.faction === 'Horde' ? 'Alliance' : ch.faction === 'Alliance' ? 'Horde' : 'other'} characters (or other races)` : 'another class';
      throw new Error(`"${goal.name}" (quest ${goal.id}) is for ${why}, so ${ch.key || 'this character'} can't take it. Use find to look for this faction's version of the goal, or ask for the reward item by name.`);
    }
    const { quests, notes, deps } = this.chain(goalId, ch);
    const out = []; const table = []; const blockedAny = [];
    for (const q of quests) {
      const r = this.stepsForQuest(q, ch);
      out.push(...r.steps);
      table.push({ id: q.id, name: q.name, level: q.questLevel, minLevel: q.requiredLevel, status: r.status, blocked: r.blocked.length ? r.blocked : undefined });
      if (r.blocked.length) blockedAny.push(`${q.name}: ${r.blocked.join(', ')}`);
    }
    const ids = new Set(quests.map(q => q.id));
    const { on, alsoReady } = this.splitReady(this.readyHandIns(ch, ids), new Set(out.filter(s => s.wp).map(s => s.wp.m)));
    // Level gates stay with the quest they gate; the scheduler puts them as late as it can.
    let steps = schedule([...out, ...on], deps, startOf(ch), ch.world);
    steps = dropRepeatedGates(steps);
    steps = mergeSteps(steps);
    // Reputation first: riding to an NPC who won't talk to you wastes the trip.
    const repFirst = this.repSteps(ch);
    if (repFirst.length) steps = [...repFirst.map(x => ({ ...x, leg: 'Reputation first' })), ...steps];
    annotate(steps, deps, ch, this.travelCtx(ch));
    return {
      repNeeded: this.repNeeded(),
      goal: goal.name, goalQuest: goal.id,
      already: ch.completed.has(goal.id) ? 'You already finished this.' : undefined,
      chain: table, notes: [...notes, ...this.cx.notes], blocked: blockedAny.length ? blockedAny : undefined,
      handInsAdded: on.length ? on.map(s => s.qn) : undefined, alsoReady,
      dataGaps: this.cx.gaps.length ? [...new Set(this.cx.gaps)] : undefined, steps,
      materials: this.materials(quests.filter(q => this.status(q.id, ch) !== 'ready'), ch), ...this.doors(steps, ch),
    };
  }
  // Every item these quests take, with what is still missing.
  materials(quests, ch) {
    const out = quests.flatMap(q => itemsOf(q).map(id => { const name = this.db.name('Item', id), n = countOf(q, name, ch) || 1, have = held(ch, id); return name && { id, name, n, have: have || undefined, missing: Math.max(0, n - have) || undefined, quest: q.name }; }).filter(Boolean));
    return out.length ? out : undefined;
  }
  // The locked doors these steps lead through.
  doors(steps, ch, whole) {
    const visits = steps.filter(s => s.inst).map(s => ({ inst: s.inst, who: s.tg, place: s.place }));
    if (whole) visits.push(whole);
    const l = locksFor(this, ch, visits);
    for (const d of l) {
      const first = d.have !== true && !d.onlySome && steps.find(s => s.inst === d.dungeon);
      if (first) first.why = [d.say, first.why].filter(Boolean).join(' ');
    }
    return { lockedDoors: l.length ? l : undefined };
  }

  // Item goals: find the quest that rewards it (if the character can get it), else where it drops.
  resolveItem(itemId, ch) {
    this.use(ch);
    const it = this.db.item(itemId);
    if (!it) throw new Error(`Item ${itemId} not found.`);
    const have = (ch.bags.get(itemId) || 0) + (ch.bank.get(itemId) || 0);
    const rewards = list(it.questRewards).map(id => this.quest(id)).filter(Boolean);
    const fit = rewards.find(q => this.raceOk(q, ch) && this.classOk(q, ch) && !ch.completed.has(q.id));
    if (fit) { const r = this.resolveQuest(fit.id, ch); r.goal = it.name; r.via = `reward from "${fit.name}"`; r.have = have || undefined; return r; }
    const src = this.itemSources(itemId, 6);
    const steps = []; const s = src.sources[0];
    if (s) steps.push({ kind: 'item', id: `i${itemId}`, ...this.at(s), text: `Get ${it.name}: ${this.sourceText(s)}`, why: src.sources.slice(1).map(x => this.sourceText(x)).filter(Boolean).join('; ') || undefined, done: { t: 'item', id: itemId, n: 1 }, wp: this.wp(s), group: s.instance ? true : undefined, tg: s.kind === 'drop' && s.name ? [s.name] : undefined });
    for (const st of steps) st.leg = legName(st);
    annotate(steps, new Map(), ch, this.travelCtx(ch));
    return { goal: it.name, have: have || undefined, sources: src.sources, steps, ...this.doors(steps, ch), notes: rewards.length && !fit ? ['The quests that reward it are not available to this character.'] : [] };
  }

  // Hand in every finished quest in the log, in a sensible route.
  turnIns(ch) {
    this.use(ch);
    const ready = this.readyHandIns(ch);
    const steps = mergeSteps(schedule(ready, new Map(), startOf(ch), ch.world));
    annotate(steps, new Map(), ch, this.travelCtx(ch));
    return { goal: 'Hand in finished quests', quests: ready.map(s => s.qn), steps,
      notes: ready.length ? [] : ['No finished quests in the log as of the last save.'] };
  }

  // "What next?" with no AI: finished hand-ins, the quests already in the log that fit (not group
  // quests), and a few quests the character can pick up now near where they stand, in one route.
  whatNext(ch, { pickups = 4, logMax = 8 } = {}) {
    this.use(ch);
    const steps = [], picked = [], fromLog = [];
    const ready = this.readyHandIns(ch);
    steps.push(...ready);
    const seen = new Set(ready.map(s => s.done?.id).filter(Boolean));
    for (const [id, l] of ch.log) {
      if (l.complete || fromLog.length >= logMax) continue;
      const q = this.quest(id);
      if (!q || this.z.dungeon(q.zoneOrSort)) continue;
      const lvl = q.questLevel > 0 ? q.questLevel : q.requiredLevel || 0;
      if (lvl > ch.level + 2) continue;
      const r = this.stepsForQuest(q, ch);
      if (r.blocked.length || !r.steps.length) continue;
      steps.push(...r.steps); fromLog.push(q.name); seen.add(id);
    }
    let near = []; try { near = this.available(ch, { zone: ch.zone, limit: 25 }); } catch {}
    if (near.length < pickups) near = near.concat(this.available(ch, { limit: 25 }).filter(a => !near.some(b => b.id === a.id)));
    for (const a of near) {
      if (picked.length >= pickups) break;
      if (a.group || seen.has(a.id)) continue;
      const q = this.quest(a.id);
      const r = q && this.stepsForQuest(q, ch);
      if (!r || r.blocked.length || !r.steps.length) continue;
      steps.push(...r.steps); picked.push(a.name); seen.add(a.id);
    }
    let out = mergeSteps(schedule(steps, new Map(), startOf(ch), ch.world));
    annotate(out, new Map(), ch, this.travelCtx(ch));
    return { goal: `What next${ch.zone ? `: ${ch.zone}` : ''}`, handIns: ready.map(s => s.qn), fromLog, pickups: picked, steps: out };
  }

  // Who takes a quest back when Questie lists several: the one next to where the quest itself ends. "In
  // Dreams" ends by Tirion at the tower in Western Plaguelands, not at the Tirion in his hut (#5).
  enderOf(q, ids) {
    if (ids.length < 2) return ids[0];
    const spots = Object.entries(at(q.triggerEnd, 2) || {}).flatMap(([z, pts]) => list(pts).map(p => ({ z: Number(z), x: p[0], y: p[1] })));
    const dist = id => {
      const sp = this.db.npc(id)?.spawns;
      let best = Infinity;
      for (const [z, pts] of Object.entries(sp && !Array.isArray(sp) ? sp : {})) for (const p of list(pts)) for (const s of spots) if (s.z === Number(z)) best = Math.min(best, Math.hypot(p[0] - s.x, p[1] - s.y));
      return best;
    };
    const near = ids.map(id => [id, dist(id)]).sort((a, b) => a[1] - b[1])[0];
    return near && near[1] < 10 ? near[0] : ids[0];
  }

  // Is an NPC in one of these areas (a dungeon's own area ids)?
  npcIn(id, areaIds) {
    const n = this.db.npc(id);
    if (!n) return false;
    if (areaIds.has(Number(n.zoneID))) return true;
    return Object.keys(n.spawns && !Array.isArray(n.spawns) ? n.spawns : {}).some(z => areaIds.has(Number(z)));
  }

  // Quests in the log that aren't filed under this dungeon but need something from it: the weekly "In
  // Demand" quests, attunements (#5). One step per item or boss, from Questie's objectives, else from the
  // quest log's own lines. Returns [{ q: { id, name, level }, steps }].
  logQuestsInside(d, ch, areaIds, have = new Set()) {
    const out = [];
    for (const [id, l] of ch.log) {
      if (have.has(id) || l.complete || ch.completed.has(id)) continue;
      const q = this.quest(id);
      if (q && areaIds.has(Number(q.zoneOrSort))) continue;
      const name = q?.name || l.title || `quest ${id}`;
      const lines = list(l.objectives).filter(o => o && typeof o.text === 'string');
      const items = new Set([...list(at(q?.objectives, 3)).map(o => Number(Array.isArray(o) ? o[0] : o))].filter(Boolean));
      if (!q && !items.size) {
        for (const o of lines) {
          if (o.done) continue;
          const nm = o.text.replace(/^\s*\d+\s*\/\s*\d+\s*/, '').replace(/\s*:\s*\d+\s*\/\s*\d+\s*$/, '').trim();
          const hit = nm.length > 3 && this.db.search('Item', nm, 3).find(i => i.name.toLowerCase() === nm.toLowerCase());
          if (hit) items.add(hit.id);
        }
      }
      const steps = [];
      for (const itemId of items) {
        const it = this.db.item(itemId);
        if (!it) continue;
        const line = lines.find(o => o.text.toLowerCase().includes(it.name.toLowerCase()));
        const need = Number(line?.need) || 1;
        if (line?.done || (ch.bags.get(itemId) || 0) + (ch.bank.get(itemId) || 0) >= need) continue;
        const from = [...new Set(list(it.npcDrops).filter(n => this.npcIn(n, areaIds)).map(n => this.db.name('Npc', n)).filter(Boolean))];
        if (!from.length) continue;
        steps.push({ q: id, qn: name, kind: 'do', id: `q${id}-i${itemId}`, inst: d.name, text: `Get ${it.name}${need > 1 ? ` x${need}` : ''} from ${from.slice(0, 2).join(' or ')}`,
          why: `For "${name}", which is in your log.`, done: { t: 'item', id: itemId, n: need }, tg: from.slice(0, 4), group: true });
      }
      const kills = list(at(q?.objectives, 1)).map(o => Number(Array.isArray(o) ? o[0] : o)).filter(Boolean);
      kills.forEach((n, k) => {
        if (!this.npcIn(n, areaIds) || lines[k]?.done) return;
        const nm = this.db.name('Npc', n);
        if (nm) steps.push({ q: id, qn: name, kind: 'do', id: `q${id}-k${n}`, inst: d.name, text: `Kill ${nm}`, why: `For "${name}", which is in your log.`, done: { t: 'objective', id, n: k + 1 }, tg: [nm], group: true });
      });
      if (steps.length) out.push({ q: { id, name, level: q?.questLevel || Number(l.level) || undefined, minLevel: q?.requiredLevel }, steps });
    }
    return out;
  }

  // Everything worth doing before and inside a dungeon.
  dungeonBrief(dungeonQuery, ch) {
    const ds = this.z.findDungeon(dungeonQuery);
    if (!ds.length) throw new Error(`No dungeon matches "${dungeonQuery}".`);
    const d = ds[0];
    this.use(ch, d.name);
    const areaIds = new Set([d.id, ...d.alts]);
    const quests = []; const allDeps = new Map(); const notes = [];
    for (const id of this.db.ids('Quest')) {
      const raw = this.db.quest(id);
      if (!raw || !areaIds.has(Number(raw.zoneOrSort))) continue;
      const q = this.quest(id);
      if (ch.completed.has(id) || !this.raceOk(q, ch) || !this.classOk(q, ch)) continue;
      const b = this.blockers(q, ch);
      if (b.length) { if (b.some(x => x.startsWith('needs '))) notes.push(`${q.name}: ${b.join(', ')}`); continue; }
      const rep = this.repeatOf(q);
      if (rep && !ch.completed.has(rep)) { notes.push(`"${q.name}" can be done a second time once the first is handed in. Only the first is in the plan.`); continue; }
      const c = this.chain(id, ch);
      if (c.quests.some(x => x.id !== id && this.blockers(x, ch).length)) continue;
      for (const [k, v] of c.deps) allDeps.set(k, [...new Set([...(allDeps.get(k) || []), ...v])]);
      const pre = c.quests.filter(x => x.id !== id);
      const gate = Math.max(0, ...[...pre, q].filter(x => !ch.completed.has(x.id) && !ch.log.has(x.id)).map(x => x.requiredLevel || 0));
      quests.push({ q, pre, gate });
    }
    quests.sort((a, b) => a.pre.length - b.pre.length || (a.q.questLevel || 0) - (b.q.questLevel || 0));
    const quick = quests.filter(x => x.pre.length <= 2).slice(0, 12);
    const longer = quests.filter(x => x.pre.length > 2);
    // Stratholme's two sides have a gate each: Questie lists the main gate first, the service entrance second.
    const ent = (d.name === 'Stratholme' && d.wing === 'undead' && d.entrances[1]) || d.entrances[0];
    const entWp = ent ? { m: this.z.uiMap(ent.zone), x: +(ent.x / 100).toFixed(4), y: +(ent.y / 100).toFixed(4), title: d.name } : undefined;
    const seen = new Set();
    const pickups = [], inside = [], after = [];
    const locked = new Map(); // level -> steps
    // A quest opened by another quest's hand-in can't be picked up before it. When that hand-in comes
    // after the run, the new quest is for the next run.
    const later = []; // steps for a second (or third) run
    const endsAt = new Map(); // quest -> { run, phase } of its hand-in
    for (const { q, pre, gate } of quick) {
      const isLocked = gate > ch.level;
      for (const p of [...pre, q]) {
        if (seen.has(p.id)) continue; seen.add(p.id);
        const r = this.stepsForQuest(p, ch);
        // A quest's steps never move to an earlier phase than its previous step, or than the hand-ins it needs.
        let run = 1, floor = 0;
        for (const x of (allDeps.get(p.id) || []).map(id => endsAt.get(id)).filter(Boolean)) {
          if (x.run > run || (x.run === run && x.phase > floor)) { run = x.run; floor = x.phase; }
        }
        if (floor === 2) {
          // Opened after the run. Something left to do inside means going in again.
          if (r.steps.some(s => s.inst === d.name)) { run += 1; floor = 0; }
        }
        for (const s of r.steps) {
          if (s.kind === 'level') continue;
          if (isLocked) { if (!locked.has(gate)) locked.set(gate, []); locked.get(gate).push(s); continue; }
          // Prerequisite quests are finished before the run; only the dungeon's own quests, and quests done
          // inside, wait for the hand-in leg.
          const want = s.inst === d.name ? 1 : s.kind === 'end' && (p.id === q.id || floor === 1) ? 2 : 0;
          floor = Math.max(floor, want);
          if (run > 1) later.push(Object.assign(s, { run }));
          else [pickups, inside, after][floor].push(s);
        }
        endsAt.set(p.id, { run, phase: floor });
      }
    }
    // One wing ("SM Library"): only the quests for that wing's bosses.
    const wingBosses = d.wing ? WINGS[d.name]?.[d.wing] : null;
    const other = new Map();
    let elsewhere = () => false;
    if (wingBosses) {
      const lc = x => { const n = String(x).toLowerCase(); return BOSS_ALSO[n] || n; };
      const allB = new Set([...(bossesFor(d.name)?.bosses || []), ...Object.values(WINGS[d.name]).flat()].map(lc));
      const inW = new Set(wingBosses.map(lc));
      const notHere = new Set(Object.entries(WING_QUESTS[d.name] || {}).filter(([w]) => w !== d.wing).flatMap(([, n]) => n));
      elsewhere = s => { if (notHere.has(s.qn)) return true; const t = (s.tg || []).map(lc).filter(x => allB.has(x)); return t.length > 0 && !t.some(x => inW.has(x)); };
      for (const s of [...inside, ...later]) if (elsewhere(s)) other.set(s.q, s.qn);
      // A quest that needs one of those falls out with it.
      for (let more = true; more;) {
        more = false;
        for (const s of [...pickups, ...inside, ...after, ...later]) {
          if (!other.has(s.q) && (allDeps.get(s.q) || []).some(x => other.has(x))) { other.set(s.q, s.qn); more = true; }
        }
      }
      for (const arr of [pickups, inside, after, later]) for (let i = arr.length - 1; i >= 0; i--) if (other.has(arr[i].q)) arr.splice(i, 1);
      if (other.size) notes.push(`Left out, they need another wing: ${[...new Set(other.values())].join(', ')}.`);
    }
    // Quests in the log from elsewhere that want something in here. In one wing, only that wing's part.
    const fromLog = [];
    for (const x of this.logQuestsInside(d, ch, areaIds, seen)) {
      const mine = x.steps.filter(s => !elsewhere(s));
      if (mine.length < x.steps.length) notes.push(`"${x.q.name}" also needs something from another wing: ${x.steps.filter(elsewhere).map(s => s.text).join('; ')}.`);
      if (mine.length) { inside.push(...mine); fromLog.push(x.q); seen.add(x.q.id); }
    }
    // Finished quests whose hand-in is on the way go into the matching leg.
    const ready = this.readyHandIns(ch, seen);
    const pkMaps = new Set(pickups.filter(s => s.wp).map(s => s.wp.m));
    const afMaps = new Set(after.filter(s => s.wp).map(s => s.wp.m));
    const extra = []; const off = [];
    for (const s of ready) {
      if (s.wp && pkMaps.has(s.wp.m)) { pickups.push(s); extra.push(s.qn); }
      else if (s.wp && afMaps.has(s.wp.m)) { after.push(s); extra.push(s.qn); }
      else off.push(s);
    }

    const start = startOf(ch);
    const pk = schedule(pickups, allDeps, start, ch.world);
    const from = entWp || pk.filter(s => s.wp).pop()?.wp || start;
    const route = this.bossRoute(d, ch, new Set([...inside, ...[...locked.values()].flat()].flatMap(x => x.tg || []).map(t => String(t).toLowerCase())));
    const ins = route.bosses.length ? this.interleave(route.bosses, schedule(inside, allDeps, from, ch.world), allDeps) : schedule(inside, allDeps, from, ch.world);
    const af = schedule(after, allDeps, from, ch.world);
    // What later quests want from in here, and the door's key: known before going in, not after.
    const doors = this.doors([], ch, { inst: d.name, wing: d.wing, whole: true }).lockedDoors;
    const ahead = neededLater(this, ch).filter(x => x.away > 0 && x.have < x.n && !seen.has(x.questId)).map(x => {
      const it = this.db.item(x.id);
      const from = [...new Set(list(it?.npcDrops).filter(n => this.npcIn(n, areaIds)).map(n => this.db.name('Npc', n)).filter(Boolean))];
      return from.length && list(it.npcDrops).length <= 60 ? { item: x.name, id: x.id, need: x.n, have: x.have, quest: x.quest, when: awayText(x.away), from: from.slice(0, 3) } : null;
    }).filter(Boolean).slice(0, 8);
    const missing = (doors || []).filter(x => x.have !== true && !x.onlySome).map(x => x.say);
    const keepNote = ahead.length ? `Keep for later: ${ahead.slice(0, 4).map(x => `${x.need} ${x.item} (${x.from[0]}) for "${x.quest}"`).join('; ')}.` : '';
    if (ent) {
      ins.unshift({ kind: 'enter', id: `d${d.id}-enter`, zone: this.z.name(ent.zone), text: `Go to the ${d.name} entrance in ${this.z.name(ent.zone)} (${ent.x}, ${ent.y})`,
        why: [...missing, keepNote, 'Ticks itself when you reach the entrance or zone in.'].filter(Boolean).join(' '), done: { t: 'near', m: entWp.m, x: entWp.x, y: entWp.y, r: 0.03, inst: d.name }, wp: entWp });
    }
    pk.forEach(s => (s.leg = 'Before you go'));
    ins.forEach(s => (s.leg = d.name));
    af.forEach(s => (s.leg = 'After: hand in'));
    const lockedSteps = [];
    for (const lvl of [...locked.keys()].sort((a, b) => a - b)) {
      const leg = `Come back at level ${lvl}`;
      const ls = mergeSteps(schedule(locked.get(lvl), allDeps, from, ch.world));
      ls.forEach(s => (s.leg = leg));
      lockedSteps.push({ kind: 'level', id: `lvl${lvl}`, leg, text: `Reach level ${lvl}`, why: `These quests unlock at ${lvl}; you're ${ch.level}.`, done: { t: 'level', n: lvl } }, ...ls);
    }
    const again = [];
    for (const run of [...new Set(later.map(s => s.run))].sort((a, b) => a - b)) {
      const rs = mergeSteps(schedule(later.filter(s => s.run === run), allDeps, from, ch.world));
      rs.forEach(s => { s.leg = run === 2 ? 'Next run' : `Run ${run}`; delete s.run; });
      again.push(...rs);
    }
    if (again.length) notes.push(`Needs another run of ${d.name}, because they open only after a hand-in: ${[...new Set(again.flatMap(s => (s.qs || [s.q])).map(id => this.qname(id)))].join(', ')}.`);
    const steps = [...mergeSteps(pk), ...mergeSteps(ins), ...mergeSteps(af), ...again, ...lockedSteps];
    annotate(steps, allDeps, ch, this.travelCtx(ch));
    this.repSteps(ch); // fills repNeeded with the fastest sources
    for (const g of this.repNeeded() || []) notes.push(`Left out quests from ${g.npcs.join(', ')}: they won't talk to you until you're Neutral with ${g.faction} (${g.short.toLocaleString('en-US')} rep to go).`);
    if (!route.levels) {
      // No shipped range and Questie has no boss levels: estimate from the dungeon's own quests.
      const ql = quests.map(x => x.q.questLevel).filter(n => n > 0);
      if (ql.length) {
        const lo = Math.min(...ql) - 3, hi = Math.max(...ql) + 2;
        route.levels = `about ${lo}-${hi}`;
        route.fit = ch.level < lo ? `You're ${ch.level}; its quests suggest about ${lo}+. Expect a hard run until then.`
          : ch.level > hi ? `You're ${ch.level}, above its likely range (${route.levels}).` : `You're ${ch.level}: about right for it (${route.levels}, from its quest levels).`;
      }
    }
    return {
      goal: `${d.name}${d.wing ? ' ' + d.wing[0].toUpperCase() + d.wing.slice(1) : ''} prep`, dungeon: d.name, wing: d.wing, entrance: ent ? `${this.z.name(ent.zone)} (${ent.x}, ${ent.y})` : undefined,
      levels: route.levels, levelFit: route.fit, bossOrder: route.order, bossOrderSource: route.source,
      wings: !d.wing && wingsOf(d.name) ? wingsOf(d.name) : undefined,
      wingNote: !d.wing && wingsOf(d.name) ? `Groups usually run one part of ${d.name} at a time (${Object.keys(wingsOf(d.name)).join(', ')}). Ask the player which one, and call this again with "${d.name} ${Object.keys(wingsOf(d.name))[0]}" for only that part.` : undefined,
      lockedDoors: doors, neededLater: ahead.length ? ahead : undefined,
      lootForYou: route.loot.length ? route.loot : undefined,
      tips: route.tips,
      repNeeded: this.repNeeded(),
      quests: [...fromLog.map(q => ({ id: q.id, name: q.name, level: q.level, minLevel: q.minLevel, prereqsLeft: 0, status: 'in_log', fromElsewhere: true })), ...quick.filter(({ q }) => !other.has(q.id)).map(({ q, pre, gate }) => ({ id: q.id, name: q.name, level: q.questLevel, minLevel: q.requiredLevel, prereqsLeft: pre.length, status: this.status(q.id, ch), lockedUntil: gate > ch.level ? gate : undefined }))],
      longerChains: longer.length ? longer.map(({ q, pre }) => `${q.name} (${pre.length} quests first; ask for it as its own goal)`) : undefined,
      notes: [...new Set([...notes, ...this.cx.notes])],
      handInsAdded: extra.length ? extra : undefined,
      alsoReady: off.length ? off.map(s => `${s.qn}: hand in to ${s.npc || 'the quest ender'}${s.place || ''}`) : undefined,
      dataGaps: this.cx.gaps.length ? [...new Set(this.cx.gaps)] : undefined,
      steps,
    };
  }

  // Bosses of a dungeon in order, each as a step: who it is, what it drops for the player, which quests need it.
  bossRoute(d, ch, questTargets = new Set()) {
    const areaIds = new Set([d.id, ...d.alts]);
    let facts = bossesFor(d.name);
    const wing = d.wing ? WINGS[d.name]?.[d.wing] : null;
    if (facts && wing) {
      // The wing's bosses in the client's order, plus any the client list leaves out (Mograine).
      const inList = facts.bosses.filter(b => wing.includes(b));
      facts = { ...facts, bosses: [...inList, ...wing.filter(b => !inList.includes(b))] };
    }
    const inDungeon = id => this.npcIn(id, areaIds);
    let order = [], source, maybe = [], listed;
    if (facts) {
      source = 'the game client\'s boss order';
      for (const name of facts.bosses) {
        const ids = this.db.search('Npc', name, 8).filter(r => r.name.toLowerCase() === name.toLowerCase()).map(r => r.id);
        order.push({ name, ids: ids.filter(inDungeon).length ? ids.filter(inDungeon) : ids });
      }
    } else if ((listed = this.x.bossList?.(d.name))) {
      // A newer dungeon: OneForAll's list, read from the player's own copy.
      source = 'OneForAll\'s boss list';
      facts = listed.min ? { min: listed.min, max: listed.max } : null;
      for (const b of listed.bosses) {
        if (b.side && ch.faction && b.side !== ch.faction) continue;
        order.push({ name: b.name, ids: b.id ? [b.id] : [], drops: b.drops, extra: b.extra });
      }
    } else {
      // Not in any list (a newer dungeon): Questie's boss-rank NPCs, lowest level first.
      source = 'Questie (boss-rank NPCs, lowest level first: the real order may differ)';
      const found = new Map();
      const cands = [];
      for (const id of this.db.ids('Npc')) {
        const n = this.db.npc(id);
        if (!n || !n.rank || !inDungeon(id)) continue;
        cands.push([id, n]);
      }
      // Boss rank when Questie has it; newer dungeons often mark bosses only as elite, so then take the
      // named elites (one or two spawns) that drop something.
      const spawnCount = n => Object.values(n.spawns && !Array.isArray(n.spawns) ? n.spawns : {}).reduce((t, p) => t + list(p).length, 0);
      const bossRank = cands.filter(([, n]) => n.rank === 3);
      if (!bossRank.length) {
        // An elite isn't a boss. Newer dungeons often mark bosses only as elite, so say the list is
        // unknown, and name the one-of-a-kind elites that drop something as a hint.
        const named = cands.filter(([, n]) => (n.rank === 1 || n.rank === 2) && spawnCount(n) <= 1);
        const first = n => n.name.split(' ')[0];
        const shared = new Map(); for (const [, n] of named) shared.set(first(n), (shared.get(first(n)) || 0) + 1);
        maybe = named.filter(([id, n]) => questTargets.has(n.name.toLowerCase()) || (shared.get(first(n)) === 1 && this.dropsOf(id).length)).map(([, n]) => n.name);
        source = 'unknown: no boss list for this dungeon yet, so the plan has only the quests';
      }
      for (const [id, n] of bossRank) {
        if (!found.has(n.name)) found.set(n.name, { name: n.name, ids: [], lvl: n.maxLevel || n.minLevel || 0 });
        found.get(n.name).ids.push(id);
      }
      order = [...found.values()].sort((a, b) => a.lvl - b.lvl);
    }
    const loot = [];
    const bosses = order.map((b, i) => {
      const drops = [...(b.drops || [])];
      for (const id of b.ids) for (const itemId of this.dropsOf(id)) drops.push(itemId);
      const ups = this.gear ? this.gear.lootUpgrades(ch, [...new Set(drops)], b.ids) : [];
      for (const u of ups) loot.push({ ...u, boss: b.name });
      const why = ups.length ? `For you: ${ups.slice(0, 3).map(u => `${u.name} (${u.slot}${u.rate != null ? `, ${u.rate}%` : ''})`).join(', ')}.` : undefined;
      return { kind: 'boss', id: `d${d.id}-b${i + 1}`, boss: b.name, text: `Kill ${b.name}`, why: [b.extra ? 'Rare or optional: it may not be there.' : '', why || ''].filter(Boolean).join(' ') || undefined, inst: d.name, leg: d.name, tg: [b.name], done: { t: 'boss', name: b.name, ...(b.ids?.length ? { ids: b.ids.slice(0, 8).map(Number) } : {}) } };
    });
    // Level range: shipped facts, else estimated from the bosses' own levels.
    const lvls = order.map(b => b.lvl).filter(Boolean);
    const range = facts ? { min: facts.min, max: facts.max } : lvls.length ? { min: Math.min(...lvls) - 3, max: Math.max(...lvls), est: true } : null;
    const lv = range ? `${range.est ? 'about ' : ''}${range.min}-${range.max}` : undefined;
    let fit;
    if (range) {
      if (ch.level < range.min) fit = `You're ${ch.level}; it starts at ${range.min}. Expect a hard run until then.`;
      else if (ch.level > range.max) fit = `You're ${ch.level}, above its range (${lv}): quick for loot or quests, little experience.`;
      else fit = `You're ${ch.level}: right in its range (${lv}).`;
    }
    loot.sort((a, b) => b.gain - a.gain);
    const tips = [
      'Inside a dungeon the game gives addons no distances, so the guide lists the bosses in order.',
      'For boss mechanics, BigWigs or DBM (with their Forever packs) warn you in the fight.',
    ];
    if (!order.length) tips.unshift('The boss list isn\'t known. Tell the player so; don\'t name a boss order from memory.');
    if (maybe.length) tips.unshift(`Other named elites inside (some may be bosses): ${[...new Set(maybe)].slice(0, 10).join(', ')}.`);
    return { bosses, order: order.map(b => b.name), source, levels: lv, fit, loot: loot.slice(0, 8), tips };
  }
  questDropper(npcId) {
    this._qdIdx ??= (() => {
      const m = new Set();
      for (const id of this.db.ids('Item')) { const it = this.db.item(id); if (it && list(it.relatedQuests).length) for (const n of list(it.npcDrops)) m.add(Number(n)); }
      return m;
    })();
    return this._qdIdx.has(Number(npcId));
  }
  dropsOf(npcId) {
    this._dropIdx ??= (() => {
      const m = new Map();
      for (const id of this.db.ids('Item')) {
        const it = this.db.item(id);
        if (!it || (it.class !== 2 && it.class !== 4 && it.class !== 12)) continue;
        for (const n of list(it.npcDrops)) { if (!m.has(n)) m.set(n, []); m.get(n).push(id); }
      }
      return m;
    })();
    return this._dropIdx.get(Number(npcId)) || [];
  }
  // Quest steps inside go right after the boss they need; the rest (trash objectives) come first.
  interleave(bosses, steps, deps = new Map()) {
    const names = bosses.map(b => b.boss.toLowerCase());
    // A step that needs several bosses goes after the last of them.
    const own = s => { const i = Math.max(...(s.tg || []).map(t => names.indexOf(String(t).toLowerCase())).filter(i => i >= 0)); return Number.isFinite(i) ? i : -1; };
    // Never before the same quest's previous step, nor before the hand-ins it needs.
    const place = new Map(), last = new Map();
    for (const s of steps) {
      const i = Math.max(own(s), last.get(s.q) ?? -1, ...(deps.get(s.q) || []).map(p => last.get(p) ?? -1));
      place.set(s, i); if (s.q != null) last.set(s.q, i);
    }
    const at = s => place.get(s);
    const before = steps.filter(s => at(s) < 0);
    const out = [...before];
    bosses.forEach((b, i) => {
      out.push(b);
      for (const s of steps) if (at(s) === i) { out.push(s); if (own(s) === i) b.why = [b.why, `Your quest needs it: ${s.text}.`].filter(Boolean).join(' '); }
    });
    return out;
  }

  // Quests the character can pick up now, near their level, optionally in one zone.
  available(ch, { zone, minLevel, maxLevel, limit = 25 } = {}) {
    this.use(ch);
    const lo = minLevel ?? ch.level - 4, hi = maxLevel ?? ch.level + 2;
    const zid = zone ? this.zoneId(zone) : null;
    const out = [];
    for (const id of this.db.ids('Quest')) {
      if (ch.completed.has(id) || ch.log.has(id)) continue;
      const q = this.quest(id);
      if (!q || (q.requiredLevel || 0) > ch.level) continue;
      const lvl = q.questLevel > 0 ? q.questLevel : q.requiredLevel || 0;
      if (lvl < lo || lvl > hi) continue;
      if (!this.raceOk(q, ch) || !this.classOk(q, ch) || this.blockers(q, ch).length) continue;
      const pre = list(q.preQuestGroup).map(Math.abs);
      if (pre.some(p => !ch.completed.has(p))) continue;
      const single = list(q.preQuestSingle).map(Math.abs);
      if (single.length && !single.some(p => ch.completed.has(p))) continue;
      const sNpc = list(at(q.startedBy || [], 1));
      if (!sNpc.length) continue; // item/object starters are not "pick up now"
      const giver = this.where('npc', sNpc[0]);
      if (zid && giver?.zone !== zid && Number(q.zoneOrSort) !== zid) continue;
      out.push({ id, name: q.name, level: lvl, zone: this.z.name(q.zoneOrSort > 0 ? q.zoneOrSort : giver?.zone), giver: giver?.name, at: this.placeText(giver).trim(), group: !!this.z.dungeon(q.zoneOrSort) || undefined });
    }
    out.sort((a, b) => b.level - a.level);
    return out.slice(0, limit);
  }

  zoneId(q) {
    if (/^\d+$/.test(String(q))) return Number(q);
    const s = String(q).toLowerCase();
    for (const [id, n] of this.z.names) if (n.toLowerCase() === s) return id;
    for (const [id, n] of this.z.names) if (n.toLowerCase().includes(s)) return id;
    return null;
  }
}

const has = v => [1, 2, 3].some(i => list(at(v, i)).length);
// "Get 1 Jeering Spectre's Essence, 4 Dark Rune and 8 Large Brilliant Shard; kill 6 Gordok Brute"
// One place for all of it is said once, at the end; more than one is said with each part ("4 Dark Rune (Scholomance)").
function briefText(parts, place, most = 5) {
  const where = l => l?.instance || l?.zoneName || '', spots = new Set(parts.map(([, , l]) => where(l)));
  const one = spots.size === 1 && !spots.has('');
  const by = new Map();
  for (const [verb, what, l] of parts.slice(0, most)) { if (!by.has(verb)) by.set(verb, []); by.get(verb).push(!one && where(l) ? `${what} (${where(l)})` : what); }
  const say = l => (l.length > 1 ? `${l.slice(0, -1).join(', ')} and ${l[l.length - 1]}` : l[0]);
  return [...by].map(([v, l]) => `${v} ${say(l)}`).join('; ') + (parts.length > most ? ` (+${parts.length - most} more)` : '') + (one ? place(parts[0][2]) : '');
}
function cap(s) { return s ? s[0].toUpperCase() + s.slice(1) : s; }
function legName(s) { return s.inst || s.zone || undefined; }
function startOf(ch) { return ch && ch.map && ch.x != null && ch.y != null ? { m: Number(ch.map), x: Number(ch.x), y: Number(ch.y) } : null; }

// ---------- distances ----------
// world: { [uiMapId]: { c: continent, ax, ay, bx, by } } exported by the addon (map corners in world yards).
function toWorld(r, p) { return [r.ax + (r.bx - r.ax) * p.x, r.ay + (r.by - r.ay) * p.y]; }
export function distance(a, b, world) {
  if (!a || !b) return Infinity;
  const ra = world?.[a.m], rb = world?.[b.m];
  if (a.m === b.m) {
    const span = ra ? Math.max(Math.abs(ra.bx - ra.ax), Math.abs(ra.by - ra.ay)) : 1000;
    return Math.hypot(a.x - b.x, a.y - b.y) * span;
  }
  if (ra && rb && ra.c === rb.c) { const [x1, y1] = toWorld(ra, a), [x2, y2] = toWorld(rb, b); return Math.hypot(x1 - x2, y1 - y2); }
  return Infinity;
}

// Greedy route from where the player stands. Among steps whose prerequisites are met:
// same spot, then the same map (nearest first), then other maps (nearest if the world map is known,
// else the map with the most steps left), quest work before hand-ins, and steps with no place last.
// Quest logic stays intact: pick up < do < hand in < next quest.
export function schedule(steps, deps, start = null, world = null) {
  const byQuest = new Map();
  steps.forEach((s, i) => { s._i = i; if (!byQuest.has(s.q)) byQuest.set(s.q, []); byQuest.get(s.q).push(s); });
  const done = new Set(); const out = []; let cur = start;
  const ready = s => {
    const own = s.q != null ? byQuest.get(s.q) || [] : [s];
    if (own.some(o => o._i < s._i && !done.has(o))) return false;
    if (own[0] === s) for (const p of deps.get(s.q) || []) for (const o of byQuest.get(p) || []) if (!done.has(o)) return false;
    return true;
  };
  const left = m => steps.filter(s => !done.has(s) && s.wp && s.wp.m === m).length;
  while (out.length < steps.length) {
    const avail = steps.filter(s => !done.has(s) && ready(s));
    if (!avail.length) { steps.filter(s => !done.has(s)).forEach(s => { done.add(s); out.push(s); }); break; }
    const score = s => {
      if (!s.wp || !cur) return (s.kind === 'end' ? 5 : 4) * 1e8 + s._i;
      const d = distance(cur, s.wp, world);
      const tier = d < NEAR_YARDS ? 0 : s.wp.m === cur.m ? 1 : s.kind === 'end' ? 3 : 2;
      const second = Number.isFinite(d) ? d : 1e6 - left(s.wp.m) * 1000 + s._i;
      return tier * 1e8 + second;
    };
    avail.sort((a, b) => score(a) - score(b) || a._i - b._i);
    const next = avail[0]; done.add(next); out.push(next);
    if (next.wp) cur = next.wp;
  }
  out.forEach(s => delete s._i);
  return out;
}

// Keep a "Reach level N" step only where a higher or equal one hasn't come before.
function dropRepeatedGates(steps) {
  let top = 0; const out = [];
  for (const s of steps) {
    if (s.kind === 'level') { if (s.done.n <= top) continue; top = s.done.n; s.leg = 'Level up'; }
    out.push(s);
  }
  return out;
}

// Fold consecutive stops at the same NPC into one step ("Hand in X, then pick up Y").
export function mergeSteps(steps) {
  const out = [];
  const talk = x => (x.kind === 'start' || x.kind === 'end') && x.via !== 'item' && x.npc && x.wp;
  for (const s of steps) {
    const prev = out[out.length - 1];
    if (prev && talk(prev) && talk(s) && prev.npc === s.npc && prev.wp.m === s.wp.m && prev.wp.x === s.wp.x && prev.wp.y === s.wp.y) {
      prev._acts = prev._acts || [actOf(prev)];
      prev._acts.push(actOf(s));
      prev.id += '+' + s.id;
      prev._tests = (prev._tests || [prev.done]).concat([s.done]);
      prev._qs = (prev._qs || [prev.q]).concat([s.q]);
      continue;
    }
    out.push({ ...s });
  }
  for (const s of out) {
    if (!s._acts) continue;
    s.text = `At ${s.npc}${s.place || ''}: ${s._acts.join(', then ')}`;
    s.done = { t: 'all', of: s._tests };
    s.qs = s._qs;
    delete s._acts; delete s._tests; delete s._qs;
  }
  return out;
}
function actOf(s) { return (s.kind === 'end' ? 'hand in ' : 'pick up ') + `"${s.qn}"`; }

// Final touches on a finished list: which quests must be done first (for the in-game "closer step"
// hint), and travel steps (fly / Hearthstone / boat) where they beat going over land.
function annotate(steps, deps, ch, travel) {
  for (const s of steps) {
    if (s.q != null && !s.qs) { const pre = deps.get(s.q); if (pre?.length) s.pre = [...new Set(pre)]; }
  }
  const res = travel ? addTravel(steps, ch, travel) : { mode: 'none', added: 0 };
  if (travel?.notes) {
    if (res.mode === 'none' && ch?.world) travel.notes.push('Flights: Legwork doesn\'t know your flight points yet. Open any flight map once (talk to a flight master), then press Load my plan, so plans can include flights.');
    else if (res.mode === 'questie') travel.notes.push('Flights are estimated from Questie\'s flight masters. Open any flight map once, then press Load my plan, for exact flight points; real flight times are learned as you fly.');
  }
  if (res.mode !== 'none') return;
  // No flight network yet: the old hint, by name only.
  const taxi = (ch?.taxi || []).map(String);
  let zone = ch?.zone;
  for (const s of steps) {
    if (!s.zone) continue;
    if (s.zone !== zone && taxi.length) {
      const z = s.zone.toLowerCase();
      const node = taxi.find(n => n.toLowerCase().split(',').map(x => x.trim()).includes(z)) || taxi.find(n => n.toLowerCase().includes(z));
      if (node) { s.travel = `Fly to ${node}`; s.why = `Travel: you know the ${node} flight point; flying there may be quicker.` + (s.why ? ' ' + s.why : ''); }
    }
    zone = s.zone;
  }
}
