// What one point of each stat is worth at level 60, per talent tree, simulated against a raid boss.
// From MythicSim's WoW Forever stat priority pages (https://mythicsim.com/wow-forever/stat-priority, read
// 26 Dec 2026, client 1.60.1.70707), licensed CC BY 4.0. Changed here: hit, crit, haste and expertise are per
// 1% instead of per point of rating (10, 14, 10 and 10 rating), and stats Legwork can't read are left out.
// dps: the damage per second one point of weight 1 adds in that simulation. Numbers for tanks and healers
// aren't used: what keeps you or your group alive isn't in them.
export const SIM_SOURCE = 'MythicSim stat weights (CC BY 4.0), 26 Dec 2026, one raid boss at level 60';
export const SIM_URL = 'https://mythicsim.com/wow-forever/stat-priority';
export const SIM = {
  'warrior': { cls: 'WARRIOR', tree: 'fury', label: 'Fury', dps: 0.757, w: { expertise: 15.3, str: 1, hit: 9.8, crit: 12.74, haste: 8.4, agi: 0.67, ap: 0.45 } },
  'arms-warrior': { cls: 'WARRIOR', tree: 'arms', label: 'Arms', dps: 0.66, w: { expertise: 12.3, crit: 15.26, str: 1, agi: 0.85, haste: 6.4, ap: 0.45 } },
  'retribution-paladin': { cls: 'PALADIN', tree: 'retribution', label: 'Retribution', dps: 0.452, w: { expertise: 23, haste: 13.4, crit: 15.68, str: 1, int: 0.89, agi: 0.87, sp: 0.86, ap: 0.42 } },
  'hunter-turret': { cls: 'HUNTER', tree: 'beast mastery', label: 'Beast Mastery, at range', dps: 0.649, w: { hit: 11.6, agi: 1, crit: 12.18, haste: 6, int: 0.37, expertise: 3.7, rap: 0.34 } },
  'marksmanship-hunter-turret': { cls: 'HUNTER', tree: 'marksmanship', label: 'Marksmanship, at range', dps: 0.766, w: { hit: 11.5, agi: 1, crit: 12.04, haste: 7.5, int: 0.39, rap: 0.34 } },
  'survival-hunter': { cls: 'HUNTER', tree: 'survival', label: 'Survival, shots and melee', dps: 0.901, w: { agi: 1, crit: 11.48, expertise: 7.1, int: 0.5, haste: 4.9, str: 0.21, mpr: 0.2, rap: 0.2, ap: 0.19, hit: 1.3 } },
  'assassination-rogue': { cls: 'ROGUE', tree: 'assassination', label: 'Assassination', dps: 0.312, w: { expertise: 26.8, agi: 2.02, crit: 24.36, hit: 15.2, haste: 13.7, str: 1.1, ap: 1 } },
  'combat-rogue': { cls: 'ROGUE', tree: 'combat', label: 'Combat', dps: 0.354, w: { expertise: 26.4, agi: 1.84, hit: 16.6, haste: 15.8, crit: 19.32, str: 1.1, ap: 1 } },
  'subtlety-rogue': { cls: 'ROGUE', tree: 'subtlety', label: 'Subtlety', dps: 0.376, w: { agi: 1.89, expertise: 18.7, crit: 20.72, haste: 12.1, hit: 12, str: 1.1, ap: 1 } },
  'shadow-priest': { cls: 'PRIEST', tree: 'shadow', label: 'Shadow', dps: 0.566, w: { hit: 11.6, sp: 1, crit: 13.3, haste: 6.8, int: 0.28, spShadow: 1 } },
  'elemental-shaman': { cls: 'SHAMAN', tree: 'elemental', label: 'Elemental', dps: 0.644, w: { hit: 15, haste: 12.1, sp: 1, crit: 10.5, int: 0.21, spNature: 0.89 } },
  'enhancement-shaman': { cls: 'SHAMAN', tree: 'enhancement', label: 'Enhancement', dps: 0.488, w: { expertise: 21.7, haste: 11.1, str: 1, int: 0.97, crit: 10.78, sp: 0.67, agi: 0.6, ap: 0.45, spNature: 0.44 } },
  'arcane-mage': { cls: 'MAGE', tree: 'arcane', label: 'Arcane', dps: 0.622, w: { hit: 19, sp: 1, int: 0.87, crit: 11.9, spi: 0.65, mpr: 0.61, haste: 5.6, spArcane: 0.57, spFire: 0.43 } },
  'fire-mage': { cls: 'MAGE', tree: 'fire', label: 'Fire', dps: 0.688, w: { hit: 16.5, sp: 1, crit: 12.04, int: 0.44, mpr: 0.31, spi: 0.26, spFire: 0.87, spArcane: 0.13 } },
  'frost-mage': { cls: 'MAGE', tree: 'frost', label: 'Frost', dps: 0.635, w: { sp: 1, haste: 9.5, crit: 9.38, mpr: 0.48, int: 0.43, spi: 0.18, hit: 1.8, spFrost: 0.84, spArcane: 0.15 } },
  'affliction-warlock': { cls: 'WARLOCK', tree: 'affliction', label: 'Affliction', dps: 0.853, w: { sp: 1, haste: 9.2, crit: 9.8, hit: 6.8, mpr: 0.34, int: 0.31, spShadow: 1, sta: 0.03 } },
  'demonology-warlock': { cls: 'WARLOCK', tree: 'demonology', label: 'Demonology', dps: 0.739, w: { hit: 14.6, sp: 1, haste: 9.1, crit: 11.34, int: 0.5, mpr: 0.43, spShadow: 0.78, spFire: 0.18 } },
  'destruction-warlock': { cls: 'WARLOCK', tree: 'destruction', label: 'Destruction', dps: 0.751, w: { haste: 11.9, hit: 11.9, sp: 1, crit: 11.62, int: 0.4, mpr: 0.37, spShadow: 0.78, spFire: 0.21 } },
  'balance-druid': { cls: 'DRUID', tree: 'balance', label: 'Balance', dps: 0.775, w: { hit: 11.1, sp: 1, haste: 9.4, crit: 9.94, int: 0.25, mpr: 0.15, spi: 0.08, spArcane: 0.61, spNature: 0.39 } },
  'feral-druid': { cls: 'DRUID', tree: 'feral', label: 'Feral (cat)', dps: 0.775, w: { agi: 1, str: 0.9, hit: 7.9, crit: 10.92, expertise: 7.8, haste: 3.9, ap: 0.36 } },
  'survival-hunter-melee': { cls: 'HUNTER', tree: 'melee', label: 'Survival, all melee', dps: 0.591, w: { expertise: 21.3, crit: 14.84, agi: 1, haste: 8.3, hit: 7.9, int: 0.55, str: 0.49, ap: 0.45, rap: 0.04 } },
};
