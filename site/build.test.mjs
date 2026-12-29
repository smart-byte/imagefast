import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

// The build runs in a copy, as it would clear the sources if these checks ever failed.
const REPO = dirname(dirname(fileURLToPath(import.meta.url)));
const copy = realpathSync(mkdtempSync(join(tmpdir(), 'site-build-')));
for (const file of ['site/build.mjs', 'imagefast/web/loader.js']) cpSync(join(REPO, file), join(copy, file));
const build = (folder) => spawnSync(process.execPath, [join(copy, 'site/build.mjs'), folder], { encoding: 'utf8' });

test('refuses to clear the site sources or a folder above them', () => {
  for (const folder of [join(copy, 'site'), copy]) {
    const run = build(folder);
    assert.notEqual(run.status, 0, folder);
    assert.match(run.stderr, /contains the site sources/, folder);
  }
  assert.ok(existsSync(join(copy, 'site/build.mjs')));
});

test('refuses a folder with other files in it, such as another site', () => {
  const folder = join(copy, 'out');
  mkdirSync(folder);
  for (const name of ['notes.txt', '_redirects']) writeFileSync(join(folder, name), 'keep');
  const run = build(folder);
  assert.notEqual(run.status, 0);
  assert.match(run.stderr, /holds something else/);
  assert.ok(existsSync(join(folder, 'notes.txt')));
});
