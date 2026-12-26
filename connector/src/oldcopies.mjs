// Older Legworks in the player's AI apps: an extension in Claude, or a second entry under another name in any app.
// Two of them answer over each other, so the installer leaves one. Only what is Legwork's own is touched, and
// nothing is thrown away: an extension moves to Legwork's own folder.
import fs from 'fs';
import path from 'path';
import { extensionFolders } from './handover.mjs';

const read = f => JSON.parse(fs.readFileSync(f, 'utf8').replace(/^\ufeff/, ''));
export const ours = m => String(m?.name || '').toLowerCase() === 'legwork';

// -> [{ id, version, dir, claude (Claude's own folder), wow }]
export function findExtensions(folders = extensionFolders()) {
  const out = [];
  for (const f of folders) {
    let names = []; try { names = fs.readdirSync(f); } catch {}
    for (const id of names) {
      const dir = path.join(f, id), claude = path.dirname(f); let m, wow = '';
      try { m = read(path.join(dir, 'manifest.json')); } catch { continue; }
      if (!ours(m)) continue;
      try { wow = String(read(path.join(claude, 'Claude Extensions Settings', `${id}.json`)).userConfig?.wow_path || ''); } catch {}
      out.push({ id, version: String(m.version || '?'), dir, claude, wow });
    }
  }
  return out;
}

const move = (from, to) => {
  fs.rmSync(to, { recursive: true, force: true });
  fs.mkdirSync(path.dirname(to), { recursive: true });
  try { fs.renameSync(from, to); } catch (e) { if (e.code !== 'EXDEV') throw e; fs.cpSync(from, to, { recursive: true }); fs.rmSync(from, { recursive: true, force: true }); }
};
// Takes one extension out of Claude, as its Uninstall button does: the folder, its settings, and its line in the
// list of what is installed. Only while Claude is closed, for it keeps that list in memory. All or nothing.
export function takeOut(x, keepIn) {
  const list = path.join(x.claude, 'extensions-installations.json'), settings = path.join(x.claude, 'Claude Extensions Settings', `${x.id}.json`);
  const kept = path.join(keepIn, x.id);
  let text = null, doc;
  if (fs.existsSync(list)) { text = fs.readFileSync(list, 'utf8'); doc = read(list); } // can't be read: nothing is touched
  move(x.dir, kept);
  try {
    if (doc) {
      for (const at of [doc, ...Object.values(doc)]) {
        if (Array.isArray(at)) { for (let i = at.length; i--;) if (at[i] === x.id || at[i]?.id === x.id) at.splice(i, 1); } else if (at && typeof at === 'object') delete at[x.id];
      }
      fs.copyFileSync(list, path.join(keepIn, 'extensions-installations.json'));
      fs.writeFileSync(list, JSON.stringify(doc, null, 2));
    }
    if (fs.existsSync(settings)) move(settings, path.join(keepIn, `${x.id}.settings.json`));
  } catch (e) {
    move(kept, x.dir);
    if (text !== null) try { fs.writeFileSync(list, text); } catch {}
    throw e;
  }
  return kept;
}

// Is this entry in an app's list a Legwork, whatever it was called? { command, args }
export const isLegwork = (name, entry) => /^legwork(\s+for\s+wow(\s+forever)?)?$/i.test(String(name).trim())
  || [].concat(entry?.args || []).some(a => /legwork[^\\/]*[\\/](.*[\\/])?(start|server)\.mjs$/i.test(String(a)));
export const oldNames = (servers, keep) => Object.keys(servers || {}).filter(n => n !== keep && isLegwork(n, servers[n]));

// The same for Codex's config.toml: every table of an older Legwork under another name goes.
export function dropOldTables(text, keep) {
  const head = l => { const m = /^\s*\[\s*mcp_servers\.(?:"([^"]+)"|'([^']+)'|([^.\]\s]+))/.exec(l); return m ? m[1] ?? m[2] ?? m[3] : null; };
  const own = {}; let at = null;
  const lines = text.split(/\r?\n/);
  for (const l of lines) { if (/^\s*\[/.test(l) && /\]\s*(#.*)?$/.test(l) && !/^\s*\["/.test(l)) at = head(l); if (at !== null) (own[at] ??= []).push(l); }
  const old = Object.keys(own).filter(n => n !== keep && isLegwork(n, { args: [...own[n].join('\n').matchAll(/"((?:[^"\\]|\\.)*)"|'([^']*)'/g)].map(m => (m[1] ?? m[2]).replace(/\\\\/g, '\\')) }));
  if (!old.length) return { text, old };
  at = null;
  return { old, text: lines.filter(l => { if (/^\s*\[/.test(l) && /\]\s*(#.*)?$/.test(l) && !/^\s*\["/.test(l)) at = head(l); return at === null || !old.includes(at); }).join('\n') };
}
