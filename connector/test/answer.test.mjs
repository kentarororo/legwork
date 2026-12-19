import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { EventEmitter } from 'events';
import { createAnswerer, pickBackend, findClaude, takeLock, dropLock, questionPrompt } from '../src/answer.mjs';

const now = () => Math.floor(Date.now() / 1000);

// A fake game: one character, its asks, and an inbox the answerer reads and writes through deps.
function world(asks = {}, extra = {}) {
  const inbox = { plans: {}, reports: {}, answers: {}, ...extra.inbox };
  const ch = { key: 'Hunter-Realm', asks, time: extra.time };
  const calls = [], notes = [], logs = [];
  let mtime = 1;
  const deps = {
    game: '/game', instructions: 'INSTR', env: extra.env || {},
    // The local tool endpoint: a run "reaches the tools" extra.toolCalls times (1 unless a test says otherwise).
    mcp: async () => ({ newRun: () => ({ url: 'http://127.0.0.1:9/mcp', token: 'tok1', calls: () => extra.toolCalls ?? 1, end() {} }) }),
    readDB: () => ({ db: { settings: extra.settings || {} }, mtime }),
    loadCharacter: () => ch, readInbox: () => inbox,
    tools: extra.tools || new Map(),
    callTool: async (name, args) => {
      calls.push([name, args]);
      if (name === 'gear_upgrades') { inbox.reports[ch.key] = { ...(inbox.reports[ch.key] || {}), gear: { t: now() } }; }
      return `ran ${name}`;
    },
    writeReply: (c, q, text) => { inbox.answers[c.key] = [...(inbox.answers[c.key] || []), { qt: q.t, a: text }]; },
    note: (c, qt, msg) => notes.push({ qt, msg }),
    backend: () => extra.backend === undefined ? { kind: 'claude', via: 'Claude Code', bin: '/bin/claude' } : extra.backend,
    log: o => logs.push(o), spawnFn: extra.spawnFn, client: extra.client, toJSONSchema: () => ({ type: 'object', properties: {} }),
  };
  return { inbox, ch, calls, notes, logs, deps, touch: () => { mtime++; } };
}

// A stand-in for `claude -p`: records its arguments and prints Claude Code's JSON result.
function fakeSpawn(result, seen) {
  return (bin, args, opts) => {
    seen.push({ bin, args, opts });
    const c = new EventEmitter();
    c.stdout = new EventEmitter(); c.stderr = new EventEmitter(); c.kill = () => {};
    setImmediate(() => { c.stdout.emit('data', JSON.stringify(result)); c.emit('close', result.is_error ? 1 : 0); });
    return c;
  };
}

test('Gear, Gold and Dungeon buttons run their tool with no AI, once each; there is no Replan button', async () => {
  const t = now() - 10;
  const w = world({ gear: { t }, gold: { t }, dungeon: { t, arg: 'Blackmaw Hold' }, replan: { t } }, { backend: null });
  const r = await createAnswerer(w.deps).check(true);
  assert.deepEqual(w.calls.map(c => c[0]).sort(), ['dungeon_brief', 'gear_upgrades', 'gold_plan']);
  assert.equal(w.calls.find(c => c[0] === 'dungeon_brief')[1].dungeon, 'Blackmaw Hold');
  assert.ok(w.calls.every(c => c[1].character === 'Hunter-Realm'));
  assert.deepEqual(r.buttons.sort(), ['dungeon', 'gear', 'gold']);
});

test('Tabs fill themselves after each save, with no button pressed, at most every 10 minutes', async () => {
  const w = world({ dungeon: { t: now() - 9 * 3600, arg: 'Blackmaw Hold' } }, { backend: null, time: now() - 5 });
  const a = createAnswerer(w.deps);
  const r = await a.check(true);
  assert.deepEqual(w.calls.map(c => c[0]).sort(), ['dungeon_brief', 'gear_upgrades', 'gold_plan'], 'Gear, Gold and the last dungeon asked about');
  assert.ok(r.buttons.every(b => b.endsWith('(filled in)')));
  // Same snapshot again: nothing new to fill.
  w.touch(); await a.check();
  assert.equal(w.calls.filter(c => c[0] === 'gear_upgrades').length, 1);
  // A newer snapshot a minute later: gear was filled just now, so it waits.
  w.ch.time = now(); w.touch(); await a.check();
  assert.equal(w.calls.filter(c => c[0] === 'gear_upgrades').length, 1);
});

test('Tab filling is off when the feature or autofill is switched off', async () => {
  const w = world({}, { backend: null, time: now() - 5, settings: { gear: false, autofill: false } });
  await createAnswerer(w.deps).check(true);
  assert.equal(w.calls.length, 0);
});

