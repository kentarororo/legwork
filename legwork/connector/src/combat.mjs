// Rotation review from the game's combat log file (Logs/WoWCombatLog*.txt, written while
// combat logging is on: /combatlog, or Legwork's "Combat log in dungeons and raids" setting).
// Facts only: what was cast when, how long the global cooldown sat idle, auto attack gaps,
// debuff and buff uptime, deaths and what hit you. The AI turns these into advice; Legwork never
// plays for the player.
import fs from 'fs';
import path from 'path';
import { roleFor } from './gear.mjs';
import { bossesFor, dungeonWith } from './bosses.mjs';
import { wingsOf } from './zones.mjs';

const MINE = 0x1, PLAYER = 0x400, PET = 0x1000, GUARDIAN = 0x2000, HOSTILE = 0x40;
const GCD = 1.5;
const GAP = 8; // seconds without combat that end a fight
const AUTO = new Set(['Auto Shot', 'Shoot', 'Melee']);
const TAIL = 40 * 1024 * 1024; // only the end of a big log

export function findCombatLog(gameDir) {
  const dir = path.join(gameDir, 'Logs');
  let best = null;
  let files = []; try { files = fs.readdirSync(dir); } catch { return null; }
  for (const f of files) {
    if (!/^WoWCombatLog.*\.txt$/i.test(f)) continue;
    const st = fs.statSync(path.join(dir, f));
    if (!best || st.mtimeMs > best.mtime) best = { file: path.join(dir, f), mtime: st.mtimeMs, size: st.size };
  }
  return best;
}

// Comma split that keeps quoted names ("Ragnaros, the Firelord") whole.
export function splitCsv(s) {
  const out = []; let cur = '', q = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '"') { q = !q; continue; }
    if (c === ',' && !q) { out.push(cur); cur = ''; continue; }
    cur += c;
  }
  out.push(cur);
  return out;
}

const isGuid = v => /^(Player|Creature|Pet|Vehicle|GameObject|Item)-|^0{16}$/.test(v || '');
// "12/18 20:01:02.123  EVENT,..." or "12/18/2026 20:01:02.1230  EVENT,..."
const LINE = /^(\d+)\/(\d+)(?:\/(\d+))? (\d+):(\d+):(\d+)\.(\d+)(?:[-+]\d+)?\s+(.*)$/;

// How many fields the unit-info block has, from the line itself: it ends with x, y (both with decimals),
// map, facing, level, and nothing with decimals comes right before x. 16 on Classic clients, 17 on newer
// ones, 19 on Forever (#4); a size we haven't seen yet is found the same way.
function blockSize(f, i) {
  const dot = v => /^-?\d+\.\d+$/.test(v || '');
  for (let n = 14; n <= 24; n++) if (dot(f[i + n - 5]) && dot(f[i + n - 4]) && !dot(f[i + n - 6]) && !dot(f[i + n - 3])) return n;
  return null;
}
const SIZES = [16, 17, 19];

// ctx remembers the unit-info block size once a line shows it.
export function parseLine(line, year = new Date().getFullYear(), ctx = {}) {
  const m = LINE.exec(line);
  if (!m) return null;
  // The log is written in the computer's own time, so it is read that way: "5 min ago" is right in every zone.
  const t = new Date(m[3] ? +m[3] : year, +m[1] - 1, +m[2], +m[4], +m[5], +m[6]).getTime() / 1000 + +(`0.${m[7]}`);
  const f = splitCsv(m[8]);
  const ev = f[0];
  const e = { t, ev };
  if (ev === 'ENCOUNTER_START' || ev === 'ENCOUNTER_END') { e.enc = f[2]; e.success = ev === 'ENCOUNTER_END' ? f[5] === '1' : undefined; return e; }
  if (ev === 'ZONE_CHANGE') { e.zone = f[2]; return e; }
  if (f.length < 9) return e;
  Object.assign(e, { src: f[1], srcName: f[2], srcFlags: parseInt(f[3], 16) || 0, dst: f[5], dstName: f[6], dstFlags: parseInt(f[7], 16) || 0 });
  if (ev === 'SPELL_ABSORBED') return absorbed(e, f);
  let i = 9;
  if (/^(SPELL|RANGE)/.test(ev)) { e.spellId = +f[i]; e.spell = f[i + 1]; i += 3; }
  else if (/^SWING/.test(ev)) e.spell = 'Melee';
  else if (/^ENVIRONMENTAL/.test(ev)) { e.spell = f[i]; i += 1; }
  const flag = v => v === '1' || v === 'nil';
  if (/_DAMAGE$|_HEAL$/.test(ev) || ev === 'SPELL_CAST_SUCCESS') {
    // The unit-info block (zeros when advanced logging is off): infoGUID, ownerGUID, hp, max hp,
    // attack power, spell power, armor, [absorb, newer clients only], power type, power, max power,
    // power cost, x, y, map, facing, level. On a cast it describes the caster.
    if (isGuid(f[i])) {
      const b = i;
      let n = blockSize(f, i);
      if (!n && ev === 'SPELL_CAST_SUCCESS') n = SIZES.includes(f.length - i) ? f.length - i : null;
      if (!n) n = ctx.block;
      if (!n && /_DAMAGE$/.test(ev)) n = SIZES.find(k => /^-?\d+$/.test(f[i + k]) && flag(f[i + k + 7]));
      n = n || 16;
      ctx.block = n;
      const o = b + 7 + (n - 16);
      const first = v => +(String(v || '0').split(':')[0]) || 0;
      e.info = { guid: f[b], hp: +f[b + 2] || 0, maxHp: +f[b + 3] || 0, powerType: first(f[o]), power: first(f[o + 1]), maxPower: first(f[o + 2]), cost: first(f[o + 3]) };
      i += n;
    }
    if (/_DAMAGE$/.test(ev)) {
      // amount, raw amount, overkill, school, resisted, blocked, absorbed, critical, glancing, crushing
      e.amount = +f[i] || 0; e.blocked = +f[i + 5] || 0; e.absorbed = +f[i + 6] || 0;
      e.crit = f[i + 7] === '1'; e.glancing = f[i + 8] === '1'; e.crushing = f[i + 9] === '1';
    } else if (/_HEAL$/.test(ev)) {
      // amount, [base amount, newer clients], overhealing, absorbed, critical
      const k = f.length - i >= 5 ? 1 : 0;
      e.amount = +f[i] || 0; e.overheal = +f[i + 1 + k] || 0; e.crit = f[i + 3 + k] === '1';
    }
  } else if (/^SPELL(_PERIODIC)?_AURA_(APPLIED|REMOVED|REFRESH)/.test(ev)) e.aura = f[i];
  else if (ev === 'SPELL_INTERRUPT') e.extra = f[i + 1];
  else if (/_MISSED$/.test(ev)) { e.miss = f[i]; e.amount = +f[i + 2] || 0; }
  return e;
}

