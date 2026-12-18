// Plans live in Interface/AddOns/Legwork_Inbox/Inbox.lua, an addon file the game reloads on /reload.
// A copy goes to WTF/Legwork-plans.json too, so reinstalling the addon can never lose them.
import fs from 'fs';
import path from 'path';
import { parseAssignments, toLua } from './lua.mjs';
import { VERSION } from './version.mjs';

// What the addon shows about versions: the connector's own, and the newest on GitHub when known.
export const meta = { latest: null, url: null, app: null };

const TOC = `## Interface: 16001
## Title: Legwork Inbox
## Notes: Plans written by the Legwork Claude connector. Managed by the connector; you never need to edit it.
## Version: 0.1.0

Inbox.lua
`;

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

// Creates Legwork_Inbox if it's missing. Returns true when it had to (the game needs one restart to see it).
export function ensureInboxAddon(p) {
  let created = false;
  if (!fs.existsSync(p.inboxDir)) { fs.mkdirSync(p.inboxDir, { recursive: true }); created = true; }
  const toc = path.join(p.inboxDir, 'Legwork_Inbox.toc');
  if (!fs.existsSync(toc)) { fs.writeFileSync(toc, TOC, 'utf8'); created = true; }
  return created;
}

function writeLua(p, inbox) {
  const tmp = p.inbox + '.tmp';
  fs.writeFileSync(tmp, '-- Written by the Legwork connector. Loaded by the game on /reload.\nLegwork_Inbox = ' + toLua(inbox) + '\n', 'utf8');
  fs.renameSync(tmp, p.inbox);
}

export function writeInbox(p, inbox) {
  const created = ensureInboxAddon(p);
  inbox.version = 1; inbox.written = Math.floor(Date.now() / 1000);
  const app = meta.app || inbox.legwork?.app; // the AI app's name, so the game can say "in Claude"
  inbox.legwork = { connector: VERSION, latest: meta.latest || undefined, url: meta.latest ? meta.url : undefined, app: app || undefined };
  writeLua(p, inbox);
  try {
    fs.mkdirSync(path.dirname(p.mirror), { recursive: true });
    fs.writeFileSync(p.mirror + '.tmp', JSON.stringify(inbox), 'utf8');
    fs.renameSync(p.mirror + '.tmp', p.mirror);
  } catch {}
  return { created };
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
