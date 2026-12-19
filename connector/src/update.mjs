// Update check: once a day, read the version number of the newest Legwork on GitHub.
// It's the only thing Legwork fetches: one small public file, nothing about the player is sent.
// Off with the Settings switch "Check for updates" in game, or LEGWORK_NO_UPDATE_CHECK=1.
import fs from 'fs';
import path from 'path';
import { VERSION } from './version.mjs';

export const VERSION_URL = 'https://raw.githubusercontent.com/kentarororo/legwork/main/connector/src/version.mjs';
export const DOWNLOAD_URL = 'https://github.com/kentarororo/legwork#install-about-5-minutes';
const DAY = 24 * 3600 * 1000;

// a > b for "x.y.z" versions.
export function newer(a, b) {
  const pa = String(a || '').split('.').map(Number), pb = String(b || '').split('.').map(Number);
  for (let i = 0; i < 3; i++) { if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0); }
  return false;
}

const cacheFile = p => path.join(p.game, 'WTF', 'Legwork-update.json');
export function readCache(p) { try { return JSON.parse(fs.readFileSync(cacheFile(p), 'utf8')); } catch { return null; } }

// { current, latest, available, checked, text } ; never throws.
export async function checkUpdate(p, { force = false, enabled = true, fetchFn = globalThis.fetch, now = Date.now() } = {}) {
  const out = c => {
    const latest = c?.latest;
    const available = !!latest && newer(latest, VERSION);
    return { current: VERSION, latest, available, checked: c?.checked,
      text: available ? `Legwork ${latest} is out (you have ${VERSION}). The update_legwork tool installs it; then restart this app and the game.` : latest ? `Up to date (${VERSION}).` : undefined };
  };
  const cache = readCache(p);
  if (!enabled || process.env.LEGWORK_NO_UPDATE_CHECK) return { ...out(cache), off: true };
  if (!force && cache?.checked && now - cache.checked < DAY) return out(cache);
  if (!fetchFn) return out(cache);
  try {
    const r = await fetchFn(VERSION_URL, { signal: AbortSignal.timeout(4000), headers: { 'User-Agent': 'legwork-update-check' } });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const m = /VERSION\s*=\s*'([\d.]+)'/.exec(await r.text());
    if (!m) throw new Error('no version in file');
    const c = { latest: m[1], checked: now };
    try { fs.mkdirSync(path.dirname(cacheFile(p)), { recursive: true }); fs.writeFileSync(cacheFile(p), JSON.stringify(c)); } catch {}
    return out(c);
  } catch (e) {
    return { ...out(cache), error: `couldn't check for updates (${e.message || e})` };
  }
}
