import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { checkAccess } from '../src/access.mjs';
import { findGameDir, findForeverDir, paths, cleanSetting, addonTocVersion } from '../src/character.mjs';
import { readInbox, readInboxFile, settler, writeInbox, plansOf, ensureInboxAddon, installAddon } from '../src/inbox.mjs';
import { parseAssignments, toLua } from '../src/lua.mjs';
import { VERSION } from '../src/version.mjs';

// A fake install: <root>/World of Warcraft/_forever_/Interface/AddOns/QuestieDB/QuestieDB_Forever.toc
function fakeInstall() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'legwork-'));
  const wow = path.join(root, 'World of Warcraft');
  const game = path.join(wow, '_forever_');
  fs.mkdirSync(path.join(game, 'Interface', 'AddOns', 'QuestieDB'), { recursive: true });
  fs.writeFileSync(path.join(game, 'Interface', 'AddOns', 'QuestieDB', 'QuestieDB_Forever.toc'), '## Version: test\n');
  fs.mkdirSync(path.join(game, 'Interface', 'AddOns', 'Legwork'), { recursive: true });
  fs.writeFileSync(path.join(game, 'Interface', 'AddOns', 'Legwork', 'Legwork.toc'), `## Title: Legwork\n## Version: ${VERSION}\n`);
  return { root, wow, game };
}

test('finds the game from the setting, a parent or a child folder', () => {
  const { wow, game } = fakeInstall();
  assert.equal(findGameDir(wow, { defaults: [] }), game);
  assert.equal(findGameDir(game, { defaults: [] }), game);
  assert.equal(findGameDir(path.join(game, 'Interface'), { defaults: [] }), game);
});

test('an empty, unfilled or wrong setting falls back to the usual install folders', () => {
  const { wow, game } = fakeInstall();
  assert.equal(findGameDir('', { defaults: [wow] }), game);
  assert.equal(findGameDir('${user_config.wow_path}', { defaults: [wow] }), game);
  assert.equal(findGameDir('/nowhere/at/all', { defaults: [wow] }), game);
  assert.equal(cleanSetting('${user_config.wow_path}'), '');
  assert.throws(() => findGameDir('', { defaults: ['/nowhere'] }), /looked in: \/nowhere/);
});

test('a wrong setting never picks up another install sitting next to it', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'legwork-sib-'));
  const other = path.join(base, 'other-game', 'Interface', 'AddOns', 'QuestieDB');
  fs.mkdirSync(other, { recursive: true });
  fs.writeFileSync(path.join(other, 'QuestieDB_Forever.toc'), '');
  const wrong = path.join(base, 'empty', 'World of Warcraft');
  fs.mkdirSync(wrong, { recursive: true });
  assert.throws(() => findGameDir(wrong, { defaults: [] }), /Couldn't find Questie/);
});

test('0.29.1: a folder with Forever in it is the one used, whatever other folders hold a QuestieDB', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'legwork-dl-'));
  const toc = d => { const q = path.join(d, 'Interface', 'AddOns', 'QuestieDB'); fs.mkdirSync(q, { recursive: true }); fs.writeFileSync(path.join(q, 'QuestieDB_Forever.toc'), ''); };
  toc(root); // an old copy unpacked in Downloads
  const { wow: usual, game: usualGame } = fakeInstall();
  const wow = path.join(root, 'test', 'wow'), game = path.join(wow, '_forever_');
  fs.mkdirSync(game, { recursive: true });
  for (const named of [wow, game]) {
    assert.throws(() => findGameDir(named, { defaults: [usual] }), /Couldn't find Questie/);
    assert.equal(findForeverDir(named, { defaults: [usual] }), game);
    assert.equal(checkAccess(named, { defaults: [usual] }).game, game, 'the access check and the install agree');
  }
  for (const inside of ['Interface', path.join('Interface', 'AddOns')]) assert.equal(findForeverDir(path.join(game, inside), { defaults: [usual] }), game);
  toc(game);
  assert.equal(findGameDir(wow, { defaults: [usual] }), game);
  // A folder without Forever in it is a wrong setting: the usual places still help.
  assert.equal(findForeverDir(path.join(root, 'test'), { defaults: [usual] }), usualGame);
});

test('the Mac default is /Applications/World of Warcraft', async () => {
  const { defaultWowPaths } = await import('../src/character.mjs');
  assert.equal(defaultWowPaths('darwin')[0], '/Applications/World of Warcraft');
  assert.equal(defaultWowPaths('win32')[0], 'C:\\Program Files (x86)\\World of Warcraft');
  assert.ok(defaultWowPaths('win32').includes('E:\\Games\\World of Warcraft'));
});

