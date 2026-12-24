// Shared test helpers (not a test file itself).
import fs from 'fs';
import path from 'path';
import { Encoder } from 'cbor-x';
import { today } from '../src/addons.mjs';

// Auctionator writes its price table as CBOR inside a Lua string, with byte-string keys.
// parts > 1: the newer layout, a table of strings that each hold a share of the items. cut: how many
// bytes to drop from the end of the last one.
export function writeAuctionator(game, realmKey, prices, vendor = {}, { parts = 1, cut = 0 } = {}) {
  const day = today();
  const maps = Array.from({ length: parts }, () => new Map());
  Object.entries(prices).forEach(([id, p], i) => {
    const e = new Map([[Buffer.from('m'), p.price], [Buffer.from('h'), new Map([[day - (p.age || 0), p.price]])], [Buffer.from('a'), new Map([[day - (p.age || 0), p.seen ?? 10]])]]);
    maps[i % parts].set(Buffer.from(String(id)), e);
  });
  const lits = maps.map((m, i) => {
    let bytes = new Encoder({ mapsAsObjects: false, useRecords: false }).encode(m);
    if (cut && i === parts - 1) bytes = bytes.subarray(0, bytes.length - cut);
    let lit = '';
    for (const b of bytes) lit += b >= 32 && b < 127 && b !== 34 && b !== 92 ? String.fromCharCode(b) : `\\${String(b).padStart(3, '0')}`;
    return lit;
  });
  const sv = path.join(game, 'WTF', 'Account', 'TEST', 'SavedVariables');
  fs.mkdirSync(sv, { recursive: true });
  const vend = Object.entries(vendor).map(([id, c]) => `["${id}"] = ${c},`).join('\n');
  const body = parts === 1 ? `"${lits[0]}"` : `{\n${lits.map((l, i) => `"${l}", -- [${i + 1}]`).join('\n')}\n["serialized"] = true,\n}`;
  fs.writeFileSync(path.join(sv, 'Auctionator.lua'), `AUCTIONATOR_PRICE_DATABASE = {\n["__dbversion"] = 8,\n["${realmKey}"] = ${body},\n}\nAUCTIONATOR_VENDOR_PRICE_CACHE = {\n${vend}\n}\n`, 'latin1');
}
