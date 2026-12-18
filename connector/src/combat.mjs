// Rotation review from the game's combat log file (Logs/WoWCombatLog*.txt, written while
// combat logging is on: /combatlog, or Legwork's "Combat log in dungeons and raids" setting).
// Facts only: what was cast when, how long the global cooldown sat idle, auto attack gaps,
// debuff and buff uptime, deaths and what hit you. The AI turns these into advice; Legwork never
// plays for the player.
import fs from 'fs';
import path from 'path';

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

export function parseLine(line, year = new Date().getFullYear()) {
  const m = LINE.exec(line);
  if (!m) return null;
  const t = Date.UTC(m[3] ? +m[3] : year, +m[1] - 1, +m[2], +m[4], +m[5], +m[6]) / 1000 + +(`0.${m[7]}`);
  const f = splitCsv(m[8]);
  const ev = f[0];
  const e = { t, ev };
  if (ev === 'ENCOUNTER_START' || ev === 'ENCOUNTER_END') { e.enc = f[2]; e.success = ev === 'ENCOUNTER_END' ? f[5] === '1' : undefined; return e; }
  if (f.length < 9) return e;
  Object.assign(e, { src: f[1], srcName: f[2], srcFlags: parseInt(f[3], 16) || 0, dst: f[5], dstName: f[6], dstFlags: parseInt(f[7], 16) || 0 });
  let i = 9;
  if (/^(SPELL|RANGE)/.test(ev)) { e.spellId = +f[i]; e.spell = f[i + 1]; i += 3; }
  else if (/^SWING/.test(ev)) e.spell = 'Melee';
  else if (/^ENVIRONMENTAL/.test(ev)) { e.spell = f[i]; i += 1; }
  if (/_DAMAGE$|_HEAL$/.test(ev) || ev === 'SPELL_CAST_SUCCESS') {
    // The unit-info block (filled with zeros when advanced logging is off): 16 fields on Classic,
    // 17 on newer clients. Then amount, raw amount, overkill, school, resisted, blocked, absorbed, critical.
    const flag = v => v === '1' || v === 'nil';
    if (isGuid(f[i])) i += [16, 17].find(n => /^-?\d+$/.test(f[i + n]) && flag(f[i + n + 7])) ?? 16;
    if (ev !== 'SPELL_CAST_SUCCESS') { e.amount = +f[i] || 0; e.crit = f[i + 7] === '1'; }
  } else if (/^SPELL(_PERIODIC)?_AURA_(APPLIED|REMOVED|REFRESH)/.test(ev)) e.aura = f[i];
  else if (ev === 'SPELL_INTERRUPT') e.extra = f[i + 1];
  else if (/_MISSED$/.test(ev)) e.miss = f[i];
  return e;
}

function readTail(file) {
  const st = fs.statSync(file);
  const fd = fs.openSync(file, 'r');
  const len = Math.min(st.size, TAIL);
  const buf = Buffer.alloc(len);
  fs.readSync(fd, buf, 0, len, st.size - len);
  fs.closeSync(fd);
  let text = buf.toString('utf8');
  if (len < st.size) text = text.slice(text.indexOf('\n') + 1);
  return text;
}

// Splits the log into the player's fights and measures each one.
export function analyse(text, who, { year } = {}) {
  const lines = text.split(/\r?\n/);
  const names = new Set([who.name, `${who.name}-${who.realm}`].filter(Boolean).map(s => s.toLowerCase()));
  let me = null;
  const evs = [];
  const encounters = [];
  for (const l of lines) {
    const e = parseLine(l, year);
    if (!e) continue;
    if (e.ev === 'ENCOUNTER_START' || e.ev === 'ENCOUNTER_END') { encounters.push(e); continue; }
    if (!me && e.srcName && names.has(e.srcName.toLowerCase()) && (e.srcFlags & PLAYER) && (e.srcFlags & MINE)) me = e.src;
    evs.push(e);
  }
  if (!me) return { me: null, fights: [] };
  const mine = e => e.src === me;
  const myPet = e => e.src !== me && (e.srcFlags & MINE) && (e.srcFlags & (PET | GUARDIAN));
  const involved = e => (mine(e) || myPet(e) || (e.dst === me && (e.srcFlags & HOSTILE))) && e.ev !== 'SPELL_AURA_REMOVED';
  const fights = []; let cur = null;
  for (const e of evs) {
    const combat = involved(e) && /DAMAGE|MISSED|CAST_SUCCESS|INTERRUPT/.test(e.ev);
    if (combat) {
      if (!cur || e.t - cur.last > GAP) { cur = { start: e.t, last: e.t, events: [] }; fights.push(cur); }
      cur.last = e.t;
    }
    if (cur && e.t - cur.last <= GAP) cur.events.push(e);
    if (e.ev === 'UNIT_DIED' && e.dst === me && cur) cur.died = e.t;
  }
  return { me, fights: fights.map(f => measure(f, me, encounters)).filter(f => f.duration >= 8 && f.casts >= 3) };
}