test('saving creates the inbox addon if missing and writes a backup', () => {
  const { game } = fakeInstall();
  const p = paths(game);
  const plan = { id: 'goal', goal: 'Goal', created: 1, steps: [{ id: 'a', text: 'Step "one"', done: { t: 'manual' } }] };
  const w = writeInbox(p, { plans: { 'Hunter-Realm': [plan] } });
  assert.equal(w.created, true);
  assert.ok(fs.existsSync(path.join(p.inboxDir, 'Legwork_Inbox.toc')));
  const lua = parseAssignments(fs.readFileSync(p.inbox, 'utf8')).Legwork_Inbox;
  assert.equal(plansOf(lua, 'Hunter-Realm')[0].steps[0].text, 'Step "one"');
  assert.equal(JSON.parse(fs.readFileSync(p.mirror, 'utf8')).plans['Hunter-Realm'][0].id, 'goal');
  assert.equal(ensureInboxAddon(p), false, 'second time nothing to create');
});

test('plans wiped by an addon reinstall come back from the backup', () => {
  const { game } = fakeInstall();
  const p = paths(game);
  writeInbox(p, { plans: { 'Hunter-Realm': [{ id: 'goal', goal: 'Goal', created: 1, steps: [] }] } });
  // Old full zip: replaces Inbox.lua with an empty one.
  fs.writeFileSync(p.inbox, 'Legwork_Inbox = { plans = {} }\n');
  const r = readInbox(p);
  assert.equal(r.restored, true);
  assert.equal(plansOf(r.inbox, 'Hunter-Realm')[0].id, 'goal');
  assert.match(fs.readFileSync(p.inbox, 'utf8'), /goal/);
  // Whole folder deleted: it's recreated too.
  fs.rmSync(p.inboxDir, { recursive: true });
  const r2 = readInbox(p);
  assert.equal(r2.restored, true);
  assert.equal(r2.created, true);
});

test('the addon version is read from its .toc', () => {
  const { game } = fakeInstall();
  assert.equal(addonTocVersion(game), VERSION);
});

test('versions agree across connector, manifest and addon', () => {
  const here = path.dirname(new URL(import.meta.url).pathname);
  const manifest = JSON.parse(fs.readFileSync(path.join(here, '..', 'manifest.json'), 'utf8'));
  const pkg = JSON.parse(fs.readFileSync(path.join(here, '..', 'package.json'), 'utf8'));
  const toc = fs.readFileSync(path.join(here, '..', '..', 'addon', 'Legwork', 'Legwork.toc'), 'utf8');
  assert.equal(manifest.version, VERSION);
  assert.equal(pkg.version, VERSION);
  assert.match(toc, new RegExp(`## Version: ${VERSION.replace(/\./g, '\\.')}`));
});

test('an old inbox .toc is rewritten to list Catalog.lua, and that needs one restart', () => {
  const { game } = fakeInstall();
  const p = paths(game);
  fs.mkdirSync(p.inboxDir, { recursive: true });
  fs.writeFileSync(path.join(p.inboxDir, 'Legwork_Inbox.toc'), '## Interface: 16001\n## Title: Legwork Inbox\n## Version: 0.1.0\n\nInbox.lua\n');
  assert.equal(ensureInboxAddon(p), true, 'a new file in the .toc needs a restart');
  const toc = fs.readFileSync(path.join(p.inboxDir, 'Legwork_Inbox.toc'), 'utf8');
  assert.match(toc, /^Catalog\.lua$/m);
  assert.match(toc, new RegExp(`## Version: ${VERSION.replace(/\./g, '\\.')}`));
  assert.ok(fs.existsSync(path.join(p.inboxDir, 'Catalog.lua')), 'an empty catalogue placeholder');
  assert.equal(ensureInboxAddon(p), false, 'nothing to do the second time');
});

test('an addon installed by CurseForge or Wago is never overwritten', () => {
  const { game } = fakeInstall();
  const p = paths(game);
  fs.writeFileSync(path.join(p.legwork, 'Legwork.toc'), '## Title: Legwork\n## Version: 0.1.0\n## X-Curse-Project-ID: 12345\n');
  const bundled = fs.mkdtempSync(path.join(os.tmpdir(), 'legwork-bundle-'));
  fs.mkdirSync(path.join(bundled, 'Legwork'));
  fs.writeFileSync(path.join(bundled, 'Legwork', 'Legwork.toc'), '## Version: 9.9.9\n');
  const r = installAddon(p, bundled);
  assert.equal(r.skipped, 'installed by an addon manager');
  assert.match(fs.readFileSync(path.join(p.legwork, 'Legwork.toc'), 'utf8'), /0\.1\.0/);
});

