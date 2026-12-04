import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isAllowed } from './licences.mjs';

const EXAMPLES = [
  ['MIT', true],
  ['OFL-1.1', true],
  ['(MIT OR GPL-3.0-only)', true],
  ['(MIT AND ISC)', true],
  ['(MIT AND GPL-3.0-only)', false],
  ['GPL-3.0-only', false],
  ['MIT-0', false],
  ['MIT*', false],
  ['UNLICENSED', false],
  ['Custom: https://example.org/licence', false],
];

for (const [licence, allowed] of EXAMPLES) {
  test(`the licence "${licence}" is ${allowed ? 'allowed' : 'refused'}`, () => {
    assert.equal(isAllowed(licence), allowed);
  });
}
