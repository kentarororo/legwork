// Builds dist/Install-Legwork.exe (Windows) and dist/Install-Legwork-Mac.zip from tools/installer/. Needs makensis (apt install nsis, brew install makensis).
// The .exe downloads the newest Legwork when it runs, so it is only built again when tools/installer/ or Node.js changes:
// a file that stays the same is also one that Windows gets to know (SmartScreen counts per file).
//   node tools/scripts/build-installer.mjs
import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';
import { execFileSync } from 'child_process';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');
const INSTALLER = '1.0';
const NODE = '24.24.0', SHA = '48d1892809ac34d21aed7b21b3fbf6d6a4273b34a6637215e02f2d8fcefcb38e'; // win-x64/node.exe in nodejs.org's SHASUMS256.txt

const cache = path.join(os.tmpdir(), `legwork-node-${NODE}`), exe = path.join(cache, 'node.exe'), licence = path.join(cache, 'LICENSE');
fs.mkdirSync(cache, { recursive: true });
const load = (url, to) => { if (!fs.existsSync(to)) execFileSync('curl', ['-fsSL', '--retry', '5', url, '-o', to], { stdio: 'inherit' }); };
load(`https://nodejs.org/dist/v${NODE}/win-x64/node.exe`, exe);
load(`https://raw.githubusercontent.com/nodejs/node/v${NODE}/LICENSE`, licence);
if (crypto.createHash('sha256').update(fs.readFileSync(exe)).digest('hex') !== SHA) { fs.rmSync(exe); throw new Error("node.exe doesn't match its checksum"); }

const out = path.join(root, 'dist', 'Install-Legwork.exe'), src = path.join(root, 'tools', 'installer');
execFileSync('makensis', ['-V2', `-DOUT=${out}`, `-DINSTALLER=${INSTALLER}`, `-DART=${path.join(src, 'art')}`, `-DSRC=${src}`, `-DNODE=${exe}`, `-DNODELICENSE=${licence}`, path.join(src, 'legwork.nsi')], { stdio: 'inherit' });
const mac = path.join(root, 'dist', 'Install-Legwork-Mac.zip');
fs.rmSync(mac, { force: true });
execFileSync('zip', ['-qX', mac, 'Install Legwork.command'], { cwd: src, stdio: 'inherit' });
console.log(`${path.relative(root, out)}: ${(fs.statSync(out).size / 1e6).toFixed(1)} MB`);
