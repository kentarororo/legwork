// Travel between plan steps: run/ride, fly, or Hearthstone, whichever is quicker.
//
// Positions are world yards: { c: continent (instance id), x, y }. The addon records the whole
// flight network (every flight point and where it is) the first time the player opens a flight
// map, which flight points this character knows, real flight times from the player's own flights,
// and where the Hearthstone goes. When the network isn't recorded yet, Questie's flight masters
// stand in for the flight points this character knows, where the match is unambiguous.
//
// Times are estimates. Learned flight times beat estimates.

export const SPEED = { run: 7, mount60: 11.2, mount100: 14 }; // yards per second
const FLY = 30;            // yards per second on a flight path
const FLY_PATH = 1.15;     // flight paths aren't straight lines
const TERRAIN = 1.3;       // roads and hills aren't straight lines either
const FLY_OVERHEAD = 25;   // talk to the flight master, take off, land
const HEARTH_OVERHEAD = 25; // 10 s cast plus a loading screen
const HEARTH_COOLDOWN = 3600;
const PER_STEP = 90;       // rough time spent at each stop, to know when the Hearthstone is back
const MIN_SAVING = 60;     // only suggest a flight or Hearthstone if it saves at least a minute...
const MIN_RATIO = 0.8;     // ...and at least a fifth of the trip

export const CONTINENT = { 0: 'Eastern Kingdoms', 1: 'Kalimdor' };

// Ground speed from the Riding skill (or level, if skills weren't read).
export function groundSpeed(ch) {
  const riding = (ch?.skills || []).find(s => /riding/i.test(s?.name || ''));
  const r = Number(riding?.rank) || 0;
  if (r >= 150) return SPEED.mount100;
  if (r >= 75) return SPEED.mount60;
  if (!riding && (ch?.level || 0) >= 40) return SPEED.mount60;
  return SPEED.run;
}

// ---------- coordinates ----------
export function toWorld(wp, world) {
  const r = wp && world?.[wp.m];
  if (!r || wp.x == null) return null;
  return { c: Number(r.c), x: r.ax + (r.bx - r.ax) * wp.x, y: r.ay + (r.by - r.ay) * wp.y };
}
// The smallest zone map that contains a world point, as a map position (for arrows and tests).
export function toZone(p, world) {
  if (!p || !world) return null;
  let best = null;
  for (const [m, r] of Object.entries(world)) {
    if (Number(r.c) !== p.c) continue;
    const fx = (p.x - r.ax) / (r.bx - r.ax), fy = (p.y - r.ay) / (r.by - r.ay);
    if (!(fx >= 0 && fx <= 1 && fy >= 0 && fy <= 1)) continue;
    const area = Math.abs((r.bx - r.ax) * (r.by - r.ay));
    if (!best || area < best.area) best = { m: Number(m), x: +fx.toFixed(4), y: +fy.toFixed(4), area, span: Math.max(Math.abs(r.bx - r.ax), Math.abs(r.by - r.ay)) };
  }
  return best;
}
const dist = (a, b) => (a && b && a.c === b.c ? Math.hypot(a.x - b.x, a.y - b.y) : Infinity);

// ---------- the network ----------
// Known flight points as [{ id, n, c, x, y }].
export function knownNodes(ch, fallback = []) {
  const all = ch?.taxiNodes || {};
  const ids = new Set((ch?.taxiIds || []).map(String));
  const names = new Set((ch?.taxi || []).map(String));
  const out = [];
  for (const [id, n] of Object.entries(all)) {
    if (!n || n.x == null) continue;
    if (ids.has(String(id)) || names.has(n.n)) out.push({ id: String(id), n: n.n, c: Number(n.c), x: Number(n.x), y: Number(n.y) });
  }
  if (out.length) return out;
  return fallback;
}

// Flight time: your own timing, else RestedXP's table if it's installed, else distance.
function flightSecs(a, b, learned, rxp) {
  const t = learned?.[`${a.id}>${b.id}`] ?? learned?.[`${b.id}>${a.id}`];
  if (t) return { t: Number(t), learned: 'own' };
  const r = rxp?.[`${a.id}>${b.id}`] ?? rxp?.[`${b.id}>${a.id}`];
  if (r) return { t: Number(r), learned: 'rxp' };
  return { t: dist(a, b) * FLY_PATH / FLY, learned: false };
}

