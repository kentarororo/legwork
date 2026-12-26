// Who answers a question typed in the game: the player's own Claude, ChatGPT or Gemini, each through its maker's own
// program on this computer, signed in with the player's own account or plan. Never an API key.
//   Claude   Claude Code (claude.mjs)
//   ChatGPT  Codex, `codex exec`
//   Gemini   Google's Antigravity CLI, `agy` without a window. Google's terms allow running that program, unmodified,
//            from another tool; Legwork never touches its sign-in.
// Each gets Legwork's tools (localmcp.mjs) and web search, and nothing else on the computer.
// Where the programs are found, and the arguments that keep them to a plain chat, follow Forever AI Companion
// (MIT, (c) 2026 lucasmenares; see THIRD_PARTY.md).
import fs from 'fs';
import os from 'os';
import path from 'path';
import * as claude from './claude.mjs';
import { failure, isFile, kids, LATE, onPath, run, WIN } from './claude.mjs';

const given = v => { const s = String(v || '').trim(); return s && !s.includes('${') ? s : ''; };
const stamp = () => `${process.pid}-${Date.now()}`;
const tidy = files => { for (const f of files) try { fs.rmSync(f, { recursive: true, force: true }); } catch {} };
const lastWords = r => String(r.err || r.out || `it stopped (${r.code})`).trim().split('\n').filter(l => !/^warning/i.test(l)).slice(-2).join(' ').slice(0, 220);
const lines = text => String(text || '').split(/\r?\n/).filter(l => l.startsWith('{')).map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);

