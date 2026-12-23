// Not crypto.randomUUID: it is missing on a page opened without https, as from a phone in the same network.
export function uniqueName(): string {
  const numbers = crypto.getRandomValues(new Uint32Array(4));
  return Array.from(numbers, (number) => number.toString(36)).join('-');
}
