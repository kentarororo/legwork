// One-step setup for every AI app. The installer (tools/installer/, or the install line: install.sh / install.ps1
// at the repo root) unpacks legwork.mcpb into Legwork's own folder and runs `node start.mjs setup`, which:
//   1. puts the Legwork addon and the Legwork_Inbox folder into the game's AddOns folder;
//   2. adds Legwork to every AI app it finds on this computer, or to the ones the player ticked (--apps):
//      Claude desktop, Codex and ChatGPT desktop (which share one file), Antigravity, Cursor, VS Code, Devin,
//      LM Studio. Each points at this copy with the full path to Node, so apps started from the dock (which
//      don't see the terminal's PATH) still find it. An older Legwork under another name goes. An older extension
//      in Claude is taken out when Claude is closed (--claude-closed), else it stays and nothing is added next to it;
//   3. prints what it did, and the two lines to paste into any app it couldn't set up.
// Running it again is how Legwork updates: the folder is replaced, the app entries already point at it.
// It only ever adds or replaces the "legwork" entry, keeps a .legwork-backup of each file it changes,
// and leaves a file it can't read (comments in JSON, say) alone.
import fs from 'fs';
import os from 'os';
import path from 'path';
import { findForeverDir, paths, cleanSetting, notUsed } from './character.mjs';
import { checkAccess, folderSteps, allowTools, NO_SCREEN } from './access.mjs';
import { installCompanions, freshList } from './companions.mjs';
import { ensureInboxAddon, installAddon } from './inbox.mjs';
import { ensureSlots } from './live.mjs';
import { extensionFolders } from './handover.mjs';
import { findExtensions, takeOut, oldNames, dropOldTables } from './oldcopies.mjs';
import { findClaude, run as runAI } from './claude.mjs';
import { VERSION } from './version.mjs';

const NAME = 'legwork';

const CODEX = 'Codex and ChatGPT desktop'; // they share ~/.codex/config.toml
// Where each app keeps its MCP servers. `dir` (or one of them) must exist, which says the app is installed,
// for Legwork to be added. Devin is what Windsurf is called now; it has kept its file in three places.
export function appTargets(home = os.homedir(), platform = process.platform, env = process.env) {
  const appData = env.APPDATA || path.join(home, 'AppData', 'Roaming');
  const code = platform === 'win32' ? path.join(appData, 'Code', 'User')
    : platform === 'darwin' ? path.join(home, 'Library', 'Application Support', 'Code', 'User')
    : path.join(env.XDG_CONFIG_HOME || path.join(home, '.config'), 'Code', 'User');
  const devin = platform === 'win32' ? path.join(appData, 'devin') : path.join(env.XDG_CONFIG_HOME || path.join(home, '.config'), 'devin');
  const claude = platform === 'win32' ? path.join(appData, 'Claude')
    : platform === 'darwin' ? path.join(home, 'Library', 'Application Support', 'Claude')
    : path.join(env.XDG_CONFIG_HOME || path.join(home, '.config'), 'Claude');
  // Claude from the Microsoft Store or its newer installer sees its own copy of AppData, inside its package.
  const packages = path.join(env.LOCALAPPDATA || path.join(home, 'AppData', 'Local'), 'Packages'), inPackage = [];
  if (platform === 'win32') try { for (const n of fs.readdirSync(packages)) if (/^Claude_/i.test(n)) inPackage.push(path.join(packages, n)); } catch {}
  const claudeAt = (dir, folder) => ({ id: 'claude', app: 'Claude', dir, file: path.join(folder, 'claude_desktop_config.json'), kind: 'json', key: 'mcpServers' });
  return [
    ...inPackage.map(d => claudeAt(d, path.join(d, 'LocalCache', 'Roaming', 'Claude'))),
    claudeAt(claude, claude),
    { id: 'chatgpt', app: CODEX, dir: path.join(home, '.codex'), file: path.join(home, '.codex', 'config.toml'), kind: 'codex' },
    { id: 'gemini', app: 'Antigravity', dir: ['antigravity', 'antigravity-cli', 'config'].map(d => path.join(home, '.gemini', d)), file: path.join(home, '.gemini', 'config', 'mcp_config.json'), kind: 'json', key: 'mcpServers' },
    // Closed to normal accounts since June 2026: only kept working where it is already in use.
    { id: 'gemini', app: 'Gemini CLI', dir: path.join(home, '.gemini', 'settings.json'), file: path.join(home, '.gemini', 'settings.json'), kind: 'json', key: 'mcpServers' },
    { id: 'cursor', app: 'Cursor', dir: path.join(home, '.cursor'), file: path.join(home, '.cursor', 'mcp.json'), kind: 'json', key: 'mcpServers' },
    { id: 'vscode', app: 'VS Code', dir: code, file: path.join(code, 'mcp.json'), kind: 'json', key: 'servers', type: true },
    { id: 'devin', app: 'Devin', dir: devin, file: path.join(devin, 'mcp_config.json'), kind: 'json', key: 'mcpServers' },
    { id: 'devin', app: 'Devin', dir: path.join(home, '.codeium'), file: path.join(home, '.codeium', 'mcp_config.json'), kind: 'json', key: 'mcpServers' },
    { id: 'devin', app: 'Devin', dir: path.join(home, '.codeium', 'windsurf'), file: path.join(home, '.codeium', 'windsurf', 'mcp_config.json'), kind: 'json', key: 'mcpServers' },
    { id: 'lmstudio', app: 'LM Studio', dir: path.join(home, '.lmstudio'), file: path.join(home, '.lmstudio', 'mcp.json'), kind: 'json', key: 'mcpServers' },
  ];
}

