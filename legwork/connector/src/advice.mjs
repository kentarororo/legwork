// The advice loop: what an AI app told the player, what came of it, and what it got wrong. Legwork checks the
// outcome itself, against the save file and the combat log, so the next answer builds on the last one instead
// of starting over. One file in Legwork's own folder on this computer (advice.json), nothing online.
import fs from 'fs';
import path from 'path';
import { homeDir } from './selfupdate.mjs';

export const adviceFile = env => path.join(homeDir(env), 'advice.json');
const MAX = 80, LEN = 240, RUNS = 40;
const DAY = 86400;
const one = (t, n = LEN) => String(t || '').replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const same = (a, b) => one(a).toLowerCase() === one(b).toLowerCase();
const list = v => (Array.isArray(v) ? v : v && typeof v === 'object' ? Object.values(v) : []);
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

function readAll(env) { try { const v = JSON.parse(fs.readFileSync(adviceFile(env), 'utf8')); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; } catch { return {}; } }
// { items, runs, style, seen } of one character, always in that shape.
export function readAdvice(key, env) {
  const c = readAll(env)[key] || {};
  return { items: Array.isArray(c.items) ? c.items : [], runs: Array.isArray(c.runs) ? c.runs : [], style: c.style, seen: c.seen, last: c.last, n: c.n || 0 };
}
export function saveAdvice(key, book, env) {
  const all = readAll(env), now = Date.now() / 1000;
  // What the agent only offered goes after two weeks; what came of advice after a month; corrections stay.
  const items = book.items.filter(i => i.kind === 'wrong' || (i.state === 'offered' ? now - i.t < 14 * DAY : i.state === 'open' || now - (i.at || i.t) < 30 * DAY));
  while (items.length > MAX) items.splice(Math.max(0, items.findIndex(i => i.kind !== 'wrong')), 1);
  all[key] = { ...book, items, runs: book.runs.slice(-RUNS) };
  try {
    const f = adviceFile(env);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f + `.${process.pid}.tmp`, JSON.stringify(all), 'utf8'); fs.renameSync(f + `.${process.pid}.tmp`, f);
  } catch { /* a full disk must not stop an answer */ }
}

