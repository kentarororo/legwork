// Starts the player's own AI program (answerers.mjs has the other two) and holds the Claude one.
// Claude Code, for a question typed in the game: `claude -p`, signed in with their Claude
// plan, with Legwork's tools and web search and nothing else (no files, no commands, none of their own settings).
// Where Claude Code is found, and the arguments that keep it to a plain chat, follow Forever AI Companion
// (MIT, (c) 2026 lucasmenares; see THIRD_PARTY.md).
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawn } from 'child_process';
import { mcpConfigFor } from './localmcp.mjs';

export const WIN = process.platform === 'win32';
export const kids = d => { try { return fs.readdirSync(d); } catch { return []; } };
export const isFile = f => { try { return fs.statSync(f).isFile(); } catch { return false; } };
const byVersion = (a, b) => { const x = a.v.split('.').map(Number), y = b.v.split('.').map(Number); for (let i = 0; i < 4; i++) if ((x[i] || 0) !== (y[i] || 0)) return (y[i] || 0) - (x[i] || 0); return 0; };

// The copy inside the Claude desktop app: <base>/<version>/<hash>/claude(.exe).
export function insideDesktop(env = process.env, platform = process.platform, home = os.homedir()) {
  const bases = platform === 'win32' ? kids(path.join(env.LOCALAPPDATA || '', 'Claude-Data')).map(p => path.join(env.LOCALAPPDATA || '', 'Claude-Data', p, 'claude-code'))
    : platform === 'darwin' ? [path.join(home, 'Library', 'Application Support', 'Claude', 'claude-code')] : [];
  if (platform === 'win32' && env.APPDATA) bases.push(path.join(env.APPDATA, 'Claude', 'claude-code'));
  const tail = platform === 'win32' ? ['claude.exe'] : ['claude.app', 'Contents', 'MacOS', 'claude'];
  const out = [];
  for (const b of bases) for (const v of kids(b)) {
    if (!/^\d+(\.\d+)*$/.test(v)) continue;
    for (const f of [path.join(b, v, ...tail), ...kids(path.join(b, v)).map(h => path.join(b, v, h, ...tail))]) if (isFile(f)) out.push({ f, v });
  }
  return out.sort(byVersion).map(x => x.f);
}
export function findClaude(env = process.env) {
  const own = String(env.LEGWORK_CLAUDE_PATH || '').trim();
  if (own && !own.includes('${')) return isFile(own) ? own : null;
  return onPath('claude', env) || insideDesktop(env)[0] || null;
}
// A program by name: where installers put it, then the PATH.
export function onPath(name, env = process.env, extra = []) {
  const home = os.homedir();
  const names = WIN ? [`${name}.exe`, `${name}.cmd`] : [name];
  const dirs = [...extra, path.join(home, '.local', 'bin'), ...(env.PATH || env.Path || '').split(path.delimiter), path.join(home, '.claude', 'local'),
    path.join(home, '.npm-global', 'bin'), path.join(home, '.bun', 'bin'), path.join(home, '.volta', 'bin'),
    ...(WIN ? [env.APPDATA && path.join(env.APPDATA, 'npm')] : ['/opt/homebrew/bin', '/usr/local/bin'])].filter(d => d && path.isAbsolute(d));
  for (const d of dirs) for (const n of names) if (isFile(path.join(d, n))) return path.join(d, n);
  return null;
}

// A .cmd needs a shell on Windows; nothing the player typed is ever part of the command line.
// (cmd reads " itself: a value with quotes in it is written with single ones.)
function start(bin, args, o, spawnFn) {
  const shell = WIN && /\.(cmd|bat)$/i.test(bin);
  const q = a => (shell ? `"${String(a).replace(/"/g, '')}"` : a);
  return spawnFn(q(bin), args.map(q), { windowsHide: true, shell, ...o });
}
function cleanEnv(env) {
  const e = { ...env };
  // Not a session inside another one, and never on an API key: the player's own plan pays, or it says so.
  for (const k of Object.keys(e)) if (/^(CLAUDECODE|CLAUDE_CODE_ENTRYPOINT|CLAUDE_CODE_SSE_PORT|ANTHROPIC_API_KEY|OPENAI_API_KEY|CODEX_API_KEY|GEMINI_API_KEY|GOOGLE_API_KEY)$/i.test(k)) delete e[k];
  e.LEGWORK_ANSWERING = '1'; // Legwork inside that program, if the player has it there, keeps quiet (server.mjs)
  return e;
}
export function run(bin, args, { input, env = process.env, timeout = 180000, cwd = os.tmpdir(), spawnFn = spawn } = {}) {
  return new Promise(resolve => {
    let out = '', err = '', done = false, child = null;
    const end = r => { if (!done) { done = true; clearTimeout(timer); resolve(r); } };
    const timer = setTimeout(() => { try { child?.kill(); } catch {} end({ code: null, out, err, late: true }); }, timeout);
    try { child = start(bin, args, { cwd, env: cleanEnv(env), stdio: ['pipe', 'pipe', 'pipe'] }, spawnFn); } catch (e) { return end({ code: null, out, err: String(e.message || e) }); }
    child.stdout.on('data', d => { out += d; }); child.stderr.on('data', d => { err += d; });
    child.on('error', e => end({ code: null, out, err: String(e.message || e) }));
    child.on('close', code => end({ code, out, err }));
    child.stdin.on('error', () => {});
    child.stdin.end(input || '');
  });
}