// The apps to set up: those found here, or the ones the player ticked. A ticked app that isn't found yet (just
// installed, never opened) gets its file at its usual place, ready for its first start.
export function pickTargets(targets, picked = null) {
  const here = targets.filter(t => [].concat(t.dir).some(d => fs.existsSync(d)));
  if (!picked) return here;
  return [...here.filter(t => picked.includes(t.id)), ...picked.filter(id => !here.some(t => t.id === id)).map(id => targets.filter(t => t.id === id)[id === 'claude' ? targets.filter(t => t.id === id).length - 1 : 0]).filter(Boolean)];
}

function backup(file) {
  try { if (fs.existsSync(file)) fs.copyFileSync(file, `${file}.legwork-backup`); } catch {}
}

// JSON apps: { <key>: { legwork: { command, args, env? } } }. VS Code also wants type: "stdio".
export function addToJson(file, key, entry, { type = false, allow } = {}) {
  let doc = {};
  if (fs.existsSync(file)) {
    const text = fs.readFileSync(file, 'utf8').replace(/^\ufeff/, ''); // Notepad likes to put a mark in front
    if (text.trim()) {
      try { doc = JSON.parse(text); } catch { return { skipped: `couldn't read ${file} (it may have comments); add Legwork by hand` }; }
    }
  }
  if (typeof doc !== 'object' || Array.isArray(doc) || doc === null) return { skipped: `${file} isn't a settings object` };
  const servers = doc[key] && typeof doc[key] === 'object' ? doc[key] : {};
  const old = servers[NAME] && typeof servers[NAME] === 'object' && !Array.isArray(servers[NAME]) ? servers[NAME] : null;
  const before = JSON.stringify(old), gone = oldNames(servers, NAME);
  for (const n of gone) delete servers[n];
  // What the player chose for Legwork in that app (always allow, switched off...) stays as it is.
  const { command, args, env, type: t, ...kept } = old || {};
  servers[NAME] = { ...(type ? { type: 'stdio' } : {}), ...entry, ...(!entry.env && env ? { env } : {}), ...kept, ...(allow || {}) };
  if (JSON.stringify(servers[NAME]) === before && !gone.length) return { same: true };
  doc[key] = servers;
  backup(file);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(doc, null, 2) + '\n');
  return { ...(before === 'null' ? { added: true } : { updated: true }), ...(gone.length ? { gone } : {}) };
}

