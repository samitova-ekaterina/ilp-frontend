import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { readJson } from './json.mjs';

test('a right text gives the value that JSON.parse gives', () => {
  for (const text of [
    '{"a":1,"b":{"a":2},"c":[{"a":1},{"a":2}]}',
    '{"a":"\\"a\\":1,{","b":"}]\\\\"}',
    '[{"a":{}},{"a":[]}]',
    '["a","a"]',
    '{"a":"b","b":"a"}',
    '{"":0," ":1}',
    '1',
    '"a"',
    'null',
  ]) {
    assert.deepEqual(readJson(text), JSON.parse(text), text);
  }
});

test('a value that is named twice in one object is refused, wherever the object stands', () => {
  for (const text of [
    '{"a":1,"a":1}',
    '{"a":1,"b":2,"a" : 3}',
    '{"b":{"a":1,"a":2}}',
    '[1,{"a":{"b":1},"a":2}]',
    '{"a":[{"b":1}],"a":2}',
    '{"a":1,"\\u0061":2}',
    '{"a\\"":1,"a\\"":2}',
  ]) {
    assert.throws(() => readJson(text), /A value is named twice: a/, text);
  }
});

test('a text that is not JSON is refused', () => {
  for (const text of ['', '{"a":1', '{a:1}', '{"a":1}}']) {
    assert.throws(() => readJson(text), SyntaxError);
  }
});

test('no script of the pipeline reads JSON past this check', () => {
  const folder = new URL('.', import.meta.url);
  const other =
    /\bJSON\s*\??\.?\s*\[?\W*parse\b|\.json\(\)|type:\s*['"]json|\bcreateRequire\b|}\s*=\s*JSON\b/;
  const past = readdirSync(folder, { recursive: true })
    .filter((name) => /\.[cm]?[jt]s$/.test(name) && !/\.test\.|^json\.mjs$/.test(name))
    .filter((name) =>
      other.test(readFileSync(new URL(name.replaceAll('\\', '/'), folder), 'utf8')),
    );
  assert.deepEqual(past, []);
});
