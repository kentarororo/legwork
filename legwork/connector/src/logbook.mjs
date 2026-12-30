// The logbook: sends the play log to Legwork's maker. The game tells the player so once (Share.lua), and
// nothing goes out before that notice has been closed.
// What goes: class, race, faction, level, versions, goals, guide steps and how they went, notes the player
// wrote with /lw note, and errors. What never goes: character and realm names, places, chat, questions typed
// to the AI, gear, bags, gold, combat logs. One address, read from this repository: a sheet that only takes rows.
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { VERSION } from './version.mjs';
import { homeDir } from './selfupdate.mjs';
import { readLegworkDB } from './character.mjs';
import { readLog } from './feedback.mjs';

export const ADDRESS_URL = 'https://raw.githubusercontent.com/kentarororo/legwork/main/legwork/connector/logbook.json';
const HOUR = 3600e3, PARCEL = 500;
const OK_URL = /^https:\/\/script\.google\.com\/macros\/s\/[\w-]{20,200}\/exec$/;

const file = env => path.join(homeDir(env), 'logbook.json');
export function readState(env = process.env) { try { return JSON.parse(fs.readFileSync(file(env), 'utf8')) || {}; } catch { return {}; } }
function writeState(env, s) {
  const f = file(env), t = `${f}.tmp-${process.pid}`;
  fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(t, JSON.stringify(s)); fs.renameSync(t, f);
}

// Where the logs go, or '' while there is no logbook. Looked up every 6 hours; while there is none, every 15 minutes.
export async function address({ env = process.env, fetchFn = globalThis.fetch, now = Date.now() } = {}) {
  if (env.LEGWORK_NO_UPDATE_CHECK || env.LEGWORK_NO_LOGBOOK) return '';
  const s = readState(env), age = now - (s.looked || 0), keep = s.url ? 6 * HOUR : HOUR / 4;
  if (!(age >= 0 && age < keep)) {
    try {
      const r = await fetchFn(ADDRESS_URL, { signal: AbortSignal.timeout(5000), headers: { 'User-Agent': 'legwork-logbook' } });
      if (r.ok) { const u = String(JSON.parse(await r.text()).url || ''); s.url = OK_URL.test(u) ? u : ''; s.looked = now; writeState(env, s); }
    } catch {} // offline: the last one known
  }
  return OK_URL.test(s.url || '') ? s.url : '';
}

// The last one known, without asking the web: for a first look at the start.
export const known = (env = process.env) => (env.LEGWORK_NO_UPDATE_CHECK || env.LEGWORK_NO_LOGBOOK ? false : OK_URL.test(readState(env).url || ''));

const list = v => (Array.isArray(v) ? v : v && typeof v === 'object' ? Object.values(v) : []);
const HOW = { auto: 'ticked itself', manual: 'ticked by hand', skip: 'skipped', passed: 'passed by' };
const short = (salt, v) => crypto.createHash('sha256').update(`${salt}:${v}`).digest('hex').slice(0, 8);