export const KINDS = ['item', 'quest', 'habit', 'skip', 'other'];
// Writes down one piece of advice. a: { kind, text, item, quest, habit: { spell, measure: 'casts'|'uptime', from }, offered }
// The same advice again updates the old line, so its history stays.
export function advise(book, a, now = Date.now() / 1000) {
  const kind = KINDS.includes(a.kind) ? a.kind : 'other';
  const old = book.items.find(i => i.kind === kind && (i.state === 'open' || i.state === 'offered') && (a.item ? i.item === a.item : a.quest ? i.quest === a.quest : a.habit ? i.habit?.spell === a.habit.spell && i.habit?.measure === a.habit.measure : same(i.text, a.text)));
  if (old) {
    if (!a.offered) { old.state = 'open'; old.again = Math.floor(now); old.text = one(a.text) || old.text; if (a.why) old.why = one(a.why); }
    return old;
  }
  const it = { id: `a${++book.n}`, t: Math.floor(now), kind, state: a.offered ? 'offered' : 'open', text: one(a.text), why: a.why ? one(a.why) : undefined, item: a.item, quest: a.quest, habit: a.habit, tries: 0 };
  book.items.push(it);
  return it;
}
export function findAdvice(book, what) {
  const w = one(what).toLowerCase();
  if (!w) return null;
  const open = book.items.filter(i => i.kind !== 'wrong');
  return open.find(i => i.id === w) || [...open].reverse().find(i => i.state !== 'done' && i.text.toLowerCase().includes(w)) || [...open].reverse().find(i => i.text.toLowerCase().includes(w)) || null;
}
// "It dropped and someone else won it": the item stays a target, with one more try on it.
export function lost(it, now = Date.now() / 1000) { it.tries = (it.tries || 0) + 1; it.lastTry = Math.floor(now); it.state = 'open'; return it; }
// Something an AI said was wrong. about: the words that bring it back when an answer touches them.
export function correct(book, { about, right }, now = Date.now() / 1000) {
  about = one(about, 80); right = one(right);
  if (about.length < 3 || !right) throw new Error('A correction needs about (what it is about, e.g. an item or quest name) and right (what is true).');
  book.items = book.items.filter(i => !(i.kind === 'wrong' && same(i.about, about)));
  const it = { id: `a${++book.n}`, t: Math.floor(now), kind: 'wrong', about, text: right };
  // Advice that rested on the mistake goes with it, or the next chat would carry on from it.
  it.closed = book.items.filter(i => (i.state === 'open' || i.state === 'offered') && `${i.text} ${i.why || ''}`.toLowerCase().includes(about.toLowerCase()))
    .map(i => { i.state = 'dropped'; i.at = Math.floor(now); i.because = 'corrected'; return i.text; });
  book.items.push(it);
  return it;
}
// Advice nobody came back to in two weeks no longer stands: the character has moved on.
const STANDS = 14 * DAY;
function expire(book, now) {
  for (const i of book.items) if (i.state === 'open' && now - Math.max(i.t, i.again || 0, i.lastTry || 0, i.got || 0) > STANDS) { i.state = 'dropped'; i.at = Math.floor(now); i.because = 'old'; }
}
// Open item advice is weighed again whenever what they wear, their build or Legwork's own scoring changed since:
// better(id) answers { points, over } or null when it can't tell. sign: what the answer depends on, in one string.
export function rescore(book, sign, better, now = Date.now() / 1000) {
  const news = [];
  for (const it of book.items) {
    if (!it.item || it.state !== 'open' || it.sign === sign) continue;
    const r = better(it.item); it.sign = sign;
    if (!r || r.points > 0) continue;
    it.state = 'dropped'; it.at = Math.floor(now); it.because = 'outgrown';
    news.push({ it, says: `${it.text}: no longer better than what they wear${r.over ? ` (${r.over})` : ''}. Take it back if it comes up.` });
  }
  return news;
}
export const corrections = book => book.items.filter(i => i.kind === 'wrong');
// The corrections an answer touches.
export function touching(book, text) {
  const t = String(text || '').toLowerCase();
  return corrections(book).filter(i => t.includes(i.about.toLowerCase()));
}

// ---------- what came of it ----------
const wearing = ch => new Map(list(ch.raw?.gear).filter(g => g && g.id).map(g => [Number(g.id), Number(g.s)]));
// Checks every open line against the save. Returns the lines whose outcome is news: [{ it, says }].
export function follow(book, ch, now = Date.now() / 1000) {
  const on = wearing(ch), news = [];
  expire(book, now);
  for (const it of book.items) {
    if (it.kind === 'wrong' || it.state === 'done' || it.state === 'dropped') continue;
    const suggested = it.state === 'offered';
    if (it.item) {
      if (on.has(it.item)) { it.state = 'done'; it.at = Math.floor(now); news.push({ it, says: `${it.text}: they wear it now${it.tries ? `, after ${plural(it.tries, 'lost roll')}` : ''}.` }); }
      else if (!it.got && (ch.bags?.has(it.item) || ch.bank?.has(it.item)) && !it.had) { it.got = Math.floor(now); if (!suggested) news.push({ it, says: `${it.text}: they have it (${ch.bags?.has(it.item) ? 'bags' : 'bank'}) and don't wear it yet.` }); }
    } else if (it.quest && ch.completed?.has(it.quest)) { it.state = 'done'; it.at = Math.floor(now); news.push({ it, says: `${it.text}: quest done.` }); }
  }
  return news;
}
// Habits are checked by fights: rates is { casts: { spell: per minute }, uptime: { spell: percent } } of newer fights.
export function followHabits(book, rates, when, now = Date.now() / 1000) {
  const news = [];
  for (const it of book.items) {
    const h = it.habit;
    if (!h || it.state === 'done' || it.state === 'dropped' || !(when > it.t)) continue;
    const at = rates[h.measure]?.[h.spell] ?? (h.measure === 'casts' ? 0 : undefined);
    if (at == null) continue;
    const unit = h.measure === 'casts' ? ' a minute' : '% uptime';
    const better = h.from > 0 ? at >= h.from * 1.2 : at > 0;
    h.now = at; h.seen = Math.floor(when);
    if (better) { it.state = 'done'; it.at = Math.floor(now); }
    news.push({ it, says: `${h.spell}: ${h.from}${unit} when it was brought up, ${at}${unit} since. ${better ? 'It improved: say so.' : 'No real change yet.'}` });
  }
  return news;
}
// The open lines, for an answer: what the agent told them to go for, still standing.
export function standingAdvice(book, now = Date.now() / 1000) {
  return book.items.filter(i => i.state === 'open' && i.kind !== 'wrong').slice(-8).map(i => {
    const days = Math.floor((now - i.t) / DAY);
    return `[${i.id}] ${i.text}${i.why ? ` (${i.why})` : ''}${i.tries ? `, lost the roll ${plural(i.tries, 'time')}` : ''}${i.got ? ', has it, not worn' : ''}${i.habit?.now != null ? `, last seen at ${i.habit.now}${i.habit.measure === 'casts' ? ' a minute' : '%'}` : ''}, ${days < 1 ? 'today' : `${plural(days, 'day')} ago`}`;
  });
}

