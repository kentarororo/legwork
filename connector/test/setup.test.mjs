// The install line's setup step: adds Legwork to the AI apps it finds, keeps everything else.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { addToJson, addToCodex, setup } from '../src/setup.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'legwork-setup-'));
const entry = { command: '/usr/local/bin/node', args: ['/home/me/legwork/app/start.mjs'] };

test('JSON apps: adds Legwork, keeps other servers and settings, backs the file up, leaves unreadable files alone', () => {
  const d = tmp(); const f = path.join(d, 'settings.json');
  fs.writeFileSync(f, JSON.stringify({ theme: 'dark', mcpServers: { other: { command: 'x' } } }));
  assert.deepEqual(addToJson(f, 'mcpServers', entry), { added: true });
  const doc = JSON.parse(fs.readFileSync(f, 'utf8'));
  assert.equal(doc.theme, 'dark');
  assert.deepEqual(doc.mcpServers.other, { command: 'x' });
  assert.deepEqual(doc.mcpServers.legwork, entry);
  assert.ok(fs.existsSync(`${f}.legwork-backup`));
  assert.deepEqual(addToJson(f, 'mcpServers', entry), { same: true });
  assert.deepEqual(addToJson(f, 'mcpServers', { ...entry, args: ['/new/start.mjs'] }), { updated: true });
  const vs = path.join(d, 'mcp.json');
  addToJson(vs, 'servers', entry, { type: true });
  assert.equal(JSON.parse(fs.readFileSync(vs, 'utf8')).servers.legwork.type, 'stdio');
  const c = path.join(d, 'comments.json');
  fs.writeFileSync(c, '{ // a comment\n "mcpServers": {} }');
  assert.ok(addToJson(c, 'mcpServers', entry).skipped);
  assert.equal(fs.readFileSync(c, 'utf8'), '{ // a comment\n "mcpServers": {} }');
});

test('Codex: one [mcp_servers.legwork] table, replaced on update, the rest of config.toml kept', () => {
  const d = tmp(); const f = path.join(d, 'config.toml');
  fs.writeFileSync(f, 'model = "gpt-5"\n\n[mcp_servers.legwork]\ncommand = "old"\n\n[mcp_servers.other]\ncommand = "x"\n');
  assert.deepEqual(addToCodex(f, entry), { updated: true });
  const text = fs.readFileSync(f, 'utf8');
  assert.equal((text.match(/\[mcp_servers\.legwork\]/g) || []).length, 1);
  assert.match(text, /model = "gpt-5"/);
  assert.match(text, /\[mcp_servers\.other\]\ncommand = "x"/);
  assert.match(text, /command = "\/usr\/local\/bin\/node"\nargs = \["\/home\/me\/legwork\/app\/start\.mjs"\]/);
  assert.doesNotMatch(text, /"old"/);
  assert.deepEqual(addToCodex(f, entry), { same: true });
});

test('setup: only apps that are installed, the addon into the game, and lines for the rest', () => {
  const home = tmp();
  fs.mkdirSync(path.join(home, '.codex')); fs.mkdirSync(path.join(home, '.cursor'));
  const game = path.join(home, 'World of Warcraft', '_forever_');
  fs.mkdirSync(path.join(game, 'Interface', 'AddOns'), { recursive: true });
  const appDir = path.join(home, 'Legwork', 'app');
  fs.mkdirSync(appDir, { recursive: true });
  fs.cpSync(new URL('../../addon', import.meta.url), path.join(appDir, 'addon'), { recursive: true });
  const r = setup({ appDir, node: '/usr/bin/node', wowPath: path.join(home, 'World of Warcraft'), home, platform: 'linux', env: {} });
  assert.deepEqual(r.apps, ['Codex and ChatGPT desktop', 'Cursor']);
  assert.ok(!fs.existsSync(path.join(home, '.gemini')), 'no folder made for an app that is not installed');
  assert.ok(fs.existsSync(path.join(game, 'Interface', 'AddOns', 'Legwork', 'Legwork.toc')));
  assert.ok(fs.existsSync(path.join(game, 'Interface', 'AddOns', 'Legwork_Inbox')));
  const text = r.lines.join('\n');
  assert.match(text, /ChatGPT desktop/);
  assert.match(text, /claude mcp add --scope user legwork -- \/usr\/bin\/node/);
  assert.ok(fs.existsSync(path.join(home, 'Legwork', 'legwork-mcp.json')));
});