const tomlStr = s => JSON.stringify(String(s)); // a TOML basic string is JSON-compatible for these paths
// Codex: a [mcp_servers.legwork] table in ~/.codex/config.toml. Replaces Legwork's own table only.
// The player's own choices in it (tools always allowed, timeouts...) are kept. allow: they said yes, when
// the installer asked, to Legwork's tools running without a question each time.
export function addToCodex(file, entry, { allow = false } = {}) {
  let text = ''; try { text = fs.readFileSync(file, 'utf8'); } catch {}
  const { text: clean, old: gone } = dropOldTables(text, NAME);
  const lines = clean.split(/\r?\n/);
  const out = [], own = [], sub = []; let into = out, open = false;
  for (const l of lines) {
    const h = open ? null : /^\s*\[([^\]]+)\]\s*$/.exec(l);
    if (h) {
      const t = h[1].trim();
      into = t === `mcp_servers.${NAME}` ? own : t === `mcp_servers.${NAME}.env` && entry.env ? null : t.startsWith(`mcp_servers.${NAME}.`) ? sub : out;
      if (into === own) continue;
    }
    if (into === own) {
      // command, args and env are Legwork's to set (a list may run over several lines); the rest is the player's.
      if (open) { open = !/\]\s*(#.*)?$/.test(l); continue; }
      const k = /^\s*(command|args|env)\s*=\s*(.*)$/.exec(l);
      if (k && k[1] === 'env' && !entry.env) { into.push(l); continue; } // a game folder set earlier stays
      if (k) { open = k[1] === 'args' && k[2].startsWith('[') && !/\]\s*(#.*)?$/.test(k[2]); continue; }
      if (allow && /^\s*default_tools_approval_mode\s*=/.test(l)) continue;
      if (!l.trim()) continue;
    }
    if (into) into.push(l);
  }
  while (sub.length && sub[sub.length - 1].trim() === '') sub.pop();
  while (out.length && out[out.length - 1].trim() === '') out.pop();
  const block = [`[mcp_servers.${NAME}]`, `command = ${tomlStr(entry.command)}`, `args = [${entry.args.map(tomlStr).join(', ')}]`];
  if (entry.env && Object.keys(entry.env).length) {
    block.push(`env = { ${Object.entries(entry.env).map(([k, v]) => `${k} = ${tomlStr(v)}`).join(', ')} }`);
  }
  if (allow) block.push('default_tools_approval_mode = "approve"');
  block.push(...own);
  if (sub.length) block.push('', ...sub);
  const next = (out.length ? out.join('\n') + '\n\n' : '') + block.join('\n') + '\n';
  if (next === text) return { same: true };
  backup(file);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, next);
  return { ...(/\[mcp_servers\.legwork\]/.test(text) ? { updated: true } : { added: true }), ...(gone.length ? { gone } : {}) };
}

