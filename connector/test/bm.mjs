import { QuestieDB } from '../src/db.mjs';
import { Zones } from '../src/zones.mjs';
import { Planner } from '../src/planner.mjs';
import { normalize } from '../src/character.mjs';
const Q = '/home/user/wow/raw/Interface/AddOns/QuestieDB';
const db = new QuestieDB(Q + '/QuestieDB_Forever.toc'); const z = new Zones(Q); const P = new Planner(db, z);
const lvl = +(process.argv[2] || 60);
const ch = normalize({ name: 'Hunter', realm: 'Realm', level: lvl, class: 'HUNTER', classId: 3, race: 'Windshaper Skyborne', raceId: 96, faction: 'Horde', completed: '', log: [], bags: {} }, 'Hunter-Realm');
const r = P.dungeonBrief('Blackmaw Hold', ch);
console.log(JSON.stringify({ ...r, steps: undefined }, null, 1));
for (const s of r.steps) console.log(`[${s.leg}] ${s.text}${s.group ? ' [group]' : ''}\n     why: ${s.why || ''}`);
// all quests tied to the zone regardless of eligibility
for (const id of db.ids('Quest')) { const q = db.quest(id); if (q && Number(q.zoneOrSort) === 16554) console.log('ZQ', id, q.name, 'lvl', q.questLevel, 'min', q.requiredLevel, 'races', q.requiredRaces, 'pre', JSON.stringify(q.preQuestSingle||q.preQuestGroup||null), 'start', JSON.stringify(q.startedBy)); }
