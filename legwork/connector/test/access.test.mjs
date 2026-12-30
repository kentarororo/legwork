// The two yeses Legwork needs (the game folder, its tools): found out at the start, asked for in plain words.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { probe, locate, checkAccess, askText, allowTools, appOf, saveFolder, savedFolder, greeted, markGreeted } from '../src/access.mjs';

const tmp = (n = 'lw-access-') => fs.mkdtempSync(path.join(os.tmpdir(), n));
const here = path.dirname(new URL(import.meta.url).pathname);
function wow() {
  const root = path.join(tmp(), 'World of Warcraft');
  fs.mkdirSync(path.join(root, '_forever_', 'Interface', 'AddOns'), { recursive: true });
  return root;
}
const deny = code => () => code;

test('the test file is Legwork\'s own and never stays behind', () => {
  const d = tmp();
  assert.equal(probe(d), null);
  assert.deepEqual(fs.readdirSync(d), []);
  assert.equal(probe(path.join(d, 'missing')), 'ENOENT');
});

test('finds Forever from the game folder, the Forever folder or a folder inside it, and makes nothing', () => {
  const root = wow(); const game = path.join(root, '_forever_');
  for (const p of [root, game, path.join(game, 'Interface')]) assert.deepEqual(locate(p, { defaults: [] }), { game });
  assert.equal(checkAccess(root, { defaults: [] }).ok, true);
  assert.deepEqual(fs.readdirSync(game), ['Interface']);
  const other = path.join(tmp(), 'World of Warcraft'); fs.mkdirSync(path.join(other, '_retail_'), { recursive: true });
  assert.equal(checkAccess(other, { defaults: [] }).why, 'noforever');
  assert.equal(checkAccess('/no/such/folder', { defaults: [] }).why, 'nogame');
  assert.equal(checkAccess('', { defaults: [root] }).game, game);
});

test('a folder that says no is told apart from a game that isn\'t there, with steps for that computer', () => {
  const root = wow();
  const w = checkAccess(root, { defaults: [], platform: 'win32', test: deny('EPERM'), program: 'C:\\Program Files\\Claude\\claude.exe' });
  assert.equal(w.why, 'blocked');
  const win = askText(w, 'Claude');
  assert.match(win, /isn't allowed to save into/);
  assert.match(win, /Recently blocked apps, and pick claude\.exe/);
  assert.match(win, /Leave the protection itself on/);
  assert.doesNotMatch(win, /turn (it )?off|administrator/i);
  // Windows can say "no such file" for a protected folder that is there.
  assert.equal(checkAccess(root, { defaults: [], platform: 'win32', test: deny('ENOENT') }).why, 'blocked');
  const share = askText(checkAccess(root, { defaults: [], platform: 'darwin', test: deny('EACCES') }), 'Codex');
  const privacy = askText(checkAccess(root, { defaults: [], platform: 'darwin', test: deny('EPERM') }), 'Codex');
  assert.match(share, /1\. In Finder/); assert.match(privacy, /1\. Open System Settings > Privacy & Security/);
  const shut = checkAccess(root, { defaults: [], platform: 'darwin', list: deny('EPERM') });
  assert.equal(shut.why, 'blocked'); assert.match(askText(shut, 'Claude'), /isn't allowed to open/);
  assert.match(askText(checkAccess('', { defaults: [] }), 'Claude'), /Settings > Extensions > Legwork/);
  assert.equal(askText(checkAccess(root, { defaults: [] })), '');
});

test('every app gets its own words, and none is told to use chat commands or screen control', () => {
  const names = { 'claude-ai': 'Claude', 'claude-code': 'Claude Code', 'codex-mcp-client': 'Codex', ChatGPT: 'ChatGPT', 'gemini-cli-mcp-client': 'Gemini CLI', 'cursor-vscode': 'Cursor', 'Visual Studio Code': 'VS Code', 'windsurf-client': 'Devin', 'antigravity-client': 'Antigravity', 'lmstudio-mcp-bridge': 'LM Studio', whatever: '' };
  for (const [n, app] of Object.entries(names)) { assert.equal(appOf(n), app); assert.match(allowTools(app), /tool/); }
  assert.match(allowTools('Claude'), /"Always allow", not "Allow once"/);
});

test('remembers the folder named in chat until the app\'s own setting changes, and greets each app once', () => {
  const env = { LEGWORK_HOME: tmp('lw-home-') };
  saveFolder('/games/wow', '', env);
  assert.equal(savedFolder('', env), '/games/wow');
  assert.equal(savedFolder('/picked/later', env), '');
  assert.equal(greeted('Claude', env), false); markGreeted('Claude', env);
  assert.equal(greeted('Claude', env), true); assert.equal(greeted('Codex', env), false);
  assert.equal(savedFolder('', env), '/games/wow');
});

async function connect(env, name) {
  const client = new Client({ name, version: '1' });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [path.join(here, '..', 'server.mjs')], env: { ...process.env, LEGWORK_NO_UPDATE_CHECK: '1', LEGWORK_HOME: tmp('lw-home-'), LEGWORK_WOW_PATH: '', WOW_PATH: '', ...env } }));
  return { client, call: (n, a = {}) => client.callTool({ name: n, arguments: a }) };
}