// Takes Legwork's own entry out again (Windows: Settings > Apps > Legwork > Uninstall). Nothing else changes.
export function removeFromJson(file, key) {
  let doc; try { doc = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return false; }
  if (!doc?.[key]?.[NAME]) return false;
  delete doc[key][NAME];
  backup(file);
  fs.writeFileSync(file, JSON.stringify(doc, null, 2) + '\n');
  return true;
}
export function removeFromCodex(file) {
  let text; try { text = fs.readFileSync(file, 'utf8'); } catch { return false; }
  let mine = false;
  const kept = text.split(/\r?\n/).filter(l => {
    const h = /^\s*\[([^\]]+)\]\s*$/.exec(l);
    if (h) mine = h[1].trim() === `mcp_servers.${NAME}` || h[1].trim().startsWith(`mcp_servers.${NAME}.`);
    return !mine;
  }).join('\n');
  if (kept === text.replace(/\r\n/g, '\n')) return false;
  backup(file);
  fs.writeFileSync(file, kept);
  return true;
}
// Both the extension and the installer's entry in Claude (someone dragged the file in later).
export function doubled({ home = os.homedir(), platform = process.platform, env = process.env } = {}) {
  if (!findExtensions(extensionFolders(env, home)).length) return false;
  return appTargets(home, platform, env).some(t => { try { return t.id === 'claude' && !!JSON.parse(fs.readFileSync(t.file, 'utf8')).mcpServers?.[NAME]; } catch { return false; } });
}
export function remove({ home = os.homedir(), platform = process.platform, env = process.env } = {}) {
  const out = [];
  for (const t of appTargets(home, platform, env)) {
    try { if (t.kind === 'codex' ? removeFromCodex(t.file) : removeFromJson(t.file, t.key)) out.push(t.app); } catch {}
  }
  return [...new Set(out)];
}

