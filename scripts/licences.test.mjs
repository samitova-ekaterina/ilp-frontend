import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { isAllowed } from './licences.mjs';

const LIBRARY = 'some-library@1.0.0';
const FONT = '@fontsource-variable/inter@5.3.0';

const EXAMPLES = [
  ['MIT', LIBRARY, true],
  ['(MIT OR GPL-3.0-only)', LIBRARY, true],
  ['(MIT AND ISC)', LIBRARY, true],
  ['(MIT AND GPL-3.0-only)', LIBRARY, false],
  ['GPL-3.0-only', LIBRARY, false],
  ['MIT-0', LIBRARY, false],
  ['MIT*', LIBRARY, false],
  ['UNLICENSED', LIBRARY, false],
  ['Custom: https://example.org/licence', LIBRARY, false],
  ['OFL-1.1', FONT, true],
  ['OFL-1.1', '@fontsource/roboto@5.2.0', true],
  ['GPL-3.0-only', FONT, false],
  ['OFL-1.1', LIBRARY, false],
  ['(MIT AND OFL-1.1)', LIBRARY, false],
];

for (const [licence, library, allowed] of EXAMPLES) {
  test(`the licence "${licence}" of ${library} is ${allowed ? 'allowed' : 'refused'}`, () => {
    assert.equal(isAllowed(licence, library), allowed);
  });
}

test('the project itself is not checked as a library, and its name is not taken from a file that tells it twice', (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'licences-'));
  t.after(() => rmSync(folder, { recursive: true }));
  const script = fileURLToPath(new URL('./check-licences.mjs', import.meta.url));
  const run = (text) => {
    writeFileSync(join(folder, 'package.json'), text);
    return spawnSync(process.execPath, [script], { cwd: folder, encoding: 'utf8' });
  };
  const right = run('{"name":"a","version":"1.0.0","private":true}');
  assert.equal(right.status, 0, right.stderr);
  const twice = run('{"name":"b","name":"a","version":"1.0.0","private":true}');
  assert.equal(twice.status, 1);
  assert.match(twice.stderr, /named twice: name/);
});
