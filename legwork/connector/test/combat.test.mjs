// Rotation review on a made-up combat log, and the update check with a fake GitHub.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { analyse, parseLine, splitCsv, review, compare } from '../src/combat.mjs';
import { checkUpdate, newer } from '../src/update.mjs';

const ME = 'Player-1-0000AAAA', BOSS = 'Creature-0-1-1-1-3975-0001', PET = 'Pet-0-1-1-1-1-0001';
const ts = s => { const d = new Date(Date.UTC(2026, 11, 18, 20, 0, 0) + s * 1000); return `12/18 ${d.toISOString().slice(11, 23)}`; };
const who = `${ME},"Hunter-Realm",0x511,0x0`;
const boss = `${BOSS},"Herod",0x10a48,0x0`;
// Classic Era layout: a 16-field unit-info block, then amount, raw, overkill, school, resisted, blocked, absorbed, crit, glancing, crushing.
const adv = 'Player-1-0000AAAA,0000000000000000,100,100,0,0,0,0,0,0,0,-9213.11,144.31,37,1.7189,30';
// One fight: 40 s, Serpent Sting applied at 1 s and removed at 16 s, Arcane Shot every 6 s, Auto Shot every 3 s with one 9 s gap.
function fight(t0, { arcane = 6, gapAt = 20, sting = true, rapid = true, die = false } = {}) {
  const L = [];
  L.push(`${ts(t0)}  ENCOUNTER_START,189,"Herod",1,5`);
  if (sting) {
    L.push(`${ts(t0 + 1)}  SPELL_CAST_SUCCESS,${who},${boss},1978,"Serpent Sting",0x8,${adv}`);
    L.push(`${ts(t0 + 1)}  SPELL_AURA_APPLIED,${who},${boss},1978,"Serpent Sting",0x8,DEBUFF`);
    L.push(`${ts(t0 + 16)}  SPELL_AURA_REMOVED,${who},${boss},1978,"Serpent Sting",0x8,DEBUFF`);
  }
  if (rapid) L.push(`${ts(t0 + 2)}  SPELL_CAST_SUCCESS,${who},0000000000000000,nil,0x80000000,0x80000000,3045,"Rapid Fire",0x1,${adv}`);
  for (let s = 3; s < 40; s += arcane) {
    L.push(`${ts(t0 + s)}  SPELL_CAST_SUCCESS,${who},${boss},3044,"Arcane Shot",0x40,${adv}`);
    L.push(`${ts(t0 + s)}  SPELL_DAMAGE,${who},${boss},3044,"Arcane Shot",0x40,${adv},200,210,0,64,0,0,0,nil,nil,nil`);
  }
  for (let s = 0; s <= 40; s += 3) {
    if (s > gapAt && s < gapAt + 9) continue;
    L.push(`${ts(t0 + s)}  RANGE_DAMAGE,${who},${boss},75,"Auto Shot",0x1,${adv},100,110,0,1,0,0,0,nil,nil,nil`);
  }
  L.push(`${ts(t0 + 10)}  SWING_DAMAGE,${PET},"Wolf",0x1111,0x0,${boss},${adv},50,55,0,1,0,0,0,nil,nil,nil`);
  L.push(`${ts(t0 + 12)}  SPELL_DAMAGE,${boss},${who},15284,"Cleave",0x1,${adv},900,950,0,1,0,0,0,1,nil,nil`);
  if (die) L.push(`${ts(t0 + 13)}  UNIT_DIED,0000000000000000,nil,0x80000000,0x80000000,${ME},"Hunter-Realm",0x511,0x0`);
  L.push(`${ts(t0 + 40)}  ENCOUNTER_END,189,"Herod",1,5,1`);
  return L.sort((x, y) => x.slice(0, 18).localeCompare(y.slice(0, 18))); // the game writes in time order
}

