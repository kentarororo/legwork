// A new version takes over while the AI app stays open. The new copy's server.mjs is loaded into this same
// program and gets the open line to the app (stdin and stdout); the old one goes quiet. If the new copy doesn't
// start, the old one takes the line back. So after an update there is no AI app to restart, only the game.
import fs from 'fs';
import os from 'os';
import path from 'path';
import { pathToFileURL } from 'url';
import { newer } from './version.mjs';

const MARK = '__legworkHandover';
export const canTake = dir => fs.existsSync(path.join(dir, 'src', 'handover.mjs'));

// o: dir (the new copy), server and transport (the open line), quiet(on) stops or restarts this copy's own work,
// busy() -> true while an answer is being made, connect() opens the line again for this copy.
// -> { ok } or { error }
export async function handOver({ dir, server, transport, busy, quiet, connect, wait = 500, tries = 1200 }) {
  if (!canTake(dir)) return { error: 'that version needs a restart' };
  const half = () => (transport()._readBuffer?._buffer?.length || 0) > 0; // half a message has come in
  for (let i = 0; busy() || half(); i++) { if (i >= tries) return { error: 'still busy' }; await new Promise(r => setTimeout(r, wait)); }
  const client = server.server.getClientVersion(), capabilities = server.server.getClientCapabilities();
  const awake = setInterval(() => {}, 1000);
  quiet(true);
  try {
    await server.close();
    globalThis[MARK] = { client, capabilities };
    await import(pathToFileURL(path.join(dir, 'server.mjs')).href);
    return { ok: true };
  } catch (e) {
    try { await connect(); } finally { quiet(false); }
    return { error: String(e?.message || e).slice(0, 200) };
  } finally { delete globalThis[MARK]; clearInterval(awake); }
}
// The new copy's side: what the app said about itself when it connected. Call it once the line is open.
export function takeOver(server) {
  const was = globalThis[MARK];
  if (!was) return false;
  server.server._clientVersion = was.client; server.server._clientCapabilities = was.capabilities;
  server.server.oninitialized?.();
  try { server.sendToolListChanged(); server.sendPromptListChanged(); } catch {}
  return true;
}

// Two Legworks in Claude (an early build next to this one) answer over each other with different data.
export function extensionFolders(env = process.env, home = os.homedir()) {
  const local = env.LOCALAPPDATA ? path.join(env.LOCALAPPDATA, 'Packages') : null, out = [path.join(home, 'Library', 'Application Support', 'Claude', 'Claude Extensions')];
  if (env.APPDATA) out.push(path.join(env.APPDATA, 'Claude', 'Claude Extensions'));
  try { if (local) for (const n of fs.readdirSync(local)) if (/^Claude_/i.test(n)) out.push(path.join(local, n, 'LocalCache', 'Roaming', 'Claude', 'Claude Extensions')); } catch {}
  return out;
}
export function hasExtension(folders = extensionFolders()) {
  for (const f of folders) {
    let names = []; try { names = fs.readdirSync(f); } catch {}
    for (const n of names) try { const m = JSON.parse(fs.readFileSync(path.join(f, n, 'manifest.json'), 'utf8')); if (/legwork/i.test(`${m.name} ${m.display_name || ''}`)) return true; } catch {}
  }
  return false;
}
// -> the older copies: [{ name, version }]
export function olderCopies(folders = extensionFolders()) {
  const all = new Map();
  for (const f of folders) {
    let names = []; try { names = fs.readdirSync(f); } catch {}
    for (const n of names) {
      try {
        const m = JSON.parse(fs.readFileSync(path.join(f, n, 'manifest.json'), 'utf8'));
        if (/legwork/i.test(`${m.name} ${m.display_name || ''}`)) all.set(n, { name: m.display_name || m.name, version: String(m.version || '0') });
      } catch {}
    }
  }
  return [...all.values()].sort((a, b) => (newer(a.version, b.version) ? -1 : 1)).slice(1);
}
