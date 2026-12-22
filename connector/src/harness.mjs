// The agent harness: what an AI has to find out before it writes a plan of its own (the research
// brief), and the review every plan an AI wrote goes through before it reaches the game.
//
// Why it lives in the connector: instructions can be skipped, a tool result can't. The brief hands the
// AI the character's real state and the questions this kind of goal needs answered, each with the tool
// that answers it. The review then checks the finished plan against the game's own data (does the
// character have the quest before it, can they take it, will the step tick) and sends a weak plan back
// with the fix for each problem instead of saving it.

export const KINDS = ['gear', 'attunement', 'reputation', 'profession', 'levelling', 'dungeon', 'chain'];

const KIND_WORDS = [
  ['gear', /\b(pre.?bis|pre.?raid|bis\b|best in slot|gear|upgrades?|tier ?\d|armou?r set|weapon)\b/i],
  ['reputation', /\b(rep|reputation|exalted|revered|honou?red|friendly with|neutral with)\b/i],
  ['profession', /\b(profession|alchemy|blacksmithing|enchanting|engineering|herbalism|leatherworking|mining|skinning|tailoring|cooking|fishing|first aid|skill ?ups?|recipes?)\b/i],
  ['attunement', /\b(attune(ment)?|attuned|key|access to|unlock)\b/i],
  ['levelling', /\b(level(l?ing)?|\d+\s*(-|to)\s*\d+|xp|experience|grind)\b/i],
];
export function goalKind(goal, { isDungeon } = {}) {
  const g = String(goal || '');
  for (const [kind, re] of KIND_WORDS) if (re.test(g)) return kind;
  return isDungeon ? 'dungeon' : 'chain';
}

// Each question names the tool that answers it, so "research" means calls, not recall.
const COMMON = [
  { ask: 'Which exact quests, items and NPCs does this need on WoW Forever?', with: 'find for every name, so each one has an id. For anything find doesn\'t know, a WoW Forever page (not Classic Era or another version: Forever changed quests, items and levels).', because: 'A step without an id can\'t tick, point an arrow or name a target.' },
  { ask: 'What has this character already done, and what is in their log?', with: 'legworkKnows in this brief, and get_character for the full log.', because: 'A plan that repeats finished quests, or skips ones half done, reads as if nobody looked.' },
  { ask: 'What gates each part: level, a quest before it, reputation, a profession skill, a group?', with: 'resolve_goal on each quest or item (it returns the chain before it, repNeeded and "Come back at level N").', because: 'The player finds a gate by standing in front of an NPC who won\'t talk to them.' },
];
const BY_KIND = {
  gear: [
    { ask: 'Which slots are weakest for this character\'s role right now?', with: 'gear_upgrades (legworkKnows.gear has its top picks).', because: 'A pre-BiS list is for a class; the order to get it in is for this character.' },
    { ask: 'For each item on the list: where does it come from on Forever, and how likely is it?', with: 'item_sources with the item\'s name or id.', because: 'Quest rewards are certain and drops are not, so certain ones go first.' },
    { ask: 'Which list is this, for which class, spec and role?', with: 'A web search for the Forever list; pass its address in sources.', because: 'Pre-BiS lists are community lists and they differ. The player should know whose it is.' },
    { ask: 'Which dungeons give more than one item?', with: 'dungeon_brief for each (it lists this character\'s upgrades by boss).', because: 'One run that covers three slots beats three runs.' },
  ],
  attunement: [
    { ask: 'Every quest of the chain in order, in this character\'s faction\'s version?', with: 'guide first (OneForAll\'s hand-checked chains), else resolve_goal on the last quest or the key item.', because: 'Horde and Alliance versions share names and differ in every step.' },
    { ask: 'What must the player carry, buy or have killed before starting?', with: 'resolve_goal (items needed), item_sources for each.', because: 'A chain that stops for a missing item in the wrong zone costs an hour.' },
  ],
  reputation: [
    { ask: 'Where does the character stand with this faction, and what standing is the goal?', with: 'legworkKnows.reputations, or get_character.', because: 'The rep still to earn sets how long the plan is.' },
    { ask: 'What gives this reputation at the character\'s level: quests, turn-ins, kills?', with: 'resolve_goal on a quest the faction gates (repNeeded.fastest), quests_available in the faction\'s zones.', because: 'Sources stop giving rep at set standings; a source that has stopped is a wasted step.' },
  ],
  profession: [
    { ask: 'What is the skill now, and which trainer and level unlock the next stretch?', with: 'legworkKnows.professions.', because: 'Trainers gate by character level as well as by skill.' },
    { ask: 'Which recipes level it for the least gold, from this player\'s own prices?', with: 'gold_plan (it reads their Auctionator scans).', because: 'Prices differ by realm; a guide\'s prices are somebody else\'s.' },
  ],
  levelling: [
    { ask: 'Which quests can this character pick up now, zone by zone?', with: 'from_here, then quests_available with a zone.', because: 'The plan has to start from quests the character can take today.' },
    { ask: 'If the player wants another guide\'s route, which quests does it use in their level range?', with: 'That guide\'s own page for the order; never copy its text. Build the order with plan_from_quests.', because: 'Guide text belongs to its authors; quest ids are facts.' },
  ],
  dungeon: [
    { ask: 'Level fit, quests to pick up first, boss order and this character\'s upgrades?', with: 'dungeon_brief.', because: 'It already works these out from the game\'s data.' },
  ],
  chain: [
    { ask: 'Is it one chain or several goals in one trip?', with: 'guide for each goal, then one plan_from_quests list in the order that saves travel.', because: 'Several short plans make the player choose; one route doesn\'t.' },
  ],
};
export function questions(kind) {
  return [...COMMON, ...(BY_KIND[kind] || BY_KIND.chain)].map((q, i) => ({ n: i + 1, ...q }));
}