test('CSV split keeps quoted commas', () => {
  assert.deepEqual(splitCsv('A,"Ragnaros, the Firelord",0x1'), ['A', 'Ragnaros, the Firelord', '0x1']);
  const e = parseLine(`${ts(0)}  SPELL_DAMAGE,${who},${boss},3044,"Arcane Shot",0x40,${adv},200,210,0,64,0,0,0,1,nil,nil`, 2026);
  assert.equal(e.amount, 200); assert.equal(e.crit, true); assert.equal(e.spell, 'Arcane Shot');
  // The newer layout (17-field block, year and UTC offset in the time stamp), from the game's documentation.
  const r = parseLine('4/9/2025 05:05:01.8240-4  SPELL_DAMAGE,Player-1096-06DF65C1,"Xiaohuli-DefiasBrotherhood",0x511,0x0,Creature-0-4253-0-160-94-00006FB363,"Cutpurse",0x10a48,0x0,585,"Smite",0x2,Creature-0-4253-0-160-94-00006FB363,0000000000000000,105,152,0,0,189,0,1,0,0,0,-9213.11,144.31,37,1.7189,30,46,45,-1,2,0,0,0,nil,nil,nil');
  assert.equal(r.amount, 46); assert.equal(r.crit, false); assert.equal(r.srcName, 'Xiaohuli-DefiasBrotherhood');
});

test('Rotation numbers: idle GCD, auto shot gaps, debuff uptime, pet share, deaths', () => {
  const text = [...fight(0, { die: true }), ...fight(100, { arcane: 3, gapAt: 99, rapid: false })].join('\n');
  const { me, fights } = analyse(text, { name: 'Hunter', realm: 'Realm' }, { year: 2026 });
  assert.equal(me, ME);
  assert.equal(fights.length, 2);
  const [a, b] = fights;
  assert.equal(a.name, 'Herod'); assert.equal(a.boss, true);
  assert.equal(a.debuffUptime[0].spell, 'Serpent Sting');
  assert.ok(a.debuffUptime[0].uptime >= 35 && a.debuffUptime[0].uptime <= 40, a.debuffUptime[0].uptime);
  assert.equal(a.autoAttack.longGaps, 1);
  assert.ok(a.autoAttack.secondsLost >= 5, a.autoAttack.secondsLost);
  assert.ok(a.gcdIdle > b.gcdIdle, 'casting every 3 s idles less than every 6 s');
  assert.ok(a.petShare > 0);
  assert.equal(a.died, true); assert.match(a.lastHits[0], /Cleave from Herod: 900 crit/);
  const diff = compare(b, a);
  assert.ok(diff.some(x => /Rapid Fire: used before, not this time/.test(x)));
});

test('review() reads the newest log in Logs/ and explains a missing log', () => {
  const game = fs.mkdtempSync(path.join(os.tmpdir(), 'lw-log-'));
  const ch = { name: 'Hunter', realm: 'Realm' };
  assert.match(review(game, ch).problem, /Combat log in dungeons and raids/);
  fs.mkdirSync(path.join(game, 'Logs'));
  fs.writeFileSync(path.join(game, 'Logs', 'WoWCombatLog-121825_200000.txt'), [...fight(0), ...fight(100)].join('\n'));
  const r = review(game, ch, { fight: 'herod' });
  assert.equal(r.fights.length, 2);
  assert.equal(r.review.name, 'Herod');
  assert.ok(r.vsLastTime.length > 0);
});

// The unit-info block with power numbers: type, current, max, cost (advanced combat logging on).
const blk = (guid, type, power, max, cost) => `${guid},0000000000000000,100,100,0,0,0,${type},${power},${max},${cost},-9213.11,144.31,37,1.7189,30`;
const MOB = 'Creature-0-1-1-1-4000-0002', MOB2 = 'Creature-0-1-1-1-4001-0003';
const mob = `${MOB},"Ogre Brute",0xa48,0x0`, mob2 = `${MOB2},"Ogre Mage",0xa48,0x0`;
const PRIEST = 'Player-1-0000BBBB', TANK = 'Player-1-0000CCCC';
const priest = `${PRIEST},"Priest-Realm",0x511,0x0`, tank = `${TANK},"Paladin-Realm",0x512,0x0`;
const sorted = L => L.sort((x, y) => x.slice(0, 18).localeCompare(y.slice(0, 18)));