test('A button already answered, or asked long ago, is left alone', async () => {
  const w = world({ gear: { t: now() - 50 }, gold: { t: now() - 8 * 3600 } }, { inbox: { reports: { 'Hunter-Realm': { gear: { t: now() } } } }, backend: null });
  await createAnswerer(w.deps).check(true);
  assert.equal(w.calls.length, 0);
});

test('A typed question goes to Claude Code with only the Legwork tools, and the reply lands in the game', async () => {
  const q = { t: now() - 5, text: 'Where do I hand in Blood Feeders?' };
  const seen = [];
  const w = world({ chat: [q] }, { spawnFn: fakeSpawn({ type: 'result', is_error: false, result: 'Hand it in at Splintertree Post.' }, seen), env: { CLAUDECODE: '1', PATH: '/usr/bin' } });
  const r = await createAnswerer(w.deps).check(true);
  assert.equal(r.answered, 1);
  const { args, opts } = seen[0];
  assert.equal(args[0], '-p');
  assert.match(args[1], /Blood Feeders/);
  assert.match(args[1], new RegExp(`question_time ${q.t}`));
  const mcp = JSON.parse(args[args.indexOf('--mcp-config') + 1]);
  assert.deepEqual(mcp.mcpServers.legwork, { type: 'http', url: 'http://127.0.0.1:9/mcp', headers: { Authorization: 'Bearer tok1' } },
    'Claude Code connects back to the running connector: no second copy, no Node needed (issue #2)');
  assert.ok(args.includes('--strict-mcp-config'));
  assert.equal(args[args.indexOf('--tools') + 1], '', 'no built-in tools (no shell, no files)');
  assert.equal(args[args.indexOf('--allowedTools') + 1], 'mcp__legwork');
  assert.equal(opts.env.CLAUDECODE, undefined, 'not refused as a nested session');
  // The fake didn't call reply_in_game, so its last message became the reply.
  assert.equal(w.inbox.answers['Hunter-Realm'][0].a, 'Hand it in at Splintertree Post.');
  assert.equal(w.inbox.answers['Hunter-Realm'][0].qt, q.t);
});

test('A Claude Code run that never reached the Legwork tools is a failure, not an answer (issue #2)', async () => {
  const q = { t: now() - 5, text: 'Where next?' };
  const w = world({ chat: [q] }, { toolCalls: 0, spawnFn: fakeSpawn({ type: 'result', is_error: false, result: "The Legwork tools aren't available in this session." }, []) });
  const a = createAnswerer(w.deps);
  await a.check(true); w.touch(); await a.check(true);
  assert.equal((w.inbox.answers['Hunter-Realm'] || []).length, 0, 'the "no tools" message is never saved as the reply');
  assert.equal(w.logs.filter(l => l.e === 'auto_answer')[0].ok, false, 'logged as failed');
  assert.match(w.notes[0]?.msg || '', /couldn't reach Legwork's tools/, 'after two tries the game says why');
});

test('A failed answer is tried twice, then the game is told why', async () => {
  const q = { t: now() - 5, text: 'hi' };
  const seen = [];
  const w = world({ chat: [q] }, { spawnFn: fakeSpawn({ is_error: true, result: 'Invalid API key · Please run /login' }, seen) });
  const a = createAnswerer(w.deps);
  await a.check(true);
  assert.equal(w.notes.length, 0, 'no note after the first try');
  await a.check(true);
  assert.equal(seen.length, 2);
  assert.match(w.notes[0].msg, /not signed in/);
  await a.check(true);
  assert.equal(seen.length, 2, 'no third try');
});

test('With no way to answer, the game points at the one-time setup, never "check Legwork"', async () => {
  const w = world({ chat: [{ t: now() - 5, text: 'hi' }] }, { backend: null });
  const r = await createAnswerer(w.deps).check(true);
  assert.ok(r.noBackend);
  assert.match(w.notes[0].msg, /one-time setup/);
  assert.doesNotMatch(w.notes[0].msg, /check Legwork/);
});

test('Switched off in game: nothing runs', async () => {
  const w = world({ gear: { t: now() }, chat: [{ t: now(), text: 'hi' }] }, { settings: { autoanswer: false } });
  const r = await createAnswerer(w.deps).check(true);
  assert.ok(r.off);
  assert.equal(w.calls.length, 0);
});

