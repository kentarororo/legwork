// Plans without a loading screen. The game reads an addon's files from disk at the moment it loads that addon,
// and an addon marked LoadOnDemand is loaded only when another one asks. So the connector keeps a copy of the
// newest inbox in small addons (Legwork_Live1 to 40); "Load my plan" and every answer to a question asked in the game
// load the next one and show what is new (addon/Legwork/Live.lua, Chat.lua). Each loads once until a loading screen. A new folder is only seen after the game restarts once.
import fs from 'fs';
import path from 'path';
import { VERSION } from './version.mjs';

export const SLOTS = 40;
export const slotName = i => `Legwork_Live${i}`;
const EMPTY = '-- Written by the Legwork connector. Nothing in it yet.\nLegwork_Live = nil\n';
const toc = i => `## Interface: 16001, 16002
## Title: Legwork live slot ${i}
## Notes: Lets Legwork show a new plan without a loading screen. Leave it on. Managed by the connector.
## Category: Legwork
## Group: Legwork
## LoadOnDemand: 1
## Dependencies: Legwork
## Version: ${VERSION}

Live.lua
`;

// Makes the ones that are missing. Returns true when the game needs one restart to see them.
export function ensureSlots(addonsDir) {
  let created = false;
  for (let i = 1; i <= SLOTS; i++) {
    const dir = path.join(addonsDir, slotName(i));
    if (!fs.existsSync(dir)) { fs.mkdirSync(dir, { recursive: true }); created = true; }
    const t = path.join(dir, `${slotName(i)}.toc`), f = path.join(dir, 'Live.lua');
    let old = null; try { old = fs.readFileSync(t, 'utf8'); } catch {}
    if (old !== toc(i)) fs.writeFileSync(t, toc(i), 'utf8');
    if (!fs.existsSync(f)) fs.writeFileSync(f, EMPTY, 'utf8');
  }
  return created;
}

// The same inbox the game reads at a loading screen. Extra: a slot that can't be written loses nothing.
export function writeSlots(addonsDir, lua, rename = fs.renameSync) {
  let n = 0;
  for (let i = 1; i <= SLOTS; i++) {
    const dir = path.join(addonsDir, slotName(i));
    if (!fs.existsSync(dir)) continue;
    const f = path.join(dir, 'Live.lua');
    try {
      fs.writeFileSync(f + `.${process.pid}.tmp`, `-- Written by the Legwork connector. Loaded by the game when you press Load my plan.\nLegwork_Live = ${lua}\n`, 'utf8');
      rename(f + `.${process.pid}.tmp`, f); n++;
    } catch { try { fs.unlinkSync(f + `.${process.pid}.tmp`); } catch {} }
  }
  return n;
}

// How it went in game so far, in words for doctor.
export function liveSays(db) {
  const v = db?.live;
  if (!v || typeof v !== 'object') return 'not tried in game yet';
  if (v.off) return 'switched itself off: the game handed out an old copy twice, so plans load with a loading screen. A new test (doctor with test: "live") switches it on again.';
  if (v.ok) return `works: ${v.ok} plan load${v.ok === 1 ? '' : 's'} without a loading screen${v.wait != null ? ` (the last one ${v.wait} seconds after it was made)` : ''}`;
  return v.failed ? `the game refused to load a slot ${v.failed} time${v.failed === 1 ? '' : 's'}, so plans load with a loading screen` : 'not tried with something new yet';
}
