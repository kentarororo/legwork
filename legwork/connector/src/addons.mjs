// Other addons Legwork builds on when the player has them. Everything is read from the player's own
// install at runtime; none of their code or data is copied into Legwork.
//   Auctionator   prices from the player's own auction house scans (gold plans)
//   Polestar      item stats and gear sources (Polestar_ItemDB), for gear upgrades without a second Sync
//   RestedXP      flight times (see extras.mjs)
import fs from 'fs';
import path from 'path';
import { Decoder } from 'cbor-x';

export const OPTIONAL = [
  { name: 'Auctionator', folder: 'Auctionator', adds: 'auction prices for gold, farming and profession plans' },
  { name: 'Polestar', folder: 'Polestar_ItemDB', adds: 'item stats, so gear upgrades work without a second loading screen' },
  { name: 'RestedXP', folder: 'RXPGuides', adds: 'real flight times for travel steps' },
];

export function addonStatus(addonsDir) {
  return OPTIONAL.map(a => ({ ...a, installed: fs.existsSync(path.join(addonsDir, a.folder)) }));
}

// Polestar the guide addon itself (its .toc), with its version: Legwork hands guides to it from 0.15.
export function polestarStatus(addonsDir) {
  let toc; try { toc = fs.readFileSync(path.join(addonsDir, 'Polestar', 'Polestar.toc'), 'utf8'); } catch { return null; }
  const version = (/^##\s*Version:\s*(.+)$/m.exec(toc) || [])[1]?.trim() || '?';
  return { version };
}

// ---------- Auctionator ----------
// AUCTIONATOR_PRICE_DATABASE = { __dbversion = 8, ["<realm> <faction>"] = "<CBOR as a Lua string>" }, or
// since its big-realm change ["<realm> <faction>"] = { "<CBOR>", "<CBOR>", ..., serialized = true }: the
// items split over several strings, each a whole table of its own (#5).
// Each entry: { m = newest lowest price, h = { [day] = high }, l = { [day] = low }, a = { [day] = seen } },
// keyed by item id (or "gr:<id>:<suffix>" for random-suffix gear). Days count from 1 Jan 2020.
const DAY0 = Date.UTC(2020, 0, 1);
export const dayToDate = d => new Date(DAY0 + d * 864e5).toISOString().slice(0, 10);
export const today = () => Math.floor((Date.now() - DAY0) / 864e5);

function luaStringAt(str, i) { // str[i] is the opening quote; returns [bytes, index after the closing quote]
  const out = []; i++;
  const esc = { n: 10, r: 13, t: 9, '\\': 92, '"': 34, "'": 39, a: 7, b: 8, f: 12, v: 11, '\n': 10 };
  while (i < str.length) {
    const c = str[i];
    if (c === '"') return [Buffer.from(out), i + 1];
    if (c === '\\') {
      const n = str[i + 1];
      if (n >= '0' && n <= '9') { let j = i + 1, d = ''; while (j < str.length && d.length < 3 && str[j] >= '0' && str[j] <= '9') d += str[j++]; out.push(+d & 255); i = j; continue; }
      out.push(esc[n] ?? n.charCodeAt(0)); i += 2; continue;
    }
    out.push(c.charCodeAt(0) & 255); i++;
  }
  throw new Error('unterminated string');
}

const td = new TextDecoder('latin1');
const norm = v => {
  if (v instanceof Map) { const o = {}; for (const [k, x] of v) o[k instanceof Uint8Array ? td.decode(k) : String(k)] = norm(x); return o; }
  if (v instanceof Uint8Array) return td.decode(v);
  if (Array.isArray(v)) return v.map(norm);
  if (typeof v === 'bigint') return Number(v);
  return v;
};
const D = new Decoder({ mapsAsObjects: false, useRecords: false });

// Every string in the Lua table that opens at str[i], but not the keys: [strings, index after the table].
function stringsIn(str, i) {
  const out = []; let depth = 0;
  while (i < str.length) {
    const c = str[i];
    if (c === '"') { const [b, next] = luaStringAt(str, i); if (str[i - 1] !== '[') out.push(b); i = next; continue; }
    if (c === '-' && str[i + 1] === '-') { const nl = str.indexOf('\n', i); i = nl < 0 ? str.length : nl; continue; }
    if (c === '{') depth++;
    else if (c === '}' && --depth === 0) return [out, i + 1];
    i++;
  }
  return [out, i];
}

// The entries of a CBOR map that was cut off: everything before the cut. [Map, how many are missing]
function decodeCut(buf) {
  let i = 0;
  const need = n => { if (i + n > buf.length) throw new RangeError('cut off'); };
  const head = () => {
    need(1); const b = buf[i++], major = b >> 5, a = b & 31;
    if (a < 24) return [major, a, a];
    if (a === 31) return [major, a, -1];
    const n = 1 << (a - 24); if (n > 8) throw new Error('not CBOR');
    need(n); const at = i; i += n;
    if (major === 7) return [7, a, n === 4 ? buf.readFloatBE(at) : n === 8 ? buf.readDoubleBE(at) : 0];
    return [major, a, n === 8 ? Number(buf.readBigUInt64BE(at)) : buf.readUIntBE(at, n)];
  };
  const more = (left) => { if (left >= 0) return left > 0; need(1); if (buf[i] === 0xff) { i++; return false; } return true; };
  const value = () => {
    const [major, a, n] = head();
    if (major === 0) return n;
    if (major === 1) return -1 - n;
    if (major === 2 || major === 3) { if (n < 0) throw new Error('not CBOR'); need(n); const b = buf.subarray(i, i + n); i += n; return td.decode(b); }
    if (major === 4) { const o = []; for (let k = n; more(k); k--) o.push(value()); return o; }
    if (major === 5) { const o = {}; for (let k = n; more(k); k--) { const key = value(); o[key] = value(); } return o; }
    if (major === 6) return value();
    return a === 20 ? false : a === 21 ? true : a >= 25 ? n : null;
  };
  const [major, , count] = head();
  if (major !== 5) throw new Error('not a table');
  const out = {}; let got = 0;
  try { for (let k = count; more(k); k--) { const key = value(); out[key] = value(); got++; } } catch (e) { if (!(e instanceof RangeError)) throw e; }
  return [out, count >= 0 ? count - got : 0];
}

function readPart(bytes) {
  try { const v = norm(D.decode(bytes)); return v && typeof v === 'object' ? [v, 0] : [{}, 0]; } catch {}
  try { return decodeCut(bytes); } catch { return null; }
}

function auctionatorFile(gameDir) {
  const acc = path.join(gameDir, 'WTF', 'Account');
  let best = null;
  let accounts = []; try { accounts = fs.readdirSync(acc); } catch {}
  for (const a of accounts) {
    const f = path.join(acc, a, 'SavedVariables', 'Auctionator.lua');
    try { const st = fs.statSync(f); if (!best || st.mtimeMs > best.mtime) best = { file: f, mtime: st.mtimeMs }; } catch {}
  }
  return best;
}

// Returns { realms: { key: Map(itemKey -> entry) }, vendor: Map(itemKey -> copper), file, mtime } or null.
export function loadAuctionator(gameDir) {
  const f = auctionatorFile(gameDir);
  if (!f) return null;
  const s = fs.readFileSync(f.file).toString('latin1');
  const realms = {}; let unread = 0, missing = 0; // parts, and items in a part that was cut off
  const start = s.indexOf('AUCTIONATOR_PRICE_DATABASE = {');
  if (start >= 0) {
    const end = s.indexOf('\nAUCTIONATOR_', start + 10);
    const block = s.slice(start, end < 0 ? undefined : end);
    const re = /\["([^"]+)"\] = (["{])/g; let m;
    re.lastIndex = block.indexOf('{') + 1;
    while ((m = re.exec(block))) {
      try {
        const at = m.index + m[0].length - 1;
        const [parts, next] = m[2] === '"' ? (([b, n]) => [[b], n])(luaStringAt(block, at)) : stringsIn(block, at);
        re.lastIndex = next;
        const items = new Map();
        for (const bytes of parts) {
          const got = readPart(bytes);
          if (!got) { unread++; continue; }
          for (const [k, v] of Object.entries(got[0])) if (v && typeof v === 'object') items.set(k, v);
          missing += got[1];
        }
        if (items.size) realms[m[1]] = items;
      } catch {}
    }
  }
  const vendor = new Map();
  const vs = s.indexOf('AUCTIONATOR_VENDOR_PRICE_CACHE = {');
  if (vs >= 0) {
    const ve = s.indexOf('\n}', vs);
    const re = /\["([^"]+)"\] = (\d+)/g; re.lastIndex = vs; let m;
    while ((m = re.exec(s)) && m.index < ve) vendor.set(m[1], +m[2]);
  }
  return { realms, vendor, file: f.file, mtime: f.mtime, unread, missing };
}