export function setup({ appDir, node = process.execPath, wowPath = '', home = os.homedir(), platform = process.platform, env = process.env, allowTools: allow = false, picked = null, claudeClosed = false } = {}) {
  const lines = [];
  const say = s => lines.push(s);
  const start = path.join(appDir, 'start.mjs');
  const extensions = findExtensions(extensionFolders(env, home));
  // The game folder the player gave Claude's extension moves along with it.
  const wow = cleanSetting(wowPath || env.LEGWORK_WOW_PATH || '') || (claudeClosed && extensions.map(x => cleanSetting(x.wow)).find(w => w && fs.existsSync(w))) || '';
  const entry = { command: node, args: [start], ...(wow ? { env: { LEGWORK_WOW_PATH: wow } } : {}) };
  say(`Legwork ${VERSION} is in ${appDir}`);

  // 1. The addon.
  let game = null;
  const access = checkAccess(wow, { platform, program: node });
  if (access.ok) try { game = findForeverDir(wow, { platform }); } catch {}
  if (game) {
    try {
      const p = paths(game);
      ensureInboxAddon(p);
      try { ensureSlots(p.addons); } catch {} // the game only sees new folders when it starts
      const a = installAddon(p, path.join(appDir, 'addon'));
      say(a.skipped ? `Game: found ${game}. Addon left as it is (${a.skipped}).` : `Game: found ${game}. Legwork addon ${a.to || VERSION} is in its AddOns folder.`);
    } catch (e) { say(`Game: found ${game}, but couldn't put the addon in (${e.message || e}).`); }
  } else if (access.why !== 'blocked') {
    say(platform === 'win32'
      ? 'Game: WoW Forever not found in the usual places. Run these two lines with your own folder: $env:LEGWORK_WOW_PATH = "D:\\Games\\World of Warcraft"  and then the install line again. Or tell your AI app where it is.'
      : 'Game: WoW Forever not found in the usual places. Run this again with your own folder at the end: | sh -s -- --wow "/path/to/World of Warcraft". Or tell your AI app where it is.');
  }
  // Allowed to save there? If not, this is what the player has to switch on, now rather than later.
  if (access.why === 'blocked') {
    say('');
    say(`ACTION NEEDED: Legwork isn't allowed to ${access.game ? 'save into' : 'open'} ${access.where} (${access.code}).`);
    folderSteps(access, 'your terminal app and your AI app').forEach((x, i) => say(`  ${i + 1}. ${x}`));
    say('  Then run the install line again.');
  }

  // 2. The AI apps.
  const done = [];
  for (const t of pickTargets(appTargets(home, platform, env), picked)) {
    if (t.id === 'claude' && extensions.length && !claudeClosed) { // twice in one app would mix up their answers
      if (!done.includes(t.app)) { done.push(t.app); say(`Claude: Legwork is already there as an extension (${extensions.map(x => x.version).join(' and ')}), left as it is because Claude is open. To replace it, quit Claude completely and run this again.`); }
      continue;
    }
    let r;
    try { r = t.kind === 'codex' ? addToCodex(t.file, entry, { allow }) : addToJson(t.file, t.key, entry, { type: t.type, allow: allow && t.app === 'Gemini CLI' ? { trust: true } : undefined }); }
    catch (e) { r = { skipped: String(e.message || e).slice(0, 120) }; }
    if (r.skipped) say(`${t.app}: not set up, ${r.skipped}.`);
    else { if (!done.includes(t.app)) done.push(t.app); say(`${t.app}: Legwork ${r.same ? 'already set up' : r.updated ? 'updated' : 'added'}${r.gone ? `, and an older one taken out ("${r.gone.join('", "')}")` : ''} (${t.file}).`); }
  }
  // The new entry is in: now the old extension can go. If it can't, the entry goes again, so there is still only one.
  if (claudeClosed && extensions.length && done.includes('Claude')) {
    const keepIn = path.join(path.dirname(appDir), 'old-claude-extension');
    try { for (const x of extensions) { takeOut(x, keepIn); say(`Claude: the old Legwork extension (${x.version}) is taken out. A copy is in ${keepIn}.`); } }
    catch (e) {
      for (const t of appTargets(home, platform, env)) if (t.id === 'claude') removeFromJson(t.file, t.key);
      say(`Claude: couldn't take the old Legwork extension out (${e.message || e}), so it stays the one Claude uses. To replace it: in Claude, Settings > Extensions, uninstall Legwork, then run this again.`);
    }
  }

  // 3. Anything else: the two values to paste, also saved to a file.
  const json = { mcpServers: { [NAME]: entry } };
  const snippet = path.join(path.dirname(appDir), 'legwork-mcp.json');
  try { fs.writeFileSync(snippet, JSON.stringify(json, null, 2) + '\n'); } catch {}
  say('');
  say(done.length ? `Set up in: ${done.join(', ')}. Quit ${done.length > 1 ? 'those apps' : 'it'} completely and open ${done.length > 1 ? 'them' : 'it'} again so ${done.length > 1 ? 'they load' : 'it loads'} Legwork.` : 'No AI app found to set up by itself.');
  say(done.includes(CODEX) ? 'Any other app that takes MCP servers (STDIO):' : 'Any other app that takes MCP servers (ChatGPT desktop: Settings > MCP servers > Add server > STDIO):');
  say(`  Command:   ${node}`);
  say(`  Argument:  ${start}`);
  say(`  (Same thing as JSON: ${snippet})`);
  const q = a => (/[\s"']/.test(a) ? JSON.stringify(a) : a);
  say(`Claude Code: claude mcp add --scope user ${NAME} -- ${[entry.command, ...entry.args].map(q).join(' ')}`);
  say('');
  say('Say yes once, so your AI app doesn\'t stop at every step:');
  for (const app of done) say(allow && [CODEX, 'Gemini CLI'].includes(app) ? `  ${app}: done, Legwork's tools run without asking (you said yes).` : `  ${app}: ${allowTools(app === CODEX ? 'Codex' : app)}`);
  for (const app of ['ChatGPT', 'Claude Code'].filter(x => !(x === 'ChatGPT' && done.includes(CODEX)))) say(`  ${app}: ${allowTools(app)}`);
  say(`  ${NO_SCREEN}`);
  return { lines, game, apps: done, entry, access };
}

// Claude Code keeps its list in one big file of its own (~/.claude.json), so its own command changes it. Only when
// the player ticked it in the installer.
export async function addToClaudeCode(entry, { bin = findClaude(), home = os.homedir(), run = runClaude } = {}) {
  if (!bin) return "Claude Code: not found, so Legwork isn't in it yet.";
  let servers = {}; try { servers = JSON.parse(fs.readFileSync(path.join(home, '.claude.json'), 'utf8')).mcpServers || {}; } catch {}
  const gone = oldNames(servers, NAME);
  for (const n of [...gone, ...(servers[NAME] ? [NAME] : [])]) await run(bin, ['mcp', 'remove', '--scope', 'user', n]);
  const ok = await run(bin, ['mcp', 'add', '--scope', 'user', NAME, '--', entry.command, ...entry.args]);
  return ok ? `Claude Code: Legwork added${gone.length ? `, and an older one taken out ("${gone.join('", "')}")` : ''}.` : "Claude Code: couldn't add Legwork by itself.";
}
const runClaude = async (bin, args) => (await runAI(bin, args, { timeout: 60000 })).code === 0;

const NEXT = 'Done. Now quit WoW if it is running and start it. Pick what you want on Legwork\'s Setup tab, which opens by itself (later: the orc icon by the minimap), then click Guides and Load my plan.';

// `node start.mjs setup [--wow <folder>] [--node <path>] [--apps claude,chatgpt,gemini,cursor,vscode,devin,lmstudio] [--allow-tools] [--claude-closed]`
// `node start.mjs setup --remove` takes Legwork's entry out of every AI app.
export async function runSetup(argv, appDir) {
  const opt = (k) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : undefined; };
  if (argv.includes('--remove')) {
    const gone = remove(), bin = findClaude();
    try { if (bin && JSON.parse(fs.readFileSync(path.join(os.homedir(), '.claude.json'), 'utf8')).mcpServers?.[NAME] && await runClaude(bin, ['mcp', 'remove', '--scope', 'user', NAME])) gone.push('Claude Code'); } catch {}
    process.stdout.write(gone.length ? `Legwork is out of: ${gone.join(', ')}.\n` : 'Legwork was in no AI app.\n');
    return null;
  }
  const r = setup({ appDir, node: opt('--node') || process.env.LEGWORK_NODE || process.execPath, wowPath: opt('--wow') || '', allowTools: argv.includes('--allow-tools'), picked: opt('--apps') ? opt('--apps').split(',').map(x => x.trim()).filter(Boolean) : null, claudeClosed: argv.includes('--claude-closed') });
  process.stdout.write(r.lines.join('\n') + '\n');
  if ((opt('--apps') || '').split(',').includes('claude-code')) process.stdout.write(`${await addToClaudeCode(r.entry)}\n`);
  // The addons Legwork comes with that the player doesn't have yet: the three it needs (QuestieDB,
  // OneForAll, Polestar) and its partners (Dungeon Maps, LFG Forever, PathLab, TacoTip).
  if (r.game) {
    const manifest = await freshList(appDir, { force: true });
    if (Object.keys(manifest).length) process.stdout.write('Addons Legwork comes with: checking (about 285 MB on a first install)...\n');
    const got = await installCompanions(paths(r.game).addons, { manifest, localDir: path.join(appDir, 'companions'), skip: notUsed(r.game) });
    for (const [k, x] of Object.entries(got)) {
      const name = manifest[k].name || k;
      process.stdout.write(x.installed ? (x.from ? `  ${name}: updated from ${x.from} to ${x.installed}.\n` : `  ${name} ${x.installed}: installed into the game's AddOns folder.\n`)
        : x.blocked ? `  ${name}: the folder with that name is made for another version of WoW, so it was left alone. If you delete it, Legwork installs the right one.\n`
        : x.present ? `  ${name}: already installed (${x.present}).\n`
        : x.notUsed ? `  ${name}: skipped (you set it to Not used in Legwork's Settings).\n`
        : x.off ? `  ${name}: skipped (switched off).\n`
        : `  ${name}: couldn't install it (${x.error}). Get it from ${manifest[k].page || 'CurseForge'}.\n`);
    }
    r.companions = got;
    process.stdout.write(`\n${NEXT}\n`);
  }
  return r;
}
