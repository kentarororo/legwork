// The install line's setup step: adds Legwork to the AI apps it finds, keeps everything else.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { addToJson, addToCodex, setup, appTargets, remove, doubled, addToClaudeCode } from '../src/setup.mjs';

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

test('the installer: only the ticked apps, also one that has not been opened yet; Claude where Windows keeps its file; out again', () => {
  const home = tmp(), appData = path.join(home, 'AppData', 'Roaming'), local = path.join(home, 'AppData', 'Local'), env = { APPDATA: appData, LOCALAPPDATA: local };
  const store = path.join(local, 'Packages', 'Claude_abc'), inside = path.join(store, 'LocalCache', 'Roaming', 'Claude', 'claude_desktop_config.json');
  for (const d of [path.join(home, '.cursor'), path.join(appData, 'Claude'), store]) fs.mkdirSync(d, { recursive: true });
  const outside = path.join(appData, 'Claude', 'claude_desktop_config.json');
  fs.writeFileSync(outside, JSON.stringify({ preferences: { a: 1 }, mcpServers: { other: { command: 'x' } } }));
  const appDir = path.join(home, 'Legwork', 'app'); fs.mkdirSync(appDir, { recursive: true });
  const go = picked => setup({ appDir, node: 'C:\\n\\node.exe', home, platform: 'win32', env, picked });
  assert.deepEqual(go(['claude', 'chatgpt', 'claude-code', 'nonsense']).apps, ['Claude', 'Codex and ChatGPT desktop']);
  for (const f of [outside, inside]) assert.equal(JSON.parse(fs.readFileSync(f, 'utf8')).mcpServers.legwork.command, 'C:\\n\\node.exe');
  assert.deepEqual(JSON.parse(fs.readFileSync(outside, 'utf8')).preferences, { a: 1 });
  assert.match(fs.readFileSync(path.join(home, '.codex', 'config.toml'), 'utf8'), /mcp_servers\.legwork/, 'ticked, so ready for its first start');
  assert.ok(!fs.existsSync(path.join(home, '.cursor', 'mcp.json')), 'not ticked, not touched');

  fs.appendFileSync(path.join(home, '.codex', 'config.toml'), '\n[mcp_servers.legwork.tools.guide]\napproval_mode = "approve"\n\n[mcp_servers.other]\ncommand = "x"\n');
  assert.deepEqual(remove({ home, platform: 'win32', env }), ['Claude', 'Codex and ChatGPT desktop']);
  assert.deepEqual(JSON.parse(fs.readFileSync(outside, 'utf8')), { preferences: { a: 1 }, mcpServers: { other: { command: 'x' } } });
  const toml = fs.readFileSync(path.join(home, '.codex', 'config.toml'), 'utf8');
  assert.doesNotMatch(toml, /legwork/); assert.match(toml, /\[mcp_servers\.other\]\ncommand = "x"/);
  assert.deepEqual(remove({ home, platform: 'win32', env }), []);

  // Legwork is in Claude as an extension already: a second one would answer over it.
  const ext = path.join(store, 'LocalCache', 'Roaming', 'Claude', 'Claude Extensions', 'legwork'); fs.mkdirSync(ext, { recursive: true });
  fs.writeFileSync(path.join(ext, 'manifest.json'), JSON.stringify({ name: 'legwork', version: '0.1.0' }));
  const r = go(['claude']);
  assert.match(r.lines.join('\n'), /Claude: Legwork is already there as an extension/);
  assert.ok(!JSON.parse(fs.readFileSync(outside, 'utf8')).mcpServers.legwork);
  assert.ok(appTargets(home, 'darwin', {}).some(t => t.id === 'claude' && /Application Support/.test(t.file)));
});

