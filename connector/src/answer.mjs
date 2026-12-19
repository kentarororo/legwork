// Answers what the player asks in the Legwork window while the AI app is open, so they never have to
// switch to it. The game can't reach the AI: a question reaches the connector when the game saves it
// (the Sync after Send), and the reply reaches the game at its next reload.
//
// No AI app lets a connector start a chat turn by itself, so the answer comes from one of these, in order:
//   claude  Claude Code on this computer (`claude -p`, signed in with the player's own plan: no extra cost)
//   api     an Anthropic API key in the extension settings (or LEGWORK_ANTHROPIC_API_KEY / ANTHROPIC_API_KEY), billed per question
//   app     the AI app itself, when it supports MCP sampling (VS Code does; Claude desktop doesn't yet)
// LEGWORK_ANSWER_WITH=api|claude|app|off picks one. Buttons (Gear, Gold, Dungeon, Replan) need no AI:
// the connector runs their tool itself.
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawn } from 'child_process';
import { mcpConfigFor } from './localmcp.mjs';

export const FILL_GAP = 10 * 60; // tabs filled without a press refresh at most this often
export const MAX_AGE = 6 * 3600; // older questions are left for the player to ask again
const TRIES = 2;
const TIMEOUT = 240000;

const clean = v => { const s = String(v ?? '').trim(); return !s || /^\$\{.*\}$/.test(s) ? '' : s; };
export const apiKey = (env = process.env) => clean(env.LEGWORK_ANTHROPIC_API_KEY) || clean(env.ANTHROPIC_API_KEY);

// Claude Code's command, wherever the installer put it. The AI app starts the connector with a short PATH,
// so the usual install spots are checked too.
export function findClaude(env = process.env) {
  const home = os.homedir();
  const win = process.platform === 'win32';
  const names = win ? ['claude.exe', 'claude.cmd', 'claude'] : ['claude'];
  const dirs = [
    ...(env.PATH || '').split(path.delimiter).filter(Boolean),
    path.join(home, '.local', 'bin'), path.join(home, '.claude', 'local'), path.join(home, '.npm-global', 'bin'),
    path.join(home, '.bun', 'bin'), path.join(home, '.volta', 'bin'), '/opt/homebrew/bin', '/usr/local/bin',
    win && env.APPDATA ? path.join(env.APPDATA, 'npm') : null,
  ].filter(Boolean);
  const own = clean(env.LEGWORK_CLAUDE_PATH);
  if (own) return fs.existsSync(own) ? own : null;
  for (const d of dirs) for (const n of names) {
    const f = path.join(d, n);
    try { if (fs.statSync(f).isFile()) return f; } catch {}
  }
  return null;
}

// Which way answers come, or null. caps: the AI app's MCP client capabilities.
export function pickBackend({ env = process.env, caps = null, claude } = {}) {
  const want = clean(env.LEGWORK_ANSWER_WITH).toLowerCase() || 'auto';
  if (want === 'off') return null;
  const cl = claude === undefined ? findClaude(env) : claude;
  const options = {
    api: apiKey(env) ? { kind: 'api', via: 'your API key' } : null,
    claude: cl ? { kind: 'claude', via: 'Claude Code', bin: cl } : null,
    app: caps?.sampling ? { kind: 'app', via: 'your AI app' } : null,
  };
  if (want !== 'auto') return options[want] || null;
  // Claude Code first: it runs on the player's Claude plan, so it costs nothing extra. An API key is billed per question.
  return options.claude || options.api || options.app || null;
}

// What the player asked before, and the plan on their card, so a follow-up ("and after that?") makes sense.
// Each answer starts a fresh session, so this is the only memory it has.
export function recentContext(q, ch, inbox = {}) {
  const answers = inbox.answers?.[ch.key] || [];
  const byQt = new Map((Array.isArray(answers) ? answers : Object.values(answers)).map(a => [a.qt, a.a]));
  const chat = Array.isArray(ch.asks?.chat) ? ch.asks.chat : Object.values(ch.asks?.chat || {});
  const before = chat.filter(x => x?.t && x.t < q.t && byQt.has(x.t)).slice(-3)
    .map(x => `- They asked: "${String(x.text).slice(0, 200)}"\n  You replied: "${String(byQt.get(x.t)).slice(0, 300)}"`);
  const plans = Array.isArray(inbox.plans?.[ch.key]) ? inbox.plans[ch.key] : Object.values(inbox.plans?.[ch.key] || {});
  const act = plans.find(p => p.id === ch.activePlan);
  const lines = [];
  if (before.length) lines.push('Earlier in game (oldest first):', ...before);
  if (act) lines.push(`The plan on their card: "${act.goal}" (${(act.steps || []).length} steps).`);
  return lines.length ? lines.join('\n') + '\n' : '';
}

