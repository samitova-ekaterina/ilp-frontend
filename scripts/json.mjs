/**
 * Reads a JSON text. An object that names a value twice is refused: JSON.parse keeps the last one without a word, so the same report
 * would give another result in another order.
 */
export function readJson(text) {
  const value = JSON.parse(text);
  // The text is right JSON here, so braces and names are found without a full reading: a string before a colon is a name.
  const open = [];
  for (const [token, content, colon] of text.matchAll(
    /"([^"\\]*(?:\\.[^"\\]*)*)"(\s*:)?|[{}[\]]/g,
  )) {
    if (token === '{' || token === '[') {
      open.push(new Set());
    } else if (token === '}' || token === ']') {
      open.pop();
    } else if (colon) {
      // The same name can be written with other signs, for example \u0061 for a.
      const name = JSON.parse(`"${content}"`);
      if (open.at(-1).has(name)) {
        throw new Error(`A value is named twice: ${name}.`);
      }
      open.at(-1).add(name);
    }
  }
  return value;
}
