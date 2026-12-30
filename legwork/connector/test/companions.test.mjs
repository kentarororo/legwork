import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';
import { execFileSync } from 'child_process';
import { installCompanions, loadManifest, currentList, freshList, keepDir, companionNote, missingNote, kitState, broken } from '../src/companions.mjs';
const loadManifestFrom = m => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'lw-cman-')); fs.writeFileSync(path.join(d, 'companions.json'), JSON.stringify(m)); return loadManifest(d); };
import { unzip } from '../src/selfupdate.mjs';
import { notUsed, askedBack } from '../src/character.mjs';

const here = path.dirname(new URL(import.meta.url).pathname);
const tmp = p => fs.mkdtempSync(path.join(os.tmpdir(), p));
const sha = b => crypto.createHash('sha256').update(b).digest('hex');
function makeZip(files) {
  const src = tmp('lw-csrc-');
  for (const [f, body] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(src, f)), { recursive: true }); fs.writeFileSync(path.join(src, f), body); }
  const out = path.join(tmp('lw-czip-'), 'x.zip');
  execFileSync('zip', ['-qr', '-X', out, '.'], { cwd: src });
  return fs.readFileSync(out);
}
const addon = v => makeZip({ 'MapAddon/MapAddon.toc': `## Title: Map\n## Version: ${v}\nCore.lua\n`, 'MapAddon/Core.lua': '-- map', 'MapAddon/LICENSE.txt': 'All rights reserved.' });
const serve = (zip, seen = []) => async url => { seen.push(url); return { ok: true, arrayBuffer: async () => zip.buffer.slice(zip.byteOffset, zip.byteOffset + zip.length) }; };
const entry = (zip, v) => ({ Map: { name: 'Map Addon', folder: 'MapAddon', version: v, file: `companions/MapAddon-${v}.zip`, sha256: sha(zip), bytes: zip.length } });

test('A companion addon is installed when missing, with its licence, and the player is told to restart', async () => {
  const addons = tmp('lw-addons-'); const env = { LEGWORK_HOME: tmp('lw-home-') };
  const zip = addon('1.2.0'); const seen = [];
  const r = await installCompanions(addons, { manifest: entry(zip, '1.2.0'), env, fetchFn: serve(zip, seen), base: 'https://example.test/repo' });
  assert.equal(r.Map.installed, '1.2.0'); assert.ok(r.Map.restart);
  assert.deepEqual(seen, ['https://example.test/repo/main/legwork/dist/companions/MapAddon-1.2.0.zip']);
  assert.ok(fs.existsSync(path.join(addons, 'MapAddon', 'Core.lua')));
  assert.match(fs.readFileSync(path.join(addons, 'MapAddon', 'LICENSE.txt'), 'utf8'), /All rights reserved/, 'the author\'s licence file goes in unchanged');
  assert.match(companionNote(r), /Map Addon 1\.2\.0.*Quit and start the game once/);
  // Second run: nothing to do, nothing downloaded.
  const again = await installCompanions(addons, { manifest: entry(zip, '1.2.0'), env, fetchFn: async () => { throw new Error('no download expected'); } });
  assert.equal(again.Map.present, '1.2.0'); assert.equal(companionNote(again), undefined);
  // Legwork carries a newer one: its own copy is updated.
  const z2 = addon('1.3.0');
  const up = await installCompanions(addons, { manifest: entry(z2, '1.3.0'), env, fetchFn: serve(z2) });
  assert.equal(up.Map.installed, '1.3.0'); assert.equal(up.Map.from, '1.2.0');
});

test('A copy the player installed is never put back to an older one, a deleted one goes in again, and the switch turns it off', async () => {
  const addons = tmp('lw-addons-'); const env = { LEGWORK_HOME: tmp('lw-home-') };
  fs.mkdirSync(path.join(addons, 'MapAddon'));
  fs.writeFileSync(path.join(addons, 'MapAddon', 'MapAddon.toc'), '## Version: 1.4.0\n## X-Curse-Project-ID: 1\n');
  const z = addon('1.3.0');
  const mine = await installCompanions(addons, { manifest: entry(z, '1.3.0'), env, fetchFn: async () => { throw new Error('no download expected'); } });
  assert.equal(mine.Map.present, '1.4.0');
  assert.match(fs.readFileSync(path.join(addons, 'MapAddon', 'MapAddon.toc'), 'utf8'), /1\.4\.0/, 'the player\'s own newer copy is left alone');
  // A copy for another version of the game (its .toc has another name) is the player's too.
  const odd = tmp('lw-addons-'); fs.mkdirSync(path.join(odd, 'MapAddon')); fs.writeFileSync(path.join(odd, 'MapAddon', 'MapAddon_Vanilla.toc'), 'mine');
  const left = await installCompanions(odd, { manifest: entry(z, '1.3.0'), env: { LEGWORK_HOME: tmp('lw-home-') }, fetchFn: async () => { throw new Error('no download expected'); } });
  assert.equal(left.Map.present, 'unknown'); assert.deepEqual(fs.readdirSync(path.join(odd, 'MapAddon')), ['MapAddon_Vanilla.toc']);
  // Installed by Legwork, then deleted: put in again.
  const a2 = tmp('lw-addons-'); const env2 = { LEGWORK_HOME: tmp('lw-home-') };
  await installCompanions(a2, { manifest: entry(z, '1.3.0'), env: env2, fetchFn: serve(z) });
  fs.rmSync(path.join(a2, 'MapAddon'), { recursive: true });
  const gone = await installCompanions(a2, { manifest: entry(z, '1.3.0'), env: env2, fetchFn: serve(z) });
  assert.equal(gone.Map.installed, '1.3.0'); assert.ok(fs.existsSync(path.join(a2, 'MapAddon', 'Core.lua')));
  // Switched off in game, or by the environment.
  const a3 = tmp('lw-addons-');
  assert.ok((await installCompanions(a3, { manifest: entry(z, '1.3.0'), enabled: false, env: { LEGWORK_HOME: tmp('lw-home-') } })).Map.off);
  assert.ok((await installCompanions(a3, { manifest: entry(z, '1.3.0'), env: { LEGWORK_HOME: tmp('lw-home-'), LEGWORK_NO_COMPANIONS: '1' } })).Map.off);
  assert.ok(!fs.existsSync(path.join(a3, 'MapAddon')));
});