export const BUILD_RULES = [
  'Build with plan_from_quests, not by writing step text: give it quest ids and an action each, and it adds the NPC or mob, the arrow, every spawn spot and the check that ticks the step.',
  'One action per step. "Do the quests around the camp" can\'t tick; three steps with three quest ids can.',
  'Don\'t write travel. Fly, boat and Hearthstone steps come from the character\'s own flight points and times.',
  'Give a step in a dungeon or raid its inst (the dungeon\'s name), so the game offers Find a group.',
  'Gear steps: done {t:"gear", id} ticks when the item is equipped; {t:"item", id, n} when it is in the bags.',
  'Levels and reputation are steps too: done {t:"level", n} and {t:"rep", id, n}, placed before what they gate.',
  'Say why once per step when it isn\'t obvious (why this item, why this order). The player sees it under the step.',
  'Keep it under about 40 steps. A longer goal is two plans; save the second with switch: false so it waits.',
];

export const REVIEW_RULES = 'When you save, the plan is checked against the game\'s data. It is not saved, and comes back with a fix for each problem, when: a quest step has no pick-up before it, or needs a quest the character hasn\'t done and the plan doesn\'t include; the character can\'t take a quest (other faction, other class, locked out); an NPC won\'t talk to them yet (reputation); a quest id isn\'t in the data; a third or more of the steps would wait for a click; a plan of six or more steps comes with no brief_id; or nothing says where the steps came from (sources). Smaller things (a level gate with no level step, steps with no arrow, a route that doubles back, a boss step with no dungeon name) lower the score and are listed, and the plan still saves. If a problem is wrong for a reason only you or the player can know, save again with accept and the reason.';

const QUEST_ROLE = { quest_accepted: 'start', quest_ready: 'do', objective: 'do', quest_done: 'end' };
const testsOf = st => (st.done?.t === 'all' ? (st.done.of || []) : [st.done || {}]);
const nums = a => a.slice(0, 8).join(', ') + (a.length > 8 ? ` and ${a.length - 8} more` : '');

