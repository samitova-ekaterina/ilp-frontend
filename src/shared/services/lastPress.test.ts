import { expect, it } from 'vitest';
import { goesOnWith, lastPress } from './lastPress';

const FIRST = { x: 300, y: 200, at: 1000 };

function aPress(x: number, y: number, at: number, detail = 1): MouseEvent {
  const press = new MouseEvent('click', { clientX: x, clientY: y, detail, bubbles: true });
  Object.defineProperty(press, 'timeStamp', { value: at });
  return press;
}

it.each([
  ['at the same place at once', aPress(300, 200, 1050), true],
  ['a finger away', aPress(318, 224, 1050), true],
  ['a finger and a pixel away', aPress(331, 200, 1050), false],
  ['just within half a second', aPress(300, 200, 1499), true],
  ['after half a second', aPress(300, 200, 1500), false],
  ['of the keyboard', aPress(300, 200, 1050, 0), false],
  ['at the edge of the screen', aPress(0, 200, 1050), false],
])('tells whether a press %s goes on with the one before', (_, press, goesOn) => {
  expect(goesOnWith(FIRST, press)).toBe(goesOn);
});

it('knows no place of a press made by a program', () => {
  expect(goesOnWith({ x: 0, y: 0, at: 1000 }, aPress(0, 0, 1050))).toBe(false);
  expect(goesOnWith({ x: 0, y: 0, at: 1000 }, aPress(0, 9, 1050))).toBe(true);
  expect(goesOnWith({ x: 0, y: 0, at: 1000 }, aPress(9, 0, 1050))).toBe(true);
});

it('goes on with nothing where nothing was pressed before', () => {
  expect(goesOnWith(null, aPress(300, 200, 1050))).toBe(false);
});

it('remembers a press before any handler of it, also one that goes no further', () => {
  const button = document.body.appendChild(document.createElement('button'));
  const seen: unknown[] = [];
  button.addEventListener('click', (event) => {
    event.stopPropagation();
    seen.push(lastPress());
  });

  button.dispatchEvent(aPress(40, 50, 7));

  expect(seen).toEqual([{ x: 40, y: 50, at: 7 }]);
  button.remove();
});