// SPELL_ABSORBED: [attacker spell id, name, school,] then the shield's caster GUID, name, flags,
// raid flags, shield spell id, name, school, amount absorbed.
function absorbed(e, f) {
  const c = isGuid(f[9]) ? 9 : 12;
  Object.assign(e, { caster: f[c], casterName: f[c + 1], casterFlags: parseInt(f[c + 2], 16) || 0, spell: f[c + 5], amount: +f[c + 7] || 0 });
  return e;
}

function readTail(file, most = TAIL) {
  const st = fs.statSync(file);
  const fd = fs.openSync(file, 'r');
  const len = Math.min(st.size, most);
  const buf = Buffer.alloc(len);
  fs.readSync(fd, buf, 0, len, st.size - len);
  fs.closeSync(fd);
  let text = buf.toString('utf8');
  if (len < st.size) text = text.slice(text.indexOf('\n') + 1);
  return text;
}

const FRIEND = 0x1 | 0x2 | 0x4; // mine, party, raid
const POWER = { 0: 'mana', 1: 'rage', 2: 'focus', 3: 'energy' };
const ENERGY_PER_SEC = 10; // Classic energy regeneration; talents and items change it a little

// Splits the log into the player's fights and measures each one.
export function analyse(text, who, { year, role } = {}) {
  const lines = text.split(/\r?\n/);
  // Forever writes more after the name than the snapshot has ("First-Last-PvP-US"), so a longer name that
  // starts with yours and a dash is you too. The "mine" and "player" flags keep everyone else out (#4).
  const names = [who.name, `${who.name}-${who.realm}`].filter(Boolean).map(s => s.toLowerCase());
  const isMe = n => { const l = n.toLowerCase(); return names.some(x => l === x || l.startsWith(x + '-')); };
  let me = null;
  const evs = [];
  const encounters = [], zones = [];
  const ctx = {};
  for (const l of lines) {
    const e = parseLine(l, year, ctx);
    if (!e) continue;
    if (e.ev === 'ENCOUNTER_START' || e.ev === 'ENCOUNTER_END') { encounters.push(e); continue; }
    if (e.zone) { zones.push(e); continue; }
    if (!me && e.srcName && isMe(e.srcName) && (e.srcFlags & PLAYER) && (e.srcFlags & MINE)) me = e.src;
    evs.push(e);
  }
  if (!me) return { me: null, fights: [] };
  const mine = e => e.src === me;
  const myPet = e => e.src !== me && (e.srcFlags & MINE) && (e.srcFlags & (PET | GUARDIAN));
  // A fight is you or your pet fighting, or enemies hitting you or your group (so a healer's fights count).
  const hostileHit = e => (e.srcFlags & HOSTILE) && (e.dst === me || ((e.dstFlags & PLAYER) && (e.dstFlags & FRIEND)));
  const involved = e => (mine(e) || myPet(e) || hostileHit(e)) && e.ev !== 'SPELL_AURA_REMOVED';
  const fights = []; let cur = null;
  for (const e of evs) {
    const combat = involved(e) && /DAMAGE|MISSED|CAST_SUCCESS|INTERRUPT/.test(e.ev);
    if (combat) {
      if (!cur || e.t - cur.last > GAP) { cur = { start: e.t, last: e.t, events: [] }; fights.push(cur); }
      cur.last = e.t;
      if (/DAMAGE|MISSED/.test(e.ev) && ((e.srcFlags | e.dstFlags) & HOSTILE)) cur.hostile = true;
    }
    if (cur && e.t - cur.last <= GAP) cur.events.push(e);
    if (e.ev === 'UNIT_DIED' && e.dst === me && cur) cur.died = e.t;
  }
  const gaps = shortestGaps(evs, me);
  const all = fights.filter(f => f.hostile).map(f => measure(f, me, encounters, role, gaps));
  return { me, fights: all.filter(f => f.duration >= 8 && f.casts >= 3), runs: runsOf(all, evs, me, zones, encounters), style: styleOf(evs, me) };
}