test('An addon the player set to Not used in game is neither installed nor updated', async () => {
  // The game folder, with what the Settings tab saved.
  const game = tmp('lw-game-');
  const sv = path.join(game, 'WTF', 'Account', 'TEST', 'SavedVariables');
  fs.mkdirSync(sv, { recursive: true }); fs.mkdirSync(path.join(game, 'Interface', 'AddOns'), { recursive: true });
  fs.writeFileSync(path.join(sv, 'Legwork.lua'), 'LegworkDB = {\n  ["settings"] = { ["unlinked"] = { ["MapAddon"] = true, ["Polestar"] = true, ["bad name/.."] = true, ["Other"] = false } },\n}\n');
  assert.deepEqual(notUsed(game), ['MapAddon', 'Polestar'], 'only real folder names set to true');
  assert.deepEqual(notUsed(tmp('lw-empty-')), [], 'nothing saved yet: everything is used');
  const z = addon('1.3.0');
  const addons = tmp('lw-addons-'); const env = { LEGWORK_HOME: tmp('lw-home-') };
  const r = await installCompanions(addons, { manifest: entry(z, '1.3.0'), env, skip: notUsed(game), fetchFn: async () => { throw new Error('no download expected'); } });
  assert.ok(r.Map.off && r.Map.notUsed); assert.ok(!fs.existsSync(path.join(addons, 'MapAddon')));
  assert.equal(companionNote(r), undefined, 'and nothing is said about a restart');
  // Legwork's own older copy isn't updated either while it's Not used; back in use, it is.
  const old = addon('1.2.0'); // built once: two zips of the same files can differ by their timestamps
  const first = await installCompanions(addons, { manifest: entry(old, '1.2.0'), env, fetchFn: serve(old) });
  assert.equal(first.Map.installed, '1.2.0', JSON.stringify(first));
  const held = await installCompanions(addons, { manifest: entry(z, '1.3.0'), env, skip: ['MapAddon'], fetchFn: async () => { throw new Error('no download expected'); } });
  assert.ok(held.Map.notUsed); assert.match(fs.readFileSync(path.join(addons, 'MapAddon', 'MapAddon.toc'), 'utf8'), /1\.2\.0/);
  const back = await installCompanions(addons, { manifest: entry(z, '1.3.0'), env, fetchFn: serve(z) });
  assert.equal(back.Map.installed, '1.3.0');
});

test('A download with the wrong checksum, or with anything but the one addon folder, is refused', async () => {
  const addons = tmp('lw-addons-'); const env = { LEGWORK_HOME: tmp('lw-home-') };
  const z = addon('1.0.0');
  const bad = await installCompanions(addons, { manifest: entry(z, '1.0.0'), env, fetchFn: serve(Buffer.from('not the file')) });
  assert.match(bad.Map.error, /wrong checksum/); assert.ok(!fs.existsSync(path.join(addons, 'MapAddon')));
  const two = makeZip({ 'MapAddon/MapAddon.toc': '## Version: 1.0.0\n', 'Other/Other.toc': '## Version: 1\n' });
  const r = await installCompanions(addons, { manifest: entry(two, '1.0.0'), env, fetchFn: serve(two) });
  assert.match(r.Map.error, /isn't a MapAddon addon/); assert.ok(!fs.existsSync(path.join(addons, 'Other')));
  assert.deepEqual(loadManifest(tmp('lw-none-')), {}, 'a build with no list installs nothing');
});

test('A release kept in parts is joined, checked as a whole and installed', async () => {
  const zip = addon('2.0.0');
  const cut = [zip.subarray(0, 100), zip.subarray(100, 250), zip.subarray(250)];
  const seen = [];
  const fetchFn = async url => { seen.push(url); const b = cut[Number(/part(\d)$/.exec(url)[1]) - 1]; return { ok: true, arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.length) }; };
  const manifest = { Map: { ...entry(zip, '2.0.0').Map, parts: 3 } };
  const addons = tmp('lw-addons-');
  const r = await installCompanions(addons, { manifest, env: { LEGWORK_HOME: tmp('lw-home-') }, fetchFn, base: 'https://example.test/repo' });
  assert.equal(r.Map.installed, '2.0.0');
  assert.deepEqual(seen, [1, 2, 3].map(i => `https://example.test/repo/main/legwork/dist/companions/MapAddon-2.0.0.zip.part${i}`));
  assert.equal(fs.readFileSync(path.join(addons, 'MapAddon', 'Core.lua'), 'utf8'), '-- map');
  // A part that isn't the author's bytes: the whole is refused and nothing is installed.
  const bad = tmp('lw-addons-');
  const wrong = async url => { const b = /part2$/.test(url) ? Buffer.alloc(150, 1) : cut[Number(/part(\d)$/.exec(url)[1]) - 1]; return { ok: true, arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.length) }; };
  const r2 = await installCompanions(bad, { manifest, env: { LEGWORK_HOME: tmp('lw-home-') }, fetchFn: wrong, waits: [] });
  assert.match(r2.Map.error, /wrong checksum/); assert.ok(!fs.existsSync(path.join(bad, 'MapAddon')));
  // A list with a silly number of parts is not used.
  const dir = tmp('lw-list-'); fs.writeFileSync(path.join(dir, 'companions.json'), JSON.stringify({ Map: { ...manifest.Map, parts: 99 } }));
  assert.deepEqual(loadManifest(dir), {});
});