// Best way from `from` to `to` (world points). Returns { mode, t, ground, legs } or null to just go.
export function bestWay(from, to, ctx) {
  const { nodes, speed, learned, rxp, hearth, clock = 0 } = ctx;
  const walk = (a, b) => dist(a, b) * TERRAIN / speed;
  const ground = walk(from, to);
  const opts = [];
  const flights = (start, startT, extra) => {
    const srcs = nodes.filter(n => n.c === start.c).sort((a, b) => dist(start, a) - dist(start, b)).slice(0, 3);
    const dsts = nodes.filter(n => n.c === to.c).sort((a, b) => dist(to, a) - dist(to, b)).slice(0, 3);
    for (const s of srcs) for (const d of dsts) {
      if (s.id === d.id) continue;
      const f = flightSecs(s, d, learned, rxp);
      if (!Number.isFinite(f.t)) continue;
      opts.push({ mode: extra ? 'hearth+fly' : 'fly', t: startT + walk(start, s) + FLY_OVERHEAD + f.t + walk(d, to), src: s, dst: d, flight: f });
    }
  };
  flights(from, 0, false);
  const hearthReady = hearth?.pos && (hearth.readyIn ?? Infinity) <= clock;
  if (hearthReady && hearth.pos.c === to.c) {
    opts.push({ mode: 'hearth', t: HEARTH_OVERHEAD + walk(hearth.pos, to) });
    flights(hearth.pos, HEARTH_OVERHEAD, true);
  }
  if (from.c !== to.c) {
    // Another continent: Hearthstone if it lands there, otherwise a boat or zeppelin.
    const best = opts.filter(o => o.mode.startsWith('hearth')).sort((a, b) => a.t - b.t)[0];
    return best ? { ...best, ground } : { mode: 'cross', c: to.c, t: Infinity, ground };
  }
  const best = opts.sort((a, b) => a.t - b.t)[0];
  if (!best) return null;
  if (best.t > ground * MIN_RATIO || ground - best.t < MIN_SAVING) return null;
  return { ...best, ground };
}

const mins = s => (s < 90 ? 'about a minute' : `about ${Math.round(s / 60)} min`);

// live: the point was measured in game (flight map, hearth), so it's on the maps as Forever draws them.
function nodeStep(node, world, kind, live) {
  const z = toZone(node, world);
  if (!z) return {};
  // ~60 yards around the flight point, in that map's units.
  const r = +Math.max(0.01, Math.min(0.06, 60 / (z.span || 1000))).toFixed(3);
  return kind === 'wp'
    ? { wp: { m: z.m, x: z.x, y: z.y, title: `${node.n.split(',')[0]} flight master`, ...(live ? { f: 'l' } : {}) } }
    : { done: { t: 'near', m: z.m, x: z.x, y: z.y, r, name: node.n.split(',')[0].trim(), ...(live ? { f: 'l' } : {}) } };
}

// The nearest flight master the player knows (else any on their side) to a map position, for a
// hand-written "Fly to X" step: the arrow takes them there first.
export function nearestFlightPoint(ch, fromWp, fallback = []) {
  const world = ch?.world;
  if (!world) return null;
  const from = toWorld(fromWp, world) || ch.pos || toWorld(ch.map != null ? { m: Number(ch.map), x: Number(ch.x), y: Number(ch.y) } : null, world);
  if (!from) return null;
  let best = null, bd = Infinity;
  for (const n of knownNodes(ch, fallback)) { const d = dist(from, n); if (d < bd) { bd = d; best = n; } }
  return best ? nodeStep(best, world, 'wp', knownNodes(ch, []).length > 0).wp || null : null;
}