// list: cleaned steps. grounded: the steps came from one of Legwork's own drafts (resolve_goal,
// gear_upgrades, ...), so no brief is asked for. brief: what research_brief kept for brief_id.
export function gradePlan({ list, ch, planner, brief, sources = [], grounded = false, briefNeeded = 6 }) {
  const must = [], should = [];
  const n = list.length;
  const picked = new Set(), handed = new Set(), repSteps = new Set();
  let levelStep = ch.level || 1;
  const noLevel = new Map(), done = [];
  // One line per problem, however many steps of the same quest run into it.
  const said = new Set();
  const once = (key, text) => { if (!said.has(key)) { said.add(key); must.push(text); } };

  list.forEach((st, i) => {
    const at = `Step ${i + 1}`;
    for (const t of testsOf(st)) {
      if (t.t === 'level' && typeof t.n === 'number') levelStep = Math.max(levelStep, t.n);
      if (t.t === 'rep' && typeof t.id === 'number') repSteps.add(t.id);
      const role = QUEST_ROLE[t.t];
      if (!role || typeof t.id !== 'number') continue;
      const q = planner.quest(t.id);
      if (!q) { once(`no${t.id}`, `${at}: quest ${t.id} isn't in the game's data, so the step can't tick or point anywhere. Get the id from find.`); continue; }
      const name = `"${q.name}"`;
      const status = planner.status(t.id, ch);
      if (status === 'done') { done.push(i + 1); continue; }
      if (!planner.raceOk(q, ch)) once(`race${t.id}`, `${at}: ${name} (${t.id}) is for another race or faction. Use find for this character's version, or drop it.`);
      else if (!planner.classOk(q, ch)) once(`class${t.id}`, `${at}: ${name} (${t.id}) is for another class. Drop it.`);
      if (q.requiredMaxLevel && ch.level > q.requiredMaxLevel) once(`max${t.id}`, `${at}: ${name} can only be taken up to level ${q.requiredMaxLevel}; the character is ${ch.level}.`);
      for (const x of [].concat(q.exclusiveTo || [])) if (ch.completed.has(x)) { once(`ex${t.id}`, `${at}: ${name} is closed to this character: they did "${planner.qname(x)}", and the two shut each other out.`); break; }
      if (role === 'start') {
        const miss = (planner.preOf(q) || []).filter(p => !ch.completed.has(p) && !handed.has(p));
        if (miss.length && status === 'todo') must.push(`${at}: ${name} can't be picked up until ${miss.map(p => `"${planner.qname(p)}" (${p})`).join(' and ')} ${miss.length > 1 ? 'are' : 'is'} handed in, and no earlier step does that. Add ${miss.length > 1 ? 'them' : 'it'} first (resolve_goal on ${t.id} gives the whole chain).`);
        if ((q.requiredLevel || 0) > levelStep) noLevel.set(q.requiredLevel, [...(noLevel.get(q.requiredLevel) || []), i + 1]);
        picked.add(t.id);
      }
      if (role === 'end') {
        if (status === 'todo' && !picked.has(t.id)) must.push(`${at}: hands in ${name}, but it isn't in the quest log and no earlier step picks it up. Add the pick-up, or use plan_from_quests with action "all".`);
        handed.add(t.id);
      }
      for (const g of planner.repGates(q, ch)) {
        const hit = (role === 'start' && g.role === 'give') || (role === 'end' && g.role === 'take');
        if (hit && !repSteps.has(g.fid)) once(`rep${g.fid}${g.npc}`, `${at}: ${g.npc} won't talk to this character until they're Neutral with ${g.faction} (${g.short} reputation short). Put a reputation step before it: done {t:"rep", id:${g.fid}, n:0}.`);
      }
    }
  });
  if (done.length) should.push(`Step${done.length > 1 ? 's' : ''} ${nums(done)}: the character has already finished ${done.length > 1 ? 'these quests' : 'this quest'}. Drop ${done.length > 1 ? 'them' : 'it'}.`);
  for (const [lvl, at] of noLevel) should.push(`Step${at.length > 1 ? 's' : ''} ${nums(at)}: needs level ${lvl} and the character is ${ch.level}. Put a step before it: text "Reach level ${lvl}", done {t:"level", n:${lvl}}.`);

  // Steps nothing in the game can tick: the guide stops there until the player clicks.
  const clicks = list.map((st, i) => ({ i: i + 1, t: st.done?.t })).filter(x => !x.t || x.t === 'manual').map(x => x.i);
  if (clicks.length >= 3 && clicks.length > n / 3) must.push(`${clicks.length} of ${n} steps (${nums(clicks)}) wait for the player to click them done, so the guide stalls. Rebuild them as plan_from_quests items (a quest id and an action), or start the text with Accept / Turn in / Complete and the exact quest name, Kill or Collect and the exact objective, Buy <n> <exact item>, Fly to <zone>.`);
  else if (clicks.length) should.push(`Step${clicks.length > 1 ? 's' : ''} ${nums(clicks)} wait${clicks.length > 1 ? '' : 's'} for a click. Fine when only the player can know it's done; otherwise give ${clicks.length > 1 ? 'them' : 'it'} a quest id or exact names.`);

  // Arrows: outside dungeons every step should point somewhere.
  const outdoors = list.map((st, i) => ({ st, i: i + 1 })).filter(({ st }) => !st.inst && !st.done?.inst && st.done?.t !== 'boss' && st.done?.t !== 'level' && st.done?.t !== 'rep' && st.done?.t !== 'noitem' && st.mode !== 'hearth' && st.kind !== 'gear');
  const blind = outdoors.filter(({ st }) => !st.wp).map(x => x.i);
  if (blind.length > Math.max(2, outdoors.length * 0.4)) should.push(`${blind.length} steps have no arrow (${nums(blind)}). A quest id, or an exact NPC, vendor or zone name, gives the step its place.`);

  // A route that keeps going back to a zone it already left.
  const maps = [];
  for (const st of list) if (st.wp?.m && maps[maps.length - 1] !== st.wp.m) maps.push(st.wp.m);
  const seen = new Set(); let back = 0;
  for (const m of maps) { if (seen.has(m)) back++; seen.add(m); }
  if (back >= 3) should.push(`The route goes back ${back} times to a zone it already left. Put each zone's steps together unless the chain forces the order.`);

  const bosses = list.map((st, i) => ({ st, i: i + 1 })).filter(({ st }) => st.done?.t === 'boss' && !st.inst && !st.done.inst).map(x => x.i);
  if (bosses.length) should.push(`Step${bosses.length > 1 ? 's' : ''} ${nums(bosses)}: a boss with no dungeon named. Add inst ("Scholomance") so the game offers Find a group.`);
  if (n > 60) should.push(`${n} steps is long for one guide. Split it and save the second part with switch: false.`);

  // Where the plan came from.
  if (!grounded) {
    // Errands (sell, repair, fly, bind) need no research; quests, gear, bosses, levels and reputation do.
    const goals = list.filter(st => testsOf(st).some(t => QUEST_ROLE[t.t] || ['gear', 'item', 'boss', 'level', 'rep', 'skill'].includes(t.t))).length;
    if (!brief && n >= briefNeeded && goals >= 3) must.push(`This plan has ${n} steps and no research brief. Call research_brief with the goal, check the plan against what it returns, then save again with its brief_id.`);
    if (brief && brief.character !== ch.key) must.push(`The brief was made for ${brief.character}, and this plan is for ${ch.key}. Call research_brief for this character.`);
    if (brief && brief.character === ch.key) {
      const named = sources.filter(x => x && (x.url || x.what));
      if (!named.length) must.push('Nothing says where these steps came from. Pass sources: [{ url, what }] for each page you used, or { what: "Legwork tools: resolve_goal on each quest" } when the order came from the tools alone.');
      else if (['gear', 'profession', 'levelling'].includes(brief.kind) && !named.some(x => x.url) && !brief.guide) should.push(`No web page among the sources. ${brief.kind === 'gear' ? 'Pre-BiS lists are community lists' : 'Routes like this are community knowledge'}: cite the one you used, or tell the player this comes from Legwork's own data alone.`);
      if (brief.guide) should.push(`Legwork has its own hand-checked guide for this ("${brief.guide}"). Call guide and add only what it lacks, instead of rebuilding it.`);
      if (brief.kind === 'gear' && !list.some(st => testsOf(st).some(t => t.t === 'gear' || t.t === 'item'))) should.push('A gear plan with no item steps: give each item a step with done {t:"gear", id} so it ticks when equipped.');
    }
  }
  return { score: Math.max(0, 100 - 20 * must.length - 5 * should.length), must, should };
}

export function cleanSources(sources) {
  if (!Array.isArray(sources)) return [];
  return sources.filter(x => x && (x.url || x.what)).slice(0, 8).map(x => {
    const o = {};
    if (x.url && /^https?:\/\//i.test(String(x.url))) o.url = String(x.url).slice(0, 200);
    if (x.what) o.what = String(x.what).slice(0, 140);
    return o;
  }).filter(x => x.url || x.what);
}