test('what the player chose for Legwork in an app survives an update; a yes to the installer is written down', () => {
  const d = tmp(); const f = path.join(d, 'config.toml');
  fs.writeFileSync(f, '[mcp_servers.legwork]\ncommand = "old"\nargs = [\n  "a",\n  "b"\n]\nenv = { LEGWORK_WOW_PATH = "/games/wow" }\ntool_timeout_sec = 300\n\n[mcp_servers.legwork.tools.guide]\napproval_mode = "approve"\n\n[mcp_servers.other]\ncommand = "x"\ndefault_tools_approval_mode = "prompt"\n');
  addToCodex(f, entry);
  let text = fs.readFileSync(f, 'utf8');
  assert.match(text, /\[mcp_servers\.legwork\]\ncommand = "\/usr\/local\/bin\/node"\nargs = \["[^\n]+"\]\nenv = \{ LEGWORK_WOW_PATH = "\/games\/wow" \}\ntool_timeout_sec = 300\n\n\[mcp_servers\.legwork\.tools\.guide\]\napproval_mode = "approve"\n$/);
  assert.match(text, /\[mcp_servers\.other\]\ncommand = "x"\ndefault_tools_approval_mode = "prompt"\n/);
  assert.doesNotMatch(text, /"old"|"b"/);
  assert.deepEqual(addToCodex(f, entry), { same: true });
  addToCodex(f, entry, { allow: true });
  text = fs.readFileSync(f, 'utf8');
  assert.equal((text.match(/default_tools_approval_mode = "approve"/g) || []).length, 1);
  assert.match(text, /default_tools_approval_mode = "prompt"/, "another server's setting is not touched");
  addToCodex(f, entry); // a later update without the question
  assert.equal(fs.readFileSync(f, 'utf8').match(/default_tools_approval_mode = "approve"/g).length, 1);

  const j = path.join(d, 'gemini.json');
  fs.writeFileSync(j, JSON.stringify({ mcpServers: { legwork: { command: 'old', args: [], env: { LEGWORK_WOW_PATH: '/w' }, timeout: 9 } } }));
  addToJson(j, 'mcpServers', entry);
  assert.deepEqual(JSON.parse(fs.readFileSync(j, 'utf8')).mcpServers.legwork, { ...entry, env: { LEGWORK_WOW_PATH: '/w' }, timeout: 9 });
});

test('setup asks for the yes in each app, and only writes "always allow" after one', () => {
  const run = allowTools => {
    const home = tmp(); fs.mkdirSync(path.join(home, '.codex')); fs.mkdirSync(path.join(home, '.gemini')); fs.writeFileSync(path.join(home, '.gemini', 'settings.json'), '{}');
    fs.mkdirSync(path.join(home, 'World of Warcraft', '_forever_', 'Interface', 'AddOns'), { recursive: true });
    const appDir = path.join(home, 'Legwork', 'app'); fs.mkdirSync(appDir, { recursive: true });
    const r = setup({ appDir, wowPath: path.join(home, 'World of Warcraft'), home, platform: 'linux', env: {}, allowTools });
    return { text: r.lines.join('\n'), codex: fs.readFileSync(path.join(home, '.codex', 'config.toml'), 'utf8'), gemini: fs.readFileSync(path.join(home, '.gemini', 'settings.json'), 'utf8') };
  };
  const no = run(false), yes = run(true);
  assert.match(no.text, /When Codex asks to run a Legwork tool/);
  assert.doesNotMatch(no.codex + no.gemini, /approve|trust/);
  assert.match(yes.codex, /default_tools_approval_mode = "approve"/); assert.match(yes.gemini, /"trust": true/);
});