export function questionPrompt(q, ch, inbox) {
  return `The player typed this into the Legwork window in World of Warcraft, as ${ch.key}: "${q.text}"
They are in the game and only see your reply there. They will not read this chat.
${recentContext(q, ch, inbox)}1. Start from exactly where they stand: call from_here (or get_character) first, as the Legwork instructions say. Never give steps from memory.
2. Use the Legwork tools to answer. If the answer is a route or a list of steps, save it as a plan (resolve_goal then save_plan, or plan_from_quests) so it shows on their card, and say so in the reply. If it's a side question and they're partway through the plan on their card, save with switch false so their plan stays on the card.
3. Then call reply_in_game with question_time ${q.t} and character "${ch.key}". The reply: plain text, under 500 characters, no markdown, the answer first.
Your final message here is not shown to anyone; keep it to one line.`;
}
export function nextPrompt(ch) {
  return `The player pressed "What next" in the Legwork window in World of Warcraft, as ${ch.key}. They are in the game and will not read this chat.
Call from_here first. Then pick one goal that fits where they stand (hand in finished quests on the way), work it out with resolve_goal and save it with save_plan (character "${ch.key}") so it shows on their card. Don't call reply_in_game. Your final message is not shown to anyone; keep it to one line.`;
}
const SYSTEM = 'You answer World of Warcraft questions for the Legwork addon, using only the Legwork tools. Be concrete: names, places, levels. No markdown in anything the player sees.';

// ---------- Claude Code ----------
// Older Claude Code versions don't know --tools; then it runs again without it (no built-in tool is allowed anyway).
async function runClaude(bin, prompt, o) {
  const r = await runClaudeOnce(bin, prompt, o, true);
  if (!r.ok && /unknown option|--tools/i.test(r.error || '')) return runClaudeOnce(bin, prompt, o, false);
  return r;
}
// Claude Code reaches the tools of the connector that is already running, over 127.0.0.1 (see localmcp.mjs):
// no second copy of the connector, so no Node binary is needed.
function runClaudeOnce(bin, prompt, { run, env, timeout = TIMEOUT, spawnFn = spawn }, tools) {
  const mcp = JSON.stringify(mcpConfigFor(run));
  const args = ['-p', prompt, '--mcp-config', mcp, '--strict-mcp-config', ...(tools ? ['--tools', ''] : []), '--allowedTools', 'mcp__legwork',
    '--output-format', 'json', '--no-session-persistence', '--append-system-prompt', SYSTEM];
  const e = { ...env };
  for (const k of ['CLAUDECODE', 'CLAUDE_CODE_ENTRYPOINT', 'CLAUDE_CODE_SSE_PORT']) delete e[k]; // not a nested session
  delete e.LEGWORK_ANTHROPIC_API_KEY; // Claude Code runs on the player's own sign-in (their plan), never on Legwork's billed key
  return new Promise(resolve => {
    let out = '', err = '', done = false;
    let child;
    try { child = spawnFn(bin, args, { cwd: os.tmpdir(), env: e, stdio: ['ignore', 'pipe', 'pipe'], shell: /\.cmd$/i.test(bin) }); }
    catch (x) { resolve({ ok: false, error: String(x.message || x) }); return; }
    const timer = setTimeout(() => { if (!done) { try { child.kill(); } catch {} finish({ ok: false, error: 'Claude Code took too long' }); } }, timeout);
    function finish(r) { if (done) return; done = true; clearTimeout(timer); resolve(r); }
    child.stdout.on('data', d => { out += d; });
    child.stderr.on('data', d => { err += d; });
    child.on('error', x => finish({ ok: false, error: String(x.message || x) }));
    child.on('close', code => {
      let j = null; try { j = JSON.parse(out.trim().split('\n').pop()); } catch {}
      if (j && !j.is_error) return finish({ ok: true, text: String(j.result || ''), cost: j.total_cost_usd });
      const msg = (j?.result || err || out || `exit ${code}`).toString().trim().split('\n').slice(-2).join(' ');
      if (/unknown option/i.test(msg)) return finish({ ok: false, error: msg.slice(0, 200) });
      finish({ ok: false, error: /log ?in|auth|credential|sign/i.test(msg) ? 'Claude Code is not signed in. Open a terminal, run claude once and sign in.' : msg.slice(0, 200) });
    });
  });
}

