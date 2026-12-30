// Until 0.38.2 everything stood at the top of the repository, and copies from then still look for their update there.
// While those files exist they must hand out the newest release. Once they are deleted there is nothing to check.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..'), top = path.join(root, '..');
const read = (...f) => fs.readFileSync(path.join(...f), 'utf8');
const skip = fs.existsSync(path.join(top, 'dist', 'latest.json')) ? false : 'the old places are gone';

test('A copy from before the move finds the newest release at the old addresses', { skip }, () => {
  const now = JSON.parse(read(root, 'dist', 'latest.json')), old = JSON.parse(read(top, 'dist', 'latest.json'));
  assert.deepEqual(old, now, 'dist/latest.json at the top is behind: run the build');
  const sum = f => crypto.createHash('sha256').update(fs.readFileSync(path.join(top, f))).digest('hex');
  assert.equal(sum(now.path), now.sha256, 'where a self-update downloads');
  assert.equal(sum('dist/legwork.mcpb'), now.sha256, 'where an installer downloaded earlier does');
  // An old copy only starts its update when this file names a newer version.
  assert.match(read(top, 'connector', 'src', 'version.mjs'), new RegExp(`VERSION = '${now.version.replaceAll('.', '\\.')}'`));
});

test('The old one-line installers run the moved ones', { skip }, () => {
  for (const f of ['install.sh', 'install.ps1']) {
    assert.ok(read(top, f).includes(`/legwork/${f}"`), f);
    assert.ok(fs.existsSync(path.join(root, f)), f);
  }
});
