// Shared test helpers (not a test file itself).
import fs from 'fs';
import path from 'path';
import { Encoder } from 'cbor-x';
import { today } from '../src/addons.mjs';

// Auctionator writes its price table as CBOR inside a Lua string, with byte-string keys.
export function writeAuctionator(game, realmKey, prices, vendor = {}) {
  const day = today();
  const m = new Map();
  for (const [id, p] of Object.entries(prices)) {
    const e = new Map([[Buffer.from('m'), p.price], [Buffer.from('h'), new Map([[day - (p.age || 0), p.price]])], [Buffer.from('a'), new Map([[day - (p.age || 0), p.seen ?? 10]])]]);
    m.set(Buffer.from(String(id)), e);
  }
  const bytes = new Encoder({ mapsAsObjects: false, useRecords: false }).encode(m);
  let lit = '';
  for (const b of bytes) lit += b >= 32 && b < 127 && b !== 34 && b !== 92 ? String.fromCharCode(b) : `\\${b}`;
  const sv = path.join(game, 'WTF', 'Account', 'TEST', 'SavedVariables');
  fs.mkdirSync(sv, { recursive: true });
  const vend = Object.entries(vendor).map(([id, c]) => `["${id}"] = ${c},`).join('\n');
  fs.writeFileSync(path.join(sv, 'Auctionator.lua'), `AUCTIONATOR_PRICE_DATABASE = {\n["__dbversion"] = 8,\n["${realmKey}"] = "${lit}",\n}\nAUCTIONATOR_VENDOR_PRICE_CACHE = {\n${vend}\n}\n`, 'latin1');
}