export async function signedIn(bin, o) {
  const r = await run(bin, ['auth', 'status', '--json'], { ...o, timeout: 20000 });
  try { return JSON.parse(r.out).loggedIn === true; } catch { return null; } // null: this version can't say
}
// Opens Claude's sign-in page in the player's web browser and waits for it in the background.
let signing = null;
export function signIn(bin, o) {
  if (!signing) signing = run(bin, ['auth', 'login', '--claudeai'], { ...o, timeout: 300000 }).finally(() => { signing = null; });
  return signing;
}

export const SIGNED_OUT = 'signedOut';
// What went wrong, from what the program said.
export function failure(say, name) {
  if (/not (?:logged|signed) in|\/login|log ?in again|please sign ?in|sign ?in (?:again|required|to)|authenticat|oauth|\b401\b|unauthori[sz]ed/i.test(say)) return { ok: false, why: SIGNED_OUT, error: `${name} is not signed in.` };
  if (/limit|quota|\b429\b|exhausted|out of credits/i.test(say)) return { ok: false, why: 'limit', error: `Your ${name} plan's limit is reached: ${say}` };
  return { ok: false, why: 'failed', error: `${name} couldn't answer: ${say}` };
}
export const LATE = { ok: false, why: 'late', error: 'That took too long. Ask again, or ask something smaller.' };
// One question. Returns { ok, text } or { ok: false, why, error }.
export async function ask(bin, { system, prompt, mcp, dir, env = process.env, spawnFn, timeout }) {
  fs.mkdirSync(dir, { recursive: true });
  const id = `${process.pid}-${Date.now()}`, sys = path.join(dir, `system-${id}.txt`), cfg = path.join(dir, `tools-${id}.json`);
  fs.writeFileSync(sys, system, 'utf8');
  fs.writeFileSync(cfg, JSON.stringify(mcpConfigFor(mcp)), { encoding: 'utf8', mode: 0o600 });
  const args = ['-p', '--output-format', 'json', '--system-prompt-file', sys, '--no-session-persistence', '--mcp-config', cfg, '--strict-mcp-config',
    '--tools', 'WebSearch', '--allowedTools', 'mcp__legwork,WebSearch', '--disable-slash-commands', '--setting-sources', '', '--effort', String(env.LEGWORK_ANSWER_EFFORT || 'medium')];
  if (env.LEGWORK_ANSWER_MODEL && !env.LEGWORK_ANSWER_MODEL.includes('${')) args.push('--model', env.LEGWORK_ANSWER_MODEL);
  let r;
  try {
    r = await run(bin, args, { input: prompt, env, cwd: dir, spawnFn, timeout });
    // An older Claude Code doesn't know the newest options: once more without them.
    if (/unknown option/i.test(r.err) && !r.out.trim()) r = await run(bin, args.filter((a, i) => !['--effort', '--setting-sources', '--disable-slash-commands'].includes(a) && !['--effort', '--setting-sources'].includes(args[i - 1])), { input: prompt, env, cwd: dir, spawnFn, timeout });
  } finally { for (const f of [sys, cfg]) try { fs.unlinkSync(f); } catch {} }
  if (r.late) return LATE;
  let j = null; try { j = JSON.parse(r.out.trim().split('\n').pop()); } catch {}
  if (j && !j.is_error && String(j.result || '').trim()) return { ok: true, text: String(j.result).trim() };
  const say = String(j?.result || r.err || r.out || `it stopped (${r.code})`).trim().split('\n').slice(-2).join(' ').slice(0, 220);
  return failure(say, 'Claude');
}