// A small copy of the repository leaves dist/companions out (docs/CONTRIBUTING.md). GitHub always has it.
const NO_ZIPS = !process.env.CI && !fs.existsSync(path.join(here, '..', '..', 'dist', 'companions')) && 'dist/companions is not in this copy';
test('Each release in dist matches the list, and is its author\'s own zip with its licence', { skip: NO_ZIPS }, () => {
  const m = loadManifest(path.join(here, '..'));
  // The licence file each author ships, and a line from it.
  // PathLab's zip has no licence file: its page says All Rights Reserved, and the list says so.
  const LICENCE = { DungeonNav: ['LICENSE.txt', /All rights reserved/], LFGForever: ['LICENSE', /GNU GENERAL PUBLIC LICENSE\s+Version 3/], Pathlab: null, TacoTip: ['LICENSE', /MIT License/],
    QuestieDB: ['LICENSE.md', /alright with others forking the repository or copying code from it under the GPLv3 terms/],
    OneForAll: ['LICENSE.txt', /GNU GENERAL PUBLIC LICENSE\s+Version 3/], Polestar: ['LICENSE', /GNU General Public License as published by the Free Software\s+Foundation, version 3/] };
  assert.deepEqual(Object.keys(m).sort(), Object.keys(LICENCE).sort(), 'connector/companions.json lists every addon Legwork comes with, each with a licence check here');
  assert.deepEqual(Object.keys(m).filter(k => m[k].required), ['QuestieDB', 'OneForAll', 'Polestar'], 'the three Legwork needs come first, the quest data before the rest');
  assert.match(m.Pathlab.terms, /All rights reserved by its author.*unchanged, included with permission/);
  for (const [key, c] of Object.entries(m)) {
    const at = path.join(here, '..', '..', 'dist', c.file);
    const buf = c.parts ? Buffer.concat(Array.from({ length: c.parts }, (_, i) => fs.readFileSync(`${at}.part${i + 1}`))) : fs.readFileSync(at);
    if (c.parts) for (let i = 1; i <= c.parts; i++) assert.ok(fs.statSync(`${at}.part${i}`).size < 50 * 1024 * 1024, 'each part stays under 50 MB');
    assert.equal(sha(buf), c.sha256, key); assert.equal(buf.length, c.bytes, key);
    const d = tmp('lw-comp-'); unzip(buf, d);
    assert.deepEqual(fs.readdirSync(d).sort(), [c.folder, ...(c.folders || [])].sort());
    assert.match(fs.readFileSync(path.join(d, c.folder, c.toc || `${c.folder}.toc`), 'utf8'), new RegExp(`## Version: ${c.version.replace(/\./g, '\\.')}`));
    assert.equal(broken(d, c), false, `${key}: every file its .toc lists is there, so Legwork never takes a whole copy for a broken one`);
    if (LICENCE[key]) assert.match(fs.readFileSync(path.join(d, c.folder, LICENCE[key][0]), 'utf8'), LICENCE[key][1]);
    fs.rmSync(d, { recursive: true, force: true });
  }
});