test('Heal lines: Classic 4-field and newer 5-field layouts, shields', () => {
  const ctx = {};
  const h4 = parseLine(`${ts(0)}  SPELL_HEAL,${priest},${tank},2061,"Flash Heal",0x2,${blk(TANK, 0, 0, 0, 0)},500,200,0,nil`, 2026, ctx);
  assert.deepEqual([h4.amount, h4.overheal, h4.crit], [500, 200, false]);
  const h5 = parseLine(`${ts(0)}  SPELL_HEAL,${priest},${tank},2061,"Flash Heal",0x2,${blk(TANK, 0, 0, 0, 0)},500,480,200,0,1`, 2026, ctx);
  assert.deepEqual([h5.amount, h5.overheal, h5.crit], [500, 200, true]);
  const c = parseLine(`${ts(0)}  SPELL_CAST_SUCCESS,${priest},${tank},2061,"Flash Heal",0x2,${blk(PRIEST, 0, 900, 1000, 125)}`, 2026, ctx);
  assert.deepEqual(c.info && [c.info.powerType, c.info.power, c.info.maxPower, c.info.cost], [0, 900, 1000, 125]);
  const a = parseLine(`${ts(0)}  SPELL_ABSORBED,${mob},${tank},${priest},17,"Power Word: Shield",0x2,300`, 2026, ctx);
  assert.deepEqual([a.caster, a.spell, a.amount], [PRIEST, 'Power Word: Shield', 300]);
  const a2 = parseLine(`${ts(0)}  SPELL_ABSORBED,${mob},${tank},9053,"Fireball",0x4,${priest},17,"Power Word: Shield",0x2,250,nil`, 2026, ctx);
  assert.deepEqual([a2.caster, a2.amount], [PRIEST, 250]);
});

test('Healer review: healing and overheal by spell, shields, healing per mana, lowest mana', () => {
  const L = [];
  let mana = 1000;
  for (let s = 0; s < 30; s += 3) {
    L.push(`${ts(s)}  SWING_DAMAGE,${mob},${tank},${blk(MOB, 0, 0, 0, 0)},400,420,0,1,0,0,0,nil,nil,nil`);
    mana -= 100;
    L.push(`${ts(s + 0.5)}  SPELL_CAST_SUCCESS,${priest},${tank},2061,"Flash Heal",0x2,${blk(PRIEST, 0, mana, 1000, 100)}`);
    L.push(`${ts(s + 0.6)}  SPELL_HEAL,${priest},${tank},2061,"Flash Heal",0x2,${blk(TANK, 0, 0, 0, 0)},500,${s < 15 ? 0 : 300},0,nil`);
  }
  L.push(`${ts(5)}  SPELL_ABSORBED,${mob},${tank},${priest},17,"Power Word: Shield",0x2,300`);
  const { fights } = analyse(sorted(L).join('\n'), { name: 'Priest', realm: 'Realm' }, { year: 2026, role: 'healer' });
  assert.equal(fights.length, 1);
  const h = fights[0].healing;
  assert.equal(h.healing, 500 * 5 + 200 * 5 + 300);
  assert.equal(h.overheal, '30%');
  assert.equal(h.absorbed, 300);
  assert.match(h.bySpell['Flash Heal'], /overheal/);
  assert.equal(h.healingPerMana, Math.round(((3500 + 300) / 1000) * 10) / 10);
  assert.equal(fights[0].resource.type, 'mana');
  assert.equal(fights[0].resource.lowest, '0%');
  assert.match(h.targets[0], /Paladin-Realm/);
});

test('Tank review: avoidance, crushing blows, damage taken per second, enemies on others', () => {
  const L = [];
  const misses = ['DODGE', 'DODGE', 'PARRY', 'MISS', 'BLOCK'];
  for (let k = 0; k < 20; k++) {
    const t = k * 1.5;
    if (k < 5) L.push(`${ts(t)}  SWING_MISSED,${mob},${who},${misses[k]},nil`);
    else L.push(`${ts(t)}  SWING_DAMAGE,${mob},${who},${blk(MOB, 0, 0, 0, 0)},300,320,0,1,0,${k === 6 ? 50 : 0},0,nil,nil,${k === 7 ? 1 : 'nil'}`);
  }
  for (let s = 0; s < 30; s += 3) L.push(`${ts(s + 0.2)}  SPELL_CAST_SUCCESS,${who},${mob},7386,"Sunder Armor",0x1,${blk(ME, 1, 30, 100, 15)}`);
  for (let s = 10; s < 16; s += 2) L.push(`${ts(s)}  SWING_DAMAGE,${mob2},${priest},${blk(MOB2, 0, 0, 0, 0)},200,200,0,1,0,0,0,nil,nil,nil`);
  const { fights } = analyse(sorted(L).join('\n'), { name: 'Hunter', realm: 'Realm' }, { year: 2026, role: 'tank' });
  const d = fights[0].defense;
  assert.equal(d.meleeAttacks, 20);
  assert.deepEqual(d.avoided, { dodge: '10%', parry: '5%', miss: '5%', fullBlock: '5%' });
  assert.equal(d.partialBlocks, 1); assert.equal(d.crushingBlows, 1);
  assert.ok(d.damageTakenPerSecond > 0);
  assert.match(d.enemiesOnOthers[0], /Ogre Mage on Priest-Realm: 3 swings/);
  assert.equal(fights[0].resource.type, 'rage');
});

