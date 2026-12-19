// The OneForAll reader runs Lua files from the player's AddOns folder, so it must be a sandbox.
// These use small fake OneForAll folders, never OneForAll's own files.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { loadOneForAll } from '../src/oneforall.mjs';

function fakeAddon(files, version = '1.0') {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'lw-ofa-'));
  const dir = path.join(root, 'OneForAll');
  fs.mkdirSync(path.join(dir, 'Data'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'OneForAll.toc'), `## Version: ${version}\n${Object.keys(files).map(f => `Data\\${f}`).join('\n')}\n`);
  for (const [f, src] of Object.entries(files)) fs.writeFileSync(path.join(dir, 'Data', f), src);
  return root;
}

test('OneForAll data loads in the sandbox', () => {
  const root = fakeAddon({ 'Keys.lua': 'local _, FLT = ...\nFLT.DUNGEON_KEYS = { ["Test Hall"] = { { name = "Test Key", steps = { { name = "Step", quest = 5 } } } } }\n' });
  const o = loadOneForAll(root);
  assert.equal(o.version, '1.0');
  assert.deepEqual(o.failed, []);
  assert.equal(o.data.DUNGEON_KEYS['Test Hall'][0].name, 'Test Key');
});

test('No os, io, package, debug or code loading inside the sandbox', () => {
  const marker = path.join(os.tmpdir(), `lw-ofa-pwned-${process.pid}`);
  const root = fakeAddon({
    'A.lua': `local _, FLT = ...\nFLT.DUNGEON_KEYS = { probe = { { name = tostring(os) .. "|" .. tostring(io) .. "|" .. tostring(package) .. "|" .. tostring(debug) .. "|" .. tostring(dofile) .. "|" .. tostring(loadfile) .. "|" .. tostring(load) .. "|" .. tostring(loadstring) .. "|" .. tostring(require) .. "|" .. tostring(string.dump) } } }\n`,
    'B.lua': `os.execute("touch ${marker}")\n`,
    'C.lua': `io.open("${marker}", "w")\n`,
  });
  const o = loadOneForAll(root);
  assert.equal(o.data.DUNGEON_KEYS.probe[0].name, 'nil|nil|nil|nil|nil|nil|nil|nil|nil|nil');
  assert.deepEqual(o.failed, ['Data/B.lua', 'Data/C.lua']);
  assert.equal(fs.existsSync(marker), false);
});

test('Bytecode is refused and an endless loop is stopped', () => {
  const root = fakeAddon({
    'Loop.lua': 'while true do end\n',
    'Bin.lua': '\x1bLua\x52\x00 not text',
    'Ok.lua': 'local _, FLT = ...\nFLT.CLASS_QUESTS = { milestones = {} }\n',
  });
  const t = Date.now();
  const o = loadOneForAll(root);
  assert.deepEqual(o.failed.sort(), ['Data/Bin.lua', 'Data/Loop.lua']);
  assert.deepEqual(o.data.CLASS_QUESTS, { milestones: {} });
  assert.ok(Date.now() - t < 30000, 'the cap stops the loop');
});

test('A OneForAll installed later is found (nothing cached as missing)', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'lw-ofa-'));
  assert.equal(loadOneForAll(root), null);
  const later = fakeAddon({ 'K.lua': 'local _, FLT = ...\nFLT.DUNGEON_KEYS = {}\n' });
  fs.renameSync(path.join(later, 'OneForAll'), path.join(root, 'OneForAll'));
  assert.ok(loadOneForAll(root));
});