// How a hunter fights: their own melee swings against their Auto Shots.
function styleOf(evs, me) {
  let swings = 0, shots = 0;
  for (const e of evs) { if (e.src !== me || !/_(DAMAGE|MISSED)$/.test(e.ev)) continue; if (/^SWING/.test(e.ev)) swings++; else if (e.spell === 'Auto Shot') shots++; }
  return { swings, shots };
}

// ---------- dungeon runs ----------
const RUN_GAP = 25 * 60; // longer without a fight is another run
const dungeonOf = name => (name ? bossesFor(name)?.name : undefined);
// Fights in one dungeon, one after the other, are a run. The zone lines in the log name the dungeon; without
// them its bosses do. Runs are small enough to keep, so the next one can be compared after the log is gone.
function runsOf(fights, evs, me, zones, encounters) {
  const groups = []; let cur = null;
  for (const f of fights) {
    const zone = [...zones].reverse().find(z => z.t <= f.start + 2)?.zone;
    const at = zone ? dungeonOf(zone) : f.boss ? dungeonWith(f.name) : undefined;
    if (zone && !at) { cur = null; continue; }
    const end = f.start + f.duration;
    if (cur && f.start - cur.end <= RUN_GAP && (!at || !cur.name || at === cur.name)) { cur.fights.push(f); cur.end = end; cur.name = cur.name || at; }
    else { cur = { name: at, start: f.start, end, fights: [f] }; groups.push(cur); }
  }
  const on = buffTimes(evs, me);
  return groups.filter(g => g.name && g.fights.length >= 2).map(g => {
    const secs = g.fights.reduce((t, f) => t + f.duration, 0), damage = g.fights.reduce((t, f) => t + f.damage, 0);
    const spells = new Map(); for (const f of g.fights) for (const [s, n] of f.raw.bySpell) add(spells, s, n);
    const bosses = encounters.filter(e => e.ev === 'ENCOUNTER_END' && e.t >= g.start - 5 && e.t <= g.end + 60).map(e => {
      const f = g.fights.find(x => x.boss && x.name === e.enc && x.start <= e.t);
      return { name: e.enc, killed: !!e.success, secs: f?.duration, dps: f?.dps };
    });
    const wings = wingsOf(g.name), won = new Set(bosses.map(b => b.name));
    const wing = wings && Object.entries(wings).map(([w, l]) => [w, l.filter(b => won.has(b)).length]).sort((a, b) => b[1] - a[1])[0];
    const buffs = {};
    for (const [spell, b] of on) {
      const up = g.fights.reduce((t, f) => t + b.times.reduce((u, [a, z]) => u + Math.max(0, Math.min(z, f.start + f.duration) - Math.max(a, f.start)), 0), 0);
      const share = pct(up, secs); if (share >= 10) buffs[spell] = { uptime: Math.min(100, share), from: b.other ? 'someone in your group' : 'you' };
    }
    return {
      name: wing && wing[1] ? `${g.name} ${wing[0]}` : g.name, start: Math.round(g.start), end: Math.round(g.end), minutes: Math.round((g.end - g.start) / 60),
      fights: g.fights.length, fightMinutes: r1(secs / 60), dps: Math.round(damage / Math.max(1, secs)), deaths: g.fights.filter(f => f.died).length,
      bosses, buffs, spells: Object.fromEntries(top(spells, 8).map(([k, n]) => [k, pct(n, damage)])),
    };
  });
}
// Every buff on you, whoever cast it: spell -> { other, times: [[from, to]] }. One that was on before the log
// started shows up when it is refreshed or drops, and counts from the start.
function buffTimes(evs, me) {
  const out = new Map(), open = new Map();
  const first = evs[0]?.t ?? 0, last = evs[evs.length - 1]?.t ?? 0;
  const at = (e, a, z) => { if (!out.has(e.spell)) out.set(e.spell, { other: false, times: [] }); const b = out.get(e.spell); b.times.push([a, z]); if (e.src !== me && (e.srcFlags & PLAYER)) b.other = true; };
  for (const e of evs) {
    if (e.dst !== me || e.aura !== 'BUFF') continue;
    if (/AURA_APPLIED$/.test(e.ev)) { if (!open.has(e.spell)) open.set(e.spell, { e, t: e.t }); }
    else if (/AURA_REFRESH$/.test(e.ev)) { if (!open.has(e.spell)) open.set(e.spell, { e, t: first }); }
    else if (/AURA_REMOVED$/.test(e.ev)) { const o = open.get(e.spell); if (o) { at(o.e, o.t, e.t); open.delete(e.spell); } else if (!out.has(e.spell)) at(e, first, e.t); }
  }
  for (const { e, t } of open.values()) at(e, t, last);
  return out;
}
// This run against an earlier one of the same dungeon, the likely reasons first: buffs, then what you pressed.
export function compareRuns(a, b) {
  const out = { damage: `${b.dps} DPS then, ${a.dps} now (${a.dps >= b.dps ? '+' : ''}${b.dps ? Math.round(((a.dps - b.dps) / b.dps) * 100) : 0}%)`, time: `${b.minutes} min then, ${a.minutes} now` };
  const lost = [], gained = [];
  for (const k of new Set([...Object.keys(a.buffs), ...Object.keys(b.buffs)])) {
    const x = a.buffs[k]?.uptime || 0, y = b.buffs[k]?.uptime || 0, who = (a.buffs[k] || b.buffs[k]).from;
    if (x - y >= 40) gained.push(`${k} (from ${who}): ${y}% of the fighting then, ${x}% now`);
    if (y - x >= 40) lost.push(`${k} (from ${who}): ${y}% of the fighting then, ${x}% now`);
  }
  if (lost.length) out.buffsYouHadThen = lost.slice(0, 8);
  if (gained.length) out.buffsYouHaveNow = gained.slice(0, 8);
  const shift = [];
  for (const k of new Set([...Object.keys(a.spells), ...Object.keys(b.spells)])) { const d = (a.spells[k] || 0) - (b.spells[k] || 0); if (Math.abs(d) >= 4) shift.push([Math.abs(d), `${k}: ${b.spells[k] || 0}% of your damage then, ${a.spells[k] || 0}% now`]); }
  if (shift.length) out.damageShift = shift.sort((x, y) => y[0] - x[0]).slice(0, 5).map(x => x[1]);
  const bosses = a.bosses.map(x => { const y = b.bosses.find(z => z.name === x.name && z.secs); return y && x.secs ? `${x.name}: ${y.secs} s then, ${x.secs} s now (you: ${y.dps} DPS, now ${x.dps})` : null; }).filter(Boolean);
  if (bosses.length) out.bosses = bosses.slice(0, 10);
  if (a.deaths || b.deaths) out.deaths = `${b.deaths} then, ${a.deaths} now`;
  return out;
}
const runLine = r => `${r.name}: ${r.minutes} min, ${r.dps} DPS over ${r.fights} fights${r.deaths ? `, died ${r.deaths} time${r.deaths === 1 ? '' : 's'}` : ''}, ${r.bosses.filter(b => b.killed).length} bosses`;

