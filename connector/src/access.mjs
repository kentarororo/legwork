// Can Legwork reach the game? It needs two yeses from the player: the World of Warcraft folder (read the
// character, write the addons and plans) and its own tools in the AI app. An app can say no to either
// without telling anyone, so Legwork tests the folder itself and says exactly what to switch on.
// It only ever asks: it never changes a permission for the player.
import fs from 'fs';
import path from 'path';
import { homeDir } from './selfupdate.mjs';
import { cleanSetting, defaultWowPaths, findGameDir } from './character.mjs';

const DENIED = new Set(['EPERM', 'EACCES', 'EROFS', 'EBUSY']);

// Writes, reads back and removes a tiny file of Legwork's own. Null when that works, else the error code.
// Windows' ransomware protection can answer "no such file" for a folder that is there: that is a no too.
export function probe(dir) {
  const f = path.join(dir, `.legwork-access-test-${process.pid}`);
  try {
    fs.writeFileSync(f, 'ok');
    const same = fs.readFileSync(f, 'utf8') === 'ok';
    fs.unlinkSync(f);
    return same ? null : 'EPERM';
  } catch (e) {
    try { fs.unlinkSync(f); } catch {}
    return e.code || 'EPERM';
  }
}
const isDir = d => { try { return fs.statSync(d).isDirectory(); } catch { return false; } };
// Null when the folder can be listed, or isn't there.
function listProblem(d) { try { fs.readdirSync(d); return null; } catch (e) { return DENIED.has(e.code) ? e.code : null; } }
// The folder itself, or the closest one above it that exists (AddOns and WTF appear on the first start).
function existing(dir, stop) { let d = dir; while (!isDir(d) && d !== stop && path.dirname(d) !== d) d = path.dirname(d); return d; }

// Finds the Forever folder without making anything: { game }, or { blocked, code } for a folder that
// can't be opened, or { wow } for a World of Warcraft folder without Forever in it, or {}.
export function locate(wowPath, { platform = process.platform, defaults, list = listProblem } = {}) {
  let blocked = null, wow = null;
  for (const c of [cleanSetting(wowPath), ...(defaults || defaultWowPaths(platform))].filter(Boolean)) {
    const p = path.resolve(c);
    if (!isDir(p)) continue;
    const no = list(p);
    if (no) { blocked = blocked || { blocked: p, code: no }; continue; }
    try { return { game: findGameDir(p, { defaults: [] }) }; } catch {}
    for (const d of [p, path.join(p, '_forever_'), path.dirname(p), path.dirname(path.dirname(p))]) {
      if (/forever/i.test(path.basename(d)) && isDir(d)) return { game: d };
    }
    if (/world of warcraft/i.test(p) || isDir(path.join(p, 'Data'))) wow = wow || p;
  }
  return blocked || (wow ? { wow } : {});
}

// { ok, why: 'ready' | 'blocked' | 'noforever' | 'nogame', game, where, code, program }
export function checkAccess(wowPath, { platform = process.platform, defaults, test = probe, list = listProblem, program = process.execPath } = {}) {
  const at = locate(wowPath, { platform, defaults, list });
  const base = { ok: false, platform, program };
  if (at.blocked) return { ...base, why: 'blocked', where: at.blocked, code: at.code };
  if (!at.game) return { ...base, why: at.wow ? 'noforever' : 'nogame', where: at.wow };
  const game = at.game;
  const addons = path.join(game, 'Interface', 'AddOns');
  // Legwork's own folders too: one made by another user or program can be closed while AddOns is open.
  const own = [path.join(addons, 'Legwork'), path.join(addons, 'Legwork_Inbox')].filter(isDir);
  for (const dir of [addons, path.join(game, 'WTF'), ...own]) {
    const d = existing(dir, game);
    const code = list(d) || test(d);
    if (code) return { ...base, why: 'blocked', game, where: d, code };
  }
  const saves = path.join(game, 'WTF', 'Account');
  if (list(saves)) return { ...base, why: 'blocked', game, where: saves, code: list(saves) };
  return { ...base, ok: true, why: 'ready', game };
}

// ---------- what Legwork remembers: the folder the player named in chat, and which apps got the first-time note ----------
const stateFile = env => path.join(homeDir(env), 'access.json');
export function readState(env = process.env) { try { const s = JSON.parse(fs.readFileSync(stateFile(env), 'utf8')); return s && typeof s === 'object' ? s : {}; } catch { return {}; } }
function writeState(s, env) { try { fs.mkdirSync(homeDir(env), { recursive: true }); fs.writeFileSync(stateFile(env), JSON.stringify(s, null, 1)); return true; } catch { return false; } }
// The folder named in chat counts until the player changes the app's own setting.
export function savedFolder(setting = '', env = process.env) { const s = readState(env); return s.folder && (s.setting || '') === setting ? s.folder : ''; }
export function saveFolder(folder, setting = '', env = process.env) { return writeState({ ...readState(env), folder, setting }, env); }
export function greeted(app, env = process.env) { return !!readState(env).greeted?.[app]; }
export function markGreeted(app, env = process.env) { const s = readState(env); return writeState({ ...s, greeted: { ...s.greeted, [app]: Math.floor(Date.now() / 1000) } }, env); }