function median(a) { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : 0; }
const r1 = n => Math.round(n * 10) / 10;

function measure(f, me, encounters) {
  const ev = f.events.filter(e => e.t <= f.last + 0.5);
  const end = f.last, dur = Math.max(1, end - f.start);
  const mine = e => e.src === me;
  const myPet = e => e.src !== me && (e.srcFlags & MINE) && (e.srcFlags & (PET | GUARDIAN));
  // Damage, and the main target (most of your damage).
  let dmg = 0, pet = 0; const byTarget = new Map(), bySpell = new Map();
  for (const e of ev) {
    if (!/_DAMAGE$/.test(e.ev) || !(e.dstFlags & HOSTILE)) continue;
    if (mine(e)) { dmg += e.amount; byTarget.set(e.dstName, (byTarget.get(e.dstName) || 0) + e.amount); bySpell.set(e.spell, (bySpell.get(e.spell) || 0) + e.amount); }
    else if (myPet(e)) pet += e.amount;
  }
  const target = [...byTarget].sort((a, b) => b[1] - a[1])[0]?.[0];
  const enc = encounters.find(x => x.ev === 'ENCOUNTER_START' && x.t >= f.start - 5 && x.t <= end);
  // Casts and global cooldown use.
  const casts = ev.filter(e => mine(e) && e.ev === 'SPELL_CAST_SUCCESS' && !AUTO.has(e.spell));
  const castCount = new Map(); for (const c of casts) castCount.set(c.spell, (castCount.get(c.spell) || 0) + 1);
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
      else if (/AURA_REMOVED$/.test(e.ev) && on.has(e.spell)) { total.set(e.spell, (total.get(e.spell) || 0) + e.t - on.get(e.spell)); on.delete(e.spell); }
    }
    for (const [s, t0] of on) total.set(s, (total.get(s) || 0) + end - t0);
    return [...total].map(([spell, secs]) => ({ spell, uptime: Math.min(100, Math.round((secs / dur) * 100)) })).sort((a, b) => a.uptime - b.uptime);
  };
  const debuffs = uptime(e => mine(e) && e.dstName === target && e.aura === 'DEBUFF' && /AURA/.test(e.ev));
  const buffs = uptime(e => mine(e) && e.dst === me && e.aura === 'BUFF' && /AURA/.test(e.ev)).filter(b => b.uptime < 95);
  // Damage taken, and what hit you in the 5 seconds before you died.
  const hits = ev.filter(e => e.dst === me && /_DAMAGE$/.test(e.ev) && (e.srcFlags & HOSTILE));
  const taken = new Map(); for (const h of hits) { const k = `${h.spell} (${h.srcName})`; taken.set(k, (taken.get(k) || 0) + h.amount); }
  const death = f.died ? hits.filter(h => h.t <= f.died && h.t >= f.died - 5).map(h => `${h.spell} from ${h.srcName}: ${h.amount}${h.crit ? ' crit' : ''}`) : undefined;
  const interrupts = ev.filter(e => mine(e) && e.ev === 'SPELL_INTERRUPT').map(e => e.extra);
  return {
    name: enc?.enc || target || 'fight', boss: !!enc, start: f.start, duration: Math.round(dur), casts: casts.length,
    damage: dmg, dps: Math.round(dmg / dur), petShare: dmg + pet > 0 && pet > 0 ? Math.round((pet / (dmg + pet)) * 100) : undefined,
    gcdIdle: Math.max(0, Math.round((1 - busy / dur) * 100)), longestPause: r1(longest),
    castsPerMinute: Object.fromEntries([...castCount].sort((a, b) => b[1] - a[1]).map(([s, n]) => [s, r1((n / dur) * 60)])),
    damageBySpell: Object.fromEntries([...bySpell].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([s, n]) => [s, Math.round((n / Math.max(1, dmg)) * 100) + '%'])),
    autoAttack: autos.length > 3 ? { swings: autos.length, usualGap: r1(usual), longGaps: long.length, secondsLost: r1(long.reduce((t, g) => t + g - usual, 0)) } : undefined,
    debuffUptime: debuffs.length ? debuffs : undefined, buffGaps: buffs.length ? buffs.slice(0, 5) : undefined,
    damageTaken: [...taken].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k, n]) => `${k}: ${n}`),
    died: f.died ? true : undefined, lastHits: death, interrupts: interrupts.length ? interrupts : undefined,
  };
}