test('A release with several addon folders goes in whole; a folder of it the player already has is left alone', async () => {
  const zip = makeZip({ 'Guide/Guide.toc': '## Version: 2.0.0\n', 'Guide/LICENSE': 'GPL', 'Guide_Nav/Guide_Nav.toc': '## Version: 2.0.0\n', 'Guide_Skins/Guide_Skins.toc': '## Version: 2.0.0\n', 'Guide_Skins/a.lua': '-- new' });
  const manifest = { Guide: { name: 'Guide', folder: 'Guide', folders: ['Guide_Nav', 'Guide_Skins'], version: '2.0.0', file: 'companions/Guide-2.0.0.zip', sha256: sha(zip), bytes: zip.length, required: true, page: 'https://example.com/guide' } };
  const addons = tmp('lw-cadd-'); const home = tmp('lw-chome-');
  fs.mkdirSync(path.join(addons, 'Guide_Skins')); fs.writeFileSync(path.join(addons, 'Guide_Skins', 'mine.lua'), '-- the player\'s own');
  const r = await installCompanions(addons, { manifest, env: { LEGWORK_HOME: home }, fetchFn: serve(zip) });
  assert.equal(r.Guide.installed, '2.0.0'); assert.equal(r.Guide.required, true);
  assert.ok(fs.existsSync(path.join(addons, 'Guide', '.legwork-installed')) && fs.existsSync(path.join(addons, 'Guide_Nav', '.legwork-installed')));
  assert.ok(fs.existsSync(path.join(addons, 'Guide_Skins', 'mine.lua')) && !fs.existsSync(path.join(addons, 'Guide_Skins', 'a.lua')), 'their own folder is untouched');
  // A zip that carries a folder the list doesn't name is refused.
  const bad = { Guide: { ...manifest.Guide, folders: ['Guide_Nav'] } };
  const addons2 = tmp('lw-cadd-');
  const r2 = await installCompanions(addons2, { manifest: bad, env: { LEGWORK_HOME: tmp('lw-chome-') }, fetchFn: serve(zip) });
  assert.match(r2.Guide.error, /isn't a Guide addon/); assert.equal(fs.readdirSync(addons2).length, 0);
  assert.match(missingNote(r2), /couldn't install Guide .*example\.com\/guide/);
});

test('An addon whose .toc is named for the game version (QuestieDB_Forever.toc) is read by that name', async () => {
  const zip = makeZip({ 'QuestData/QuestData_Forever.toc': '## Version: 1.1.16\n', 'QuestData/LICENSE.md': 'GPLv3 terms' });
  const manifest = loadManifestFrom({ QuestData: { name: 'Quest data', folder: 'QuestData', toc: 'QuestData_Forever.toc', version: '1.1.16', file: 'companions/QuestData.zip', sha256: sha(zip), bytes: zip.length } });
  const addons = tmp('lw-cadd-'); const home = tmp('lw-chome-');
  const r = await installCompanions(addons, { manifest, env: { LEGWORK_HOME: home }, fetchFn: serve(zip) });
  assert.equal(r.QuestData.installed, '1.1.16');
  const again = await installCompanions(addons, { manifest, env: { LEGWORK_HOME: home }, fetchFn: async () => { throw new Error('no second download'); } });
  assert.equal(again.QuestData.present, '1.1.16');
  assert.deepEqual(loadManifestFrom({ X: { folder: 'X', toc: '../evil.toc', file: 'companions/x.zip', sha256: 'a'.repeat(64) } }), {}, 'a .toc name with a path in it is refused');
});

// Several small addons at once, served by file name.
function kitOf(...names) {
  const zips = {}, manifest = {};
  for (const [name, bytes, required] of names) {
    const zip = makeZip({ [`${name}/${name}.toc`]: '## Version: 1.0.0\na.lua\n', [`${name}/a.lua`]: `-- ${name}` });
    zips[`${name}.zip`] = zip;
    manifest[name] = { name, folder: name, version: '1.0.0', file: `companions/${name}.zip`, sha256: sha(zip), bytes, required, page: `https://example.com/${name}` };
  }
  const seen = [];
  const fetchFn = async url => { const f = path.basename(url); seen.push(f.replace('.zip', '')); const b = zips[f]; return { ok: true, arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.length) }; };
  return { manifest, fetchFn, seen };
}
const none = async () => { throw new Error('no download expected'); };

test('Needed addons go in first, then the smallest, and each one is reported as it lands', async () => {
  const k = kitOf(['Need', 80, true], ['Huge', 115], ['Maps', 30], ['Score', 7]);
  const addons = tmp('lw-addons-'); const landed = [];
  await installCompanions(addons, { manifest: k.manifest, env: { LEGWORK_HOME: tmp('lw-home-') }, fetchFn: k.fetchFn, onEach: (key, r) => landed.push([key, r.installed, fs.existsSync(path.join(addons, key, `${key}.toc`))]) });
  assert.deepEqual(k.seen, ['Need', 'Score', 'Maps', 'Huge'], 'one big download no longer holds up the small ones');
  assert.deepEqual(landed, k.seen.map(n => [n, '1.0.0', true]));
  const m = loadManifest(path.join(here, '..'));
  assert.ok(m.TacoTip.bytes < m.DungeonNav.bytes && m.DungeonNav.bytes < m.Pathlab.bytes, 'the real list has the sizes this goes by');
  assert.deepEqual(fs.readdirSync(addons).sort(), ['Huge', 'Maps', 'Need', 'Score'], 'nothing half-finished is left behind');
});

test('One failed download is said, does not stop the others, and goes in at the next try', async () => {
  const k = kitOf(['Need', 80, true], ['Score', 7], ['Maps', 30]);
  const addons = tmp('lw-addons-'); const env = { LEGWORK_HOME: tmp('lw-home-') };
  const flaky = async (url, o) => { if (/Score/.test(url)) throw new Error('fetch failed'); return k.fetchFn(url, o); };
  const r = await installCompanions(addons, { manifest: k.manifest, env, fetchFn: flaky, waits: [] });
  assert.equal(r.Score.error, 'fetch failed'); assert.ok(r.Maps.installed);
  assert.match(missingNote(r), /couldn't install Score .*keeps trying/, 'also for one that is not required');
  assert.deepEqual(kitState(k.manifest, r), { Need: 'ready', Score: 'failed', Maps: 'ready' });
  const r2 = await installCompanions(addons, { manifest: k.manifest, env, fetchFn: k.fetchFn });
  assert.ok(r2.Score.installed); assert.equal(missingNote(r2), undefined);
});

test('Whatever goes missing goes in again: one addon, all of them, or half a copy; only Not used keeps one out', async () => {
  const k = kitOf(['Need', 80, true], ['Score', 7], ['Maps', 30]);
  const addons = tmp('lw-addons-'); const env = { LEGWORK_HOME: tmp('lw-home-') };
  const run = (o = {}) => { k.seen.length = 0; return installCompanions(addons, { manifest: k.manifest, env, fetchFn: k.fetchFn, ...o }); };
  const rm = (...f) => fs.rmSync(path.join(addons, ...f), { recursive: true });
  await run();
  rm('Score');
  assert.ok((await run()).Score.installed); assert.deepEqual(k.seen, ['Score'], 'only the missing one is downloaded');
  for (const n of ['Need', 'Score', 'Maps']) rm(n);
  const half = await run({ fetchFn: async (u, o) => { if (!/Need/.test(u)) throw new Error('closed'); return k.fetchFn(u, o); }, waits: [] });
  assert.ok(half.Need.installed && half.Score.error && half.Maps.error);
  const rest = await run();
  assert.ok(rest.Need.present && rest.Score.installed && rest.Maps.installed);
  // Legwork's own copy lost a file: repaired, nothing kept aside.
  rm('Score', 'a.lua');
  const fixed = await run(); assert.ok(fixed.Score.installed && fixed.Score.repaired); assert.ok(fs.existsSync(path.join(addons, 'Score', 'a.lua')) && !fs.existsSync(path.join(addons, 'Score.old')));
  rm('Score', 'Score.toc'); assert.ok((await run()).Score.repaired); assert.ok(!fs.existsSync(path.join(addons, 'Score.old')), 'also without its .toc');
  // Half a copy that isn't marked as Legwork's (an older version, closed in the middle): moved aside, whole one in.
  rm('Score', '.legwork-installed'); rm('Score', 'a.lua');
  assert.ok((await run()).Score.repaired); assert.ok(fs.existsSync(path.join(addons, 'Score', 'a.lua')) && fs.existsSync(path.join(addons, 'Score.old', 'Score.toc')));
  rm('Maps'); fs.mkdirSync(path.join(addons, 'Maps')); fs.writeFileSync(path.join(addons, 'Maps', 'b.lua'), 'half');
  assert.ok((await run()).Maps.installed); assert.equal(fs.readFileSync(path.join(addons, 'Maps.old', 'b.lua'), 'utf8'), 'half', 'nothing of the player\'s is deleted');
  // The player's own whole copy, any version: left alone.
  rm('Maps', '.legwork-installed');
  assert.equal((await run({ fetchFn: none })).Maps.present, '1.0.0');
  // Not used, or installing switched off: stays out, until asked for by name.
  rm('Score');
  const out = await run({ skip: ['Score'], fetchFn: none });
  assert.ok(out.Score.notUsed); assert.equal(kitState(k.manifest, out).Score, 'off');
  assert.ok((await run({ enabled: false, fetchFn: none })).Score.off);
  assert.ok((await run({ skip: ['Score'], back: { Score: 1 }, fetchFn: none })).Score.off, 'an old wish doesn\'t count twice');
  assert.ok((await run({ skip: ['Score'], enabled: false, back: { Score: Math.floor(Date.now() / 1000) + 5 } })).Score.installed);
});

test('A folder for another version of the game is said, and a stray half copy is cleaned up later', async () => {
  const k = kitOf(['Score', 7]);
  const addons = tmp('lw-addons-');
  fs.mkdirSync(path.join(addons, 'Score')); fs.writeFileSync(path.join(addons, 'Score', 'Score_Mainline.toc'), '');
  const stray = path.join(addons, '.legwork-new-Score-1'); fs.mkdirSync(stray);
  const busy = path.join(addons, '.legwork-new-Score-2'); fs.mkdirSync(busy);
  fs.utimesSync(stray, 1, 1);
  const r = await installCompanions(addons, { manifest: k.manifest, env: { LEGWORK_HOME: tmp('lw-home-') }, fetchFn: none });
  assert.equal(kitState(k.manifest, r).Score, 'blocked');
  assert.ok(!fs.existsSync(stray) && fs.existsSync(busy), 'one that may still be in use is left alone');
});

test('What the player asked for in game is read from the save file', () => {
  const game = tmp('lw-game-'); const sv = path.join(game, 'WTF', 'Account', 'TEST', 'SavedVariables');
  fs.mkdirSync(sv, { recursive: true });
  fs.writeFileSync(path.join(sv, 'Legwork.lua'), 'LegworkDB = {\n ["kitWant"] = { ["TacoTip"] = 1790000000, ["../bad"] = 5, ["Zero"] = 0 },\n}\n');
  assert.deepEqual(askedBack(game), { TacoTip: 1790000000 });
  assert.deepEqual(askedBack(tmp('lw-none-')), {});
});

test('GitHub says "too many requests": the other route, then again after a pause, and the plain reason if nothing helps', async () => {
  const k = kitOf(['Score', 7]); const env = () => ({ LEGWORK_HOME: tmp('lw-home-') });
  const no = (status, after) => ({ ok: false, status, headers: { get: h => (h === 'retry-after' ? after : null) } });
  let urls = [];
  const viaApi = async (u, o) => { urls.push(u); if (/raw\.github/.test(u)) return no(429); assert.equal(o.headers.Accept, 'application/vnd.github.raw'); return k.fetchFn(u.replace('?ref=main', '')); };
  assert.ok((await installCompanions(tmp('lw-addons-'), { manifest: k.manifest, env: env(), fetchFn: viaApi })).Score.installed);
  assert.deepEqual(urls.map(u => new URL(u).host), ['raw.githubusercontent.com', 'api.github.com']);
  let n = 0; const later = async u => (++n <= 2 ? no(429) : k.fetchFn(u));
  assert.ok((await installCompanions(tmp('lw-addons-'), { manifest: k.manifest, env: env(), fetchFn: later, waits: [0.01] })).Score.installed);
  const never = await installCompanions(tmp('lw-addons-'), { manifest: k.manifest, env: env(), fetchFn: async () => no(429), waits: [] });
  assert.match(never.Score.error, /limiting downloads/);
});

test('The small addons ride inside the extension: TacoTip and LFG Forever need no download', async () => {
  const x = tmp('lw-mcpb-'); unzip(fs.readFileSync(path.join(here, '..', '..', 'dist', 'legwork.mcpb')), x);
  const m = loadManifest(x); const addons = tmp('lw-addons-');
  const r = await installCompanions(addons, { manifest: { TacoTip: m.TacoTip, LFGForever: m.LFGForever }, env: { LEGWORK_HOME: tmp('lw-home-') }, localDir: path.join(x, 'companions'), fetchFn: none });
  assert.ok(r.TacoTip.installed && r.LFGForever.installed, JSON.stringify(r));
  assert.deepEqual(fs.readdirSync(path.join(x, 'companions')).length, 2);
  fs.rmSync(x, { recursive: true, force: true });
});

test('0.29.0: a hotfix with a fourth number arrives, and a newer copy is never put back to an older one', async () => {
  const addons = tmp('lw-addons-'); const env = { LEGWORK_HOME: tmp('lw-home-') };
  const a = addon('0.5.0'), b = addon('0.5.0.1');
  await installCompanions(addons, { manifest: entry(a, '0.5.0'), env, fetchFn: serve(a) });
  assert.equal((await installCompanions(addons, { manifest: entry(b, '0.5.0.1'), env, fetchFn: serve(b) })).Map.installed, '0.5.0.1');
  // An addon manager put the next release over it (Legwork's mark stays) and that release has other files.
  const dir = path.join(addons, 'MapAddon');
  fs.writeFileSync(path.join(dir, 'MapAddon.toc'), '## Version: 0.6.0\nNew.lua\n');
  const r = await installCompanions(addons, { manifest: entry(b, '0.5.0.1'), env, fetchFn: async () => { throw new Error('no download expected'); } });
  assert.equal(r.Map.present, '0.6.0');
});

test('0.29.0: what was downloaded is kept until it is in place, then cleared', async () => {
  const addons = tmp('lw-addons-'); const home = tmp('lw-home-'); const env = { LEGWORK_HOME: home };
  const zip = addon('2.0.0'); const third = Math.ceil(zip.length / 3); const seen = []; let down = true;
  const m = { Map: { ...entry(zip, '2.0.0').Map, parts: 3 } };
  const fetchFn = async url => {
    const n = Number(/part(\d)/.exec(url)[1]); seen.push(n);
    if (n === 3 && down) return { ok: false, status: 503 };
    const b = zip.subarray((n - 1) * third, n * third); return { ok: true, arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.length) };
  };
  assert.match((await installCompanions(addons, { manifest: m, env, fetchFn, waits: [] })).Map.error, /503/);
  assert.equal(fs.readdirSync(path.join(home, 'downloads')).length, 2);
  down = false; seen.length = 0;
  assert.equal((await installCompanions(addons, { manifest: m, env, fetchFn, waits: [] })).Map.installed, '2.0.0');
  assert.deepEqual(seen, [3], 'only the missing part is fetched');
  assert.deepEqual(fs.readdirSync(path.join(home, 'downloads')), []);
});

test('0.29.0: two AI apps at once download once', async () => {
  const addons = tmp('lw-addons-'); const env = { LEGWORK_HOME: tmp('lw-home-') };
  const zip = addon('1.0.0'); const seen = [];
  const slow = async url => { await new Promise(r => setTimeout(r, 150)); return serve(zip, seen)(url); };
  const [a, b] = await Promise.all([1, 2].map(() => installCompanions(addons, { manifest: entry(zip, '1.0.0'), env, fetchFn: slow })));
  assert.equal(seen.length, 1);
  assert.deepEqual([a, b].map(x => x.Map.installed || x.Map.present), ['1.0.0', '1.0.0']);
  // A lock left by an app that was closed goes stale.
  const lock = path.join(env.LEGWORK_HOME, 'companions.lock'); fs.writeFileSync(lock, '1'); const old = new Date(Date.now() - 60000); fs.utimesSync(lock, old, old);
  const t = Date.now(); await installCompanions(addons, { manifest: entry(zip, '1.0.0'), env, fetchFn: slow });
  assert.ok(Date.now() - t < 3000); assert.ok(!fs.existsSync(lock));
});

// 28 Dec: "polestar 0.5.1 update is out for awhile now and it hasn't updated". The player's own older copy was never
// updated and nothing said so; and an author's new release only came with a new Legwork.
test('0.36.0: every addon Legwork comes with is brought up to date, whoever put the older copy there', async () => {
  const real = loadManifest(path.join(here, '..'));
  for (const [key, c] of Object.entries(real)) for (const ours of [true, false]) {
    const addons = path.join(tmp('lw-game-'), 'AddOns'), env = { LEGWORK_HOME: tmp('lw-home-') };
    const names = [c.folder, ...(c.folders || [])], toc = f => (f === c.folder && c.toc) || `${f}.toc`;
    const zip = makeZip(Object.fromEntries(names.map(f => [`${f}/${toc(f)}`, `## Version: ${c.version}\n`])));
    for (const f of [...names]) {
      fs.mkdirSync(path.join(addons, f), { recursive: true });
      fs.writeFileSync(path.join(addons, f, toc(f)), '## Version: 0.0.9\n'); fs.writeFileSync(path.join(addons, f, 'Mine.lua'), '-- old');
      if (ours) fs.writeFileSync(path.join(addons, f, '.legwork-installed'), '{}');
    }
    const manifest = { [key]: { ...c, parts: undefined, sha256: sha(zip), bytes: zip.length } };
    const r = (await installCompanions(addons, { manifest, env, fetchFn: serve(zip) }))[key];
    assert.equal(r.installed, c.version, `${key}, ${ours ? 'put there by Legwork' : 'the player\'s own'}`); assert.equal(r.from, '0.0.9');
    for (const f of names) {
      assert.match(fs.readFileSync(path.join(addons, f, toc(f)), 'utf8'), new RegExp(c.version.replace(/\./g, '\\.')), f);
      assert.ok(!fs.existsSync(path.join(addons, f, 'Mine.lua')), 'nothing of the old release is mixed in');
      assert.equal(fs.existsSync(path.join(keepDir(addons), f, 'Mine.lua')), !ours, 'the player\'s own old copy is kept, Legwork\'s isn\'t');
    }
    assert.match(companionNote({ [key]: r }), new RegExp(`updated ${c.name.replace(/[()]/g, '.')} from 0\\.0\\.9 to .*start the game once`));
    assert.deepEqual(fs.readdirSync(addons).sort(), [...names].sort(), 'nothing is left behind in AddOns');
    const again = (await installCompanions(addons, { manifest, env, fetchFn: async () => { throw new Error('no download expected'); } }))[key];
    assert.equal(again.present, c.version);
    // Two weeks later the kept copy goes.
    const st = path.join(env.LEGWORK_HOME, 'companions.json'), s = JSON.parse(fs.readFileSync(st, 'utf8'));
    for (const f of Object.keys(s[key].aside || {})) s[key].aside[f] -= 15 * 86400;
    fs.writeFileSync(st, JSON.stringify(s));
    await installCompanions(addons, { manifest, env });
    assert.ok(!fs.existsSync(keepDir(addons)));
  }
});

test('0.36.0: a checkout, a link and a copy without a version are left alone, and a failed update leaves the old copy working', async () => {
  const z = addon('1.3.0'), manifest = entry(z, '1.3.0'), no = async () => { throw new Error('no download expected'); };
  const old = v => { const a = path.join(tmp('lw-game-'), 'AddOns'); fs.mkdirSync(path.join(a, 'MapAddon'), { recursive: true }); fs.writeFileSync(path.join(a, 'MapAddon', 'MapAddon.toc'), v); return a; };
  const git = old('## Version: 1.0.0\n'); fs.mkdirSync(path.join(git, 'MapAddon', '.git'));
  const r = await installCompanions(git, { manifest, env: { LEGWORK_HOME: tmp('lw-home-') }, fetchFn: no });
  assert.equal(r.Map.present, '1.0.0'); assert.equal(r.Map.newest, '1.3.0');
  const link = path.join(tmp('lw-game-'), 'AddOns'); fs.mkdirSync(link); fs.symlinkSync(path.join(old('## Version: 1.0.0\n'), 'MapAddon'), path.join(link, 'MapAddon'), 'junction');
  assert.equal((await installCompanions(link, { manifest, env: { LEGWORK_HOME: tmp('lw-home-') }, fetchFn: no })).Map.newest, '1.3.0');
  for (const v of ['## Title: Map\n', '## Version: @project-version@\n']) assert.ok((await installCompanions(old(v), { manifest, env: { LEGWORK_HOME: tmp('lw-home-') }, fetchFn: no })).Map.present);
  const a = old('## Version: 1.0.0\n');
  const bad = await installCompanions(a, { manifest, env: { LEGWORK_HOME: tmp('lw-home-') }, fetchFn: async () => { throw new Error('offline'); }, waits: [] });
  assert.match(bad.Map.error, /offline/); assert.match(fs.readFileSync(path.join(a, 'MapAddon', 'MapAddon.toc'), 'utf8'), /1\.0\.0/);
  const off = await installCompanions(a, { manifest, env: { LEGWORK_HOME: tmp('lw-home-') }, fetchFn: no, skip: ['MapAddon'] });
  assert.ok(off.Map.notUsed, 'Not used: left alone');
});

test('0.36.0: an author\'s new release arrives without a new Legwork', async () => {
  const dir = tmp('lw-cman-'), env = { LEGWORK_HOME: tmp('lw-home-') };
  const z1 = addon('1.2.0'), z2 = addon('1.3.0'), mine = entry(z1, '1.2.0');
  fs.writeFileSync(path.join(dir, 'companions.json'), JSON.stringify(mine));
  let list = { ...entry(z2, '1.3.0'), New: { ...entry(z2, '1.3.0').Map, folder: 'Unknown' } }, asked = 0;
  const fetchFn = async () => { asked++; const b = Buffer.from(JSON.stringify(list)); return { ok: true, arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.length) }; };
  const t = Date.now();
  const m = await freshList(dir, { env, fetchFn, now: t });
  assert.equal(m.Map.version, '1.3.0'); assert.equal(m.Map.sha256, sha(z2)); assert.deepEqual(Object.keys(m), ['Map'], 'only addons this Legwork knows');
  await freshList(dir, { env, fetchFn, now: t + 60e3 }); assert.equal(asked, 1, 'asked every few hours, not every time');
  await freshList(dir, { env, fetchFn, now: t + 4 * 3600e3 }); assert.equal(asked, 2);
  assert.equal(currentList(dir, env).Map.version, '1.3.0');
  const say = async l => { list = l; return (await freshList(dir, { env, fetchFn, force: true })).Map.version; };
  assert.equal(await say({ Map: { ...list.Map, version: '1.1.0' } }), '1.2.0', 'never older than this build\'s');
  assert.equal(await say({ Map: { ...list.Map, version: '1.4.0', needs: '99.0.0' } }), '1.2.0', 'one that needs a newer Legwork waits for it');
  assert.equal(await say({ Map: { ...list.Map, version: '1.4.0', folder: 'Other' } }), '1.2.0');
  assert.equal(await say({ Map: { ...list.Map, version: '1.4.0', file: '../../x.zip' } }), '1.2.0');
  assert.equal((await freshList(dir, { env: { LEGWORK_HOME: tmp('lw-home-') }, fetchFn: async () => { throw new Error('offline'); } })).Map.version, '1.2.0');
  let hit = 0; await freshList(dir, { env: { LEGWORK_HOME: tmp('lw-home-'), LEGWORK_NO_UPDATE_CHECK: '1' }, fetchFn: async () => { hit++; } }); assert.equal(hit, 0);
});

