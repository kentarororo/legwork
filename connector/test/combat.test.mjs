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