// One short real run for doctor: does Claude Code start, and does it reach Legwork's tools?
export async function testClaude(bin, run, { env = process.env, spawnFn } = {}) {
  const started = Date.now();
  const r = await runClaude(bin, 'Call the Legwork tool get_character once. Then reply with only the word OK.', { run, env, spawnFn, timeout: 120 * 1000 });
  return { ...r, calls: run.calls(), secs: Math.round((Date.now() - started) / 1000) };
}

// ---------- API key: our own tool loop over Legwork's tools ----------
const API_TOOLS = ['get_character', 'from_here', 'resolve_goal', 'quests_available', 'item_sources', 'find', 'gear_upgrades',
  'gold_plan', 'dungeon_brief', 'combat_review', 'save_plan', 'plan_from_quests', 'replan', 'list_plans', 'reply_in_game'];
async function runApi(prompt, { tools, toJSONSchema, instructions, env, client }) {
  if (!client) {
    const { default: Anthropic } = await import('@anthropic-ai/sdk');
    client = new Anthropic({ apiKey: apiKey(env) });
  }
  const defs = [];
  for (const name of API_TOOLS) {
    const t = tools.get(name); if (!t) continue;
    defs.push({ name, description: String(t.cfg.description || name).slice(0, 1000), input_schema: toJSONSchema(t.cfg.inputSchema || {}) });
  }
  const messages = [{ role: 'user', content: prompt }];
  for (let i = 0; i < 16; i++) {
    const res = await client.beta.messages.create({
      model: clean(env.LEGWORK_MODEL) || 'claude-opus-5-5', max_tokens: 8000, thinking: { type: 'adaptive' },
      betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default',
      system: `${instructions}\n\n${SYSTEM}`, tools: defs, messages,
    });
    if (res.stop_reason === 'refusal') return { ok: false, error: 'The model declined this question.' };
    messages.push({ role: 'assistant', content: res.content });
    const uses = res.content.filter(b => b.type === 'tool_use');
    if (res.stop_reason !== 'tool_use' || !uses.length) {
      return { ok: true, text: res.content.filter(b => b.type === 'text').map(b => b.text).join('\n').trim() };
    }
    const results = [];
    for (const u of uses) {
      let r;
      try { r = await tools.get(u.name).handler(u.input || {}); } catch (e) { r = { isError: true, content: [{ type: 'text', text: String(e.message || e) }] }; }
      results.push({ type: 'tool_result', tool_use_id: u.id, is_error: !!r?.isError, content: (r?.content || []).map(c => c.text || '').join('\n').slice(0, 60000) || '(empty)' });
    }
    messages.push({ role: 'user', content: results });
  }
  return { ok: false, error: 'Took too many steps' };
}

// ---------- the AI app itself (MCP sampling; no tools, so we hand it from_here) ----------
async function runApp(prompt, { createMessage, context }) {
  const res = await createMessage({
    systemPrompt: SYSTEM,
    maxTokens: 900,
    messages: [{ role: 'user', content: { type: 'text', text: `${prompt}\n\nYou can't call tools here. Answer only from what Legwork says about the player:\n${context}\n\nReply with only the text for the game.` } }],
  });
  const text = res?.content?.type === 'text' ? res.content.text : Array.isArray(res?.content) ? res.content.map(c => c.text || '').join('') : '';
  return text ? { ok: true, text, direct: true } : { ok: false, error: 'The AI app sent back nothing' };
}

// ---------- one lock for all connectors on this computer (Claude desktop and Claude Code can both run one) ----------
export function takeLock(file, now = Date.now()) {
  try { fs.writeFileSync(file, JSON.stringify({ pid: process.pid, t: now }), { flag: 'wx' }); return true; } catch {}
  try {
    const l = JSON.parse(fs.readFileSync(file, 'utf8'));
    let alive = true; try { process.kill(l.pid, 0); } catch { alive = false; }
    if (alive && l.pid !== process.pid && now - l.t < TIMEOUT + 60000) return false;
    fs.writeFileSync(file, JSON.stringify({ pid: process.pid, t: now }));
    return true;
  } catch { return false; }
}
export function dropLock(file) { try { const l = JSON.parse(fs.readFileSync(file, 'utf8')); if (l.pid === process.pid) fs.unlinkSync(file); } catch {} }

