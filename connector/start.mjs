#!/usr/bin/env node
// Legwork's entry point: runs the newest good copy of the connector (one it downloaded by itself, see
// src/selfupdate.mjs), else the copy that came in the extension.
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';
import { VERSION } from './src/version.mjs';
import { pickRunnable, markBad } from './src/selfupdate.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
let pick = { dir: HERE, version: VERSION };
try { pick = pickRunnable(HERE, VERSION); } catch {}
process.env.LEGWORK_BUNDLED_VERSION = VERSION;
try {
  await import(pathToFileURL(path.join(pick.dir, 'server.mjs')).href);
} catch (e) {
  if (!pick.downloaded) throw e;
  markBad(pick.version);
  process.stderr.write(`Legwork ${pick.version} failed to start (${e?.message || e}); running ${VERSION}\n`);
  await import(pathToFileURL(path.join(HERE, 'server.mjs')).href);
}