// The shortest time between two casts of each ability, over the whole log: its cooldown is at most that.
// With enough casts the second shortest counts, so one reset doesn't set the bar.
function shortestGaps(evs, me) {
  const last = new Map(), all = new Map();
  for (const e of evs) {
    if (e.src !== me || e.ev !== 'SPELL_CAST_SUCCESS' || AUTO.has(e.spell)) continue;
    if (last.has(e.spell)) { if (!all.has(e.spell)) all.set(e.spell, []); all.get(e.spell).push(e.t - last.get(e.spell)); }
    last.set(e.spell, e.t);
  }
  const out = new Map();
  for (const [s, g] of all) { g.sort((a, b) => a - b); if (g.length >= 2) out.set(s, g[g.length >= 5 ? 1 : 0]); }
  return out;
}

function median(a) { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : 0; }
const r1 = n => Math.round(n * 10) / 10;
const pct = (a, b) => (b > 0 ? Math.round((a / b) * 100) : 0);
const add = (m, k, n = 1) => m.set(k, (m.get(k) || 0) + n);
const top = (m, n) => [...m].sort((a, b) => b[1] - a[1]).slice(0, n);

function measure(f, me, encounters, role, shortest = new Map()) {
  const ev = f.events.filter(e => e.t <= f.last + 0.5);
  const end = f.last, dur = Math.max(1, end - f.start);
  const mine = e => e.src === me;
  const myPet = e => e.src !== me && (e.srcFlags & MINE) && (e.srcFlags & (PET | GUARDIAN));
  // Damage, and the main target (most of your damage, or the enemy that hit your group hardest).
  // Your pet has a Pet- id; anything else fighting for you (a summoned hawk, a totem) is listed apart.
  let dmg = 0, pet = 0, summoned = 0; const summons = new Map(); const byTarget = new Map(), bySpell = new Map(), enemyHits = new Map();
  for (const e of ev) {
    if (!/_DAMAGE$/.test(e.ev)) continue;
    if (e.dstFlags & HOSTILE) {
      if (mine(e)) { dmg += e.amount; add(byTarget, e.dstName, e.amount); add(bySpell, e.spell, e.amount); }
      else if (myPet(e)) {
        if (/^(Creature|Vehicle)-/.test(e.src || '')) { summoned += e.amount; add(summons, e.srcName, e.amount); } else pet += e.amount;
      }
    } else if (e.srcFlags & HOSTILE) add(enemyHits, e.srcName, e.amount);
  }
  const target = top(byTarget, 1)[0]?.[0] || top(enemyHits, 1)[0]?.[0];
  const enc = encounters.find(x => x.ev === 'ENCOUNTER_START' && x.t >= f.start - 5 && x.t <= end);
  // Casts and global cooldown use.
  const casts = ev.filter(e => mine(e) && e.ev === 'SPELL_CAST_SUCCESS' && !AUTO.has(e.spell));
  const castCount = new Map(); for (const c of casts) add(castCount, c.spell);
  let busy = 0;
  for (let i = 0; i < casts.length; i++) busy += Math.min(GCD, (casts[i + 1]?.t ?? end) - casts[i].t);
  const longest = casts.reduce((m, c, i) => Math.max(m, (casts[i + 1]?.t ?? c.t) - c.t), 0);
  // Auto attacks (Auto Shot, wand Shoot, melee swings): gaps much longer than your usual swing.
  const autos = ev.filter(e => mine(e) && AUTO.has(e.spell) && /_DAMAGE$|_MISSED$/.test(e.ev)).map(e => e.t);
  const gaps = autos.slice(1).map((t, i) => t - autos[i]);
  const usual = median(gaps);
  const long = usual ? gaps.filter(g => g > usual * 1.5 && g <= 15) : []; // longer is a pause between pulls or phases
  // Debuffs you put on the main target, and buffs on yourself: uptime over the fight.
  const uptime = (filter) => {
    const on = new Map(), total = new Map();
    for (const e of ev) {
      if (!filter(e)) continue;
      if (/AURA_APPLIED$|AURA_REFRESH$/.test(e.ev)) { if (!on.has(e.spell)) on.set(e.spell, e.t); total.set(e.spell, total.get(e.spell) || 0); }
      else if (/AURA_REMOVED$/.test(e.ev) && on.has(e.spell)) { add(total, e.spell, e.t - on.get(e.spell)); on.delete(e.spell); }
    }
    for (const [s, t0] of on) add(total, s, end - t0);
    return [...total].map(([spell, secs]) => ({ spell, uptime: Math.min(100, Math.round((secs / dur) * 100)) })).sort((a, b) => a.uptime - b.uptime);
  };
  const debuffs = uptime(e => mine(e) && e.dstName === target && e.aura === 'DEBUFF' && /AURA/.test(e.ev));
  const buffs = uptime(e => mine(e) && e.dst === me && e.aura === 'BUFF' && /AURA/.test(e.ev)).filter(b => b.uptime < 95);
  // Damage taken, and what hit you in the 5 seconds before you died.
  const hits = ev.filter(e => e.dst === me && /_DAMAGE$/.test(e.ev) && (e.srcFlags & HOSTILE));
  const taken = new Map(); for (const h of hits) add(taken, `${h.spell} (${h.srcName})`, h.amount);
  const death = f.died ? hits.filter(h => h.t <= f.died && h.t >= f.died - 5).map(h => `${h.spell} from ${h.srcName}: ${h.amount}${h.crit ? ' crit' : ''}`) : undefined;
  // Your own melee swings: how many landed as glancing blows (weaker hits; many of them on enemies near
  // your level mean low weapon skill), and what an ordinary one does.
  const swings = ev.filter(e => mine(e) && /^SWING_(DAMAGE|MISSED)$/.test(e.ev) && (e.dstFlags & HOSTILE));
  const landed = swings.filter(e => /_DAMAGE$/.test(e.ev));
  const melee = swings.length >= 5 ? {
    swings: swings.length, landed: landed.length, averageHit: landed.length ? Math.round(landed.reduce((t, e) => t + e.amount, 0) / landed.length) : undefined,
    glancing: landed.length ? pct(landed.filter(e => e.glancing).length, landed.length) + '%' : undefined,
    missed: pct(swings.filter(e => e.miss === 'MISS').length, swings.length) + '%', dodged: pct(swings.filter(e => e.miss === 'DODGE').length, swings.length) + '%',
  } : undefined;
  // Abilities pressed far less often than the shortest gap you've shown allows. Not for debuffs: those
  // are meant to run out first, and debuffUptime covers them.
  const kept = new Set(debuffs.map(d => d.spell));
  const room = [];
  for (const [spell, n] of castCount) {
    const gap = shortest.get(spell);
    if (!gap || gap < 4 || gap > 90 || kept.has(spell)) continue;
    const could = 1 + Math.floor(dur / gap);
    if (could >= 3 && n / could <= 0.6) room.push({ spell, casts: n, roomFor: could, shortestGapSeen: r1(gap) });
  }
  room.sort((x, y) => (y.roomFor - y.casts) - (x.roomFor - x.casts));
  const interrupts = ev.filter(e => mine(e) && e.ev === 'SPELL_INTERRUPT').map(e => e.extra);
  const out = {
    name: enc?.enc || target || 'fight', boss: !!enc, start: f.start, duration: Math.round(dur), casts: casts.length,
    damage: dmg, dps: Math.round(dmg / dur), petShare: pet > 0 ? pct(pet, dmg + pet + summoned) : undefined,
    summons: summoned ? Object.fromEntries(top(summons, 5).map(([n, v]) => [n, pct(v, dmg + pet + summoned) + '% of all damage'])) : undefined,
    gcdIdle: Math.max(0, Math.round((1 - busy / dur) * 100)), longestPause: r1(longest),
    castsPerMinute: Object.fromEntries(top(castCount, 99).map(([s, n]) => [s, r1((n / dur) * 60)])),
    damageBySpell: dmg ? Object.fromEntries(top(bySpell, 8).map(([s, n]) => [s, pct(n, dmg) + '%'])) : undefined,
    autoAttack: autos.length > 3 ? { swings: autos.length, usualGap: r1(usual), longGaps: long.length, secondsLost: r1(long.reduce((t, g) => t + g - usual, 0)) } : undefined,
    melee, pressedLessThanPossible: room.length ? room.slice(0, 5) : undefined,
    debuffUptime: debuffs.length ? debuffs : undefined, buffGaps: buffs.length ? buffs.slice(0, 5) : undefined,
    damageTaken: top(taken, 4).map(([k, n]) => `${k}: ${n}`),
    died: f.died ? true : undefined, lastHits: death, interrupts: interrupts.length ? interrupts : undefined,
  };
  out.resource = resources(casts, end, dur);
  out.healing = healing(ev, me, dur, casts);
  out.defense = defense(ev, me, dur, role);
  out.raw = { bySpell };
  return out;
}

