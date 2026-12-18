// Works out the steps to a goal from Questie's data and the character snapshot.

const RACE_BIT = { 95: 2 ** 32, 96: 2 ** 33 };
const raceBit = id => RACE_BIT[id] ?? (id ? 2 ** (id - 1) : 0);
const hasBit = (mask, bit) => bit > 0 && Math.floor(mask / bit) % 2 === 1;
const RANK = { 1: 'elite', 2: 'rare elite', 3: 'boss', 4: 'rare' };
const OBJ = { 1: 'creature', 2: 'object', 3: 'item', 4: 'rep', 5: 'killcredit', 6: 'spell' };

// Questie tables come back as arrays when keys are 1..n and objects otherwise.
const at = (t, i) => (t == null ? undefined : Array.isArray(t) ? t[i - 1] : t[i] ?? t[String(i)]);
const list = v => (Array.isArray(v) ? v : v == null ? [] : typeof v === 'object' ? Object.values(v) : [v]);

export class Planner {
  constructor(db, zones) { this.db = db; this.z = zones; }

  // ---------- eligibility ----------
  raceOk(q, ch) { const m = q.requiredRaces || 0; return !m || !ch.raceId || hasBit(m, raceBit(ch.raceId)); }
  classOk(q, ch) { const m = q.requiredClasses || 0; return !m || !ch.classId || hasBit(m, 2 ** (ch.classId - 1)); }
  status(id, ch) {
    if (ch.completed.has(id)) return 'done';
    const l = ch.log.get(id);
    if (l) return l.complete ? 'ready' : 'in_log';
    return 'todo';
  }
  blockers(q, ch) {
    const out = [];
    if (!this.raceOk(q, ch)) out.push('wrong race/faction');
    if (!this.classOk(q, ch)) out.push('wrong class');
    if (q.requiredMaxLevel && ch.level > q.requiredMaxLevel) out.push(`only up to level ${q.requiredMaxLevel}`);
    for (const x of list(q.exclusiveTo)) if (ch.completed.has(x)) out.push(`locked out: you did ${this.qname(x)}`);
    if (q.requiredSkill) {
      const [sid, val] = list(q.requiredSkill);
      out.push(`needs skill ${sid} at ${val}`); // reported, not enforced (skill ids are not names)
    }
    return out;
  }
  qname(id) { return this.db.name('Quest', id) || `quest ${id}`; }