// ---------- ChatGPT ----------
export function findCodex(env = process.env) {
  const own = given(env.LEGWORK_CODEX_PATH);
  if (own) return isFile(own) ? own : null;
  const local = env.LOCALAPPDATA || '';
  const hit = onPath('codex', env, WIN && local ? [path.join(local, 'Programs', 'OpenAI', 'Codex', 'bin'), path.join(local, 'Microsoft', 'WinGet', 'Links'), path.join(local, 'pnpm'), path.join(local, 'Volta', 'bin')] : []);
  if (hit) return hit;
  // Inside OpenAI's desktop apps.
  const inside = WIN ? kids(path.join(local, 'OpenAI', 'Codex', 'bin')).flatMap(v => [path.join(local, 'OpenAI', 'Codex', 'bin', v, 'codex.exe'), path.join(local, 'OpenAI', 'Codex', 'bin', 'codex.exe')])
    : process.platform === 'darwin' ? ['/Applications', path.join(os.homedir(), 'Applications')].flatMap(d => ['Codex.app', 'ChatGPT.app'].map(a => path.join(d, a, 'Contents', 'Resources', 'codex'))) : [];
  return inside.find(isFile) || null;
}
// Everything of Codex that isn't a chat. The first list must be off, or the question isn't asked; the second only
// saves time, so a name a newer Codex no longer knows is left out.
const CODEX_NEVER = ['shell_tool', 'unified_exec', 'apps', 'plugins', 'browser_use', 'computer_use', 'view_image', 'hooks'];
const CODEX_SPARE = ['image_generation', 'goals', 'multi_agent', 'in_app_browser', 'shell_snapshot', 'tool_suggest'];
const CODEX_NOTE = `

Your tools: the Legwork ones (server "legwork") and web search. If you call tools from code, they are tools.mcp__legwork__<name>. Never read, write or patch files, and never start other agents: nothing on this computer helps to answer.`;
export function codexArgs({ sys, out, dir, url, env = {}, off = [...CODEX_NEVER, ...CODEX_SPARE] }) {
  // TOML text, with no quotes that cmd would eat. A path with a ' in it goes bare: Codex takes what isn't TOML as it is.
  const t = v => { const x = String(v).replace(/\\/g, '/'); return x.includes("'") ? x : `'${x}'`; };
  const set = { model_instructions_file: t(sys), approval_policy: t('never'), web_search: t('live'), project_doc_max_bytes: 0, 'skills.include_instructions': false, 'skills.bundled.enabled': false, model_reasoning_effort: t(given(env.LEGWORK_ANSWER_EFFORT) || 'medium'),
    'mcp_servers.legwork.url': t(url), 'mcp_servers.legwork.bearer_token_env_var': t('LEGWORK_RUN'), 'mcp_servers.legwork.default_tools_approval_mode': t('approve'), 'mcp_servers.legwork.required': true, 'mcp_servers.legwork.tool_timeout_sec': 120 };
  const model = given(env.LEGWORK_ANSWER_MODEL);
  return ['exec', '--json', '--ephemeral', '--skip-git-repo-check', '--ignore-user-config', '--ignore-rules', '--sandbox', 'read-only', '--cd', dir, '--output-last-message', out,
    ...Object.entries(set).flatMap(([k, v]) => ['-c', `${k}=${v}`]), ...off.flatMap(f => ['--disable', f]), ...(model ? ['--model', model] : []), '-'];
}
async function askCodex(bin, { system, prompt, mcp, dir, env = process.env, spawnFn, timeout }) {
  fs.mkdirSync(dir, { recursive: true });
  const id = stamp(), sys = path.join(dir, `system-${id}.txt`), out = path.join(dir, `answer-${id}.txt`);
  fs.writeFileSync(sys, system + CODEX_NOTE, 'utf8');
  let off = [...CODEX_NEVER, ...CODEX_SPARE], r, text = '';
  try {
    for (let i = 0; i < 4; i++) {
      r = await run(bin, codexArgs({ sys, out, dir, url: mcp.url, env, off }), { input: prompt, env: { ...env, LEGWORK_RUN: mcp.token }, cwd: dir, spawnFn, timeout });
      const gone = [...`${r.err}`.matchAll(/unknown feature(?:\s+(?:flag|name))?s?\s*[:=]?\s*[`'"]?([\w.-]+)/gi)].map(m => m[1]);
      if (!gone.length) break;
      if (gone.some(g => !CODEX_SPARE.includes(g)) || !gone.some(g => off.includes(g))) return { ok: false, why: 'failed', error: 'This Codex is newer than Legwork knows. Ask your AI to "update Legwork".' };
      off = off.filter(f => !gone.includes(f));
    }
    try { text = fs.readFileSync(out, 'utf8').trim(); } catch {}
  } finally { tidy([sys, out]); }
  if (r.late) return LATE;
  const ev = lines(r.out), bad = ev.find(e => e.type === 'turn.failed')?.error?.message || ev.filter(e => e.type === 'error' && !/^reconnecting/i.test(e.message || '')).pop()?.message;
  text = text || ev.filter(e => e.type === 'item.completed' && e.item?.type === 'agent_message').pop()?.item?.text || '';
  if (text && r.code === 0 && !ev.some(e => e.type === 'turn.failed')) return { ok: true, text };
  return failure(String(bad || lastWords(r)).slice(0, 220), 'ChatGPT');
}

// ---------- Gemini ----------
export function findAgy(env = process.env) {
  const own = given(env.LEGWORK_AGY_PATH);
  if (own) return isFile(own) ? own : null;
  return onPath('agy', env, WIN && env.LOCALAPPDATA ? [path.join(env.LOCALAPPDATA, 'agy', 'bin')] : []);
}
const AGY = { AGY_CLI_DISABLE_AUTO_UPDATE: 'true' };
const AGY_NOTE = `

Your tools: the ones of the server "legwork-game" (use those, not another one called "legwork"), and reading web pages. Never run commands and never read or write files: nothing on this computer helps to answer.`;
async function askAgy(bin, { system, prompt, mcp, dir, env = process.env, spawnFn, timeout = 180000 }) {
  // A folder of its own for this one question: Antigravity takes the tools from the folder it runs in.
  const work = path.join(dir, `gemini-${stamp()}`), settings = path.join(work, 'settings.json');
  fs.mkdirSync(path.join(work, '.agents'), { recursive: true });
  fs.writeFileSync(path.join(work, '.agents', 'mcp_config.json'), JSON.stringify({ mcpServers: { 'legwork-game': { serverUrl: mcp.url, headers: { Authorization: `Bearer ${mcp.token}` } } } }), { encoding: 'utf8', mode: 0o600 });
  // For this run only, never saved: deny wins over everything the player allowed for their own work.
  fs.writeFileSync(settings, JSON.stringify({ agentMode: '', toolPermission: 'request-review', allowNonWorkspaceAccess: false, enableTerminalSandbox: true, disableSlashCommands: true, trustedWorkspaces: [work],
    permissions: { allow: ['mcp(legwork-game/*)', 'read_url(*)'], deny: ['command(*)', 'read_file(*)', 'write_file(*)', 'execute_url(*)'] } }), 'utf8');
  const model = given(env.LEGWORK_ANSWER_MODEL), args = ['--input-format', 'stream-json', '--output-format', 'stream-json', '--disable-slash-commands', '--sandbox', '--settings', settings, '--print-timeout', `${Math.ceil(timeout / 1000)}s`, ...(model ? ['--model', model] : [])];
  let r;
  try { r = await run(bin, args, { input: `${JSON.stringify({ event: 'user', message: { content: `${system}${AGY_NOTE}\n\n---\n\n${prompt}` } })}\n`, env: { ...env, ...AGY }, cwd: work, spawnFn, timeout: timeout + 5000 }); } finally { tidy([work]); }
  if (r.late) return LATE;
  const ev = lines(r.out), res = ev.filter(e => e.event === 'result').pop()?.result || ev.find(e => typeof e.status === 'string');
  const text = String(res?.response || ev.filter(e => e.event === 'step_update' && e.step_update?.step_type === 'agent_response').map(e => e.step_update.text_delta || '').join('')).trim();
  if (text && (!res || !res.status || res.status === 'SUCCESS')) return { ok: true, text };
  return failure(String(res?.error || lastWords(r)).slice(0, 220), 'Gemini');
}

// ---------- the three ----------
const login = {}; // one sign-in page at a time for each
const open = (id, bin, args, o) => (login[id] = login[id] || run(bin, args, { ...o, timeout: 300000 }).finally(() => { login[id] = null; }));
// signedIn: true, false, 'key' (signed in, but with a key that costs money for each question), or null: can't say.
export const ANSWERERS = {
  claude: {
    name: 'Claude', program: 'Claude Code', find: claude.findClaude, signedIn: claude.signedIn, signIn: claude.signIn, ask: claude.ask,
    missing: 'Claude Code, the part of Claude that can answer in the game. Open the Claude app, click Code once and let it finish, then ask again.',
    install: { windows: 'irm https://claude.ai/install.ps1 | iex', mac: 'curl -fsSL https://claude.ai/install.sh | bash' },
  },
  chatgpt: {
    name: 'ChatGPT', program: 'Codex', find: findCodex, ask: askCodex,
    async signedIn(bin, o) {
      const r = await run(bin, ['login', 'status'], { ...o, timeout: 20000 }), s = `${r.out}\n${r.err}`;
      return /not logged in/i.test(s) ? false : /logged in/i.test(s) ? (/api key/i.test(s) ? 'key' : true) : null;
    },
    signIn: (bin, o) => open('chatgpt', bin, ['login'], o),
    missing: 'Codex, OpenAI\'s own program that lets ChatGPT answer in the game.',
    install: { windows: 'irm https://chatgpt.com/codex/install.ps1 | iex', mac: 'curl -fsSL https://chatgpt.com/codex/install.sh | sh' },
  },
  gemini: {
    name: 'Gemini', program: 'Antigravity CLI', find: findAgy, ask: askAgy,
    async signedIn(bin, o = {}) {
      const env = { ...(o.env || process.env), ...AGY };
      const r = await run(bin, ['login', '--status'], { ...o, env, timeout: 20000 });
      return r.code === 0 ? true : r.code === 1 && !/unknown|not defined|usage/i.test(`${r.out}${r.err}`) ? false : null;
    },
    signIn: (bin, o = {}) => open('gemini', bin, ['login'], { ...o, env: { ...(o.env || process.env), ...AGY } }),
    missing: 'Antigravity CLI, Google\'s own program that lets Gemini answer in the game.',
    install: { windows: 'irm https://antigravity.google/cli/install.ps1 | iex', mac: 'curl -fsSL https://antigravity.google/cli/install.sh | bash' },
  },
};
export const ORDER = ['claude', 'chatgpt', 'gemini'];
// The AI app the player has open, as one of the three.
export const answererOf = app => (/claude/i.test(app || '') ? 'claude' : /chatgpt|codex|openai/i.test(app || '') ? 'chatgpt' : /antigravity|gemini/i.test(app || '') ? 'gemini' : null);

// Who answers: the one the player picked. With no pick, the AI whose app is open, then whichever is ready.
// Returns { id, bin, state } with state 'ready', 'signedOut', 'key' or 'missing'.
export async function choose({ want, app, env = process.env, spawnFn, list = ANSWERERS }) {
  const look = async id => {
    const bin = list[id].find(env); if (!bin) return { id, bin: null, state: 'missing' };
    const s = await list[id].signedIn(bin, { env, spawnFn });
    return { id, bin, state: s === false ? 'signedOut' : s === 'key' ? 'key' : 'ready' };
  };
  if (list[want]) return look(want);
  const first = answererOf(app), all = [];
  for (const id of [first, ...ORDER.filter(x => x !== first)].filter(Boolean)) { const c = await look(id); if (c.state === 'ready') return c; all.push(c); }
  return all.find(c => c.state !== 'missing') || all[0];
}