// Energy, rage, mana: how much of the idle time was spent waiting for the resource, and how
// much was idle with enough to press the next button. Needs advanced combat logging (Legwork turns
// it on with logging); without it the log has zeros and this returns nothing.
function resources(casts, end, dur) {
  const withPower = casts.filter(c => c.info && c.info.maxPower > 0);
  if (withPower.length < 3) return undefined;
  const type = median(withPower.map(c => c.info.powerType));
  const name = POWER[type] || `power type ${type}`;
  // Is the logged power before or after the cast paid for itself? If any cast shows less than it
  // cost, the log is after.
  const after = withPower.some(c => c.info.cost > 0 && c.info.power < c.info.cost);
  const left = c => (after ? c.info.power : Math.max(0, c.info.power - c.info.cost));
  let waiting = 0, ready = 0, capped = 0, low = Infinity;
  for (let i = 0; i < casts.length; i++) {
    const c = casts[i], next = casts[i + 1];
    const idle = Math.max(0, (next?.t ?? end) - c.t - GCD);
    if (!c.info || !c.info.maxPower) continue;
    low = Math.min(low, left(c) / c.info.maxPower);
    if (!idle) continue;
    const have = left(c), need = next?.info?.cost || 0;
    if (next && have < need) {
      const wait = type === 3 ? Math.min(idle, (need - have) / ENERGY_PER_SEC) : idle;
      waiting += wait; ready += idle - wait;
    } else ready += idle;
    if (type === 3) capped += Math.max(0, idle - (c.info.maxPower - have) / ENERGY_PER_SEC);
    else if (type === 1 && have >= c.info.maxPower * 0.9) capped += idle;
  }
  return {
    type: name,
    idleWaitingFor: { [name]: pct(waiting, dur) + '%' },
    idleWithEnough: pct(ready, dur) + '%',
    cappedSeconds: type === 3 || type === 1 ? r1(capped) : undefined,
    lowest: type === 0 ? pct(low, 1) + '%' : undefined,
    manaBySpell: type === 0 ? manaBySpell(casts) : undefined,
  };
}