test('Energy: idle while waiting for energy is split from idle with enough', () => {
  const run = (left) => {
    const L = [];
    for (let s = 0; s < 32; s += 4) {
      L.push(`${ts(s)}  SPELL_CAST_SUCCESS,${who},${mob},1752,"Sinister Strike",0x1,${blk(ME, 3, left, 100, 40)}`);
      L.push(`${ts(s + 0.1)}  SPELL_DAMAGE,${who},${mob},1752,"Sinister Strike",0x1,${blk(MOB, 0, 0, 0, 0)},150,150,0,1,0,0,0,nil,nil,nil`);
    }
    return analyse(sorted(L).join('\n'), { name: 'Hunter', realm: 'Realm' }, { year: 2026, role: 'agile' }).fights[0];
  };
  const starved = run(5), lazy = run(95);
  assert.equal(starved.resource.type, 'energy');
  assert.ok(parseInt(starved.resource.idleWaitingFor.energy) > 50, starved.resource.idleWaitingFor.energy);
  assert.equal(starved.resource.idleWithEnough, '0%');
  assert.ok(parseInt(lazy.resource.idleWithEnough) > 50, lazy.resource.idleWithEnough);
  assert.ok(lazy.gcdIdle === starved.gcdIdle, 'same raw idle time, different cause');
  const diff = compare(lazy, starved);
  assert.ok(diff.some(x => /idle with enough energy 0% -> /.test(x)));
});

// Forever's own layout: a 19-field block and the player's name with more after it (#4). All made up.
const f19 = (guid, type, power, max, cost) => `${guid},0000000000000000,100,100,0,0,0,0,0,0,${type},${power},${max},${cost},-9213.11,144.31,37,1.7189,60`;
const long = `${ME},"Hunter-Realm-PvP-US",0x511,0x0`;
const HAWK = 'Creature-0-1-1-1-9999-0009';

