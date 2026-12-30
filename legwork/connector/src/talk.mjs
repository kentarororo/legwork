// Ask Legwork inside the game. The player types a question in the game and reads the answer there.
//   Out of the game: the addon draws the question as a strip of small cells and has the game take one picture
//   (picture.mjs reads it, and deletes that picture and no other). When that doesn't work on a computer, the
//   question goes with a loading screen instead, in the save file.
//   The answer: the player's own Claude, ChatGPT or Gemini with Legwork's tools (answerers.mjs, localmcp.mjs).
//   Into the game: the answer goes in the inbox and its copies (live.mjs). Which moment to look is told with
//   sound files, the one thing the game reads again from disk while it runs: an empty one doesn't play, a silent
//   one does. That idea, and reading an addon that loads on demand, come from Forever AI Companion
//   (MIT, (c) 2026 lucasmenares; see THIRD_PARTY.md).
import fs from 'fs';
import path from 'path';
import { homeDir } from './selfupdate.mjs';
import { VERSION, newer } from './version.mjs';
import { readPicture } from './picture.mjs';
import { SIGNED_OUT } from './claude.mjs';
import { ANSWERERS, ORDER, choose } from './answerers.mjs';

export const SIGNALS = 400;
// "Your AI app is open": one file a minute, by the clock. The game keeps a sound it has played once, so a file that is
// switched off again would go on saying yes: each one counts for its own minute only, and comes round after four hours.
export const UPS = 240;
export const up = i => `up${String(i).padStart(3, '0')}`;
export const upNow = (t = Date.now()) => Math.floor(t / 60000) % UPS;
const KEEP = 20, SHOW = 8, BEAT = 4000, LOOK = 500, OLD = 15 * 60;
const num = v => { const n = Number(v); return v !== '' && v != null && Number.isFinite(n) ? n : null; };
const now = () => Math.floor(Date.now() / 1000);
const readJson = f => { try { const v = JSON.parse(fs.readFileSync(f, 'utf8')); return v && typeof v === 'object' ? v : {}; } catch { return {}; } };
function writeJson(f, v) { try { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f + `.${process.pid}.tmp`, JSON.stringify(v), 'utf8'); fs.renameSync(f + `.${process.pid}.tmp`, f); } catch {} }

// ---------- sound files ----------
export function silence(ms = 300, rate = 22050) {
  const data = Math.round(rate * ms / 1000) * 2, b = Buffer.alloc(44 + data);
  b.write('RIFF', 0, 'latin1'); b.writeUInt32LE(36 + data, 4); b.write('WAVEfmt ', 8, 'latin1'); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36, 'latin1'); b.writeUInt32LE(data, 40);
  return b;
}
const SILENT = silence(), NONE = Buffer.alloc(0);
export const sigDir = p => path.join(p.inboxDir, 'sig');
const sigFile = (p, n) => path.join(sigDir(p), `${typeof n === 'number' ? String(n).padStart(3, '0') : n}.wav`);
function put(f, buf) {
  for (let i = 0; i < 4; i++) { try { fs.writeFileSync(f, buf); return true; } catch { const until = Date.now() + 40; while (Date.now() < until) { /* the game has it open for a moment */ } } }
  return false;
}
// The game only sees files that were there when it started, so they are all made at once. True: restart it once.
export function ensureSignals(p) {
  fs.mkdirSync(sigDir(p), { recursive: true });
  const have = new Set(fs.readdirSync(sigDir(p))); let made = false;
  for (let i = 1; i <= SIGNALS; i++) { const f = sigFile(p, i); if (!have.has(path.basename(f))) { put(f, NONE); made = true; } }
  if (!have.has('here.wav')) { put(sigFile(p, 'here'), SILENT); made = true; }
  for (let i = 0; i < UPS; i++) if (!have.has(`${up(i)}.wav`)) { put(sigFile(p, up(i)), NONE); made = true; }
  for (const n of ['beat1', 'beat2']) if (have.has(`${n}.wav`)) try { fs.unlinkSync(sigFile(p, n)); } catch {} // 0.31
  return made;
}
export const ring = (p, n) => n >= 1 && n <= SIGNALS && put(sigFile(p, n), SILENT);
export function clearSignals(p) { for (let i = 1; i <= SIGNALS; i++) { try { if (fs.statSync(sigFile(p, i)).size) put(sigFile(p, i), NONE); } catch {} } }