test('no game found: the first answer asks for it; naming the folder in chat installs the addon with no restart', { timeout: 60000 }, async () => {
  const home = tmp('lw-home-');
  const { client, call } = await connect({ LEGWORK_HOME: home }, 'claude-ai');
  try {
    assert.match(client.getInstructions(), /^SETUP ISN'T FINISHED/);
    const r = await call('get_character');
    assert.match(r.content[0].text, /^TELL THE PLAYER THIS FIRST[\s\S]*can't find your World of Warcraft folder/);
    const c = JSON.parse((await call('connect_game')).content[0].text);
    assert.equal(c.ready, false); assert.equal(c.why, 'nogame'); assert.match(c.alsoTell, /Always allow/);
    const wrong = JSON.parse((await call('connect_game', { folder: tmp() })).content[0].text);
    assert.equal(wrong.ready, false); assert.match(wrong.tellThePlayer, /isn't a WoW Forever folder/);
    const root = wow();
    const yes = JSON.parse((await call('connect_game', { folder: `"${root}"` })).content[0].text);
    assert.equal(yes.ready, true); assert.equal(yes.gameFolder, path.join(root, '_forever_'));
    assert.match(yes.tellThePlayer, /Always allow/);
    assert.ok(fs.existsSync(path.join(root, '_forever_', 'Interface', 'AddOns', 'Legwork_Inbox', 'Legwork_Inbox.toc')));
    assert.equal(savedFolder('', { LEGWORK_HOME: home }), root);
    assert.doesNotMatch((await call('list_plans')).content[0].text, /TELL THE PLAYER/);
  } finally { await client.close(); }
});

test('a folder that opens up later is picked up; a first answer in a new app says how to stop the asking, once', { timeout: 60000 }, async () => {
  const root = path.join(tmp(), 'World of Warcraft');
  const { client, call } = await connect({ LEGWORK_WOW_PATH: root }, 'codex-mcp-client');
  try {
    assert.equal(JSON.parse((await call('connect_game')).content[0].text).ready, false);
    fs.mkdirSync(path.join(root, '_forever_', 'Interface', 'AddOns'), { recursive: true });
    const d = await call('doctor');
    assert.match(JSON.parse(d.content[0].text).folderAccess, /^ok/);
    assert.match(d.content.at(-1).text, /First time in Codex/);
    const again = (await call('doctor')).content;
    assert.ok(!again.some(c => /First time in/.test(c.text)));
    assert.match(again.at(-1).text, /^How to use this: /, 'what to do with an answer comes with it');
  } finally { await client.close(); }
});

test('every tool says what it does to the player\'s things', { timeout: 60000 }, async () => {
  const { client } = await connect({ LEGWORK_WOW_PATH: wow() }, 'legwork-test');
  try {
    const { tools } = await client.listTools();
    const by = Object.fromEntries(tools.map(t => [t.name, t.annotations]));
    for (const t of tools) for (const k of ['readOnlyHint', 'destructiveHint', 'openWorldHint']) assert.equal(typeof t.annotations?.[k], 'boolean', `${t.name} ${k}`);
    assert.equal(by.get_character.readOnlyHint, true); assert.equal(by.save_plan.readOnlyHint, false);
    assert.deepEqual(tools.filter(t => t.annotations.destructiveHint).map(t => t.name), ['forget', 'archive_plan']);
    const listed = JSON.parse(fs.readFileSync(path.join(here, '..', 'manifest.json'), 'utf8'));
    assert.deepEqual(listed.tools.map(t => t.name).sort(), tools.map(t => t.name).sort());
    assert.equal(listed.user_config.wow_path.required, false, 'most players have the game in the usual place; Claude would refuse to switch Legwork on without it');
  } finally { await client.close(); }
});
