// Plans live in Interface/AddOns/Legwork_Inbox/Inbox.lua, an addon file the game reloads on /reload.
// A copy goes to WTF/Legwork-plans.json too, so reinstalling the addon can never lose them.
import fs from 'fs';
import path from 'path';
import { newer } from './version.mjs';
import { parseAssignments, toLua } from './lua.mjs';
import { VERSION } from './version.mjs';
import { writeSlots } from './live.mjs';

// What the addon shows about versions: the connector's own, and the newest on GitHub when known.
export const meta = { latest: null, url: null, app: null, addonUpdated: null, ready: null, installed: null };

// The inbox addon's .toc. Catalog.lua is listed now (an empty placeholder) so the guide catalogue can
// arrive later without another game restart: the game only picks up files a .toc listed at startup.
const TOC = `## Interface: 16001, 16002
## Title: Legwork Inbox
## Notes: Plans written by the Legwork connector. Managed by the connector; you never need to edit it.
## Version: ${VERSION}

Inbox.lua
Catalog.lua
`;
const CATALOG = '-- Written by the Legwork connector. Guides you can pick in game, filled in by a later version.\n';

// Windows can refuse a rename for a moment while the game or a virus scanner has the file open.
function renameRetry(from, to) {
  for (let i = 0; ; i++) {
    try { fs.renameSync(from, to); return; } catch (e) {
      if (i >= 3 || !['EPERM', 'EBUSY', 'EACCES'].includes(e.code)) { try { fs.unlinkSync(from); } catch {} throw e; }
      const until = Date.now() + 100; while (Date.now() < until) { /* wait 100 ms */ }
    }
  }
}

function hasPlans(inbox) {
  const p = inbox?.plans;
  return !!p && typeof p === 'object' && Object.values(p).some(v => (Array.isArray(v) ? v : Object.values(v || {})).length);
}

export function readInboxFile(p) {
  try { const v = parseAssignments(fs.readFileSync(p.inbox, 'utf8')).Legwork_Inbox; return v && typeof v === 'object' ? v : null; } catch { return null; }
}
export function readMirror(p) {
  try { return JSON.parse(fs.readFileSync(p.mirror, 'utf8')); } catch { return null; }
}

// Creates Legwork_Inbox if it's missing, and rewrites its .toc when it differs (an older connector's
// .toc doesn't list Catalog.lua). Returns true when the game needs one restart to see the change.
export function ensureInboxAddon(p) {
  let created = false;
  if (!fs.existsSync(p.inboxDir)) { fs.mkdirSync(p.inboxDir, { recursive: true }); created = true; }
  const toc = path.join(p.inboxDir, 'Legwork_Inbox.toc');
  let old = null; try { old = fs.readFileSync(toc, 'utf8'); } catch {}
  if (old !== TOC) {
    fs.writeFileSync(toc, TOC, 'utf8');
    const files = l => (l || '').split(/\r?\n/).filter(x => x && !x.startsWith('#')).join('|');
    if (files(old) !== files(TOC)) created = true;
  }
  const cat = path.join(p.inboxDir, 'Catalog.lua');
  if (!fs.existsSync(cat)) fs.writeFileSync(cat, CATALOG, 'utf8');
  return created;
}

function writeLua(p, inbox) {
  // Its own name for each process: several AI apps can write in the same moment.
  const tmp = p.inbox + `.${process.pid}.tmp`;
  const lua = toLua(inbox);
  fs.writeFileSync(tmp, '-- Written by the Legwork connector. Loaded by the game on /reload.\nLegwork_Inbox = ' + lua + '\n', 'utf8');
  renameRetry(tmp, p.inbox);
  writeSlots(path.dirname(p.inboxDir), lua, renameRetry); // and for the button that needs no loading screen
}

export function writeInbox(p, inbox) {
  const created = ensureInboxAddon(p);
  inbox.version = 1; inbox.written = Math.floor(Date.now() / 1000);
  const app = meta.app || inbox.legwork?.app; // the AI app's name, so the game can say "in Claude"
  inbox.legwork = { connector: VERSION, latest: meta.latest || undefined, url: meta.latest ? meta.url : undefined, app: app || undefined,
    addonUpdated: meta.addonUpdated || inbox.legwork?.addonUpdated || undefined,
    ready: meta.ready || undefined, // a newer connector is downloaded and runs next time the app starts
    kit: meta.kit || inbox.legwork?.kit || undefined, // where each addon Legwork comes with stands (kitState), for the Setup tab
    logbook: meta.logbook || undefined, // there is a place for play logs: the game says so, once (Share.lua)
    installed: meta.installed || undefined }; // partner addons the connector put in: the game says to restart until they load
  writeLua(p, inbox);
  try {
    fs.mkdirSync(path.dirname(p.mirror), { recursive: true });
    fs.writeFileSync(p.mirror + `.${process.pid}.tmp`, JSON.stringify(inbox), 'utf8');
    renameRetry(p.mirror + `.${process.pid}.tmp`, p.mirror);
  } catch {}
  return { created };
}