// ---------- the message ----------
// Lines "key=value", see addon/Legwork/Send.lua. Null when it isn't one.
export function parseMessage(text) {
  const f = {};
  for (const l of String(text || '').split('\n')) { const m = /^([a-z]+)=(.*)$/.exec(l); if (m && !(m[1] in f)) f[m[1]] = m[2].trim(); }
  if (f.v !== '1' || !/^[\w.-]{3,40}$/.test(f.id || '') || !f.c || f.c.length > 80 || !f.q) return null;
  const list = (s, sep = ',') => (s ? s.split(sep).filter(Boolean) : []);
  const [level, xp, xpMax, rested, money] = list0(f.l), [map, x, y, wc, wx, wy] = list0(f.p), [zone, subzone] = (f.z || '').split('|');
  const [itemId, itemName] = split1(f.h), [tName, tLevel, tId, tKind] = (f.w || '').split('|');
  return {
    id: f.id, key: f.c, t: num(f.t) || now(), s: num(f.s) || 0, reset: f.r === '1', by: f.a || null, q: f.q.slice(0, 600),
    level, xp, xpMax, rested, money, map, x, y, wc, wx, wy, zone: zone || null, subzone: subzone || null,
    gear: 'g' in f ? list(f.g).map(g => g.split(':').map(Number)).filter(([s, id]) => s > 0 && id > 0) : null,
    handedIn: list(f.d).map(Number).filter(n => n > 0),
    log: 'o' in f ? list(f.o, ';').map(o => { const [id, done, parts] = o.split(':'); return { id: Number(id), done: done === '1', parts: list(parts).map(p => p.split('/').map(Number)) }; }).filter(o => o.id > 0) : null,
    bags: 'b' in f ? list(f.b).map(b => b.split('x').map(Number)).filter(([id, n]) => id > 0 && n > 0) : null,
    item: num(itemId) ? { id: Number(itemId), name: itemName || undefined } : null,
    target: tName ? { name: tName, level: num(tLevel), npc: num(tId), kind: tKind || undefined } : null,
    group: num(f.n), inside: f.i || null,
  };
}
const list0 = s => (s ? s.split(',').map(num) : []);
const split1 = s => { const i = (s || '').indexOf('|'); return i < 0 ? [s || '', ''] : [s.slice(0, i), s.slice(i + 1)]; };

