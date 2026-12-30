// What Legwork remembers about the player, for every AI app and every new chat. Two files in Legwork's own
// folder on this computer, nothing online:
//   memory.md     what the player said about how they play. Plain text: they can read and change it.
//   sessions.json one line per character per day (level, quests, gold), worked out from the save file.
import fs from 'fs';
import path from 'path';
import { homeDir } from './selfupdate.mjs';

const EVERYONE = 'Every character';
export const KINDS = ['goal', 'time', 'likes', 'dislikes', 'note'];
const MAX = 60, LEN = 240, DAYS = 30;
const TOP = `# What Legwork remembers about how you play

Every AI app you use with Legwork reads this file. Change or delete any line, or tell your AI app to forget it.
`;
export const memoryFile = env => path.join(homeDir(env), 'memory.md');
const sessionFile = env => path.join(homeDir(env), 'sessions.json');
const one = t => String(t || '').replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
const same = (a, b) => one(a).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim() === one(b).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

// "- (goal) Wants Rhok'delar [2026-12-25]" under "## Hunter-Realm". A line the player wrote by hand counts too.
export function readMemory(env) {
  let text = ''; try { text = fs.readFileSync(memoryFile(env), 'utf8'); } catch { return []; }
  const out = []; let who = EVERYONE;
  for (const line of text.split(/\r?\n/)) {
    const h = /^##\s+(.+?)\s*$/.exec(line); if (h) { who = h[1]; continue; }
    const m = /^\s*[-*]\s+(?:\((\w+)\)\s*)?(.+?)(?:\s*\[(\d{4}-\d\d-\d\d)\])?\s*$/.exec(line);
    if (m) out.push({ who, kind: KINDS.includes(m[1]) ? m[1] : 'note', text: KINDS.includes(m[1]) || !m[1] ? m[2] : `(${m[1]}) ${m[2]}`, day: m[3] });
  }
  return out;
}
function write(list, env) {
  const f = memoryFile(env);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const names = [EVERYONE, ...new Set(list.map(n => n.who).filter(w => w !== EVERYONE))];
  const body = names.map(w => [w, list.filter(n => n.who === w)]).filter(([, l]) => l.length)
    .map(([w, l]) => `\n## ${w}\n${l.map(n => `- (${n.kind}) ${n.text}${n.day ? ` [${n.day}]` : ''}`).join('\n')}\n`).join('');
  fs.writeFileSync(f + `.${process.pid}.tmp`, TOP + body, 'utf8');
  fs.renameSync(f + `.${process.pid}.tmp`, f);
}

export function remember({ text, kind = 'note', character, replaces }, env, now = Date.now()) {
  text = one(text).slice(0, LEN);
  if (!text) throw new Error('Nothing to remember: text is empty.');
  let list = readMemory(env);
  const who = character || EVERYONE;
  if (replaces) list = drop(list, replaces, who).left;
  list = list.filter(n => !(n.who === who && same(n.text, text)));
  if (list.length >= MAX) throw new Error(`There are ${MAX} notes already. Ask the player which ones can go, and call forget.`);
  const note = { who, kind: KINDS.includes(kind) ? kind : 'note', text, day: new Date(now).toISOString().slice(0, 10) };
  write([...list, note], env);
  return note;
}
function drop(list, text, who) {
  const mine = list.filter(n => !who || n.who === who || n.who === EVERYONE);
  let hit = mine.filter(n => same(n.text, text));
  if (!hit.length) { const t = one(text).toLowerCase(); hit = t.length > 2 ? mine.filter(n => n.text.toLowerCase().includes(t)) : []; }
  return { hit, left: list.filter(n => !hit.includes(n)) };
}
export function forget(text, env, who) {
  const list = readMemory(env);
  if (one(text).toLowerCase() === 'everything') { if (list.length) write([], env); return { forgot: list }; }
  const { hit, left } = drop(list, text, who);
  if (hit.length > 1) return { which: hit };
  if (hit.length) write(left, env);
  return { forgot: hit };
}
// For an answer: everyone's notes and this character's, goals first.
export function notesFor(key, env) {
  const list = readMemory(env).filter(n => n.who === EVERYONE || n.who === key);
  return list.sort((a, b) => KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind)).map(n => `${n.kind}: ${n.text}`);
}

// ---------- what happened lately ----------
const dayOf = t => { const d = new Date(t * 1000), p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };
function sessions(env) { try { const v = JSON.parse(fs.readFileSync(sessionFile(env), 'utf8')); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; } catch { return {}; } }
// Called with a character as last saved: the day's row keeps where it began and where it is now.
export function noteSession(ch, env) {
  if (!ch?.key || !ch.time) return;
  const all = sessions(env), rows = Array.isArray(all[ch.key]) ? all[ch.key] : [];
  const at = { t: ch.time, level: ch.level, quests: ch.completed?.size || 0, money: ch.money || 0, zone: ch.zone || undefined };
  const day = dayOf(ch.time), last = rows[rows.length - 1];
  if (last && last.to.t >= ch.time) return; // seen already
  if (last && last.day === day) last.to = at;
  else rows.push({ day, from: last ? last.to : at, to: at });
  all[ch.key] = rows.slice(-DAYS);
  try {
    const f = sessionFile(env);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f + `.${process.pid}.tmp`, JSON.stringify(all), 'utf8'); fs.renameSync(f + `.${process.pid}.tmp`, f);
  } catch {}
}
export function lately(key, env, n = 5) {
  const rows = sessions(env)[key];
  if (!Array.isArray(rows)) return [];
  return rows.slice(-n).reverse().map(({ day, from, to }) => {
    const bits = [];
    if (to.level > from.level) bits.push(`level ${from.level} to ${to.level}`); else bits.push(`level ${to.level}`);
    if (to.quests > from.quests) bits.push(`${to.quests - from.quests} quest${to.quests - from.quests === 1 ? '' : 's'} done`);
    const g = Math.round((to.money - from.money) / 10000);
    if (g) bits.push(`${g > 0 ? '+' : ''}${g} gold`);
    if (to.zone) bits.push(`last in ${to.zone}`);
    return `${day}: ${bits.join(', ')}`;
  });
}