// An older Legwork (the copy in an extension, before it hands over; another AI app) writes the inbox as it knows it
// and drops what came later. True when what is in there now has to be written again by this one.
export function outdated(p) {
  const l = readInboxFile(p)?.legwork;
  return !!l && (newer(VERSION, l.connector || '0') || (!!meta.logbook && !l.logbook && !newer(l.connector || '0', VERSION)));
}

// Call it every so often: puts the inbox right when it changed and is outdated. An older one can write at any moment, also
// between the look and the note that it was looked at. So the note is of the file as it was before the look, and after
// writing itself it looks once more.
export function settler(p, { write = writeInbox } = {}) {
  let seen = null;
  const stamp = () => { try { const t = fs.statSync(p.inbox); return `${t.mtimeMs}:${t.size}`; } catch { return null; } };
  return () => {
    try {
      const now = stamp();
      if (now === seen) return;
      if (outdated(p)) { write(p, readInbox(p).inbox); seen = null; } else seen = now;
    } catch {}
  };
}

// Reads the plans; if the inbox lost them (say, an addon reinstall) but the backup has them, puts them back.
export function readInbox(p) {
  const inbox = readInboxFile(p);
  if (hasPlans(inbox)) return { inbox };
  const mirror = readMirror(p);
  if (hasPlans(mirror)) {
    const { created } = writeInbox(p, mirror);
    return { inbox: mirror, restored: true, created };
  }
  return { inbox: inbox || { plans: {} } };
}

// An empty Lua table reads back as [], so normalise plans to an object keyed by character.
export function plansOf(inbox, key) {
  inbox.plans = inbox.plans && typeof inbox.plans === 'object' && !Array.isArray(inbox.plans) ? inbox.plans : {};
  const v = inbox.plans[key];
  return Array.isArray(v) ? v : Object.values(v || {});
}

// The game's Legwork folder is addon/Legwork of a git checkout, through a link.
function isCheckout(dir) {
  try { if (!fs.lstatSync(dir).isSymbolicLink()) return false; const real = fs.realpathSync(dir); return ['../..', '../../..'].some(up => fs.existsSync(path.join(real, up, '.git'))); } catch { return false; }
}

// Installs or updates the Legwork addon folder from the copy inside the extension, so the player never
// has to replace folders by hand (or ends up with an old addon next to a new connector).
// Only ever touches Interface/AddOns/Legwork; plans live in Legwork_Inbox and are never written here.
export function installAddon(p, bundledDir) {
  if (process.env.LEGWORK_NO_ADDON_INSTALL) return { skipped: 'LEGWORK_NO_ADDON_INSTALL is set' };
  const src = path.join(bundledDir, 'Legwork');
  let bundled; try { bundled = /^## Version:\s*(.+)$/m.exec(fs.readFileSync(path.join(src, 'Legwork.toc'), 'utf8'))[1].trim(); } catch { return { skipped: 'no addon in this build' }; }
  // Someone working on Legwork links the folder to their own copy of the code: never write into that.
  if (isCheckout(p.legwork)) return { skipped: "it is linked to somebody's own copy of the code" };
  let toc = ''; try { toc = fs.readFileSync(path.join(p.legwork, 'Legwork.toc'), 'utf8'); } catch {}
  // Installed by CurseForge, Wago or WoWInterface: their app keeps it up to date, so hands off.
  if (/^##\s*X-(Curse-Project-ID|Wago-ID|WoWI-ID):/mi.test(toc)) return { skipped: 'installed by an addon manager' };
  let installed = null; try { installed = /^## Version:\s*(.+)$/m.exec(toc)[1].trim(); } catch {}
  if (installed && !newer(bundled, installed)) return { installed, upToDate: true };
  const before = new Set(); try { for (const f of fs.readdirSync(p.legwork)) before.add(f); } catch {}
  fs.mkdirSync(p.legwork, { recursive: true });
  const files = fs.readdirSync(src).filter(f => !f.startsWith('.'));
  for (const f of files) fs.cpSync(path.join(src, f), path.join(p.legwork, f), { recursive: true, force: true });
  const newFiles = !installed || files.some(f => !before.has(f));
  return { from: installed || undefined, to: bundled, updated: true, restart: newFiles };
}
