// Builds dist/: Legwork-addon.zip (the two addon folders, never a plans file) and legwork.mcpb
// (the Claude desktop extension). Fails if the version numbers disagree.
//   node legwork/tools/scripts/build.mjs
import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFileSync } from 'child_process';
import { VERSION } from '../../connector/src/version.mjs';
import { INSTRUCTIONS, RULES } from '../../connector/src/instructions.mjs';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');
const dist = path.join(root, 'dist');
const run = (cmd, args, cwd) => execFileSync(cmd, args, { cwd, stdio: ['ignore', 'pipe', 'inherit'] });

const manifest = JSON.parse(fs.readFileSync(path.join(root, 'connector', 'manifest.json'), 'utf8'));
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'connector', 'package.json'), 'utf8'));
const toc = /## Version: (.+)/.exec(fs.readFileSync(path.join(root, 'addon', 'Legwork', 'Legwork.toc'), 'utf8'))[1].trim();
const bad = [['manifest.json', manifest.version], ['package.json', pkg.version], ['Legwork.toc', toc]].filter(([, v]) => v !== VERSION);
if (bad.length) { console.error(`Version mismatch with ${VERSION}: ${bad.map(([f, v]) => `${f} says ${v}`).join(', ')}`); process.exit(1); }

fs.mkdirSync(dist, { recursive: true });

// Companion addons (other authors' releases, shipped unchanged with their permission): the list rides in
// the extension with the small zips, the others stay in dist/companions where the connector downloads them from. Each zip must
// match the checksum in the list.
const companions = JSON.parse(fs.readFileSync(path.join(root, 'connector', 'companions.json'), 'utf8'));
for (const [key, c] of Object.entries(companions)) {
  const f = path.join(dist, c.file);
  // A zip over GitHub's 100 MB file limit is kept as byte ranges of the same file: joined, it must match.
  const buf = c.parts ? Buffer.concat(Array.from({ length: c.parts }, (_, i) => fs.readFileSync(`${f}.part${i + 1}`))) : fs.readFileSync(f);
  const sum = (await import('crypto')).createHash('sha256').update(buf).digest('hex');
  if (sum !== c.sha256 || buf.length !== c.bytes) { console.error(`Companion ${key}: dist/${c.file} doesn't match connector/companions.json`); process.exit(1); }
}

// Paste-in instructions for AI apps that don't hand an MCP server's own instructions to the model.
fs.writeFileSync(path.join(root, 'docs', 'AGENT-INSTRUCTIONS.md'), `# Legwork: instructions for your AI app

Most MCP apps pass these to the model automatically when Legwork connects. If yours doesn't (it answers
without calling the Legwork tools, or doesn't save the plan), paste the text below into the app's custom
instructions, project instructions, system prompt or \`AGENTS.md\`.

Generated from \`connector/src/instructions.mjs\` by the build (Legwork ${VERSION}).

\`\`\`text
${INSTRUCTIONS}
\`\`\`

## What comes with each answer

The rest travels with the tools: every answer ends with "How to use this". Nothing to paste; here for reading.

${Object.entries(RULES).map(([k, v]) => `- **${k}**: ${v}`).join('\n')}
`);

// Addon zip: the Legwork folder only. The connector creates Legwork_Inbox (where your plans live)
// itself, so replacing folders on an update can never wipe your plans.
// GPL s.4: every copy carries the licence, so the addon folder gets LICENSE, AUTHORS and THIRD_PARTY.md.
for (const f of ['../LICENSE', 'docs/AUTHORS', 'docs/THIRD_PARTY.md']) fs.copyFileSync(path.join(root, f), path.join(root, 'addon', 'Legwork', path.basename(f)));
const addonZip = path.join(dist, 'Legwork-addon.zip');
fs.rmSync(addonZip, { force: true });
run('zip', ['-qr', '-X', addonZip, 'Legwork', '-x', '*.DS_Store'], path.join(root, 'addon'));

// Extension: manifest, server, sources and production dependencies.
const stage = fs.mkdtempSync(path.join(os.tmpdir(), 'legwork-mcpb-'));
for (const f of ['manifest.json', 'start.mjs', 'server.mjs', 'package.json', 'package-lock.json', 'companions.json', 'icon.png']) fs.copyFileSync(path.join(root, 'connector', f), path.join(stage, f));
fs.cpSync(path.join(root, 'connector', 'src'), path.join(stage, 'src'), { recursive: true });
for (const f of ['../LICENSE', 'docs/AUTHORS', 'docs/THIRD_PARTY.md']) fs.copyFileSync(path.join(root, f), path.join(stage, path.basename(f)));
// So do the small companion zips, as they are: those players get without any download.
const RIDES = 9 * 1024 * 1024;
fs.mkdirSync(path.join(stage, 'companions'));
for (const c of Object.values(companions)) if (!c.required && !c.parts && c.bytes < RIDES) fs.copyFileSync(path.join(dist, c.file), path.join(stage, 'companions', path.basename(c.file)));
// The addon rides along: the connector installs or updates it in the game folder by itself.
fs.cpSync(path.join(root, 'addon', 'Legwork'), path.join(stage, 'addon', 'Legwork'), { recursive: true, filter: f => !f.endsWith('.DS_Store') });
run('npm', ['ci', '--omit=dev', '--no-audit', '--no-fund', '--silent'], stage);
// Type files and source maps aren't needed to run, and they're most of the Anthropic SDK's size.
(function prune(d) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const f = path.join(d, e.name);
    if (e.isDirectory()) prune(f);
    else if (/\.(d\.[cm]?ts|map)$/.test(e.name)) fs.rmSync(f);
  }
})(path.join(stage, 'node_modules'));
const mcpb = path.join(dist, 'legwork.mcpb');
fs.rmSync(mcpb, { force: true });
run('zip', ['-qr', '-X', mcpb, '.'], stage);
fs.rmSync(stage, { recursive: true, force: true });

// What the connectors in the wild download to update themselves (src/selfupdate.mjs).
const sha256 = (await import('crypto')).createHash('sha256').update(fs.readFileSync(mcpb)).digest('hex');
fs.writeFileSync(path.join(dist, 'latest.json'), JSON.stringify({ version: VERSION, path: 'legwork/dist/legwork.mcpb', sha256, size: fs.statSync(mcpb).size }, null, 1) + '\n');
// Until 0.38.2 everything stood at the top of the repository. Copies from then still look there, so as long as these
// files exist the newest release goes there too. Once every player is past 0.38.2 they can be deleted.
const top = path.resolve(root, '..');
for (const f of ['dist/latest.json', 'dist/legwork.mcpb', 'connector/src/version.mjs']) if (fs.existsSync(path.join(top, f))) fs.copyFileSync(path.join(root, f), path.join(top, f));
for (const f of [addonZip, mcpb]) console.log(`${path.relative(root, f)}  ${(fs.statSync(f).size / 1024).toFixed(0)} KB`);
console.log(`Built Legwork ${VERSION}`);