function newestDay(items) {
  let last = 0;
  for (const e of items.values()) for (const d of Object.keys(e?.h || {})) last = Math.max(last, +d);
  return last;
}

// Prices for one character's realm and faction, with how fresh each one is.
export class Prices {
  constructor(auc, ch) {
    this.ok = !!auc && Object.keys(auc.realms).length > 0;
    this.vendor = auc?.vendor || new Map();
    this.partial = auc && (auc.unread || auc.missing) ? ` Part of the price file couldn't be read (${[auc.unread ? `${auc.unread} block${auc.unread > 1 ? 's' : ''}` : '', auc.missing ? `${auc.missing} items` : ''].filter(Boolean).join(', ')}), so some items may have no price.` : '';
    if (!this.ok) return;
    const keys = Object.keys(auc.realms);
    const want = `${ch.realm || ''} ${ch.faction || ''}`.trim().toLowerCase();
    this.realmKey = keys.find(k => k.toLowerCase() === want)
      || keys.find(k => ch.faction && k.toLowerCase().endsWith(' ' + ch.faction.toLowerCase()) && (!ch.realm || want.includes(k.toLowerCase().replace(/ (horde|alliance|neutral)$/, ''))))
      // Forever keeps one price list per ruleset ("PvP Horde"), which no snapshot names: the newest scan wins.
      || keys.filter(k => ch.faction && k.toLowerCase().endsWith(' ' + ch.faction.toLowerCase())).map(k => [k, newestDay(auc.realms[k])]).sort((a, b) => b[1] - a[1])[0]?.[0]
      || keys[0];
    this.db = auc.realms[this.realmKey];
    this.lastDay = newestDay(this.db);
  }
  // { price (copper), day (last seen), seen (how many were up that day), ageDays } or null
  get(itemId) {
    if (!this.ok) return null;
    const e = this.db.get(String(itemId));
    if (!e || !e.m) return null;
    const days = Object.keys(e.h || {}).map(Number);
    const day = days.length ? Math.max(...days) : this.lastDay;
    const seen = e.a?.[day] ?? e.a?.[String(day)] ?? null;
    return { price: e.m, day, seen, ageDays: Math.max(0, today() - day) };
  }
  vendorPrice(itemId) { return this.vendor.get(String(itemId)) ?? null; }
  freshness() {
    if (!this.ok) return { ok: false, text: 'No Auctionator prices found. Install Auctionator and do a full scan at an auction house.' };
    const age = Math.max(0, today() - this.lastDay);
    const text = `Prices from your last Auctionator scan on ${dayToDate(this.lastDay)} (${age === 0 ? 'today' : age === 1 ? 'yesterday' : `${age} days ago`}), ${this.db.size} items, ${this.realmKey}.${this.partial}`;
    return { ok: true, lastScan: dayToDate(this.lastDay), ageDays: age, stale: age > 3, items: this.db.size, text };
  }
}

