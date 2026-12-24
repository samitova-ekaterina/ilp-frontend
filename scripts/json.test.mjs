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
  const nameOf = ({ computed, property }) =>
    computed ? (property.value ?? property.quasis?.[0]?.value.cooked) : property.name;
  const members = nodes.filter(({ type }) => type === 'MemberExpression');
  // A name after a point or before a colon is a word of its own and not the object JSON.
  const words = new Set([
    ...members.filter(({ computed }) => !computed).map(({ property }) => property),
    ...nodes
      .filter(({ type }) => type === 'ObjectExpression')
      .flatMap(({ properties }) => properties)
      .filter(({ computed, shorthand }) => !computed && !shorthand)
      .map(({ key }) => key),
  ]);
  const isJson = (node) =>
    (node?.type === 'Identifier' && node.name === 'JSON' && !words.has(node)) ||
    (node?.type === 'MemberExpression' &&
      nameOf(node) === 'JSON' &&
      ['globalThis', 'global', 'window', 'self'].includes(node.object.name));
  const writes = members.filter((node) => isJson(node.object) && nameOf(node) === 'stringify');
  return (
    nodes.filter(isJson).length > writes.length ||
    // Also when the method is only handed over: answer.json.bind(answer).
    members.some((node) => nameOf(node) === 'json') ||
    nodes.some(
      (node) =>
        // The method taken under its name: const { json } = answer.
        (node.type === 'ImportSpecifier' && node.imported.name === 'json') ||
        (node.type === 'ObjectPattern' &&
          node.properties.some(({ key }) => key?.name === 'json')) ||
        // The scripts are modules, so require is there only for what import cannot take.
        (node.type === 'Identifier' && ['createRequire', 'require'].includes(node.name)) ||
        (node.type === 'ImportAttribute' && node.value.value === 'json') ||
        // No other settings of an import are in use, and what a variable holds is not seen here.
        (node.type === 'ImportExpression' && node.options),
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
    'const tools = { JSON }',
    'const tools = { [JSON]: 1 }',
    'list.map(JSON.parse)',
    'globalThis.JSON.parse(a)',
    'globalThis["JSON"].parse(a)',
    'const { parse } = globalThis.JSON',
    'const { JSON: tools } = globalThis',
    'await answer.json()',
    'await answer["json"]()',
    'const read = answer.json.bind(answer)',
    'await answer.json.call(answer)',
    'const { json } = answer',
    'const { json: read, ...rest } = answer',
    'import { json } from "node:stream/consumers"',
    'import a from "./a.json" with { type: "json" }',
    'import { createRequire } from "node:module"',
    'const a = require("./a.json")',
    'await import("./a.json", { with: { type: "json" } })',
    'const options = { with: { type: "json" } }; await import("./a.json", options)',
    'const attrs = { type: "json" }; await import("./a.json", { with: attrs })',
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
    'globalThis.JSON.stringify(a)',
    'const file = "a.json"',
    'const options = { JSON: "JSON", json: 1 }',
    'const label = formats.JSON',
    'const label = formats["JSON"]',
    'await import("./a.mjs")',
  ]) {
    assert.ok(!readsJsonItself(text), text);
  }
});

test('no script of the pipeline reads JSON past this check', () => {
  const folder = new URL('.', import.meta.url);
  const scripts = readdirSync(folder, { recursive: true }).filter((name) => /\.\w+$/.test(name));
  // Another ending would mean another way to load files or signs that this reading does not know.
  assert.deepEqual(
    scripts.filter((name) => !name.endsWith('.mjs')),
    [],
  );
  const past = scripts
    .filter((name) => !/\.test\.mjs$|^json\.mjs$/.test(name))
    .filter((name) =>
      readsJsonItself(readFileSync(new URL(name.replaceAll('\\', '/'), folder), 'utf8')),
    );
  assert.deepEqual(past, []);
});
