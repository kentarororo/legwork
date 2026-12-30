// Dungeon levels and bosses in the game client's own order (game facts, as listed by ForeverDB from
// the Forever client's tables, build 1.60.1.71346, 13 Dec 2026). Some bosses are optional or rare spawns.
// The route inside a dungeon follows this order; Questie supplies where each boss is and what it drops.
export const BOSSES = {
  "The Hall of Thanes": { min: 13, max: 20, bosses: ["Faldrim Anvilmar", "Infurnus", "Plunder", "Durgen Dirgehammer"] },
  "Ruins of Lordaeron": { min: 15, max: 22, bosses: ["Witherfang", "The Abandoned", "The Butcher", "Lordaeron Captain", "Viktor the Vile", "Bjork", "Rath'mael"] },
  "Excavation Site: Wetlands": { min: 26, max: 33, bosses: ["Saltspine", "Shadetooth", "Highland Horror", "Relic Guardian"] },
  "City of Dalaran": { min: 28, max: 35, bosses: ["Arcane Anomaly", "Fel Ancient", "Mana Devourer", "Mana Elemental", "Unstable Sentinel", "Lyn the Ignored", "Atrexis the Grave Knight", "Mana Wraith", "Shade of the Archmage"] },
  "Ragefire Chasm": { min: 13, max: 18, bosses: ["Oggleflint", "Taragaman the Hungerer", "Jergosh the Invoker", "Bazzalan"] },
  "Wailing Caverns": { min: 15, max: 24, bosses: ["Lady Anacondra", "Lord Cobrahn", "Kresh", "Lord Pythas", "Skum", "Lord Serpentis", "Verdan the Everliving", "Mutanus the Devourer"] },
  "Deadmines": { min: 17, max: 26, bosses: ["Rhahk'Zor", "Sneed", "Miner Johnson", "Gilnid", "Captain Greenskin", "Mr. Smite", "Cookie", "Edwin VanCleef"] },
  "Shadowfang Keep": { min: 20, max: 30, bosses: ["Rethilgore", "Razorclaw the Butcher", "Baron Silverlaine", "Commander Springvale", "Odo the Blindwatcher", "Fenrus the Devourer", "Wolf Master Nandos", "Archmage Arugal"] },
  "Blackfathom Deeps": { min: 24, max: 32, bosses: ["Ghamoo-ra", "Lady Sarevess", "Geilhast", "Lorgus Jett", "Old Serra'kis", "Twilight Lord Kelris", "Aku'mai"] },
  "Stormwind Stockade": { min: 24, max: 32, bosses: ["Targorr the Dread", "Kam Deepfury", "Hamhock", "Dextren Ward", "Bazil Thredd"] },
  "Gnomeregan": { min: 29, max: 38, bosses: ["Viscous Fallout", "Electrocutioner 6000", "Crowd Pummeler 9-60", "Mekgineer Thermaplugg", "Grubbis"] },
  "Razorfen Kraul": { min: 29, max: 38, bosses: ["Roogug", "Aggem Thorncurse", "Death Speaker Jargba", "Overlord Ramtusk", "Agathelos the Raging", "Charlga Razorflank"] },
  "Scarlet Monastery": { min: 30, max: 38, bosses: ["Interrogator Vishas", "Bloodmage Thalnos", "Houndmaster Loksey", "Arcanist Doan", "Herod", "High Inquisitor Fairbanks", "High Inquisitor Whitemane"] },
  "Razorfen Downs": { min: 37, max: 46, bosses: ["Tuten'kash", "Plaguemaw the Rotting", "Mordresh Fire Eye", "Ragglesnout", "Glutton", "Amnennar the Coldbringer"] },
  "Uldaman": { min: 41, max: 51, bosses: ["Revelosh", "The Lost Dwarves", "Ironaya", "Obsidian Sentinel", "Ancient Stone Keeper", "Galgann Firehammer", "Grimlok", "Archaedas"] },
  "Zul'Farrak": { min: 44, max: 54, bosses: ["Hydromancer Velratha", "Gahz'rilla", "Antu'sul", "Theka the Martyr", "Witch Doctor Zum'rah", "Nekrum Gutchewer", "Shadowpriest Sezz'ziz", "Chief Ukorz Sandscalp"] },
  "Maraudon": { min: 46, max: 55, bosses: ["Noxxion", "Razorlash", "Tinkerer Gizlock", "Lord Vyletongue", "Celebras the Cursed", "Landslide", "Rotgrip", "Princess Theradras"] },
  "Sunken Temple": { min: 50, max: 60, bosses: ["Atal'alarion", "Avatar of Hakkar", "Shade of Eranikus", "Hazzas", "Morphaz", "Weaver", "Dreamscythe", "Jammal'an the Prophet"] },
  "Blackrock Depths": { min: 52, max: 60, bosses: ["High Interrogator Gerstahn", "Lord Roccor", "Houndmaster Grebmar", "Ring of Law", "Theldren", "Pyromancer Loregrain", "Lord Incendius", "Warder Stilgiss", "Fineous Darkvire", "Bael'Gar", "General Angerforge", "Golem Lord Argelmach", "Hurley Blackbreath", "Phalanx", "Ribbly Screwspigot", "Plugger Spazzring", "The Vault", "Ambassador Flamelash", "The Seven", "Magmus", "Princess Moira Bronzebeard", "Emperor Dagran Thaurissan"] },
  "Dire Maul": { min: 54, max: 60, bosses: ["Zevrim Thornhoof", "Hydrospawn", "Lethtendris", "Pusillin", "Alzzin the Wildshaper", "Isalien", "Tendris Warpwood", "Illyanna Ravenoak", "Magister Kalendris", "Immol'thar", "Prince Tortheldrin", "Guard Mol'dar", "Stomper Kreeg", "Guard Fengus", "Guard Slip'kik", "Captain Kromcrush", "Cho'Rush the Observer", "King Gordok", "Lord Hel'nurath", "Tsu'zee"] },
  "Blackrock Spire": { min: 55, max: 60, bosses: ["Highlord Omokk", "Shadow Hunter Vosh'gajin", "War Master Voone", "Mother Smolderweb", "Urok Doomhowl", "Quartermaster Zigris", "Halycon", "Gizrul the Slavener", "Overlord Wyrmthalak", "Pyroguard Emberseer", "Warchief Rend Blackhand", "The Beast", "General Drakkisath", "Lord Valthalak", "Mor Grayhoof"] },
  "Scholomance": { min: 58, max: 60, bosses: ["Kirtonos", "Jandice Barov", "Rattlegore", "Marduk Blackpool", "Vectus", "Kormok", "Ras Frostwhisperer", "Instructor Malicia", "Doctor Theolen Krastinov", "Lorekeeper Polkelt", "The Ravenian", "Lord Alexei Barov", "Lady Illucia Barov", "Darkmaster Gandling"] },
  "Stratholme": { min: 58, max: 60, bosses: ["Hearthsinger Forresten", "Timmy the Cruel", "Malor the Zealous", "Cannon Master Willey", "Archivist Galford", "Balnazzar", "The Unforgiven", "Baroness Anastari", "Nerub'enkan", "Maleki the Pallid", "Magistrate Barthilas", "Ramstein the Gorger", "Baron Rivendare", "Black Guard Swordsmith", "Crimson Hammersmith", "Ezra Grimm", "Postmaster Malown", "Skul", "Stonespine", "Jarien and Sothos"] },
  "Hyjal Summit": { min: 60, max: 60, raid: true, bosses: ["Bandalar","Summit Guardian","Old Gloomlurker","Time-Lost Battalion","Sylvestris and Stormwraith","Priestess of the Eclipse","The Restoration of Ala'ro","Tracker Stillwind","Ancient of Decay","Gharalis the Abyssal","Kathris the Haunted","Council of Thorns","Nythus the Dreambound","The Wild King"] },
  "The Barrow Deeps": { min: 60, max: 60, raid: true, bosses: ["Chillhowl","Amethrax","Elder Tangleclaw","Sonya Darkhallow","Umbrinoth"] },
  "Ahn'Qiraj Temple": { min: 60, max: 60, raid: true, bosses: ["The Prophet Skeram","Silithid Royalty","Battleguard Sartura","Fankriss the Unyielding","Viscidus","Princess Huhuran","Twin Emperors","Ouro","C'thun"] },
  "Blackwing Lair": { min: 60, max: 60, raid: true, bosses: ["Razorgore the Untamed","Vaelastrasz the Corrupt","Broodlord Lashlayer","Firemaw","Ebonroc","Flamegor","Chromaggus","Nefarian"] },
  "Molten Core": { min: 60, max: 60, raid: true, bosses: ["Lucifron","Magmadar","Gehennas","Garr","Shazzrah","Baron Geddon","Sulfuron Harbinger","Golemagg the Incinerator","Majordomo Executus","Ragnaros"] },
  "Naxxramas": { min: 60, max: 60, raid: true, bosses: ["Anub'Rekhan","Grand Widow Faerlina","Maexxna","Noth the Plaguebringer","Heigan the Unclean","Loatheb","Instructor Razuvious","Gothik the Harvester","The Four Horsemen","Patchwerk","Grobbulus","Gluth","Thaddius","Sapphiron","Kel'Thuzad"] },
  "Onyxia's Lair": { min: 60, max: 60, raid: true, bosses: ["Onyxia"] },
  "Ruins of Ahn'Qiraj": { min: 60, max: 60, raid: true, bosses: ["Kurinnaxx","General Rajaxx","Moam","Buru the Gorger","Ayamiss the Hunter","Ossirian the Unscarred"] },
  "Zul'Gurub": { min: 60, max: 60, raid: true, bosses: ["High Priestess Jeklik","High Priest Venoxis","High Priestess Mar'li","Bloodlord Mandokir","Edge of Madness","High Priest Thekal","Gahz'ranka","High Priestess Arlokk","Jin'do the Hexxer","Hakkar"] },
};

const norm = s => String(s || '').toLowerCase().replace(/^the /, '').replace(/[^a-z0-9]/g, '');
const ALIAS = { templeofatalhakkar: 'Sunken Temple', templeofahnqiraj: "Ahn'Qiraj Temple", stockade: 'Stormwind Stockade', deadmines: 'Deadmines' };
export function bossesFor(name) {
  const n = norm(name);
  if (!n) return null;
  if (ALIAS[n]) return { name: ALIAS[n], ...BOSSES[ALIAS[n]] };
  for (const [k, v] of Object.entries(BOSSES)) if (norm(k) === n || n.includes(norm(k)) || norm(k).includes(n)) return { name: k, ...v };
  return null;
}

// The one dungeon a boss with this exact name belongs to, or undefined.
export function dungeonWith(boss) {
  const in_ = Object.keys(BOSSES).filter(d => BOSSES[d].bosses.includes(boss));
  return in_.length === 1 ? in_[0] : undefined;
}
