import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { createGuideWatch, takeLock, dropLock } from '../src/guidewatch.mjs';

const now = () => Math.floor(Date.now() / 1000);

// A fake game: one character, its asks, and an inbox the watcher reads through deps.
function world(asks = {}, extra = {}) {
  const inbox = { plans: {}, reports: {}, ...extra.inbox };
  const ch = { key: 'Hunter-Realm', asks };
  const calls = [], logs = [];
  let mtime = 1;
  const deps = {
    readDB: () => ({ db: {}, mtime }),
    loadCharacter: () => ch, readInbox: () => inbox,
    callTool: async (name, args) => { calls.push([name, args]); return JSON.stringify({ found: true }); },
    log: o => logs.push(o),
  };
  return { inbox, ch, calls, logs, deps, touch: () => { mtime++; } };
}

test('Guide me runs the guide tool with no AI, once; asks from older versions are ignored', async () => {
  const t = now() - 10;
  const w = world({ guide: { t, arg: 'Onyxia attunement' }, gear: { t }, gold: { t }, chat: [{ t, text: 'hi' }], next: { t }, replan: { t } });
  const g = createGuideWatch(w.deps);
  const r = await g.check(true);
  assert.deepEqual(w.calls, [['guide', { goal: 'Onyxia attunement', character: 'Hunter-Realm' }]]);
  assert.ok(r.guide);
  w.touch(); await g.check();
  assert.equal(w.calls.length, 1, 'once per ask');
});

test('A guide nothing knows tells the game to ask the AI app, which can search online', async () => {
  const errs = [];
  const w = world({ guide: { t: now() - 5, arg: 'Moonglade fishing trophy' } });
  w.deps.callTool = async (name, args) => { w.calls.push([name, args]); return JSON.stringify({ found: false }); };
  w.deps.reportError = (c, kind, msg) => errs.push([kind, msg]);
  w.deps.appName = () => 'Claude';
  await createGuideWatch(w.deps).check(true);
  assert.equal(errs.length, 1);
  assert.equal(errs[0][0], 'guide');
  assert.match(errs[0][1], /Nothing for "Moonglade fishing trophy" in OneForAll or Questie\. Ask Claude: it can look it up online, then press Load my plan\./);
});

test('Without OneForAll the game is told how it gets installed, not to ask the AI app', async () => {
  const errs = [];
  const w = world({ guide: { t: now() - 5, arg: 'Onyxia attunement' } });
  w.deps.callTool = async (name, args) => { w.calls.push([name, args]); return JSON.stringify({ found: false, missing: 'OneForAll - Forever' }); };
  w.deps.reportError = (c, kind, msg) => errs.push([kind, msg]);
  await createGuideWatch(w.deps).check(true);
  assert.match(errs[0][1], /^Legwork needs OneForAll - Forever\. It installs it when your AI app starts: restart the app, then the game\. \(CurseForge has it too\.\)$/);
});

test('A guide already saved, or asked long ago, is left alone', async () => {
  const plans = { 'Hunter-Realm': [{ id: 'ony', created: now() }] };
  const w = world({ guide: { t: now() - 50, arg: 'Onyxia' } }, { inbox: { plans } });
  await createGuideWatch(w.deps).check(true);
  const w2 = world({ guide: { t: now() - 8 * 3600, arg: 'Onyxia' } });
  await createGuideWatch(w2.deps).check(true);
  assert.equal(w.calls.length + w2.calls.length, 0);
});

test('Only a changed save file is looked at', async () => {
  const w = world({});
  const g = createGuideWatch(w.deps);
  await g.check(true);
  assert.ok((await g.check(false)).unchanged);
  w.touch();
  assert.ok(!(await g.check(false)).unchanged);
});

test('Only one connector works an ask at a time', () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'lw-lock-')), 'lock');
  assert.ok(takeLock(f));
  fs.writeFileSync(f, JSON.stringify({ pid: 1, t: Date.now() })); // another live process (pid 1 always exists)
  assert.equal(takeLock(f), false);
  fs.writeFileSync(f, JSON.stringify({ pid: 1, t: Date.now() - 3600e3 }));
  assert.ok(takeLock(f), 'a stale lock is taken over');
  dropLock(f);
  assert.ok(!fs.existsSync(f));
});

test('The connector starts no program but the player\'s own AI, and never on an API key', () => {
  const only = fs.readFileSync(new URL('../src/claude.mjs', import.meta.url), 'utf8');
  assert.match(only, /ANTHROPIC_API_KEY\|OPENAI_API_KEY\|CODEX_API_KEY\|GEMINI_API_KEY\|GOOGLE_API_KEY\)\$\/i\.test\(k\)\) delete e\[k\]/, 'the keys are taken out before it starts');
  assert.equal(only.match(/spawnFn\(q\(bin\)/g).length, 1, 'one place that starts it');
  const src = fs.readdirSync(new URL('../src/', import.meta.url)).filter(f => f.endsWith('.mjs') && f !== 'claude.mjs')
    .map(f => fs.readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8')).join('\n')
    + fs.readFileSync(new URL('../server.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /child_process/, 'no spawning');
  assert.doesNotMatch(src, /@anthropic-ai\/sdk|ANTHROPIC_API_KEY/, 'nothing that can bill');
});