// ---------- the words ----------
// Which app is this? From the name it gives when it connects.
export function appOf(clientName = '') {
  const n = String(clientName);
  if (/claude.?code/i.test(n)) return 'Claude Code';
  return [[/claude/i, 'Claude'], [/chatgpt|openai/i, 'ChatGPT'], [/codex/i, 'Codex'], [/antigravity/i, 'Antigravity'], [/gemini/i, 'Gemini CLI'], [/cursor/i, 'Cursor'], [/vs ?code|visual studio|copilot/i, 'VS Code'], [/devin|windsurf|cascade/i, 'Devin'], [/lm.?studio/i, 'LM Studio']].find(([re]) => re.test(n))?.[1] || '';
}

// How the player stops the app from asking before every Legwork step.
export function allowTools(app) {
  switch (app) {
    case 'Claude': return 'When Claude asks to use a Legwork tool, choose "Always allow", not "Allow once". To do them all in one go: Customize > Connectors > Legwork, and set its tools to "Always allow".';
    case 'Claude Code': return 'When Claude Code asks to use a Legwork tool, choose the answer that says not to ask again.';
    case 'Codex':
    case 'ChatGPT': return `When ${app} asks to run a Legwork tool, allow it, and pick the choice that remembers it if there is one. To stop the asking for good: run Legwork's install line again and answer yes when it asks about its tools.`;
    case 'Gemini CLI': return 'When Gemini asks to run a Legwork tool, choose the answer that always allows this server.';
    case 'Cursor': return 'When Cursor asks to run a Legwork tool, add it to the allowlist. The setting is under Settings > Agents > Approvals & Execution.';
    case 'VS Code': return 'When VS Code asks to start or trust the Legwork server, say yes. When it asks to run a Legwork tool, open the menu next to Allow and choose to always allow this server\'s tools.';
    default: return `When ${app || 'your AI app'} asks to use a Legwork tool, choose the answer that always allows it, not the one that allows it once.`;
  }
}

const setFolder = app => (app === 'Claude'
  ? 'Tell me the folder here in chat, or pick it in Claude: Settings > Extensions > Legwork > World of Warcraft folder.'
  : 'Tell me the folder here in chat.');

// The steps that open the game folder, in plain words.
export function folderSteps(a, app = '') {
  const name = app || 'your AI app';
  const mac = a.platform === 'darwin', win = a.platform === 'win32';
  if (a.why === 'nogame') {
    return [
      `Find the folder: in Battle.net, open World of Warcraft: Forever, click the cog next to Play, then ${win ? '"Show in Explorer"' : mac ? '"Show in Finder"' : '"Show in folder"'}.`,
      setFolder(app),
    ];
  }
  if (a.why === 'noforever') {
    return [
      `${a.where} is a World of Warcraft folder, but WoW Forever isn't in it. If Forever isn't installed yet, install it in Battle.net first.`,
      `If it's somewhere else: ${setFolder(app)}`,
    ];
  }
  const prog = a.program ? path.basename(a.program.replace(/\\/g, '/')) : '';
  if (win) {
    return [
      `If Windows showed "Protected folder access blocked": open Windows Security > Virus & threat protection > Manage ransomware protection > Allow an app through Controlled folder access > Add an allowed app > Recently blocked apps, and pick ${prog || name}. Leave the protection itself on.`,
      `If not: in Explorer, right-click the World of Warcraft folder > Properties > Security > Edit, pick your own user name and tick Modify, then OK.`,
      `Close the game and restart ${name} if it still says no.`,
    ];
  }
  if (mac) {
    // EACCES is the folder's own sharing setting; EPERM is macOS keeping the app out.
    const share = 'In Finder, click the World of Warcraft folder once, press Command-I, and under Sharing & Permissions set your own name to "Read & Write" (click the lock first; "Apply to enclosed items" is in the three-dot menu).';
    const privacy = `Open System Settings > Privacy & Security > Files & Folders and switch on what's listed under ${name}. If macOS asks whether ${name} may access the folder, click Allow.`;
    return [...(a.code === 'EACCES' ? [share, privacy] : [privacy, share]), `Quit and reopen ${name} if it still says no.`];
  }
  return [`Make ${a.where} writable for your own user, then restart ${name}.`];
}

// What the AI should say to the player, word for word if it likes. Empty when the folder is fine.
export function askText(a, app = '') {
  if (a.ok) return '';
  const head = a.why === 'blocked'
    ? `Legwork found your game but isn't allowed to ${a.game ? 'save into' : 'open'} its folder (${a.where}), so nothing reaches the game yet.`
    : a.why === 'noforever' ? 'Legwork can\'t find WoW Forever yet.' : 'Legwork can\'t find your World of Warcraft folder yet.';
  return `${head}\n${folderSteps(a, app).map((s, i) => `${i + 1}. ${s}`).join('\n')}\nThen say "done" and I'll check again.`;
}

export const NO_SCREEN = 'Legwork needs only its own tools. It never needs screen control ("computer use"), and the AI app itself doesn\'t need the game folder.';