// Mana each ability really took, from how far your mana fell. The cost in the log is before talents
// ("100" for a cast that took 40), so the drop is the better number; mana you regained in between makes it
// a little low. The log may show your mana before or after the cast paid: the reading that fits the costs
// better is used.
function manaBySpell(casts) {
  const c = casts.filter(x => x.info && x.info.maxPower > 0 && x.info.powerType === 0);
  if (c.length < 4) return undefined;
  const read = after => {
    const by = new Map(); let miss = 0, n = 0;
    for (let i = 0; i < c.length; i++) {
      const [a, b] = after ? [c[i - 1], c[i]] : [c[i], c[i + 1]];
      if (!a || !b || b.t - a.t > 6 || !(c[i].info.cost > 0)) continue;
      const drop = a.info.power - b.info.power;
      miss += Math.abs(drop - c[i].info.cost); n++;
      if (drop <= 0 || drop > c[i].info.cost * 1.1) continue;
      if (!by.has(c[i].spell)) by.set(c[i].spell, { drops: [], cost: c[i].info.cost });
      by.get(c[i].spell).drops.push(drop);
    }
    return { by, miss: n ? miss / n : Infinity };
  };
  const x = read(true), y = read(false);
  const { by } = x.miss <= y.miss ? x : y;
  const out = [];
  for (const [spell, v] of by) if (v.drops.length >= 2) out.push([spell, Math.round(median(v.drops)), v.cost, c.filter(k => k.spell === spell).length]);
  out.sort((p, q) => q[1] * q[3] - p[1] * p[3]);
  return out.length ? Object.fromEntries(out.slice(0, 6).map(([s, each, cost, n]) => [s, `about ${each} each, ${n} casts${Math.abs(cost - each) > cost * 0.1 ? ` (the log's cost, before talents: ${cost})` : ''}`])) : undefined;
}

// Healing you did: effective and overhealing by spell, shields, who you healed, healing per mana.
function healing(ev, me, dur, casts) {
  const heals = ev.filter(e => e.src === me && /_HEAL$/.test(e.ev));
  const shields = ev.filter(e => e.ev === 'SPELL_ABSORBED' && e.caster === me);
  if (!heals.length && !shields.length) return undefined;
  let done = 0, over = 0; const by = new Map(), who = new Map();
  for (const h of heals) {
    const eff = Math.max(0, h.amount - h.overheal);
    done += eff; over += h.overheal;
    const s = by.get(h.spell) || { healed: 0, over: 0, hits: 0, crits: 0 };
    s.healed += eff; s.over += h.overheal; s.hits++; if (h.crit) s.crits++;
    by.set(h.spell, s); add(who, h.dst === me ? 'you' : h.dstName, eff);
  }
  let absorbed = 0; for (const a of shields) { absorbed += a.amount; add(who, a.dst === me ? 'you' : a.dstName, a.amount); const s = by.get(a.spell) || { healed: 0, over: 0, hits: 0, crits: 0 }; s.healed += a.amount; s.hits++; by.set(a.spell, s); }
  const mana = casts.filter(c => c.info && c.info.powerType === 0).reduce((t, c) => t + c.info.cost, 0);
  const total = done + absorbed;
  return {
    healing: total, hps: Math.round(total / dur), overheal: pct(over, done + over) + '%', absorbed: absorbed || undefined,
    bySpell: Object.fromEntries([...by].sort((a, b) => b[1].healed - a[1].healed).slice(0, 8).map(([s, v]) => [s, `${pct(v.healed, total)}% of healing, ${pct(v.over, v.healed + v.over)}% overheal, ${v.hits} hits`])),
    targets: top(who, 5).map(([k, n]) => `${k}: ${pct(n, total)}%`),
    healingPerMana: mana ? r1(total / mana) : undefined,
  };
}

// Enemy attacks on you: how many landed, were avoided or blocked, crushing blows, damage taken per
// second. For tanks also the enemies that hit someone else in your group (they got loose).
function defense(ev, me, dur, role) {
  const atMe = ev.filter(e => e.dst === me && (e.srcFlags & HOSTILE) && /^(SWING|SPELL|RANGE)_(DAMAGE|MISSED)$/.test(e.ev));
  if (atMe.length < 5 && role !== 'tank') return undefined;
  const melee = atMe.filter(e => /^SWING/.test(e.ev));
  const miss = t => melee.filter(e => e.miss === t).length;
  const landed = melee.filter(e => /_DAMAGE$/.test(e.ev));
  const taken = atMe.filter(e => /_DAMAGE$/.test(e.ev)).reduce((t, e) => t + e.amount, 0);
  const out = {
    damageTakenPerSecond: Math.round(taken / dur),
    meleeAttacks: melee.length,
    avoided: melee.length ? { dodge: pct(miss('DODGE'), melee.length) + '%', parry: pct(miss('PARRY'), melee.length) + '%', miss: pct(miss('MISS'), melee.length) + '%', fullBlock: pct(miss('BLOCK'), melee.length) + '%' } : undefined,
    partialBlocks: landed.filter(e => e.blocked > 0).length || undefined,
    crushingBlows: landed.filter(e => e.crushing).length || undefined,
    critsTaken: landed.filter(e => e.crit).length || undefined,
  };
  if (role === 'tank') {
    const loose = new Map();
    for (const e of ev) if ((e.srcFlags & HOSTILE) && /^SWING_(DAMAGE|MISSED)$/.test(e.ev) && e.dst !== me && (e.dstFlags & PLAYER)) add(loose, `${e.srcName} on ${e.dstName}`);
    if (loose.size) out.enemiesOnOthers = top(loose, 5).map(([k, n]) => `${k}: ${n} swings`);
  }
  return out;
}

// What changed between two fights, in numbers.
export function compare(a, b) {
  if (!a || !b) return undefined;
  const out = [];
  if (a.dps || b.dps) out.push(`DPS ${b.dps} -> ${a.dps}`);
  out.push(`idle GCD ${b.gcdIdle}% -> ${a.gcdIdle}%`);
  if (a.resource && b.resource) out.push(`idle with enough ${a.resource.type} ${b.resource.idleWithEnough} -> ${a.resource.idleWithEnough}`);
  if (a.healing && b.healing) out.push(`HPS ${b.healing.hps} -> ${a.healing.hps}`, `overheal ${b.healing.overheal} -> ${a.healing.overheal}`);
  if (a.defense && b.defense) out.push(`damage taken per second ${b.defense.damageTakenPerSecond} -> ${a.defense.damageTakenPerSecond}`);
  if (a.autoAttack && b.autoAttack) out.push(`auto attack seconds lost ${b.autoAttack.secondsLost} -> ${a.autoAttack.secondsLost}`);
  for (const d of a.debuffUptime || []) { const o = (b.debuffUptime || []).find(x => x.spell === d.spell); if (o) out.push(`${d.spell} uptime ${o.uptime}% -> ${d.uptime}%`); }
  for (const s of Object.keys(b.castsPerMinute)) if (!a.castsPerMinute[s]) out.push(`${s}: used before, not this time`);
  return out;
}

const ago = s => { const m = Math.round((Date.now() / 1000 - s) / 60); return m < 60 ? `${m} min ago` : m < 2880 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`; };
const FOCUS = {
  healer: 'Healer: read healing first (overheal by spell, healing per mana, lowest mana), then deaths in the group. Idle time is normal for a healer when nobody needs healing.',
  tank: 'Tank: read defense first (damage taken per second, avoidance, crushing blows, enemies hitting others = lost threat), then deaths. Damage matters less.',
  agile: 'Energy/rage user: read resource first. "Idle with enough" is the real waste; waiting for energy or rage is not. Capped seconds mean you sat on a full bar.',
  melee: 'Melee: read resource (rage) and auto attack gaps first, then cast counts and debuff uptime.',
  meleehunter: 'Melee hunter: read auto attack gaps, misses and mana (lowest) first, then cast counts and buffs. Shots only count while closing in.',
  ranged: 'Ranged: read auto attack (Auto Shot) gaps and idle GCD first, then debuff uptime and pet share.',
  caster: 'Caster: read idle GCD and mana (lowest) first, then damage by spell and debuff uptime.',
};

// What the newest log says about how a hunter fights, without measuring anything: { role, why } or null.
const styles = new Map();
export function fightingStyle(gameDir, ch) {
  if (ch.classFile !== 'HUNTER' || !ch.name) return null;
  const log = findCombatLog(gameDir);
  if (!log) return null;
  const key = `${log.file}:${log.mtime}:${ch.key || ch.name}`;
  if (!styles.has(key)) {
    let swings = 0, shots = 0;
    for (const l of readTail(log.file, 6 * 1024 * 1024).split('\n')) {
      const m = /  (SWING_DAMAGE|SWING_MISSED|RANGE_DAMAGE|RANGE_MISSED),Player-[^,]*,"([^"]*)"/.exec(l);
      if (!m || !(m[2] === ch.name || m[2].startsWith(ch.name + '-'))) continue;
      if (m[1][0] === 'S') swings++; else shots++;
    }
    styles.set(key, { swings, shots });
  }
  return styleFrom(styles.get(key));
}
export function styleFrom({ swings = 0, shots = 0 } = {}) {
  if (swings + shots < 60) return null;
  const share = pct(swings, swings + shots);
  if (share >= 75) return { role: 'meleehunter', why: `${share}% of their auto attacks in the combat log are melee swings` };
  return { role: 'ranged', why: `${100 - share}% of their auto attacks in the combat log are Auto Shots` };
}

export function review(gameDir, ch, { fight, count = 8, runs: kept } = {}) {
  const log = findCombatLog(gameDir);
  if (!log) return { problem: 'No combat log found. Turn on "Combat log in dungeons and raids" in Legwork Settings (or type /combatlog before a fight), fight, then ask again.' };
  const year = new Date(log.mtime).getFullYear();
  const role = roleFor(ch, ch.role).role;
  const { me, fights, runs, style } = analyse(readTail(log.file), ch, { year, role });
  if (!me) return { problem: `The combat log (${path.basename(log.file)}) has no fights by ${ch.name} yet. Fight with combat logging on, then ask again.` };
  if (!fights.length) return { problem: 'No fights of 8 seconds or more in the combat log yet.' };
  // Runs from before this log are remembered by the caller (kept), so the comparison outlives the log file.
  const before = kept?.(runs) || (r => [...runs].reverse().find(x => x.name === r.name && x.start < r.start));
  const wantRun = typeof fight === 'string' && /\brun\b/i.test(fight);
  const lastRun = runs[runs.length - 1];
  const tell = r => { const old = before(r); return { run: runLine(r), buffs: Object.entries(r.buffs).sort((a, b) => b[1].uptime - a[1].uptime).slice(0, 14).map(([k, v]) => `${k} ${v.uptime}% (from ${v.from})`), bosses: r.bosses.map(b => `${b.name}${b.killed ? '' : ' (not killed)'}${b.secs ? `: ${b.secs} s, ${b.dps} DPS` : ''}`), damageBySpell: r.spells, vsRunBefore: old ? { when: ago(old.start), ...compareRuns(r, old) } : 'the first run of it Legwork has seen' }; };
  if (wantRun) {
    const w = fight.toLowerCase().replace(/\b(the|last|my|this|run|of)\b/g, ' ').trim();
    const pickRun = (w && [...runs].reverse().find(r => r.name.toLowerCase().includes(w))) || lastRun;
    if (!pickRun) return { problem: 'No dungeon run in the combat log yet. Legwork turns logging on in dungeons and raids; after the next run, ask again.' };
    return { log: path.basename(log.file), logAge: log.mtime / 1000, role, style, end: pickRun.end, runs: runs.slice(-6).map(r => `${ago(r.start)}: ${runLine(r)}`), ...tell(pickRun),
      limits: 'From the combat log only. Buffs that were on before logging started show up when they are refreshed or drop. A run\'s DPS counts the time in fights, not the walking.' };
  }
  const list = fights.slice(-Math.max(1, count));
  let pick = list[list.length - 1];
  if (typeof fight === 'number' && list[fight - 1]) pick = list[fight - 1];
  else if (typeof fight === 'string' && fight && fight !== 'last') {
    const want = fight.toLowerCase();
    pick = [...fights].reverse().find(f => f.name.toLowerCase().includes(want)) || pick;
  }
  const idx = fights.indexOf(pick);
  const prev = fights.slice(0, idx).reverse().find(f => f.name === pick.name) || fights[idx - 1];
  // Best attempt: by HPS for healers, least damage taken for tanks (who lived), else DPS.
  const score = f => (role === 'healer' ? f.healing?.hps || 0 : role === 'tank' ? (f.died ? -1e9 : -(f.defense?.damageTakenPerSecond || 0)) : f.dps);
  const best = fights.filter(f => f.name === pick.name && f !== pick).sort((a, b) => score(b) - score(a))[0];
  return {
    log: path.basename(log.file), logAge: log.mtime / 1000, style, role, focus: FOCUS[role] || FOCUS.melee,
    fights: list.map((f, i) => `${i + 1}. ${f.name}${f.boss ? ' (boss)' : ''}: ${f.duration} s, ${role === 'healer' && f.healing ? `${f.healing.hps} HPS, ${f.healing.overheal} overheal` : `${f.dps} DPS`}${role === 'tank' && f.defense ? `, ${f.defense.damageTakenPerSecond} damage taken/s` : ''}, ${f.gcdIdle}% idle${f.died ? ', died' : ''}`),
    review: { ...pick, start: undefined, raw: undefined, when: ago(pick.start) }, at: pick.start,
    thisRun: lastRun && pick.start >= lastRun.start && pick.start <= lastRun.end ? tell(lastRun) : undefined,
    vsLastTime: prev ? compare(pick, prev) : undefined,
    vsYourBest: best && score(best) > score(pick) ? compare(pick, best) : undefined,
    limits: [
      'From the combat log only: it shows what you cast and what hit you, not where you stood, what you could see or what your group did for you.',
      pick.resource ? 'Idle GCD counts every second without a cast; the resource line splits that into waiting for ' + pick.resource.type + ' and idle with enough.' : 'Idle GCD counts every second without a cast, so movement and waiting for energy, rage or mana count too. The log had no power numbers (advanced combat logging off), so waiting for resources could not be split out: Legwork turns advanced logging on when it starts the log; otherwise tick System > Network > Advanced Combat Logging.',
      pick.pressedLessThanPossible ? 'pressedLessThanPossible counts from the shortest gap between two casts in this log, not from the ability\'s listed cooldown, and doesn\'t know when you were out of range or saving it.' : null,
      pick.melee?.glancing && parseInt(pick.melee.glancing) >= 40 ? 'Many glancing blows: look at the weapon skill for this weapon (get_character lists weapon skills).' : null,
      role === 'tank' ? 'There is no threat in the combat log. Enemies hitting others is the stand-in for lost threat.' : null,
      role === 'healer' ? 'Overheal is healing that landed on full health. Some is normal (heal over time, pre-casting on a tank); what matters is the spells with a lot of it.' : null,
    ].filter(Boolean).join(' '),
  };
}
