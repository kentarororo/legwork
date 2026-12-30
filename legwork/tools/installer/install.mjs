// What the Windows installer (Install-Legwork.exe, built from legwork.nsi) runs after its one page of questions, with
// the Node.js it brings along. It downloads the newest Legwork, checks it, swaps it in and starts its own setup
// (connector/src/setup.mjs), so this file and the .exe stay the same while Legwork moves on.
//   node install.mjs --wow "<folder>" --apps claude,chatgpt [--allow-tools]
// Leaves with 0: done, 3: done, but the player has something to switch on, 1: not installed. What to tell them is
// in installer-message.txt (UTF-16, for the .exe), everything that was said in install.log.
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { spawn } from 'child_process';
import { homeDir, pull, unzip, REPO_RAW } from './selfupdate.mjs';

const argv = process.argv.slice(2);
const opt = k => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] || '' : ''; };
const raw = process.env.LEGWORK_RAW || `${REPO_RAW}/main`;
const home = homeDir(), app = path.join(home, 'app');
const apps = opt('--apps').split(',').map(x => x.trim()).filter(Boolean);
fs.mkdirSync(home, { recursive: true });
const log = path.join(home, 'install.log'), note = path.join(home, 'installer-message.txt');
fs.writeFileSync(log, `${new Date().toISOString()}\n`);
fs.rmSync(note, { force: true });
const keep = s => { try { fs.appendFileSync(log, `${s}\n`); } catch {} };
const say = s => { keep(s); process.stdout.write(`${s}\n`); };
const tell = s => { keep(s); try { fs.writeFileSync(note, Buffer.from(`\ufeff${s.replace(/\r?\n/g, '\r\n')}`, 'utf16le')); } catch {} };
const sleep = ms => new Promise(r => setTimeout(r, ms));

// GitHub sometimes answers "too many requests" for a moment: try again before giving up.
async function get(url) {
  for (let i = 1; ; i++) {
    let why;
    try { const r = await pull(url, { headers: { 'User-Agent': 'legwork-installer' } }); if (r.ok) return r.buf; why = `GitHub answered ${r.status}`; } catch (e) { why = String(e.cause?.code || e.message || e); }
    if (i >= 5) throw new Error(`Couldn't download Legwork (${why}). Check your internet connection and try again in a minute.`);
    keep(`${url}: ${why}, trying again`);
    await sleep(3000 * i);
  }
}

// Runs a program and hands over its lines as they come.
const run = (cmd, args, onLine, o = {}) => new Promise(done => {
  let rest = '';
  const p = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, ...o });
  const take = d => { const l = (rest + d).split(/\r?\n/); rest = l.pop(); l.forEach(onLine); };
  p.stdout.setEncoding('utf8').on('data', take); p.stderr.setEncoding('utf8').on('data', take);
  p.on('error', e => { onLine(String(e.message)); done(1); });
  p.on('close', code => { if (rest) onLine(rest); done(code ?? 1); });
});

// Is the Claude app closed, also by the clock? Only then may setup take an old Legwork extension out of it. (Claude Code
// is a claude.exe too, so it goes by the folder.) Can't tell: then it counts as open, and the extension stays.
async function claudeClosed() {
  let seen = '';
  const code = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', "Get-Process claude -ErrorAction SilentlyContinue | ForEach-Object { 'at ' + $_.Path }; 'end'"], l => { seen += `${l}\n`; });
  return code === 0 && /^end$/m.test(seen) && !/WindowsApps\\Claude_|AnthropicClaude|^at\s*$/im.test(seen);
}

async function main() {
  say('Downloading Legwork...');
  const latest = JSON.parse((await get(`${raw}/legwork/dist/latest.json`)).toString('utf8'));
  const zip = await get(`${raw}/legwork/dist/legwork.mcpb`);
  if (crypto.createHash('sha256').update(zip).digest('hex') !== latest.sha256) throw new Error("The download doesn't match its checksum. Try again in a minute (GitHub may still be updating).");

  // Unpack next to the old copy, then swap, so a failed unpack never leaves Legwork broken.
  const fresh = `${app}.new`, old = `${app}.old`;
  fs.rmSync(fresh, { recursive: true, force: true });
  unzip(zip, fresh);
  if (!fs.existsSync(path.join(fresh, 'start.mjs'))) throw new Error('The download looks incomplete. Try again.');
  try {
    fs.rmSync(old, { recursive: true, force: true });
    if (fs.existsSync(app)) fs.renameSync(app, old);
    fs.renameSync(fresh, app);
  } catch (e) {
    if (!fs.existsSync(app) && fs.existsSync(old)) fs.renameSync(old, app);
    throw new Error('An AI app is still using Legwork. Quit your AI apps completely, then try again.');
  }
  try { fs.rmSync(old, { recursive: true, force: true }); } catch {}
  say(`Legwork ${latest.version} is ready.`);

  // The game and the AI apps. Its lines for the terminal (what to paste where) go to the log only.
  const args = [path.join(app, 'start.mjs'), 'setup', '--node', process.execPath, '--apps', apps.join(',') || 'none'];
  if (await claudeClosed()) args.push('--claude-closed');
  if (opt('--wow')) args.push('--wow', opt('--wow'));
  if (argv.includes('--allow-tools')) args.push('--allow-tools');
  let show = true, needs = null;
  const code = await run(process.execPath, args, l => {
    keep(l);
    if (/^ACTION NEEDED: /.test(l)) needs = [l.slice(15)];
    else if (needs && /^ {2}\S/.test(l) && !needs.done) needs.push(l.trim());
    else if (needs) needs.done = true;
    if (/^Legwork \S+ is in /.test(l)) return;
    if (/^(Set up in|No AI app found)/.test(l)) show = false;
    if (/^Addons Legwork comes with/.test(l)) show = true;
    if (/^Done\. /.test(l)) show = false;
    if (show && l.trim()) process.stdout.write(`${l}\n`);
  });
  if (code !== 0) throw new Error('Legwork was downloaded, but setting it up stopped halfway. Try again.');

  if (needs) { tell(`Legwork is installed, but one thing is in its way.\n\n${needs.join("\n")}`.replace(/&/g, "&&")); return 3; } // a single & means "underline the next letter" there
  return 0;
}

main().then(c => { process.exitCode = c; }, e => { tell(String(e.message || e)); process.stdout.write(`${e.message || e}\n`); process.exitCode = 1; });
