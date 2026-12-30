// The fit check: does this plan suit the tool that will play it for this player?
//
// A plan is a list of steps with a test each. Two tools can play it: Polestar (the default), or
// Legwork's own step card and arrow when the player set Polestar to Not used. They don't watch the same
// things. Polestar ticks a step through the goals of its guide format (accept, turn in, kill, collect,
// go to, ...); Legwork's card runs Legwork's own tests. A step one of them ticks by itself can wait for
// a click in the other. So every plan, whoever built it (Legwork's own guide, gear, gold and dungeon
// plans, Guide me in game, or a plan the AI wrote), goes through here on its way to the game:
//   1. fitSteps fills in what the playing tool needs and the plan lacks (which mob, object or item one
//      line of a quest is about; a faction's name).
//   2. fitPlan says how the plan will play in that tool: which steps tick by themselves, which wait for
//      a click, which have no arrow, and what the player's own setup changes (no LFG Forever, no PathLab).
// The addon's bridge to Polestar (addon/Legwork/Polestar.lua, goalOf) is the other half: this file mirrors
// what it can turn into a Polestar goal. Change one, change the other (harness test 46 keeps them level).
import fs from 'fs';
import path from 'path';

const testsOf = st => (st?.done?.t === 'all' ? (st.done.of || []) : [st?.done || {}]);
const nums = a => a.slice(0, 8).join(', ') + (a.length > 8 ? ` and ${a.length - 8} more` : '');
const plural = (n, one, many) => (n === 1 ? one : many);
const num = v => typeof v === 'number' && Number.isFinite(v);
const str = v => typeof v === 'string' && v !== '';