// Zephras Isle (Forever's Skyborne start) has no flight master and no portal in: two skyboats go there, one from each
// side's lands, and anyone may board. Docks: overgear.com/guides/how-to-get/wow-forever/how-to-get-to-zephras-isle, 16 Dec 2026.
export const ISLE = 2521;
const DOCK = {
  Horde: { wp: { m: 1412, x: 0.343, y: 0.258, title: 'Skyboat dock', f: 'l' }, at: 'the cliff dock northwest of Thunder Bluff in Mulgore (34.3, 25.8)', isle: { m: ISLE, x: 0.579, y: 0.809, title: 'Skyboat dock', f: 'l' }, isleAt: 'the western Valanaar dock (57.9, 80.9)', to: 'Mulgore' },
  Alliance: { wp: { m: 1416, x: 0.125, y: 0.518, title: 'Skyboat dock', f: 'l' }, at: 'the dock on the north side of Dalaran in Alterac Mountains (12.5, 51.8)', isle: { m: ISLE, x: 0.659, y: 0.835, title: 'Skyboat dock', f: 'l' }, isleAt: 'the eastern Valanaar dock (65.9, 83.5)', to: 'Dalaran' },
};
// Puts the skyboat between the island and the rest of the world, both ways. Returns how many it put in.
function addSkyboats(steps, ch) {
  const d = DOCK[ch?.faction];
  if (!d || ch.map == null) return 0;
  let on = Number(ch.map) === ISLE, n = 0;
  for (let i = 0; i < steps.length; i++) {
    const m = steps[i].wp?.m;
    if (m == null || (Number(m) === ISLE) === on) continue;
    on = !on;
    const leg = steps[i].leg, from = on ? d.wp : d.isle, r = on ? 0.03 : 0.05;
    const go = { kind: 'boat', id: `dock-${i}`, leg, text: `Go to ${on ? d.at : d.isleAt}`, why: `The skyboat to ${on ? 'Zephras Isle' : d.to} leaves from there, about every 5 minutes. Anyone may board.`, wp: { ...from }, done: { t: 'near', m: from.m, x: from.x, y: from.y, r, name: from.title, f: 'l' } };
    const ride = { kind: 'boat', mode: 'boat', id: `skyboat-${i}`, leg, text: `Take the skyboat to ${on ? 'Zephras Isle' : d.to}`, why: on ? 'The only way onto the island.' : 'The way off the island.',
      done: on ? { t: 'zone', map: ISLE, name: 'Zephras Isle' } : { t: 'near', m: d.wp.m, x: d.wp.x, y: d.wp.y, r: 0.08, name: d.to, f: 'l' } };
    steps.splice(i, 0, go, ride); i += 2; n += 2;
  }
  return n;
}

// The well-known ways between the continents, for players without Polestar (which draws the way itself).
const CROSS = {
  Horde: { 1: "the zeppelin to Orgrimmar from the tower outside Undercity, or the boat from Booty Bay to Ratchet", 0: "the zeppelin to Undercity or Grom'gol from the tower outside Orgrimmar, or the boat from Ratchet to Booty Bay" },
  Alliance: { 1: 'the boat from Menethil Harbor in Wetlands to Theramore or Auberdine, or from Booty Bay to Ratchet', 0: 'the boat from Theramore or Auberdine to Menethil Harbor, or from Ratchet to Booty Bay' },
};