// The watcher. deps come from server.mjs so this file stays testable.
//   readDB() -> {db, mtime} | null     loadCharacter(key?)      readInbox() -> inbox
//   tools: Map name -> {cfg, handler}  callTool(name, args)    writeReply(ch, q, text)    note(ch, qt, msg)
//   backend() -> pickBackend result    lockFile    log(obj)    mcp() -> local tool endpoint (localmcp.mjs)    game, instructions, toJSONSchema, createMessage
export function createAnswerer(deps) {
  const tried = new Map();
  let lastMtime = 0, busy = false;
  const secs = [];
  const gearSig = new Map();
  const now = () => Math.floor(Date.now() / 1000);
  const once = (k, max = 1) => { const n = tried.get(k) || 0; if (n >= max) return false; tried.set(k, n + 1); return true; };

  async function buttons(ch, inbox, settings = {}) {
    const rep = inbox.reports?.[ch.key] || {};
    const done = [];
    const run = async (kind, tool, args, asked) => {
      try { await deps.callTool(tool, { ...args, character: ch.key }); done.push(asked ? kind : `${kind} (filled in)`); deps.log({ e: asked ? 'auto_button' : 'auto_fill', kind }); }
      catch (e) {
        const err = String(e.message || e).slice(0, 160);
        deps.log({ e: asked ? 'auto_button_error' : 'auto_fill_error', kind, err });
        // Say why in the game's tab, so the button never just waits. A fill nobody asked for stays quiet.
        if (asked && deps.reportError) try { deps.reportError(ch, kind, err); } catch {}
      }
    };
    for (const [kind, tool] of [['gear', 'gear_upgrades'], ['gold', 'gold_plan'], ['dungeon', 'dungeon_brief']]) {
      const a = ch.asks?.[kind];
      const had = rep[kind]?.t || 0;
      const args = kind === 'dungeon' ? { dungeon: a?.arg } : {};
      if (a?.t && now() - a.t <= MAX_AGE && had < a.t && (kind !== 'dungeon' || a.arg)) {
        if (once(`${kind}:${a.t}`)) await run(kind, tool, args, true);
        continue;
      }
      // Nobody pressed anything: keep the tab filled anyway, so it's ready when the player opens it.
      // Refreshed when the game has saved a newer snapshot, at most every FILL_GAP seconds per tab.
      if (settings.autofill === false || settings[kind] === false) continue;
      if (kind === 'dungeon' && !a?.arg) continue; // the last dungeon asked about, if any
      // Gear also refills straight away when what the player wears, their level or role changed.
      const sig = kind === 'gear' ? JSON.stringify([ch.raw?.gear || {}, ch.level, ch.role]) : null;
      const changed = sig !== null && gearSig.has(ch.key) && gearSig.get(ch.key) !== sig;
      if (sig !== null && !gearSig.has(ch.key)) gearSig.set(ch.key, sig);
      if (!ch.time || ch.time <= had || (now() - had < FILL_GAP && !changed)) continue;
      if (once(`${kind}:fill:${ch.time}`)) { await run(kind, tool, args, false); if (sig !== null) gearSig.set(ch.key, sig); }
    }
    // Up next: a plan lined up for when this one ends, built without the AI. On a press of Line up next,
    // and by itself when the plan on the card is down to its last two steps and nothing newer waits.
    const plans = Array.isArray(inbox.plans?.[ch.key]) ? inbox.plans[ch.key] : Object.values(inbox.plans?.[ch.key] || {});
    const un = plans.find(p => p.id === 'up-next');
    const ua = ch.asks?.upnext;
    if (ua?.t && now() - ua.t <= MAX_AGE && (un?.created || 0) < ua.t && (rep.upnext?.t || 0) < ua.t) {
      if (once(`upnext:${ua.t}`)) await run('upnext', 'up_next', {}, true);
    } else if (settings.autofill !== false && settings.upnext !== false && plans.length) {
      const newest = [...plans].sort((a, b) => (b.created || 0) - (a.created || 0))[0];
      const act = plans.find(p => p.id === ch.activePlan) || newest;
      const pr = ch.progress?.[act.id] || {};
      const ticked = new Set([...Object.keys(pr.doneAt || {}), ...Object.keys(pr.manual || {}), ...Object.keys(pr.skipped || {}), ...Object.keys(pr.passed || {})]);
      const open = (act.steps || []).filter(st => !ticked.has(st.id)).length;
      const waiting = plans.some(p => p.id !== act.id && (p.created || 0) > (act.created || 0));
      // A finished Up next plan is replaced by the next one (same id, so the card just carries on).
      const due = act.id === 'up-next' ? open === 0 : open <= 2 && !waiting;
      if (due && pr.started && once(`upnext:${act.id}:${act.created}:${open === 0}`)) await run('upnext', 'up_next', {}, false);
    }
    return done;
  }

  function jobs(ch, inbox) {
    const answered = new Set((inbox.answers?.[ch.key] || []).map(a => a.qt));
    const chat = Array.isArray(ch.asks?.chat) ? ch.asks.chat : Object.values(ch.asks?.chat || {});
    const out = chat.filter(q => q?.t && !answered.has(q.t) && now() - q.t < MAX_AGE).map(q => ({ kind: 'chat', q }));
    const nx = ch.asks?.next;
    if (nx?.t && now() - nx.t < MAX_AGE) {
      const plans = Array.isArray(inbox.plans?.[ch.key]) ? inbox.plans[ch.key] : Object.values(inbox.plans?.[ch.key] || {});
      if (Math.max(0, ...plans.map(p => p.created || 0)) < nx.t) out.push({ kind: 'next', q: nx });
    }
    return out;
  }

  async function answer(b, job, ch) {
    const started = Date.now();
    const prompt = job.kind === 'chat' ? questionPrompt(job.q, ch, deps.readInbox()) : nextPrompt(ch);
    let r;
    try {
      if (b.kind === 'claude') {
        const run = (await deps.mcp()).newRun();
        try { r = await runClaude(b.bin, prompt, { run, env: deps.env || process.env, spawnFn: deps.spawnFn }); }
        finally { run.end(); }
        // Claude Code still exits cleanly when it couldn't reach the tools; its "no tools" message is not an answer.
        if (r.ok && run.calls() === 0) r = { ok: false, error: "Claude Code couldn't reach Legwork's tools, so it had nothing to look up. Try again; if it keeps happening, run doctor in Claude." };
      }
      else if (b.kind === 'api') r = await runApi(prompt, { tools: deps.tools, toJSONSchema: deps.toJSONSchema, instructions: deps.instructions, env: deps.env || process.env, client: deps.client });
      else {
        if (job.kind !== 'chat') return { skipped: 'the AI app can only answer typed questions' };
        let context = ''; try { context = await deps.callTool('from_here', { character: ch.key }); } catch (e) { context = String(e.message || e); }
        r = await runApp(prompt, { createMessage: deps.createMessage, context });
      }
    } catch (e) { r = { ok: false, error: String(e.message || e).slice(0, 200) }; }
    const took = Math.round((Date.now() - started) / 1000);
    if (job.kind === 'chat') {
      // The model normally calls reply_in_game itself; if it didn't, its last message is the reply.
      const has = (deps.readInbox().answers?.[ch.key] || []).some(a => a.qt === job.q.t);
      if (!has && r.ok && r.text && r.text.length > 3) deps.writeReply(ch, job.q, r.text);
      else if (!has && !r.ok && (tried.get(`chat:${job.q.t}`) || 0) >= TRIES) deps.note(ch, job.q.t, r.error);
    }
    if (r.ok) { secs.push(took); if (secs.length > 8) secs.shift(); }
    deps.log({ e: 'auto_answer', via: b.kind, kind: job.kind, ok: !!r.ok, secs: took, err: r.ok ? undefined : String(r.error).slice(0, 160) });
    return r;
  }

  async function check(force = false) {
    if (busy) return { busy: true };
    const r = deps.readDB();
    if (!r) return { none: 'no save file' };
    if (!force && r.mtime === lastMtime) return { unchanged: true };
    lastMtime = r.mtime;
    if (r.db?.settings?.autoanswer === false) return { off: 'turned off in game' };
    busy = true;
    try {
      let ch; try { ch = deps.loadCharacter(); } catch { return { none: 'no character yet' }; }
      const inbox = deps.readInbox();
      const pressed = await buttons(ch, inbox, r.db?.settings || {});
      const todo = jobs(ch, deps.readInbox()).filter(j => once(`${j.kind}:${j.q.t}`, TRIES));
      if (!todo.length) return { buttons: pressed };
      const b = deps.backend();
      if (!b) {
        for (const j of todo) if (j.kind === 'chat') deps.note(ch, j.q.t, 'Needs a one-time setup first. The Ask tab shows how.');
        return { buttons: pressed, noBackend: true };
      }
      if (deps.lockFile && !takeLock(deps.lockFile)) return { buttons: pressed, locked: true };
      const results = [];
      try { for (const j of todo) results.push(await answer(b, j, ch)); }
      finally { if (deps.lockFile) dropLock(deps.lockFile); }
      return { buttons: pressed, via: b.kind, answered: results.filter(x => x.ok).length, failed: results.filter(x => x.ok === false).map(x => x.error) };
    } finally { busy = false; }
  }

  return { check, avgSecs: () => (secs.length ? Math.round(secs.reduce((a, b) => a + b, 0) / secs.length) : null) };
}