// "RXP 54: Fly to Felwood" reads as "Fly to Felwood" (the same rule as the addon's P.Bare).
function bare(text) {
  let t = String(text || '').trim();
  const label = /^([^:]{1,24}):\s*(.+)$/.exec(t);
  if (label && /\d/.test(label[1])) t = label[2];
  return t;
}
const starts = (text, words) => words.some(w => text.startsWith(w));
// A stop with no test of its own: a flight, a vendor, a trainer, the Hearthstone (the addon's P.StopKind).
export function stopKind(st) {
  const d = st?.done || {};
  if (d.t === 'visit') return d.w === 'trainer' ? 'trainer' : 'merchant';
  if (st?.mode === 'fly') return 'fly';
  if (d.t != null && d.t !== 'manual' && !['zone', 'near', 'continent'].includes(d.t)) return null;
  const text = bare(st?.text).toLowerCase();
  if (starts(text, ['hearth', 'use your hearthstone'])) return 'hearth';
  if (starts(text, ['fly', 'take the flight', 'take a flight', 'take the flight path'])) return 'fly';
  if (starts(text, ['sell', 'vendor', 'buy', 'repair', 'restock', 'purchase'])) return 'merchant';
  if (starts(text, ['train', 'learn'])) return 'trainer';
  return null;
}
const flyTo = st => /^(fly to|fly from .+? to|take the flight to) [^.,(]+/i.test(bare(st?.text));
const hearthTo = st => /^(hearth|use your hearthstone)\b.* to [^.,(]+/i.test(bare(st?.text));
const place = wp => !!wp && num(wp.m) && num(wp.x) && num(wp.y) && wp.x >= 0 && wp.x <= 1 && wp.y >= 0 && wp.y <= 1;

// Can the bridge turn this one test into a Polestar goal that ticks by itself? (A boss: Polestar would wait for a
// click, but the addon sees the boss die and takes the step out of Polestar's guide, addon/Legwork/Polestar.lua.)
function polestarGoal(st, d) {
  const t = d?.t;
  if ((st.mode === 'fly' || stopKind(st) === 'fly') && flyTo(st)) return 'fly';
  switch (t) {
    case 'quest_accepted': return num(d.id) ? 'accept' : null;
    case 'quest_ready': return num(d.id) ? 'complete' : null;
    case 'quest_done': return num(d.id) ? 'turnin' : null;
    case 'item': return num(d.id) ? 'collect' : null;
    case 'noitem': return num(d.id) ? 'destroy' : null;
    case 'gear': return num(d.id) ? 'equip' : null;
    case 'boss': return str(d.name) ? 'kill' : null;
    case 'level': return num(d.n) ? 'level' : null;
    case 'skill': return str(d.name) && num(d.n) ? 'skill' : null;
    case 'rep': return num(d.id) && num(d.n) && (str(d.name) || / with [^.]+\.?$/.test(String(st.text || ''))) ? 'rep' : null;
    case 'bind': return str(d.name) ? 'sethome' : null;
    case 'zone': return str(d.name) ? 'enter' : place(st.wp) ? 'goto' : null;
    case 'near': return place({ m: d.m, x: d.x, y: d.y }) ? (st.kind === 'die' ? 'die' : 'goto') : null;
    case 'fp': return str(d.name) ? 'getfp' : null;
    case 'objective': {
      const ob = d.ob;
      if (!num(d.id) || !ob || !str(ob.name)) return null;
      if (ob.k === 'kill') return 'kill';
      return num(ob.id) && (ob.k === 'item' || ob.k === 'object') ? (ob.k === 'item' ? 'collect' : 'interact') : null;
    }
    default: break;
  }
  if ((t == null || t === 'manual' || st.mode === 'hearth') && hearthTo(st)) return 'hearth';
  const stop = stopKind(st);
  if (stop === 'merchant' || stop === 'trainer') return stop === 'trainer' ? 'train' : 'vendor';
  return null;
}
// The tests Legwork's own card ticks by itself (addon/Legwork/Plan.lua, test).
const CARD = new Set(['quest_done', 'quest_accepted', 'quest_ready', 'objective', 'item', 'noitem', 'gear', 'boss', 'level', 'skill', 'zone', 'near', 'continent', 'bind', 'rep', 'fp', 'visit']);
function cardTicks(st) {
  const d = st.done || {};
  if (d.t === 'all') return (d.of || []).length > 0 && d.of.every(x => CARD.has(x?.t));
  if (CARD.has(d.t)) return true;
  return ['fly', 'merchant', 'trainer'].includes(stopKind(st)); // taking off, a vendor or a trainer window ticks these
}
export function ticksIn(st, player) {
  if (player !== 'polestar') return cardTicks(st);
  const tests = testsOf(st);
  return tests.length > 0 && tests.every(d => polestarGoal(st, d) != null);
}

// Fills in what the plan lacks and the game's data has. Changes the steps in place; returns how many it filled.
export function fitSteps(list, planner, ch) {
  let filled = 0;
  const places = new Map();
  const of = id => { if (!places.has(id)) { let p = null; try { p = planner?.questPlaces?.(id) || null; } catch {} places.set(id, p); } return places.get(id); };
  for (const st of list) {
    for (const d of testsOf(st)) {
      if (d.t === 'objective' && num(d.id) && !d.ob) {
        const o = of(d.id)?.objectives?.[(d.n || 1) - 1];
        if (o?.ob) { d.ob = { k: o.ob.k, id: o.ob.id, name: String(o.ob.name).slice(0, 60) }; filled++; }
      }
      if (d.t === 'rep' && num(d.id) && !d.name) {
        let name = null; try { name = planner?.repValue?.(ch || {}, d.id)?.name || null; } catch {}
        if (name) { d.name = String(name).slice(0, 60); filled++; }
      }
    }
  }
  return filled;
}

// Which tool plays guides for this player, and which of the addons Legwork comes with it can lean on.
//   unused: folders set to Not used in Legwork's Settings. settings: LegworkDB.settings. addonsDir: Interface/AddOns.
export function playerSetup({ unused = new Set(), settings = {}, addonsDir } = {}) {
  const has = f => { try { return !!addonsDir && fs.existsSync(path.join(addonsDir, f)); } catch { return false; } };
  const use = f => !unused.has(f) && has(f);
  const polestar = !unused.has('Polestar');
  return {
    player: polestar ? 'polestar' : 'card',
    name: polestar ? 'Polestar' : settings.owncard === false ? "the Guides tab's step list" : "Legwork's own step card",
    installed: polestar ? has('Polestar') : true,
    card: !polestar && settings.owncard !== false,
    pathlab: !polestar && use('Pathlab') && settings.pathlab !== false,
    lfg: use('LFGForever'), maps: use('DungeonNav'), autoquest: settings.autoquest === true || settings.autoquest === 'force',
  };
}

// How a plan will play. list: cleaned steps (after fitSteps). setup: playerSetup's answer.
// must: only for a plan someone wrote by hand (the review adds them to its own); Legwork's own plans are never held.
export function fitPlan(list, setup) {
  const n = list.length;
  const player = setup.player;
  const other = player === 'polestar' ? 'card' : 'polestar';
  const clicks = [], lost = [], blind = [];
  let group = 0;
  list.forEach((st, i) => {
    const here = ticksIn(st, player);
    if (!here) { clicks.push(i + 1); if (ticksIn(st, other)) lost.push(i + 1); }
    const indoors = st.inst || st.done?.inst || st.done?.t === 'boss';
    if (indoors || st.group) group++;
    const nowhere = ['level', 'rep', 'skill', 'noitem', 'gear', 'item'].includes(st.done?.t) || st.mode === 'hearth' || st.kind === 'gear';
    // Polestar finds a quest's people from its own data; Legwork's arrow only knows the step's own place.
    const knows = player === 'polestar' && testsOf(st).some(d => ['quest_accepted', 'quest_done', 'quest_ready', 'objective'].includes(d.t));
    if (!indoors && !nowhere && !knows && !place(st.wp) && !(st.done?.t === 'near' && place({ m: st.done.m, x: st.done.x, y: st.done.y }))) blind.push(i + 1);
  });
  const must = [], should = [], notes = [];
  const tool = setup.name;
  if (lost.length) {
    const how = player === 'polestar'
      ? 'Give each a quest id and an objective number through plan_from_quests (action "objective"), or one of the tests Polestar follows: quest_accepted, quest_ready, quest_done, item, gear, boss, level, rep, zone, near, fp.'
      : 'Give each one of Legwork\'s tests (a quest id and action through plan_from_quests, or done {t:"item"|"near"|"zone"|...}).';
    const line = `This player's guides play in ${tool}. ${lost.length} ${plural(lost.length, 'step', 'steps')} (${nums(lost)}) would tick by ${plural(lost.length, 'itself', 'themselves')} elsewhere but ${plural(lost.length, 'waits', 'wait')} for a click there. ${how}`;
    (lost.length >= 3 && lost.length > n / 4 ? must : should).push(line);
  }
  if (player === 'card' && blind.length > Math.max(2, n * 0.3)) should.push(`Legwork's own arrow only knows the place a step carries, and ${blind.length} steps have none (${nums(blind)}). A quest id, or an exact NPC or zone name, gives the step its place.`);
  if (!setup.installed) notes.push('Polestar isn\'t in the game\'s AddOns folder yet. Legwork installs it when the AI app starts; the player restarts the game once and the guide opens there.');
  if (player === 'card' && !setup.card) notes.push('The step card is switched off in Legwork\'s Settings, so the steps are listed on the Guides tab only.');
  if (player === 'card') notes.push(setup.pathlab ? 'PathLab draws the way to each step that has a place.' : 'Legwork\'s own arrow points to each step that has a place.');
  if (group && !setup.lfg) notes.push(`${group} ${plural(group, 'step needs', 'steps need')} a group: without LFG Forever the Find a group button puts a line in the chat box instead.`);
  if (group && !setup.maps) notes.push('Dungeon Maps Navigation isn\'t in use, so there is no map inside the dungeon.');
  return {
    player, tool, steps: n, ticks: n - clicks.length, clicks, lost, blind, must, should, notes,
    out: {
      playsIn: tool,
      ticksByItself: `${n - clicks.length} of ${n} steps`,
      waitsForAClick: clicks.length ? nums(clicks) : undefined,
      noArrow: player === 'card' && blind.length ? nums(blind) : undefined,
      notes: notes.length ? notes : undefined,
    },
  };
}
