import assert from 'node:assert/strict';
import { test } from 'node:test';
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