test('0.36.0: a new release is taken into the list only when it is that addon, whole and for WoW Forever', async () => {
  const { take, look, SOURCES } = await import('../../tools/scripts/refresh-companions.mjs');
  const real = loadManifest(path.join(here, '..'));
  assert.deepEqual(Object.keys(SOURCES).sort(), Object.keys(real).sort(), 'every addon Legwork comes with has a place to look for new releases');
  const zip = (v, more = {}, face = '16001') => makeZip({ 'MapAddon/MapAddon.toc': `## Interface: ${face}\n## Version: ${v}\nCore.lua\n`, 'MapAddon/Core.lua': '--', ...more });
  const dist = tmp('lw-dist-'); fs.mkdirSync(path.join(dist, 'companions'));
  const list = entry(zip('1.2.0'), '1.2.0'); fs.writeFileSync(path.join(dist, list.Map.file), 'old');
  const third = path.join(dist, 'T.md'); fs.writeFileSync(third, 'Map Addon 1.2.0, `companions/MapAddon-1.2.0.zip`');
  assert.throws(() => look(zip('1.3.0', { 'Evil/Evil.toc': 'x' }), list.Map), /not just MapAddon/);
  assert.throws(() => look(zip('1.3.0', {}, '11509'), list.Map), /WoW Forever/);
  assert.throws(() => look(makeZip({ 'MapAddon/MapAddon.toc': '## Interface: 16001\n## Version: 1.3.0\nGone.lua\n' }), list.Map), /lacks files/);
  assert.equal(take(list, 'Map', zip('1.1.0'), { dist }), null);
  const z = zip('1.3.0', { 'MapAddon_Data/MapAddon_Data.toc': '## Title: x\n' });
  assert.deepEqual(take(list, 'Map', z, { dist, thirdParty: third }), { from: '1.2.0', version: '1.3.0' });
  assert.equal(list.Map.sha256, sha(z)); assert.deepEqual(list.Map.folders, ['MapAddon_Data']);
  assert.deepEqual(fs.readdirSync(path.join(dist, 'companions')), ['MapAddon-1.3.0.zip']);
  assert.equal(fs.readFileSync(third, 'utf8'), 'Map Addon 1.3.0, `companions/MapAddon-1.3.0.zip`');
  assert.equal(loadManifestFrom(list).Map.version, '1.3.0');
});