test('an old Legwork extension: out when Claude is closed, everything else in Claude as it was; never two, never none', () => {
  const make = (shape = 'map') => {
    const home = tmp(), appData = path.join(home, 'Roaming'), env = { APPDATA: appData, LOCALAPPDATA: path.join(home, 'Local') };
    const claude = path.join(env.LOCALAPPDATA, 'Packages', 'Claude_abc', 'LocalCache', 'Roaming', 'Claude'), exts = path.join(claude, 'Claude Extensions'), set = path.join(claude, 'Claude Extensions Settings');
    const wow = path.join(home, 'Games', 'World of Warcraft'); fs.mkdirSync(path.join(wow, '_forever_', 'Interface', 'AddOns'), { recursive: true }); fs.mkdirSync(set, { recursive: true });
    const add = (id, name, version) => { fs.mkdirSync(path.join(exts, id), { recursive: true }); fs.writeFileSync(path.join(exts, id, 'manifest.json'), JSON.stringify({ name, version })); fs.writeFileSync(path.join(set, `${id}.json`), JSON.stringify({ isEnabled: true, userConfig: name === 'legwork' ? { wow_path: wow } : {} })); };
    add('local.dxt.ken.legwork', 'legwork', '0.12.0'); add('local.mcpb.the-legwork-authors.legwork', 'legwork', '0.32.7'); add('ant.dir.other', 'legwork-timer', '1.0.0');
    const ids = ['local.dxt.ken.legwork', 'local.mcpb.the-legwork-authors.legwork', 'ant.dir.other'], list = path.join(claude, 'extensions-installations.json');
    fs.writeFileSync(list, JSON.stringify(shape === 'map' ? { extensions: Object.fromEntries(ids.map(id => [id, { id, version: '1' }])) } : { extensions: ids.map(id => ({ id })) }));
    const appDir = path.join(home, 'Legwork', 'app'); fs.mkdirSync(appDir, { recursive: true });
    const config = path.join(claude, 'claude_desktop_config.json');
    const at = { home, platform: 'win32', env };
    return { ...at, at, exts, set, list, config, wow, go: claudeClosed => setup({ appDir, node: 'node.exe', ...at, picked: ['claude'], claudeClosed }), kept: path.join(home, 'Legwork', 'old-claude-extension') };
  };
  for (const shape of ['map', 'array']) {
    const c = make(shape), before = fs.readFileSync(c.list, 'utf8');
    assert.match(c.go(false).lines.join('\n'), /already there as an extension .*quit Claude completely and run this again/);
    assert.ok(!fs.existsSync(c.config)); assert.equal(fs.readFileSync(c.list, 'utf8'), before); assert.equal(fs.readdirSync(c.exts).length, 3);
    const text = c.go(true).lines.join('\n');
    assert.match(text, /old Legwork extension \(0\.12\.0\) is taken out/); assert.match(text, /old Legwork extension \(0\.32\.7\) is taken out/);
    assert.deepEqual(fs.readdirSync(c.exts), ['ant.dir.other']); assert.deepEqual(fs.readdirSync(c.set), ['ant.dir.other.json']);
    const left = JSON.parse(fs.readFileSync(c.list, 'utf8')).extensions;
    assert.deepEqual(shape === 'map' ? Object.keys(left) : left.map(x => x.id), ['ant.dir.other']);
    assert.equal(JSON.parse(fs.readFileSync(c.config, 'utf8')).mcpServers.legwork.env.LEGWORK_WOW_PATH, c.wow, 'the game folder moves along');
    assert.ok(fs.existsSync(path.join(c.kept, 'local.dxt.ken.legwork', 'manifest.json')));
    assert.equal(doubled(c.at), false);
  }
  // A list that can't be read: the extension stays, and no second Legwork next to it.
  const c = make(); fs.writeFileSync(c.list, '{ broken');
  assert.match(c.go(true).lines.join('\n'), /couldn't take the old Legwork extension out/);
  assert.equal(fs.readdirSync(c.exts).length, 3); assert.ok(!JSON.parse(fs.readFileSync(c.config, 'utf8')).mcpServers.legwork);
  addToJson(c.config, 'mcpServers', entry); assert.equal(doubled(c.at), true);
});

test('other apps: an older Legwork under another name goes, anything else stays', async () => {
  const d = tmp(), f = path.join(d, 'mcp.json'), other = { command: 'node', args: ['/x/notes/server.mjs'] };
  fs.writeFileSync(f, JSON.stringify({ mcpServers: { Legwork: { command: 'node', args: ['/old/server.mjs'] }, wow: { command: 'node', args: ['C:\\\\Users\\\\me\\\\legwork-0.9\\\\server.mjs'.replace(/\\\\/g, '\\')] }, notes: other, 'legwork-timer': { command: 'timer' } } }));
  assert.deepEqual(addToJson(f, 'mcpServers', entry), { added: true, gone: ['Legwork', 'wow'] });
  assert.deepEqual(JSON.parse(fs.readFileSync(f, 'utf8')).mcpServers, { notes: other, 'legwork-timer': { command: 'timer' }, legwork: entry });
  assert.deepEqual(addToJson(f, 'mcpServers', entry), { same: true });

  const t = path.join(d, 'config.toml');
  fs.writeFileSync(t, 'model = "gpt-5"\n\n[mcp_servers.wow]\ncommand = "node"\nargs = [\n  "C:\\\\legwork\\\\server.mjs"\n]\n\n[mcp_servers.wow.env]\nA = "1"\n\n[mcp_servers."Legwork"]\ncommand = "x"\n\n[mcp_servers.notes]\ncommand = "node"\nargs = ["/x/notes/server.mjs"]\n\n[profiles.a]\nb = 1\n');
  assert.deepEqual(addToCodex(t, entry), { added: true, gone: ['wow', 'Legwork'] });
  const text = fs.readFileSync(t, 'utf8');
  assert.doesNotMatch(text, /wow|"Legwork"|A = "1"/); assert.match(text, /model = "gpt-5"\n\n\[mcp_servers\.notes\]\ncommand = "node"\nargs = \["\/x\/notes\/server\.mjs"\]\n\n\[profiles\.a\]\nb = 1\n/);
  assert.deepEqual(addToCodex(t, entry), { same: true });

  fs.writeFileSync(path.join(d, '.claude.json'), JSON.stringify({ mcpServers: { 'legwork for wow': { command: 'x' }, legwork: { command: 'y' }, notes: other } }));
  const ran = [], say = await addToClaudeCode(entry, { bin: 'claude', home: d, run: async (b, a) => { ran.push(a.join(' ')); return true; } });
  assert.deepEqual(ran, ['mcp remove --scope user legwork for wow', 'mcp remove --scope user legwork', `mcp add --scope user legwork -- ${entry.command} ${entry.args[0]}`]);
  assert.match(say, /older one taken out/);
});