test('Only a changed save file is looked at', async () => {
  const seen = [];
  const w = world({}, { spawnFn: fakeSpawn({ result: 'x' }, seen) });
  const a = createAnswerer(w.deps);
  await a.check(true);
  assert.ok((await a.check(false)).unchanged);
  w.touch();
  assert.ok(!(await a.check(false)).unchanged);
});

test('"What next" goes to the AI and needs a new plan, not a reply', async () => {
  const seen = [];
  const w = world({ next: { t: now() - 3 } }, { spawnFn: fakeSpawn({ result: 'Saved a plan.' }, seen) });
  await createAnswerer(w.deps).check(true);
  assert.match(seen[0].args[1], /What next/);
  assert.match(seen[0].args[1], /save_plan/);
  assert.equal((w.inbox.answers['Hunter-Realm'] || []).length, 0);
});

test('With an API key, Legwork runs its own tool loop and the model replies through reply_in_game', async () => {
  const q = { t: now() - 5, text: 'What next?' };
  const tools = new Map();
  const ran = [];
  let w;
  tools.set('from_here', { cfg: { description: 'where', inputSchema: {} }, handler: async a => { ran.push(['from_here', a]); return { content: [{ type: 'text', text: '{"startingPoint":"Azshara"}' }] }; } });
  tools.set('reply_in_game', { cfg: { description: 'reply', inputSchema: {} }, handler: async a => { ran.push(['reply_in_game', a]); w.deps.writeReply(w.ch, q, a.text); return { content: [{ type: 'text', text: 'saved' }] }; } });
  const reqs = [];
  const script = [
    { stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 't1', name: 'from_here', input: { character: 'Hunter-Realm' } }] },
    { stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 't2', name: 'reply_in_game', input: { text: 'Go to Azshara.', question_time: q.t } }] },
    { stop_reason: 'end_turn', content: [{ type: 'text', text: 'Done.' }] },
  ];
  const client = { beta: { messages: { create: async body => { reqs.push(JSON.parse(JSON.stringify(body))); return script.shift(); } } } };
  w = world({ chat: [q] }, { tools, client, backend: { kind: 'api', via: 'your API key' } });
  const r = await createAnswerer(w.deps).check(true);
  assert.equal(r.answered, 1);
  assert.deepEqual(ran.map(x => x[0]), ['from_here', 'reply_in_game']);
  assert.equal(w.inbox.answers['Hunter-Realm'].length, 1, 'one reply, not a second from the final message');
  assert.equal(w.inbox.answers['Hunter-Realm'][0].a, 'Go to Azshara.');
  assert.equal(reqs[0].model, 'claude-opus-5-5');
  assert.equal(reqs[0].fallbacks, 'default');
  assert.deepEqual(reqs[0].thinking, { type: 'adaptive' });
  assert.equal(reqs[2].messages.length, 5, 'the whole conversation goes back each turn');
  assert.equal(reqs[1].messages[2].content[0].tool_use_id, 't1');
});

test('Picking how to answer: Claude Code first (no extra cost), then an API key, then the app; off turns it off', () => {
  assert.equal(pickBackend({ env: { ANTHROPIC_API_KEY: 'k' }, claude: '/c' }).kind, 'claude', 'Claude Code first: no extra cost');
  assert.equal(pickBackend({ env: { ANTHROPIC_API_KEY: 'k' }, claude: null }).kind, 'api', 'a key when there is no Claude Code');
  assert.equal(pickBackend({ env: { LEGWORK_ANTHROPIC_API_KEY: '${user_config.anthropic_api_key}' }, claude: '/c' }).kind, 'claude', 'an unfilled setting is no key');
  assert.equal(pickBackend({ env: {}, claude: null, caps: { sampling: {} } }).kind, 'app');
  assert.equal(pickBackend({ env: {}, claude: null, caps: {} }), null);
  assert.equal(pickBackend({ env: { LEGWORK_ANSWER_WITH: 'off', ANTHROPIC_API_KEY: 'k' }, claude: '/c' }), null);
  assert.equal(pickBackend({ env: { LEGWORK_ANSWER_WITH: 'claude', ANTHROPIC_API_KEY: 'k' }, claude: '/c' }).kind, 'claude');
});

test('Claude Code is found in the usual install spots even with a short PATH', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lw-claude-'));
  const bin = path.join(dir, process.platform === 'win32' ? 'claude.exe' : 'claude');
  fs.writeFileSync(bin, '');
  assert.equal(findClaude({ PATH: dir }), bin);
  assert.equal(findClaude({ PATH: '', LEGWORK_CLAUDE_PATH: bin }), bin);
  assert.equal(findClaude({ PATH: '', LEGWORK_CLAUDE_PATH: path.join(dir, 'nope') }), null);
});

