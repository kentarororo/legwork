// Unpacks the addons Legwork comes with into <folder>/Interface/AddOns, for the tests that want a real game folder.
//   node tools/scripts/unpack-kit.mjs <folder>
import fs from 'fs';
import path from 'path';
import { unzip } from '../../connector/src/selfupdate.mjs';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');
const out = process.argv[2];
if (!out) { console.error('Which folder?'); process.exit(1); }
const addons = path.join(out, 'Interface', 'AddOns');
fs.mkdirSync(addons, { recursive: true });
fs.mkdirSync(path.join(out, 'WTF', 'Account'), { recursive: true }); // what makes it a game folder
for (const c of Object.values(JSON.parse(fs.readFileSync(path.join(root, 'connector', 'companions.json'), 'utf8')))) {
  const files = c.parts ? Array.from({ length: c.parts }, (_, i) => `${c.file}.part${i + 1}`) : [c.file];
  unzip(Buffer.concat(files.map(f => fs.readFileSync(path.join(root, 'dist', f)))), addons);
}
console.log(fs.readdirSync(addons).join(' '));