// ---------- Polestar_ItemDB ----------
// Lines "<id>\t<inventoryType> <itemLevel> <requiredLevel> <quality> <classID> <subclassID> [tokens]",
// tokens like str10, sta7, armor86, dmin17, dmax33, speed1300, cls1024, hit1.5 (hit and crit in percent). Forever.lua's rows win over Items.lua's.
// Its src rows "q<quest> | d<npc>x<pct*10>z<zone> | c<spell>p<profession>s<skill>" give drop chances.
export function loadPolestarItems(addonsDir) {
  const dir = path.join(addonsDir, 'Polestar_ItemDB');
  const items = new Map(); const drops = new Map();
  let read = 0;
  for (const f of ['Items.lua', 'Forever.lua']) {
    let text = ''; try { text = fs.readFileSync(path.join(dir, f), 'utf8'); read++; } catch { continue; }
    const levelling = text.indexOf('DB.RegisterLevelingChunks(');
    const statPart = levelling >= 0 ? text.slice(0, levelling) : text;
    for (const line of statPart.split('\n')) {
      const m = /^(\d+)\t(\d+) (\d+) (\d+) (\d+) (\d+) (\d+)(.*)$/.exec(line);
      if (!m) continue;
      const st = {};
      for (const tok of m[8].trim().split(/\s+/)) {
        const t = /^([a-zA-Z]+)(-?\d+(?:\.\d+)?)$/.exec(tok);
        if (t) st[t[1]] = +t[2];
      }
      const { cls, uniq, skill, skillRank, ...stats } = st;
      items.set(+m[1], { inv: +m[2], il: +m[3], req: +m[4], q: +m[5], cls: +m[6], sub: +m[7], st: stats, classMask: cls || 0 });
    }
    if (levelling >= 0) {
      const a = text.indexOf('src = {', levelling), b = text.indexOf('quests = {', a);
      if (a >= 0) for (const line of text.slice(a, b < 0 ? undefined : b).split('\n')) {
        const m = /^(\d+)\t(.*)$/.exec(line);
        if (!m) continue;
        for (const d of m[2].matchAll(/\bd(\d+)x(\d+)z\d+/g)) {
          if (!drops.has(+m[1])) drops.set(+m[1], new Map());
          drops.get(+m[1]).set(+d[1], +d[2] / 10);
        }
      }
    }
  }
  return read ? { items, drops, size: items.size } : null;
}