test('Forever logs: 19-field blocks, and names with more after them (#4)', () => {
  const ctx = {};
  const d = parseLine(`${ts(0)}  SPELL_DAMAGE,${long},${boss},2973,"Raptor Strike",0x1,${f19(BOSS, 0, 0, 0, 0)},321,340,0,1,0,0,0,1,nil,nil`, 2026, ctx);
  assert.deepEqual([d.amount, d.crit, ctx.block], [321, true, 19]);
  const c = parseLine(`${ts(0)}  SPELL_CAST_SUCCESS,${long},${boss},2973,"Raptor Strike",0x1,${f19(ME, 0, 900, 1000, 100)}`, 2026, {});
  assert.deepEqual([c.info.powerType, c.info.power, c.info.maxPower, c.info.cost], [0, 900, 1000, 100]);
  const h = parseLine(`${ts(0)}  SPELL_HEAL,${long},${long},136,"Mend Pet",0x8,${f19(ME, 0, 900, 1000, 0)},500,480,200,0,1`, 2026, {});
  assert.deepEqual([h.amount, h.overheal, h.crit], [500, 200, true]);
  const g = parseLine(`${ts(0)}  SWING_DAMAGE,${long},${boss},${f19(ME, 0, 0, 0, 0)},11,40,-1,1,0,0,0,nil,1,nil`, 2026, {});
  assert.deepEqual([g.amount, g.glancing, g.crit], [11, true, false]);

  const L = [];
  let mana = 2000;
  for (let s = 0; s < 40; s += 4) {
    mana -= 40;
    L.push(`${ts(s)}  SPELL_CAST_SUCCESS,${long},${boss},2973,"Raptor Strike",0x1,${f19(ME, 0, mana, 2000, 100)}`);
    L.push(`${ts(s + 0.1)}  SPELL_DAMAGE,${long},${boss},2973,"Raptor Strike",0x1,${f19(BOSS, 0, 0, 0, 0)},300,300,-1,1,0,0,0,nil,nil,nil`);
    L.push(`${ts(s + 0.5)}  SWING_DAMAGE,${long},${boss},${f19(ME, 0, 0, 0, 0)},11,40,-1,1,0,0,0,nil,1,nil`);
    L.push(`${ts(s + 0.7)}  SWING_DAMAGE,${PET},"Wolf",0x1111,0x0,${boss},${f19(PET, 0, 0, 0, 0)},50,55,-1,1,0,0,0,nil,nil,nil`);
    L.push(`${ts(s + 0.9)}  SWING_DAMAGE,${HAWK},"Swift Hawk",0x2111,0x0,${boss},${f19(HAWK, 0, 0, 0, 0)},39,39,-1,1,0,0,0,nil,nil,nil`);
  }
  // A kick used every 8 s at first, then forgotten.
  for (const s of [1, 9, 17]) L.push(`${ts(s)}  SPELL_CAST_SUCCESS,${long},${boss},9001,"Strider Kick",0x1,${f19(ME, 0, 0, 0, 0)}`);
  // Someone else whose name starts the same way isn't you.
  L.unshift(`${ts(0)}  SPELL_DAMAGE,Player-1-0000FFFF,"Hunter-Realm-PvP-EU",0x512,0x0,${boss},1,"Fire",0x4,${f19(BOSS, 0, 0, 0, 0)},999,999,-1,4,0,0,0,nil,nil,nil`);
  const { me, fights: [f] } = analyse(sorted(L).join('\n'), { name: 'Hunter', realm: 'Realm' }, { year: 2026 });
  assert.equal(me, ME);
  assert.equal(f.damage, 10 * 300 + 10 * 11);
  assert.equal(f.melee.glancing, '100%'); assert.equal(f.melee.averageHit, 11);
  assert.equal(f.petShare, 13);
  assert.deepEqual(f.summons, { 'Swift Hawk': '10% of all damage' });
  assert.match(f.resource.manaBySpell['Raptor Strike'], /^about 40 each, 10 casts \(the log's cost, before talents: 100\)$/);
  const kick = f.pressedLessThanPossible.find(x => x.spell === 'Strider Kick');
  assert.deepEqual([kick.casts, kick.roomFor, kick.shortestGapSeen], [3, 5, 8]);
});

test('Update check: daily, cached, off switch, never throws', async () => {
  const game = fs.mkdtempSync(path.join(os.tmpdir(), 'lw-up-'));
  const p = { game };
  let calls = 0;
  const fake = v => async () => { calls++; return { ok: true, text: async () => `export const VERSION = '${v}';` }; };
  assert.equal(newer('0.10.0', '0.9.9'), true); assert.equal(newer('0.5.0', '0.5.0'), false);
  const u = await checkUpdate(p, { fetchFn: fake('9.0.0') });
  assert.equal(u.available, true); assert.match(u.text, /9\.0\.0 is out/);
  await checkUpdate(p, { fetchFn: fake('9.0.0') });
  assert.equal(calls, 1, 'cached for a day');
  const later = await checkUpdate(p, { fetchFn: fake('9.1.0'), now: Date.now() + 25 * 3600 * 1000 });
  assert.equal(later.latest, '9.1.0');
  const off = await checkUpdate(p, { enabled: false, fetchFn: fake('10.0.0'), force: true });
  assert.equal(off.off, true); assert.equal(calls, 2);
  const broken = await checkUpdate({ game: fs.mkdtempSync(path.join(os.tmpdir(), 'lw-up-')) }, { force: true, fetchFn: async () => { throw new Error('offline'); } });
  assert.match(broken.error, /offline/); assert.equal(broken.available, false);
});

test('0.29.0: the log is read in the computer\'s own time zone', () => {
  const was = process.env.TZ;
  try {
    for (const tz of ['America/New_York', 'Europe/Berlin', 'Asia/Singapore']) {
      process.env.TZ = tz;
      const d = new Date(); d.setMilliseconds(0);
      const p = n => String(n).padStart(2, '0');
      const line = `${d.getMonth() + 1}/${d.getDate()} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}.000  ENCOUNTER_START,1,"Rattlegore",1,5`;
      assert.equal(parseLine(line, d.getFullYear()).t, d.getTime() / 1000, tz);
    }
  } finally { if (was === undefined) delete process.env.TZ; else process.env.TZ = was; }
});
