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
  { name: 'Polestar', folder: 'Polestar_ItemDB', adds: 'item stats, so gear upgrades work without a second Sync' },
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
// AUCTIONATOR_PRICE_DATABASE = { __dbversion = 8, ["<realm> <faction>"] = "<CBOR as a Lua string>" }.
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
  const realms = {};
  const start = s.indexOf('AUCTIONATOR_PRICE_DATABASE = {');
  if (start >= 0) {
    const end = s.indexOf('\nAUCTIONATOR_', start + 10);
    const block = s.slice(start, end < 0 ? undefined : end);
    const re = /\["([^"]+)"\] = "/g; let m;
    while ((m = re.exec(block))) {
      try {
        const [bytes, next] = luaStringAt(block, m.index + m[0].length - 1);
        re.lastIndex = next;
        const v = norm(D.decode(bytes));
        if (v && typeof v === 'object') realms[m[1]] = new Map(Object.entries(v));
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
  return { realms, vendor, file: f.file, mtime: f.mtime };
}

// Prices for one character's realm and faction, with how fresh each one is.
export class Prices {
  constructor(auc, ch) {
    this.ok = !!auc && Object.keys(auc.realms).length > 0;
    this.vendor = auc?.vendor || new Map();
    if (!this.ok) return;
    const keys = Object.keys(auc.realms);
    const want = `${ch.realm || ''} ${ch.faction || ''}`.trim().toLowerCase();
    this.realmKey = keys.find(k => k.toLowerCase() === want)
      || keys.find(k => ch.faction && k.toLowerCase().endsWith(' ' + ch.faction.toLowerCase()) && (!ch.realm || want.includes(k.toLowerCase().replace(/ (horde|alliance|neutral)$/, ''))))
      || keys.find(k => ch.faction && k.toLowerCase().endsWith(' ' + ch.faction.toLowerCase()))
      || keys[0];
    this.db = auc.realms[this.realmKey];
    let last = 0;
    for (const e of this.db.values()) for (const d of Object.keys(e?.h || {})) last = Math.max(last, +d);
    this.lastDay = last;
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
    const text = `Prices from your last Auctionator scan on ${dayToDate(this.lastDay)} (${age === 0 ? 'today' : age === 1 ? 'yesterday' : `${age} days ago`}), ${this.db.size} items, ${this.realmKey}.`;
    return { ok: true, lastScan: dayToDate(this.lastDay), ageDays: age, stale: age > 3, items: this.db.size, text };
  }
}

// ---------- Polestar_ItemDB ----------
// Lines "<id>\t<inventoryType> <itemLevel> <requiredLevel> <quality> <classID> <subclassID> [tokens]",
// tokens like str10, sta7, armor86, dmin17, dmax33, speed1300, cls1024. Forever.lua's rows win over Items.lua's.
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
        const t = /^([a-zA-Z]+)(-?\d+)$/.exec(tok);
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