// What changed between two fights, in numbers.
export function compare(a, b) {
  if (!a || !b) return undefined;
  const out = [`DPS ${b.dps} -> ${a.dps}`, `idle GCD ${b.gcdIdle}% -> ${a.gcdIdle}%`];
  if (a.autoAttack && b.autoAttack) out.push(`auto attack seconds lost ${b.autoAttack.secondsLost} -> ${a.autoAttack.secondsLost}`);
  for (const d of a.debuffUptime || []) { const o = (b.debuffUptime || []).find(x => x.spell === d.spell); if (o) out.push(`${d.spell} uptime ${o.uptime}% -> ${d.uptime}%`); }
  for (const s of Object.keys(b.castsPerMinute)) if (!a.castsPerMinute[s]) out.push(`${s}: used before, not this time`);
  return out;
}

export function review(gameDir, ch, { fight, count = 8 } = {}) {
  const log = findCombatLog(gameDir);
  if (!log) return { problem: 'No combat log found. Turn on "Combat log in dungeons and raids" in Legwork Settings (or type /combatlog before a fight), fight, then ask again.' };
  const year = new Date(log.mtime).getFullYear();
  const { me, fights } = analyse(readTail(log.file), ch, { year });
  if (!me) return { problem: `The combat log (${path.basename(log.file)}) has no fights by ${ch.name} yet. Fight with combat logging on, then ask again.` };
  if (!fights.length) return { problem: 'No fights of 8 seconds or more in the combat log yet.' };
  const list = fights.slice(-Math.max(1, count));
  let pick = list[list.length - 1];
  if (typeof fight === 'number' && list[fight - 1]) pick = list[fight - 1];
  else if (typeof fight === 'string' && fight && fight !== 'last') {
    const want = fight.toLowerCase();
    pick = [...fights].reverse().find(f => f.name.toLowerCase().includes(want)) || pick;
  }
  const idx = fights.indexOf(pick);
  const prev = fights.slice(0, idx).reverse().find(f => f.name === pick.name) || fights[idx - 1];
  const best = fights.filter(f => f.name === pick.name && f !== pick).sort((a, b) => b.dps - a.dps)[0];
  const ago = s => { const m = Math.round((Date.now() / 1000 - s) / 60); return m < 60 ? `${m} min ago` : `${Math.round(m / 60)} h ago`; };
  return {
    log: path.basename(log.file), fights: list.map((f, i) => `${i + 1}. ${f.name}${f.boss ? ' (boss)' : ''}: ${f.duration} s, ${f.dps} DPS, ${f.gcdIdle}% idle${f.died ? ', died' : ''}`),
    review: { ...pick, start: undefined, when: ago(pick.start) },
    vsLastTime: prev ? compare(pick, prev) : undefined,
    vsYourBest: best && best.dps > pick.dps ? compare(pick, best) : undefined,
    limits: 'From the combat log only: it shows what you cast and what hit you, not where you stood, what you could see or what your group did for you. Idle GCD counts every second without a cast, so movement and waiting for energy or mana count too.',
  };
}
