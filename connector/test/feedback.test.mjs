import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { appendLog, readLog, buildReport } from '../src/feedback.mjs';

const now = Math.floor(Date.now() / 1000);
const plan = { id: 'bear-prep', goal: 'Bear prep', created: now - 3600, src: { goal: 'get ready for the bear cave' },
  steps: [{ id: 'a', text: 'Pick up "Bears"', done: { t: 'quest_accepted' } }, { id: 'b', text: 'Kill 5 bears', done: { t: 'quest_ready' } }, { id: 'c', text: 'Go to the cave entrance', done: { t: 'near' } }] };
const ch = { key: 'Secret-Realm', name: 'Secret', realm: 'Realm', race: 'Orc', classFile: 'HUNTER', level: 30, faction: 'Horde', addonVersion: '0.6.0',
  journal: [
    { t: now - 3000, e: 'plan', plan: 'bear-prep' },
    { t: now - 2900, e: 'step', plan: 'bear-prep', step: 'a', how: 'auto', secs: 100 },
    { t: now - 2000, e: 'step', plan: 'bear-prep', step: 'b', how: 'manual', secs: 900 },
    { t: now - 1900, e: 'note', plan: 'bear-prep', step: 'c', text: 'entrance is on the other side' },
    { t: now - 1800, e: 'flight', from: 1, to: 2, secs: 140 },
    { t: now - 99 * 86400, e: 'note', text: 'too old to show' },
  ] };

test('the report shows each step\'s outcome, flags hand ticks and notes, and leaves out the name', () => {
  const text = buildReport({ ch, plans: [plan], log: [{ t: now - 3500, e: 'resolve', goal: 'get ready for the bear cave', steps: 3, gaps: [] }], info: { connector: '0.6.0', questie: '1.1.10', travel: 'x' } });
  assert.match(text, /\| 1 \| Pick up "Bears" \| ticked itself \| 2 min \|/);
  assert.match(text, /\| 2 \| Kill 5 bears \| ticked by hand \| 15 min \|/);
  assert.match(text, /Steps to look at[\s\S]*Kill 5 bears[\s\S]*test: quest_ready/);
  assert.match(text, /note: "entrance is on the other side"/);
  assert.match(text, /node 1 to 2: 140s/);
  assert.match(text, /get ready for the bear cave/);
  assert.doesNotMatch(text, /Secret|Realm/);
  assert.doesNotMatch(text, /too old to show/);
});

test('the connector log keeps the newest lines and never throws', () => {
  const game = fs.mkdtempSync(path.join(os.tmpdir(), 'legwork-log-'));
  const p = { game };
  for (let i = 0; i < 505; i++) appendLog(p, { e: 'resolve', goal: `g${i}` });
  const rows = readLog(p);
  assert.equal(rows.length, 500);
  assert.equal(rows[rows.length - 1].goal, 'g504');
  appendLog({ game: '/nonexistent/\0bad' }, { e: 'x' }); // must not throw
});