// Insert travel steps (fly / hearth / cross) into a finished, ordered step list, in place.
// Returns { added, mode } where mode says what the network was built from.
export function addTravel(steps, ch, { fallbackNodes = [], rxpTimes = null } = {}) {
  const boats = addSkyboats(steps, ch);
  try { return addWays(steps, ch, fallbackNodes, rxpTimes, boats); } finally { for (const s of steps) if (s.kind === 'boat') s.kind = 'travel'; }
}
function addWays(steps, ch, fallbackNodes, rxpTimes, boats) {
  const world = ch?.world;
  if (!world || !ch) return { added: boats, mode: 'none' };
  const recorded = knownNodes(ch, []);
  const nodes = recorded.length ? recorded : fallbackNodes;
  const live = recorded.length > 0;
  const speed = groundSpeed(ch);
  const learned = ch.flightTimes || {};
  const hearthLive = ch.hearthPos?.wx != null || live;
  let hearthPos = ch.hearthPos?.wx != null ? { c: Number(ch.hearthPos.c), x: Number(ch.hearthPos.wx), y: Number(ch.hearthPos.wy) } : null;
  if (!hearthPos && ch.hearth) {
    const h = String(ch.hearth).toLowerCase();
    const n = nodes.find(n => n.n.toLowerCase().split(',')[0].trim() === h);
    if (n) hearthPos = { c: n.c, x: n.x, y: n.y };
  }
  const hearth = hearthPos && ch.hearthReady != null ? { pos: hearthPos, readyIn: Math.max(0, Number(ch.hearthReady) - Number(ch.time || ch.hearthReady)) } : null;
  const hearthName = ch.hearthPos?.name || ch.hearth;

  let cur = ch.pos || toWorld(ch.map != null ? { m: Number(ch.map), x: Number(ch.x), y: Number(ch.y) } : null, world);
  if (Number(ch.map) === ISLE) cur = null;
  let clock = 0, added = boats;
  for (let i = 0; i < steps.length; i++) {
    const s = steps[i];
    if (s.kind === 'travel') continue;
    if (s.mode === 'boat') { if (s.done.t === 'near') cur = toWorld(s.done, world); clock += 600; continue; } // off the island: on from that dock
    if (Number(s.wp?.m) === ISLE) { clock += PER_STEP; continue; } // everything there is a walk
    const to = toWorld(s.wp, world);
    if (!to) continue;
    if (!cur) { cur = to; clock += PER_STEP; continue; }
    const way = (nodes.length || hearth) ? bestWay(cur, to, { nodes, speed, learned, rxp: rxpTimes, hearth, clock }) : (cur.c !== to.c ? { mode: 'cross', c: to.c, t: Infinity } : null);
    const ins = [];
    const leg = s.leg;
    if (way?.mode === 'cross') {
      const name = CONTINENT[way.c] || 'the other continent';
      ins.push({ kind: 'travel', mode: 'cross', id: `go-c${way.c}-${i}`, leg, text: `Travel to ${name}: ${CROSS[ch.faction]?.[way.c] || 'by boat or zeppelin'}`, why: `The next stop is on ${name}.`, done: { t: 'continent', c: way.c } });
    } else if (way) {
      if (way.mode.startsWith('hearth')) {
        const hz = toZone(hearthPos, world);
        ins.push({ kind: 'travel', mode: 'hearth', id: `hs-${i}`, leg, text: `Use your Hearthstone${hearthName ? ` (${hearthName})` : ''}`,
          why: `Quickest way: ${mins(way.t)} instead of ${Number.isFinite(way.ground) ? mins(way.ground) + ' over land' : 'a long trip'}.`,
          done: hz ? { t: 'near', m: hz.m, x: hz.x, y: hz.y, r: 0.06, ...(hearthName ? { name: hearthName } : {}), ...(hearthLive ? { f: 'l' } : {}) } : { t: 'manual' } });
        if (hearth) hearth.readyIn = clock + HEARTH_COOLDOWN;
      }
      if (way.src) {
        const flight = `${mins(way.flight.t)} in the air` + (way.flight.learned === 'own' ? ' (your own timing)' : way.flight.learned === 'rxp' ? " (RestedXP's timing)" : '');
        ins.push({ kind: 'travel', mode: 'fly', id: `fly-${way.src.id}-${way.dst.id}-${i}`, leg,
          text: `Fly from ${way.src.n} to ${way.dst.n}`,
          why: `${cap(flight)}, ${mins(way.t)} door to door instead of ${Number.isFinite(way.ground) ? mins(way.ground) + ' over land' : 'a long trip'}.`,
          ...nodeStep(way.src, world, 'wp', live), ...nodeStep(way.dst, world, 'done', live) });
        if (!ins[ins.length - 1].done) ins[ins.length - 1].done = { t: 'manual' };
      }
    }
    if (ins.length) { steps.splice(i, 0, ...ins); i += ins.length; added += ins.length; }
    clock += (way && Number.isFinite(way.t) ? way.t : Number.isFinite(dist(cur, to)) ? dist(cur, to) * TERRAIN / speed : 600) + PER_STEP;
    cur = way?.mode === 'cross' ? null : to;
  }
  return { added, mode: recorded.length ? 'recorded' : fallbackNodes.length ? 'questie' : 'none' };
}

function cap(s) { return s ? s[0].toUpperCase() + s.slice(1) : s; }