test('Only one connector answers at a time', () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'lw-lock-')), 'lock');
  assert.ok(takeLock(f));
  fs.writeFileSync(f, JSON.stringify({ pid: 1, t: Date.now() })); // another live process (pid 1 always exists)
  assert.equal(takeLock(f), false);
  fs.writeFileSync(f, JSON.stringify({ pid: 1, t: Date.now() - 3600e3 }));
  assert.ok(takeLock(f), 'a stale lock is taken over');
  dropLock(f);
  assert.ok(!fs.existsSync(f));
});

test('The question prompt starts from where the player stands', () => {
  const p = questionPrompt({ t: 5, text: 'x' }, { key: 'A-B' });
  assert.match(p, /from_here/);
  assert.match(p, /Never give steps from memory/);
  assert.match(p, /reply_in_game with question_time 5/);
});

test('Up next: lined up by itself near the end of a plan, once, and on a press of Line up next', async () => {
  const steps = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }];
  const plans = { 'Hunter-Realm': [{ id: 'main', created: now() - 600, steps }] };
  const w = world({}, { backend: null, settings: { autofill: false }, inbox: { plans } });
  w.ch.activePlan = 'main';
  w.ch.progress = { main: { started: now() - 500, doneAt: { a: 1 } } };
  const a = createAnswerer({ ...w.deps, readDB: () => ({ db: { settings: { upnext: true } }, mtime: 1 }) });
  await a.check(true);
  assert.equal(w.calls.filter(c => c[0] === 'up_next').length, 0, 'three steps left: not yet');
  w.ch.progress.main.doneAt.b = 2;
  await a.check(true);
  assert.equal(w.calls.filter(c => c[0] === 'up_next').length, 1, 'two left: lined up');
  await a.check(true);
  assert.equal(w.calls.filter(c => c[0] === 'up_next').length, 1, 'only once per plan');
  // A newer plan already waits: nothing to line up.
  const w2 = world({}, { backend: null, inbox: { plans: { 'Hunter-Realm': [{ id: 'main', created: 100, steps }, { id: 'other', created: 200, steps }] } } });
  w2.ch.activePlan = 'main'; w2.ch.progress = { main: { started: 1, doneAt: { a: 1, b: 1, c: 1 } } };
  await createAnswerer(w2.deps).check(true);
  assert.equal(w2.calls.filter(c => c[0] === 'up_next').length, 0);
  // Pressed in game: built even with autofill off.
  const w3 = world({ upnext: { t: now() - 5 } }, { backend: null, settings: { autofill: false } });
  const r = await createAnswerer(w3.deps).check(true);
  assert.equal(w3.calls.filter(c => c[0] === 'up_next').length, 1);
  assert.ok(r.buttons.includes('upnext'));
});

test('A follow-up question carries the last answers and the plan on the card', () => {
  const ch = { key: 'A-B', activePlan: 'p', asks: { chat: [{ t: 1, text: 'first?' }, { t: 2, text: 'second?' }, { t: 3, text: 'and then?' }] } };
  const inbox = { answers: { 'A-B': [{ qt: 1, a: 'one' }, { qt: 2, a: 'two' }] }, plans: { 'A-B': [{ id: 'p', goal: 'Blackmaw prep', steps: [{}, {}] }] } };
  const p = questionPrompt({ t: 3, text: 'and then?' }, ch, inbox);
  assert.match(p, /They asked: "first\?"\n  You replied: "one"/);
  assert.match(p, /You replied: "two"/);
  assert.match(p, /The plan on their card: "Blackmaw prep" \(2 steps\)/);
  assert.match(p, /switch false/);
  assert.doesNotMatch(questionPrompt({ t: 1, text: 'first?' }, ch, inbox), /Earlier in game/);
});

test('Gear refills at once after the player equips something, even inside the 10 minutes', async () => {
  const w = world({}, { backend: null, time: now() - 5 });
  w.ch.raw = { gear: { 1: 100 } }; w.ch.level = 30;
  const a = createAnswerer(w.deps);
  await a.check(true);
  assert.equal(w.calls.filter(c => c[0] === 'gear_upgrades').length, 1);
  w.ch.time = now(); w.touch(); await a.check();
  assert.equal(w.calls.filter(c => c[0] === 'gear_upgrades').length, 1, 'same gear: waits');
  w.ch.raw = { gear: { 1: 200 } }; w.ch.time = now() + 1; w.touch(); await a.check();
  assert.equal(w.calls.filter(c => c[0] === 'gear_upgrades').length, 2, 'new helmet: refilled');
});