test('the inbox write retries a rename Windows refuses for a moment', () => {
  const { game } = fakeInstall();
  const p = paths(game);
  const real = fs.renameSync;
  let fails = 2;
  fs.renameSync = (a, b) => { if (fails-- > 0) { const e = new Error('busy'); e.code = 'EPERM'; throw e; } return real(a, b); };
  try { writeInbox(p, { plans: { 'Hunter-Realm': [{ id: 'x', goal: 'X', steps: [] }] } }); }
  finally { fs.renameSync = real; }
  assert.equal(readInbox(p).inbox.plans['Hunter-Realm'][0].id, 'x');
});

test('a first install puts the addon in place before Questie is installed', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'legwork-'));
  const wow = path.join(root, 'World of Warcraft');
  fs.mkdirSync(path.join(wow, '_forever_'), { recursive: true });
  assert.throws(() => findGameDir(wow, { defaults: [] }));
  const game = findForeverDir(wow, { defaults: [] });
  assert.equal(game, path.join(wow, '_forever_'));
  const p = paths(game);
  const bundled = fs.mkdtempSync(path.join(os.tmpdir(), 'legwork-b-'));
  fs.mkdirSync(path.join(bundled, 'Legwork'));
  fs.writeFileSync(path.join(bundled, 'Legwork', 'Legwork.toc'), `## Version: ${VERSION}\n`);
  ensureInboxAddon(p);
  const a = installAddon(p, bundled);
  assert.equal(a.updated, true);
  assert.ok(fs.existsSync(path.join(game, 'Interface', 'AddOns', 'Legwork', 'Legwork.toc')));
  assert.ok(fs.existsSync(path.join(game, 'Interface', 'AddOns', 'Legwork_Inbox', 'Legwork_Inbox.toc')));
  // No Forever folder at all: nothing is made.
  assert.equal(findForeverDir(path.join(root, 'nothing'), { defaults: [] }), null);
});

test('A Legwork folder linked to a checkout of the code is never written into; any other link is updated', () => {
  const { game } = fakeInstall();
  const p = paths(game);
  const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'legwork-link-'));
  const bundled = tmp(); fs.mkdirSync(path.join(bundled, 'Legwork')); fs.writeFileSync(path.join(bundled, 'Legwork', 'Legwork.toc'), '## Version: 9.9.9\n');
  const mine = '## Version: 0.1.0\n# my own work\n';
  const link = (git, deep) => {
    const repo = tmp(), addon = path.join(repo, deep || '.', 'addon', 'Legwork');
    fs.mkdirSync(addon, { recursive: true }); fs.writeFileSync(path.join(addon, 'Legwork.toc'), mine);
    if (git) fs.mkdirSync(path.join(repo, '.git'));
    fs.rmSync(p.legwork, { recursive: true, force: true }); fs.symlinkSync(addon, p.legwork, 'junction');
    return path.join(addon, 'Legwork.toc');
  };
  for (const deep of ['', 'legwork']) {
    const work = link(true, deep);
    assert.match(installAddon(p, bundled).skipped, /own copy of the code/);
    assert.equal(fs.readFileSync(work, 'utf8'), mine);
  }
  link(false);
  assert.ok(installAddon(p, bundled).updated);
});

test('An older Legwork that writes in the very moment this one puts the file right is still put right', () => {
  const { game } = fakeInstall();
  const p = paths(game);
  const connector = () => readInboxFile(p).legwork.connector;
  const old = () => fs.writeFileSync(p.inbox, `Legwork_Inbox = ${toLua({ version: 1, written: 1, plans: {}, legwork: { connector: '0.33.1' } })}\n`);
  writeInbox(p, { plans: {} }); old();
  let late = true;
  const settle = settler(p, { write: (...a) => { writeInbox(...a); if (late) old(); late = false; } });
  settle(); assert.equal(connector(), '0.33.1', 'the older one was quicker');
  settle(); assert.equal(connector(), VERSION);
  settle(); settle(); old(); settle(); assert.equal(connector(), VERSION, 'and any time later');
});
