import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { parse } from 'acorn';
import { nodesOf } from './build.mjs';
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

/** The ways of a script to read JSON past readJson: each of them would take the last of two values with one name. */
function readsJsonItself(text) {
  const nodes = [...nodesOf(parse(text, { ecmaVersion: 'latest', sourceType: 'module' }))];
  const isJson = (node) => node?.type === 'Identifier' && node.name === 'JSON';
  const nameOf = ({ computed, property }) =>
    computed ? (property.value ?? property.quasis?.[0].value.cooked) : property.name;
  const writes = nodes.filter(
    (node) =>
      node.type === 'MemberExpression' && isJson(node.object) && nameOf(node) === 'stringify',
  );
  return (
    nodes.filter(isJson).length > writes.length ||
    nodes.some(
      (node) =>
        (node.type === 'CallExpression' &&
          node.callee.type === 'MemberExpression' &&
          nameOf(node.callee) === 'json') ||
        (node.type === 'Identifier' && node.name === 'createRequire') ||
        (node.type === 'ImportAttribute' && node.value.value === 'json') ||
        (node.type === 'ImportExpression' &&
          [...nodesOf(node.options)].some((one) => one.value === 'json')) ||
        (node.type === 'MemberExpression' && nameOf(node) === 'JSON' && node.computed),
    )
  );
}

test('the search for another way to read JSON sees the code and not a comment or a text', () => {
  for (const text of [
    'JSON.parse(a)',
    'JSON?.parse(a)',
    'JSON["parse"](a)',
    'JSON[`parse`](a)',
    'JSON\n  /* a */ .parse(a)',
    'const { parse } = JSON',
    'const { parse: read } = JSON;',
    'const read = JSON',
    'list.map(JSON.parse)',
    'globalThis.JSON.parse(a)',
    'await answer.json()',
    'await answer["json"]()',
    'import a from "./a.json" with { type: "json" }',
    'import { createRequire } from "node:module"',
    'await import("./a.json", { with: { type: "json" } })',
    'globalThis["JSON"].parse(a)',
  ]) {
    assert.ok(readsJsonItself(text), text);
  }
  for (const text of [
    '// JSON.parse keeps the last value.',
    '/* await answer.json() */',
    'const text = "JSON.parse(a) and createRequire"',
    'const text = `type: "json"`',
    'JSON.stringify(a)',
    'JSON["stringify"](a)',
    'const file = "a.json"',
  ]) {
    assert.ok(!readsJsonItself(text), text);
  }
});

test('no script of the pipeline reads JSON past this check', () => {
  const folder = new URL('.', import.meta.url);
  const past = readdirSync(folder, { recursive: true })
    .filter((name) => /\.[cm]?[jt]s$/.test(name) && !/\.test\.|^json\.mjs$/.test(name))
    .filter((name) =>
      readsJsonItself(readFileSync(new URL(name.replaceAll('\\', '/'), folder), 'utf8')),
    );
  assert.deepEqual(past, []);
});