  // ---------- locations ----------
  // Pick a spawn for an NPC/object: outdoor first; inside an instance point at its entrance.
  where(entity, id) {
    const e = entity === 'npc' ? this.db.npc(id) : this.db.object(id);
    if (!e) return null;
    const spawns = e.spawns && !Array.isArray(e.spawns) ? e.spawns : {};
    const zonesList = Object.keys(spawns).map(Number);
    let best = null;
    for (const zid of zonesList) {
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
  placeText(loc) {
    if (!loc) return '';
    if (loc.instance) return ` inside ${loc.instance}` + (loc.entrance ? ` (entrance: ${loc.entrance.zoneName} ${loc.entrance.x.toFixed(0)}, ${loc.entrance.y.toFixed(0)})` : '');
    if (loc.x != null) return ` in ${loc.zoneName} (${loc.x.toFixed(1)}, ${loc.y.toFixed(1)})`;
    return loc.zoneName ? ` in ${loc.zoneName}` : '';
  }

  // Where an item comes from: drops, containers, vendors, quest rewards.
  itemSources(itemId, max = 4) {
    const it = this.db.item(itemId);
    if (!it) return { id: itemId, name: `item ${itemId}`, sources: [] };
    const src = [];
    for (const n of list(it.npcDrops).slice(0, 40)) { const l = this.where('npc', n); if (l) src.push({ kind: 'drop', ...l, id: n }); }
    for (const o of list(it.objectDrops).slice(0, 20)) { const l = this.where('object', o); if (l) src.push({ kind: 'object', ...l, id: o }); }
    for (const v of list(it.vendors).slice(0, 20)) { const l = this.where('npc', v); if (l) src.push({ kind: 'vendor', ...l, id: v }); }
    for (const q of list(it.questRewards).slice(0, 10)) src.push({ kind: 'quest_reward', id: q, name: this.qname(q) });
    // Prefer named bosses and fewer duplicates.
    const rankScore = s => (s.kind === 'drop' && s.rank === 'boss' ? 0 : s.kind === 'vendor' ? 1 : 2);
    src.sort((a, b) => rankScore(a) - rankScore(b));
    return { id: itemId, name: it.name, sources: src.slice(0, max), totalSources: src.length };
  }
  sourceText(s) {
    if (!s) return '';
    if (s.kind === 'drop') return `drops from ${s.name}${s.rank ? ` (${s.rank})` : ''}${this.placeText(s)}`;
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
    const visit = (id, via) => {
      if (seen.has(id)) return; seen.add(id);
      const q = this.db.quest(id);
      if (!q) { notes.push(`quest ${id} is not in Questie's Forever data`); return; }
      if (ch.completed.has(id)) return; // done: its prereqs don't matter
      for (const p of list(q.preQuestGroup)) { visit(Math.abs(p), id); dep(id, Math.abs(p)); }
      const single = list(q.preQuestSingle).map(Math.abs);
      if (single.length && !single.some(p => ch.completed.has(p))) {
        // Pick the option this character can actually do: in log > eligible > any.
        const ok = single.map(p => this.db.quest(p)).filter(Boolean);
        const pick = ok.find(p => ch.log.has(p.id)) || ok.find(p => this.raceOk(p, ch) && this.classOk(p, ch)) || ok[0];
        if (pick) { if (single.length > 1) notes.push(`"${q.name}" needs one of ${single.length} quests; using "${pick.name}" (fits your race/class)`); visit(pick.id, id); dep(id, pick.id); }
      }
      order.push(q);
    };
    visit(Number(goalId));
    return { quests: order, notes, deps };
  }

  // ---------- steps ----------
  stepsForQuest(q, ch, n) {
    const steps = []; const st = this.status(q.id, ch);
    const group = !!(this.z.dungeon(q.zoneOrSort)) || undefined;
    const blocked = this.blockers(q, ch);
    if (q.requiredLevel && ch.level < q.requiredLevel) {
      steps.push({ id: `q${q.id}-lvl`, text: `Reach level ${q.requiredLevel}`, why: `"${q.name}" unlocks at ${q.requiredLevel}; you're ${ch.level}.`, done: { t: 'level', n: q.requiredLevel } });
    }
    // 1. Pick up
    const sb = q.startedBy || [];
    const sNpc = list(at(sb, 1)), sObj = list(at(sb, 2)), sItem = list(at(sb, 3));
    if (st === 'todo') {
      if (sItem.length) {
        const src = this.itemSources(sItem[0], 1); const s = src.sources[0];
        steps.push({ id: `q${q.id}-start`, text: `Get ${src.name} to start "${q.name}"`, why: s ? `It ${this.sourceText(s)}. Right-click it to start the quest.` : 'Right-click the item to start the quest.', done: { t: 'quest_accepted', id: q.id }, wp: this.wp(s, src.name), group: s?.instance ? true : group });
      } else {
        const giver = sNpc.length ? this.where('npc', sNpc[0]) : sObj.length ? this.where('object', sObj[0]) : null;
        steps.push({ id: `q${q.id}-start`, text: `Pick up "${q.name}" from ${giver?.name || 'the quest giver'}${this.placeText(giver)}`, done: { t: 'quest_accepted', id: q.id }, wp: this.wp(giver, giver?.name) });
      }
    }
    // 2. Objectives
    const obj = q.objectives;
    const parts = []; let firstLoc = null; let needsGroup = false;
    if (obj && st !== 'done' && st !== 'ready') {
      for (const k of [1, 2, 3, 5]) {
        for (const o of list(at(obj, k))) {
          const oid = Array.isArray(o) ? o[0] : o; const label = Array.isArray(o) ? o[1] : null;
          if (!oid) continue;
          if (k === 1 || k === 5) { const l = this.where('npc', oid); parts.push(`kill ${label || l?.name || 'npc ' + oid}${l?.rank ? ` (${l.rank})` : ''}${this.placeText(l)}`); firstLoc ??= l; if (l?.instance || l?.rank) needsGroup = true; }
          else if (k === 2) { const l = this.where('object', oid); parts.push(`use ${label || l?.name}${this.placeText(l)}`); firstLoc ??= l; }
          else if (k === 3) {
            const have = (ch.bags.get(oid) || 0) + (ch.bank.get(oid) || 0);
            const src = this.itemSources(oid, 1); const s = src.sources[0];
            parts.push(`get ${src.name}${have ? ` (you have ${have})` : ''}${s ? `, ${this.sourceText(s)}` : ''}`);
            firstLoc ??= s; if (s?.instance || s?.rank === 'boss') needsGroup = true;
          }
        }
      }
      if (parts.length) {
        steps.push({ id: `q${q.id}-do`, text: cap(parts[0]) + (parts.length > 1 ? ` (+${parts.length - 1} more)` : ''), why: `For "${q.name}": ` + parts.map(cap).join('; ') + '.', done: { t: 'quest_ready', id: q.id }, wp: this.wp(firstLoc), group: needsGroup || group });
      }
    }
    // 3. Hand in
    const fb = q.finishedBy || [];
    const fNpc = list(at(fb, 1)), fObj = list(at(fb, 2));
    const ender = fNpc.length ? this.where('npc', fNpc[0]) : fObj.length ? this.where('object', fObj[0]) : null;
    steps.push({ id: `q${q.id}-end`, text: `Hand in "${q.name}" to ${ender?.name || 'the quest ender'}${this.placeText(ender)}`, done: { t: 'quest_done', id: q.id }, wp: this.wp(ender, ender?.name), group: ender?.instance ? true : undefined });
    for (const s of steps) { s.leg = legName(s, this.z); s.quest = q.id; }
    return { steps, status: st, blocked };
  }

  resolveQuest(goalId, ch) {
    const goal = this.db.quest(goalId);
    if (!goal) throw new Error(`Quest ${goalId} not found in Questie's Forever data.`);
    const { quests, notes, deps } = this.chain(goalId, ch);
    const out = []; const table = []; let blockedAny = [];
    quests.forEach((q, i) => {
      const r = this.stepsForQuest(q, ch, i);
      out.push(...r.steps);
      table.push({ id: q.id, name: q.name, level: q.questLevel, minLevel: q.requiredLevel, status: r.status, blocked: r.blocked.length ? r.blocked : undefined });
      if (r.blocked.length) blockedAny.push(`${q.name}: ${r.blocked.join(', ')}`);
    });
    // Collapse repeated level gates: keep only the highest one still needed, placed first.
    const lv = out.filter(s => s.done?.t === 'level');
    const steps = out.filter(s => s.done?.t !== 'level');
    let ordered = mergeSteps(schedule(steps, deps));
    if (lv.length) { const top = lv.reduce((a, b) => (b.done.n > a.done.n ? b : a)); ordered.unshift({ ...top, id: 'lvl', leg: 'Before you start' }); }
    return {
      goal: goal.name, goalQuest: goal.id,
      already: ch.completed.has(goal.id) ? 'You already finished this.' : undefined,
      chain: table, notes, blocked: blockedAny.length ? blockedAny : undefined, steps: ordered,
    };
  }

  // Item goals: find the quest that rewards it (if the character can get it), else where it drops.
  resolveItem(itemId, ch) {
    const it = this.db.item(itemId);
    if (!it) throw new Error(`Item ${itemId} not found.`);
    const have = (ch.bags.get(itemId) || 0) + (ch.bank.get(itemId) || 0);
    const rewards = list(it.questRewards).map(id => this.db.quest(id)).filter(Boolean);
    const fit = rewards.find(q => this.raceOk(q, ch) && this.classOk(q, ch) && !ch.completed.has(q.id));
    if (fit) { const r = this.resolveQuest(fit.id, ch); r.goal = it.name; r.via = `reward from "${fit.name}"`; r.have = have || undefined; return r; }
    const src = this.itemSources(itemId, 6);
    const steps = []; const s = src.sources[0];
    if (s) steps.push({ id: `i${itemId}`, text: `Get ${it.name}: ${this.sourceText(s)}`, why: src.sources.slice(1).map(x => this.sourceText(x)).filter(Boolean).join('; ') || undefined, done: { t: 'item', id: itemId, n: 1 }, wp: this.wp(s), group: s.instance ? true : undefined });
    for (const st of steps) st.leg = legName(st, this.z);
    return { goal: it.name, have: have || undefined, sources: src.sources, steps, notes: rewards.length && !fit ? ['The quests that reward it are not available to this character.'] : [] };
  }

  // Everything worth doing before and inside a dungeon.
  dungeonBrief(dungeonQuery, ch) {
    const ds = this.z.findDungeon(dungeonQuery);
    if (!ds.length) throw new Error(`No dungeon matches "${dungeonQuery}".`);
    const d = ds[0];
    const areaIds = new Set([d.id, ...d.alts]);
    const quests = []; const allDeps = new Map();
    for (const id of this.db.ids('Quest')) {
      const q = this.db.quest(id);
      if (!q || !areaIds.has(Number(q.zoneOrSort))) continue;
      if (ch.completed.has(id) || !this.raceOk(q, ch) || !this.classOk(q, ch)) continue;
      if (this.blockers(q, ch).length) continue;
      const c = this.chain(id, ch);
      for (const [k, v] of c.deps) allDeps.set(k, [...new Set([...(allDeps.get(k) || []), ...v])]);
      quests.push({ q, pre: c.quests.filter(x => x.id !== id) });
    }
    quests.sort((a, b) => a.pre.length - b.pre.length || (a.q.questLevel || 0) - (b.q.questLevel || 0));
    const quick = quests.filter(x => x.pre.length <= 2).slice(0, 10);
    const longer = quests.filter(x => x.pre.length > 2);
    const ent = d.entrances[0];
    const insideName = 'inside ' + d.name;
    const seen = new Set();
    const pickups = []; const inside = []; const after = [];
    for (const { q, pre } of quick) {
      for (const p of [...pre, q]) {
        if (seen.has(p.id)) continue; seen.add(p.id);
        const r = this.stepsForQuest(p, ch);
        let floor = 0; // a quest's steps never move to an earlier phase than its previous step
        for (const s of r.steps) {
          if (s.done.t === 'level') continue;
          // Prerequisite quests are finished before the run; only the dungeon's own quests wait for the hand-in leg.
          const isIn = (s.text + ' ' + (s.why || '')).includes(insideName);
          const want = isIn ? 1 : s.id.endsWith('-end') && p.id === q.id ? 2 : 0;
          floor = Math.max(floor, want);
          [pickups, inside, after][floor].push(s);
        }
      }
    }
    const pk = schedule(pickups, allDeps); const af = schedule(after, allDeps);
    pickups.splice(0, pickups.length, ...pk); after.splice(0, after.length, ...af);
    if (ent) inside.unshift({ id: `d${d.id}-enter`, text: `Go to the ${d.name} entrance in ${this.z.name(ent.zone)} (${ent.x}, ${ent.y})`, done: { t: 'manual' }, wp: { m: this.z.uiMap(ent.zone), x: ent.x / 100, y: ent.y / 100, title: d.name } });
    pickups.forEach(s => (s.leg = 'Before you go'));
    inside.forEach(s => (s.leg = d.name));
    after.forEach(s => (s.leg = 'After: hand in'));
    return {
      goal: `${d.name} prep`, dungeon: d.name, entrance: ent ? `${this.z.name(ent.zone)} (${ent.x}, ${ent.y})` : undefined,
      quests: quick.map(({ q, pre }) => ({ id: q.id, name: q.name, level: q.questLevel, minLevel: q.requiredLevel, prereqsLeft: pre.length, status: this.status(q.id, ch) })),
      longerChains: longer.length ? longer.map(({ q, pre }) => `${q.name} (${pre.length} quests first; ask for it as its own goal)`) : undefined,
      steps: [...mergeSteps(pickups), ...mergeSteps(inside), ...mergeSteps(after)],
    };
  }

  // Quests the character can pick up now, near their level, optionally in one zone.
  available(ch, { zone, minLevel, maxLevel, limit = 25 } = {}) {
    const lo = minLevel ?? ch.level - 4, hi = maxLevel ?? ch.level + 2;
    const zid = zone ? this.zoneId(zone) : null;
    const out = [];
    for (const id of this.db.ids('Quest')) {
      if (ch.completed.has(id) || ch.log.has(id)) continue;
      const q = this.db.quest(id);
      if (!q || (q.requiredLevel || 0) > ch.level) continue;
      const lvl = q.questLevel > 0 ? q.questLevel : q.requiredLevel || 0;
      if (lvl < lo || lvl > hi) continue;
      if (!this.raceOk(q, ch) || !this.classOk(q, ch) || this.blockers(q, ch).length) continue;
      const pre = list(q.preQuestGroup).map(Math.abs);
      if (pre.some(p => !ch.completed.has(p))) continue;
      const single = list(q.preQuestSingle).map(Math.abs);
      if (single.length && !single.some(p => ch.completed.has(p))) continue;
      const sb = q.startedBy || []; const sNpc = list(at(sb, 1));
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

function cap(s) { return s ? s[0].toUpperCase() + s.slice(1) : s; }
function legName(step, z) {
  const m = / inside ([^(]+?)(?: \(|$)/.exec(step.text) || / in ([A-Z][^(]+?) \(/.exec(step.text);
  return m ? m[1].trim() : undefined;
}

// Greedy route: among steps whose prerequisites are met, stay at the same spot, then the same map,
// then do quest work before hand-ins. Keeps quest logic intact (pick up < do < hand in < next quest).
export function schedule(steps, deps) {
  const byQuest = new Map();
  steps.forEach((s, i) => { s._i = i; if (!byQuest.has(s.quest)) byQuest.set(s.quest, []); byQuest.get(s.quest).push(s); });
  const done = new Set(); const out = []; let cur = null;
  const ready = s => {
    const own = byQuest.get(s.quest) || [];
    if (own.some(o => o._i < s._i && !done.has(o))) return false;
    if (s.id.endsWith('-start') || own[0] === s) for (const p of deps.get(s.quest) || []) for (const o of byQuest.get(p) || []) if (!done.has(o)) return false;
    return true;
  };
  const near = (a, b) => a && b && a.m === b.m && Math.abs(a.x - b.x) < 0.03 && Math.abs(a.y - b.y) < 0.03;
  while (out.length < steps.length) {
    const avail = steps.filter(s => !done.has(s) && ready(s));
    if (!avail.length) { steps.filter(s => !done.has(s)).forEach(s => { done.add(s); out.push(s); }); break; }
    const score = s => (cur && near(s.wp, cur.wp) ? 0 : cur && s.wp && cur.wp && s.wp.m === cur.wp.m ? 1 : s.id.endsWith('-end') ? 3 : 2) * 10000 + s._i;
    avail.sort((a, b) => score(a) - score(b));
    cur = avail[0]; done.add(cur); out.push(cur);
  }
  out.forEach(s => delete s._i);
  return out;
}

// Fold consecutive stops at the same NPC into one step ("Hand in X, pick up Y from Thrall").
export function mergeSteps(steps) {
  const out = [];
  const who = s => { const m = /(?:from|to) (.+?)(?: in | inside |$)/.exec(s.text.replace(/"[^"]*"/g, '""')); return m && m[1]; };
  for (const s of steps) {
    const prev = out[out.length - 1];
    const talk = x => /-(start|end)$/.test(x.id) && !x.text.startsWith('Get ');
    if (prev && talk(prev) && talk(s) && prev.wp && s.wp && prev.wp.m === s.wp.m && prev.wp.x === s.wp.x && prev.wp.y === s.wp.y && who(prev) === who(s)) {
      prev._acts = prev._acts || [prev._act || actOf(prev)];
      prev._acts.push(actOf(s));
      prev.id += '+' + s.id;
      prev._tests = (prev._tests || [prev.done]).concat([s.done]);
      prev._at = who(s) + (s.text.replace(/"[^"]*"/g, '""').match(/ (in|inside) [^"]*$/) || [''])[0];
      continue;
    }
    out.push({ ...s });
  }
  for (const s of out) {
    if (!s._acts) continue;
    s.text = `At ${s._at}: ${s._acts.join(', then ')}`;
    s.done = { t: 'all', of: s._tests };
    delete s._acts; delete s._tests; delete s._at;
  }
  return out;
}
function actOf(s) {
  const q = (s.text.match(/"([^"]+)"/) || [])[1];
  return (s.id.endsWith('-end') ? 'hand in ' : 'pick up ') + `"${q}"`;
}