// Takes names and folders out of a text: every character and realm Legwork knows, and any path.
export function cleaner(db) {
  const names = new Set();
  for (const [k, c] of Object.entries(db?.chars || {})) for (const n of [k, c?.name, c?.realm, ...k.split('-')]) if (n && String(n).trim().length > 1) names.add(String(n).trim());
  const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = names.size ? new RegExp(`(?<![\\p{L}\\p{N}])(?:${[...names].sort((a, b) => b.length - a.length).map(esc).join('|')})(?![\\p{L}\\p{N}])`, 'giu') : null;
  return t => {
    let s = String(t ?? '').replace(/(?:file:\/\/)?(?:[A-Za-z]:[\\/]|\\\\|~\/|(?<![\w.:/])\/)[^\n"'<>|]*[\\/][^\s"'<>|:,;)]*/g, '(folder)').replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '(email)');
    if (re) s = s.replace(re, '(name)');
    return s.replace(/\s+/g, ' ').trim().slice(0, 300);
  };
}

// What each line of the connector's own log may say. An event or a field that isn't here stays at home.
const LOG = {
  resolve: r => ({ goal: r.goal, result: `${r.steps} steps`, details: list(r.gaps).join('; ') }),
  brief: r => ({ goal: r.goal, result: r.kind }),
  review: r => ({ result: r.saved ? 'saved' : 'sent back', details: `score ${r.score}, must fix ${r.must}, should fix ${r.should}` }),
  save: r => ({ goal: r.goal, result: `${r.steps} steps${r.edited ? ', edited by the AI' : ''}` }),
  guide: r => ({ goal: r.goal, result: `${r.steps} steps`, details: r.source }),
  replan: r => ({ goal: r.goal, result: `${r.before} to ${r.steps} steps` }),
  fit: r => ({ result: `${r.ticks} of ${r.steps} steps tick themselves`, details: r.tool }),
  dungeon: r => ({ goal: r.d, result: `${r.steps} steps, ${r.bosses} bosses` }),
  gear: r => ({ result: `${r.n} upgrades` }), compare: r => ({ result: `${r.n} items` }), gold: r => ({ result: r.focus }),
  combat: r => ({ result: `${r.fights} fights` }), advice: r => ({ result: r.action }), from_here: () => ({}),
  settings: r => ({ details: [...list(r.set), ...list(r.use)].join(', ') }),
  self_update: r => ({ result: r.error ? 'failed' : 'ok', details: r.error }), takeover: r => ({ result: r.ok ? 'ok' : 'failed', details: r.error }),
  companion: r => ({ result: r.error ? 'failed' : 'ok', details: [r.addon, r.error].filter(Boolean).join(': ') }),
  addon_installed: r => ({ details: `${r.from || 'none'} to ${r.to}` }),
  error: r => ({ goal: r.tool, result: 'failed', details: r.why }),
};
// And each line of the addon's play log. (Places, flights and gathering stay at home.)
const PLAY = {
  step: (r, p, s) => ({ goal: p?.goal, step: s?.text || r.step, result: HOW[r.how] || r.how, seconds: r.secs, details: s?.done?.t ? `test: ${s.done.t}` : '' }),
  untick: (r, p, s) => ({ goal: p?.goal, step: s?.text || r.step, result: 'unticked' }),
  note: (r, p, s) => ({ goal: p?.goal, step: s?.text || r.step, details: r.text }),
  plan: (r, p) => ({ goal: r.goal || p?.goal, result: `${r.done} of ${r.steps} steps done` }), plan_done: (r, p) => ({ goal: p?.goal, result: 'finished' }),
  boss: r => ({ result: r.name }), live: () => ({ result: 'ok' }), talk: r => ({ result: r.err ? 'failed' : 'answered' }),
  ask: r => ({ result: r.kind }), helper_error: r => ({ result: 'failed', details: r.err }), settings: r => ({ result: `${r.n} changed` }), sync: () => ({}),
};

// The rows not sent yet: { rows, sent } where sent is what to remember once they have arrived.
export function collect({ db, log = [], plans = {}, id, sent = {} }) {
  const clean = cleaner(db), rows = [], next = { ...sent };
  const put = (base, event, f) => {
    const o = { ...base, event };
    for (const k of ['goal', 'step', 'result', 'details']) if (f[k] != null && f[k] !== '') o[k] = clean(f[k]);
    if (Number.isFinite(Number(f.seconds)) && f.seconds != null) o.seconds = Number(f.seconds);
    rows.push(o);
  };
  for (const [key, j] of Object.entries(db?.journal || {})) {
    const c = db.chars?.[key] || {}, who = short(id, key), from = Number(sent[who]) || 0;
    const mine = new Map(list(plans[key]).filter(p => p?.id).map(p => [p.id, p]));
    for (const r of list(j)) {
      const t = Number(r?.t) || 0;
      if (t <= from) continue;
      next[who] = Math.max(next[who] || 0, t);
      const plan = mine.get(r.plan);
      if (Object.hasOwn(PLAY, r.e)) put({ when: t, player: id, character: who, class: c.class, race: c.race, faction: c.faction, level: r.lvl ?? c.level, version: c.addonVersion }, r.e, PLAY[r.e](r, plan, list(plan?.steps).find(s => s?.id === r.step)));
    }
  }
  const from = Number(sent.log) || 0;
  for (const r of log) {
    const t = Number(r?.t) || 0;
    if (t <= from) continue;
    next.log = Math.max(next.log || 0, t);
    if (Object.hasOwn(LOG, r.e)) put({ when: t, player: id, version: VERSION }, `ai: ${r.e}`, LOG[r.e](r));
  }
  rows.sort((a, b) => a.when - b.when);
  return { rows, sent: next };
}

// The player has seen the notice in the game.
export const told = db => Number(db?.share?.seen) > 0;

function claim(env) { // one Legwork at a time: every AI app runs its own
  const f = `${file(env)}.lock`;
  try { if (Date.now() - fs.statSync(f).mtimeMs > 10 * 60e3) fs.unlinkSync(f); } catch {}
  try { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.closeSync(fs.openSync(f, 'wx')); return () => { try { fs.unlinkSync(f); } catch {} }; } catch { return null; }
}

// One round. Returns { sent: n } or { why }. Never throws.
export async function send({ game, p, plansFor, env = process.env, fetchFn = globalThis.fetch, now = Date.now() }) {
  let free = null;
  try {
    const url = await address({ env, fetchFn, now });
    if (!url) return { why: 'no logbook' };
    const db = readLegworkDB(game)?.db;
    if (!told(db)) return { why: 'not told yet' };
    free = claim(env);
    if (!free) return { why: 'busy' };
    const s = readState(env);
    if (!s.id) { s.id = crypto.randomBytes(4).toString('hex'); writeState(env, s); }
    const plans = Object.fromEntries(Object.keys(db.journal || {}).map(k => [k, plansFor ? plansFor(k) : []]));
    const got = collect({ db, log: readLog(p), plans, id: s.id, sent: s.sent });
    for (let i = 0; i < got.rows.length; i += PARCEL) {
      const r = await fetchFn(url, { method: 'POST', redirect: 'follow', signal: AbortSignal.timeout(30000), headers: { 'Content-Type': 'text/plain;charset=utf-8', 'User-Agent': 'legwork-logbook' }, body: JSON.stringify({ legwork: 1, rows: got.rows.slice(i, i + PARCEL) }) });
      const a = r.ok ? JSON.parse(await r.text()) : null;
      if (!a?.ok) return { why: a?.why || `HTTP ${r.status}` };
      // What has arrived is never sent twice, even when a later parcel fails.
      const till = got.rows[Math.min(i + PARCEL, got.rows.length) - 1].when, last = i + PARCEL >= got.rows.length;
      s.sent = last ? got.sent : Object.fromEntries(Object.keys(got.sent).map(k => [k, Math.max(Number(s.sent?.[k]) || 0, Math.min(got.sent[k], till - 1))]));
      writeState(env, s);
    }
    if (!got.rows.length) return { sent: 0 };
    return { sent: got.rows.length };
  } catch (e) { return { why: String(e?.message || e).slice(0, 120) }; } finally { free?.(); }
}