// ---------- what happened since the last answer ----------
const mark = ch => ({
  t: ch.time, level: ch.level, money: ch.money || 0, done: ch.completed?.size || 0, log: [...(ch.log?.keys() || [])].map(Number),
  gear: Object.fromEntries(list(ch.raw?.gear).filter(g => g && g.id).map(g => [g.s, Number(g.id)])),
  bosses: Object.fromEntries(Object.entries(ch.bossKills || {}).map(([k, v]) => [k, Number(v?.n ?? v) || 1])),
});
// The difference between the save the last answer was built on and this one, in words. names: { item(id), quest(id), slot(n) }.
export function since(book, ch, names) {
  const was = book.seen, now = mark(ch);
  if (!ch.time || (was && was.t >= ch.time)) return null;
  book.seen = now;
  if (!was) return null;
  const out = [];
  if (now.level > was.level) out.push(`level ${was.level} to ${now.level}`);
  for (const [s, id] of Object.entries(now.gear)) if (was.gear?.[s] !== id && !Object.values(was.gear || {}).includes(id)) out.push(`now wears ${names.item(id)} (${names.slot(s)}${was.gear?.[s] ? `, was ${names.item(was.gear[s])}` : ''})`);
  const finished = (was.log || []).filter(id => ch.completed?.has(id));
  if (finished.length) out.push(`quests done: ${finished.slice(0, 6).map(names.quest).join(', ')}${finished.length > 6 ? ` and ${finished.length - 6} more` : ''}`);
  else if (now.done > was.done) out.push(`${plural(now.done - was.done, 'quest')} done`);
  const taken = now.log.filter(id => !(was.log || []).includes(id));
  if (taken.length) out.push(`picked up: ${taken.slice(0, 6).map(names.quest).join(', ')}${taken.length > 6 ? ` and ${taken.length - 6} more` : ''}`);
  const killed = Object.entries(now.bosses).filter(([k, n]) => n > (was.bosses?.[k] || 0)).map(([k]) => k);
  if (killed.length) out.push(`bosses killed: ${killed.slice(0, 8).join(', ')}`);
  const gold = Math.round((now.money - was.money) / 10000);
  if (Math.abs(gold) >= 5) out.push(`${gold > 0 ? '+' : ''}${gold} gold`);
  return out.length ? { from: was.t, says: out } : null;
}

// ---------- dungeon runs, kept after the combat log is gone ----------
export function keepRuns(book, runs) {
  for (const r of runs) {
    const i = book.runs.findIndex(x => Math.abs(x.start - r.start) < 60 && x.name === r.name);
    if (i >= 0) { if (r.end >= book.runs[i].end) book.runs[i] = r; } else book.runs.push(r);
  }
  book.runs.sort((a, b) => a.start - b.start);
}
export const runBefore = (book, run) => [...book.runs].reverse().find(r => r.name === run.name && r.start < run.start - 60) || null;