// The character as last saved, brought up to what the game said with the question.
export function freshen(ch, m) {
  if (!m || m.key !== ch.key || !(m.t > (ch.time || 0))) return ch;
  const raw = { ...ch.raw }, out = { ...ch, raw, time: m.t, liveAt: m.t };
  const set = (k, v, both = true) => { if (v != null) { out[k] = v; if (both) raw[k] = v; } };
  for (const k of ['level', 'xp', 'xpMax', 'rested', 'money', 'zone']) { if (m[k] != null) raw[k] = m[k]; }
  set('level', m.level); set('money', m.money);
  if (m.zone) { set('zone', m.zone); out.subzone = raw.subzone = m.subzone || undefined; }
  if (m.map) {
    set('map', m.map); out.x = raw.x = m.x ?? undefined; out.y = raw.y = m.y ?? undefined;
    out.pos = m.wc != null && m.wx != null && m.wy != null ? { c: m.wc, x: m.wx, y: m.wy } : null;
    raw.wc = m.wc ?? undefined; raw.wx = m.wx ?? undefined; raw.wy = m.wy ?? undefined;
  }
  if (m.gear) {
    const was = Array.isArray(ch.raw?.gear) ? ch.raw.gear : Object.values(ch.raw?.gear || {});
    raw.gear = m.gear.map(([s, id]) => was.find(g => g.s === s && g.id === id) || { ...(was.find(g => g.id === id) || {}), s, id });
  }
  if (m.handedIn.length) out.completed = new Set([...ch.completed, ...m.handedIn]);
  if (m.log) {
    out.log = new Map(m.log.map(o => {
      const q = ch.log.get(o.id) || { id: o.id }, objs = Array.isArray(q.objectives) ? q.objectives : Object.values(q.objectives || {});
      return [o.id, { ...q, complete: o.done, objectives: o.parts.length ? o.parts.map(([have, need], i) => ({ ...(objs[i] || {}), text: String(objs[i]?.text || '').replace(/\d+\s*\/\s*\d+/, `${have}/${need}`) || undefined, have, need, done: have >= need })) : objs }];
    }));
    raw.log = [...out.log.values()];
  }
  if (m.bags) { out.bags = new Map(m.bags); raw.bags = Object.fromEntries(m.bags); }
  return out;
}

// ---------- what the AI is told ----------
export const SYSTEM = `You are Legwork, the player's assistant inside World of Warcraft: Forever. They typed a question in a small chat window in the game and read your answer there while they play.

- Answer first, in one to four short lines, under 450 characters. Plain text: no markdown, no headings, no tables, no links, no emoji. A list is lines that start with "- ".
- Write an item you name as [item:ID], for example [item:18816]; the game turns it into a link they can point at. Only with an id you got from a tool or from the message. Don't write the name next to it.
- Forever is not Classic Era: quests, items, drops and dungeons differ. Take facts from the Legwork tools. Only when they don't cover it, use web search for WoW Forever. Never guess: say what you couldn't find.
- What you get with the question is the game as it is this second. Don't ask them to save or reload, and don't mention files, tools, snapshots or "press Load my plan": a plan you save shows up by itself in their guide with the arrow.
- When the answer is a route or several steps (a goal, an attunement, "take me to", "what next"), save it as a plan with guide, or resolve_goal then save_plan, and answer with the first step and that it's in their guide. It plays at once, and the plan they were on stays in their list. Only when they say it is for later or on the side, save it with switch: false and say it waits on the Guides tab.
- When it is in another zone than they are, say in a few words how they get there. For something small, weigh the trip: name what is close by too.
- "This" or "it" is the item they last pointed at, or their target. For "is it better", call compare_items: verdict and size of the gap first.
- A few tool calls at most: they are waiting. No follow-up question unless you can't answer without it.
- You plan, they play. Never offer to automate anything.`;

// Asked for the way, not for a plan to keep: "take me there", "make me a guide", "how do I get to Ratchet".
export const wantsIt = q => /\b(?:take|bring|lead|guide|get|walk|send) (?:me|us)\b|\bshow (?:me|us) (?:the way|how)\b|\b(?:make|give|start|play|load|put)\b.*\b(?:guide|route|plan)\b|\bhow (?:do|can) (?:i|we) (?:get|go)\b/i.test(q)
  && !/\b(?:later|on the side|afterwards?|don'?t (?:start|switch|play))\b/i.test(q);

export function promptFor(m, sheet, before = []) {
  const bits = [];
  if (before.length) bits.push('Earlier in this chat (oldest first):', ...before.map(b => `Player: ${b.q}\nYou: ${b.a}`), '');
  const now_ = [m.zone && `in ${[m.subzone, m.zone].filter(Boolean).join(', ')}`, m.inside && `inside ${m.inside}`, m.group > 1 && `in a group of ${m.group}`].filter(Boolean).join(', ');
  bits.push(`${m.key} is ${now_ || 'in the game'}.`);
  if (m.item) bits.push(`Last item they pointed at: ${m.item.name || 'item'} (item ${m.item.id}).`);
  if (m.target) bits.push(`Their target: ${m.target.name}${m.target.level ? `, level ${m.target.level < 0 ? '?? (a boss)' : m.target.level}` : ''}${m.target.kind ? `, ${m.target.kind}` : ''}${m.target.npc ? ` (npc ${m.target.npc})` : ''}.`);
  if (sheet) bits.push('', 'What get_character says right now:', sheet);
  bits.push('', `The player asks: ${m.q}`);
  return bits.join('\n');
}
// What fits the game's window: no markdown, no control characters, nothing that the game would read as its own codes.
export function plain(text, max = 900) {
  let s = String(text || '').replace(/\r/g, '').replace(/```[a-z]*\n?/g, '').replace(/\*\*(.+?)\*\*/g, '$1').replace(/^#{1,4}\s+/gm, '').replace(/`([^`\n]+)`/g, '$1')
    .replace(/\[([^\]\n]+)\]\((?:https?:)[^)\s]+\)/g, '$1').replace(/^\s*[*•]\s+/gm, '- ').replace(/\|/g, '/').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  return s.length > max ? s.slice(0, max - 1).replace(/\s+\S*$/, '') + '…' : s;
}

// ---------- the watcher ----------
// deps: p (paths), callTool(name, args), mcp() -> local tool endpoint, readInbox(), writeInbox(inbox), pending() -> message text from the
// save file or null, savedAt() -> when the game last saved, log(obj), appName(), env, spawnFn
export function createTalk(deps) {
  const env = deps.env || process.env, home = homeDir(env), p = deps.p;
  const files = { chat: path.join(home, 'talk.json'), live: path.join(home, 'live.json'), lock: path.join(home, 'talk.lock'), pick: path.join(home, 'talk-with.json'), dir: path.join(home, 'talk') };
  const shots = path.join(p.game, 'Screenshots');
  const seen = new Map(), stats = { pictures: 0, damaged: 0, asked: 0, answered: 0, lastError: null };
  let leader = false, slot = null, lastSave = 0, queue = Promise.resolve(), timers = [], started = Date.now(), doing = null, signInAsked = {};

  // Claude desktop and another AI app can each run a connector: one of them listens, the newest version first.
  function lead() {
    const l = readJson(files.lock);
    if (l.pid && l.pid !== process.pid && Date.now() - l.t < 20000 && !newer(VERSION, l.v || '0.0.0')) { let alive = true; try { process.kill(l.pid, 0); } catch (e) { alive = e.code === 'EPERM'; } if (alive) return (leader = false); }
    writeJson(files.lock, { pid: process.pid, t: Date.now(), v: VERSION });
    return (leader = readJson(files.lock).pid === process.pid);
  }
  function tick() {
    if (!lead()) { slot = null; return; }
    const n = upNow();
    if (n === slot || !fs.existsSync(sigDir(p))) return;
    for (let i = 0; i < UPS; i++) if (i !== n && (slot === null || i === slot)) { try { if (fs.statSync(sigFile(p, up(i))).size) put(sigFile(p, up(i)), NONE); } catch {} }
    if (put(sigFile(p, up(n)), SILENT)) slot = n;
    // An old signal is switched off: a game that was cut off starts counting from an older number.
    for (let i = 1; i <= SIGNALS; i++) { try { const f = sigFile(p, i), st = fs.statSync(f); if (st.size && Date.now() - st.mtimeMs > 600000) put(f, NONE); } catch {} }
  }
  const history = key => { const l = readJson(files.chat)[key]; return Array.isArray(l) ? l : []; };
  function keep(key, row) {
    const all = readJson(files.chat), l = history(key).filter(x => x.id !== row.id);
    all[key] = [...l, row].slice(-KEEP); writeJson(files.chat, all);
  }
  // Puts the answers in the inbox: every copy of it has the last few.
  function deliver(key) {
    const inbox = deps.readInbox();
    if (!inbox.chat || typeof inbox.chat !== 'object' || Array.isArray(inbox.chat)) inbox.chat = {};
    inbox.chat[key] = history(key).slice(-SHOW).map(({ id, a, t, err, plan, by }) => ({ id, a, t, err: err ? true : undefined, plan: plan || undefined, by: by || undefined, with: pick() }));
    deps.writeInbox(inbox);
  }
  const app = () => deps.appName?.() || '', list = deps.answerers || ANSWERERS, o = { env, spawnFn: deps.spawnFn };
  // The player's pick, from the button in the game's chat or from their AI app. The game's word comes with every question.
  const pick = () => { const w = readJson(files.pick).with; return list[w] ? w : 'auto'; };
  function setPick(w) { if (w === 'auto' || list[w]) writeJson(files.pick, { with: w }); return pick(); }
  const chosen = want => choose({ want: want || pick(), app: app(), ...o, list });
  function signInNeeded({ id, bin }) {
    if (Date.now() - (signInAsked[id] || 0) > 600000) { signInAsked[id] = Date.now(); list[id].signIn(bin, o); }
    return `One sign-in is needed, once. ${list[id].name}'s page is open in your web browser: finish it there, then ask again here.`;
  }
  // Why there can't be an answer yet, in words for the game, or null.
  function notReady(c) {
    const w = list[c.id];
    if (c.state === 'missing') return `One thing is missing: ${w.missing} Your AI app can put it in for you: tell it "set up asking in the game".`;
    if (c.state === 'signedOut') return signInNeeded(c);
    if (c.state === 'key') return `${w.program} is signed in with an API key, which costs money for each question, so Legwork doesn't use it. Sign ${w.program} in with your ${w.name} account instead, or pick another AI below.`;
    return null;
  }
  async function answer(m) {
    const c = await chosen(m.by), no = notReady(c), by = list[c.id].name;
    if (no) return { a: no, err: true, by };
    let sheet = ''; try { sheet = (await deps.callTool('get_character', { character: m.key })).slice(0, 14000); } catch {}
    const before = history(m.key).filter(x => !x.err && x.id !== m.id && x.t > now() - 7200).slice(-4);
    const plans = () => deps.readInbox().plans?.[m.key] || [], was = new Set(plans().map(x => JSON.stringify(x)));
    const run = (await deps.mcp()).newRun();
    let r;
    try { r = await list[c.id].ask(c.bin, { system: SYSTEM, prompt: promptFor(m, sheet, before), mcp: run, dir: files.dir, env, spawnFn: deps.spawnFn }); } finally { run.end(); }
    if (!r.ok) return { a: r.why === SIGNED_OUT ? signInNeeded(c) : r.error, err: true, by };
    const plan = plans().find(x => !was.has(JSON.stringify(x)));
    // They asked to be taken there: a plan the AI put aside all the same plays now.
    if (plan?.switch === false && wantsIt(m.q)) {
      const inbox = deps.readInbox(), x = inbox.plans[m.key].find(o => o.id === plan.id);
      delete x.switch; deps.writeInbox(inbox);
    }
    return { a: plain(r.text), plan: plan?.id, tools: run.calls(), by };
  }
  // A question, from a picture or from the save file. The same one can come twice: it is answered once.
  function take(text, via) {
    const m = parseMessage(text);
    if (!m) return null;
    if (seen.has(m.id)) { if (seen.get(m.id) === 'done') { deliver(m.key); ring(p, m.s); ring(p, m.s + 1); } return m; }
    const old = history(m.key).find(x => x.id === m.id);
    seen.set(m.id, old ? 'done' : 'busy');
    if (m.reset) clearSignals(p);
    if (m.by) setPick(m.by);
    if (old) { deliver(m.key); ring(p, m.s); ring(p, m.s + 1); return m; }
    const live = readJson(files.live); live[m.key] = m; writeJson(files.live, live);
    stats.asked++; stats.via = via;
    ring(p, m.s); // heard
    queue = queue.then(async () => {
      const t0 = Date.now(); doing = m;
      let r; try { r = await answer(m); } catch (e) { r = { a: `Something went wrong: ${String(e.message || e).slice(0, 160)}`, err: true }; }
      doing = null;
      keep(m.key, { id: m.id, q: m.q, a: r.a, t: now(), err: r.err, plan: r.plan, by: r.by });
      seen.set(m.id, 'done');
      try { deliver(m.key); } catch (e) { r.err = true; stats.lastError = String(e.message || e); }
      ring(p, m.s + 1);
      if (r.err) stats.lastError = r.a; else stats.answered++;
      deps.log?.({ e: 'talk', via, ok: !r.err, secs: Math.round((Date.now() - t0) / 1000), tools: r.tools, plan: r.plan, by: r.by });
    });
    return m;
  }

  // New pictures only, by the name the game gives them. One without a message is the player's: it is left alone.
  const looked = new Map(); let dirAt = 0;
  function look() {
    let d; try { d = fs.statSync(shots).mtimeMs; } catch { return; }
    const open = [...looked.values()].some(v => v > 0);
    if (d === dirAt && !open) return;
    dirAt = d;
    let names = []; try { names = fs.readdirSync(shots); } catch { return; }
    for (const n of names) {
      if (!/^WoWScrnShot_.*\.(tga|png)$/i.test(n)) continue;
      const tries = looked.get(n); if (tries === 0) continue;
      const f = path.join(shots, n);
      let st; try { st = fs.statSync(f); } catch { continue; }
      if (st.mtimeMs < started - 120000 || st.size > 200e6) { looked.set(n, 0); continue; }
      let got = null; try { got = readPicture(fs.readFileSync(f)); } catch {}
      if (!got) { const left = (tries ?? 8) - 1; looked.set(n, left); continue; } // half written, or the player's own
      looked.set(n, 0); stats.pictures++;
      if (got.damaged) stats.damaged++; else take(got.text, 'picture');
      try { fs.unlinkSync(f); } catch { setTimeout(() => { try { fs.unlinkSync(f); } catch {} }, 2000).unref?.(); }
    }
    if (looked.size > 5000) looked.clear();
  }
  function saved() {
    const at = deps.savedAt?.() || 0;
    if (!at || at === lastSave) return;
    lastSave = at;
    let text = null; try { text = deps.pending?.(); } catch {}
    const m = text && parseMessage(text);
    if (m && now() - m.t < OLD) take(text, 'save');
  }
  return {
    start() {
      if (timers.length) return;
      tick();
      const loop = (fn, ms) => { const t = setInterval(() => { try { fn(); } catch {} }, ms); t.unref?.(); timers.push(t); };
      loop(tick, BEAT); loop(() => { if (leader) look(); }, LOOK); loop(() => { if (leader) saved(); }, 2000);
    },
    stop() { timers.forEach(clearInterval); timers = []; },
    busy: () => !!doing, take, look, saved, lead, idle: () => queue, stats, history,
    // The newest word from the game about a character, whichever AI app asks.
    freshen: ch => freshen(ch, readJson(files.live)[ch.key]),
    // Each AI on this computer, who would answer now, and how it has been going.
    async status() {
      const each = {};
      for (const id of ORDER) if (list[id]) { const c = await choose({ want: id, ...o, list }); each[id] = c.state; }
      const c = await chosen();
      return { with: pick(), answers: c.id, state: c.state, each, listening: leader, busyWith: doing?.q, ...stats };
    },
    setPick,
    async signIn(id) {
      const c = await chosen(list[id] ? id : null);
      if (c.bin && c.state !== 'ready') { signInAsked[c.id] = Date.now(); list[c.id].signIn(c.bin, o); }
      return c;
    },
  };
}
