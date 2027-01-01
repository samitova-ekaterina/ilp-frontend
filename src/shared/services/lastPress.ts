// Presses in a row, as the two of a double one, come within half a second and within the width of a finger.
const LONGEST_MS = 500;
const WIDEST_PX = 30;

type Press = { x: number; y: number; at: number };

let last: Press | null = null;

// Before any handler: what a press opens at once already finds the press here.
document.addEventListener(
  'click',
  ({ clientX, clientY, timeStamp }) => {
    last = { x: clientX, y: clientY, at: timeStamp };
  },
  { capture: true },
);

export function lastPress(): Press | null {
  return last;
}

// A press of the keyboard is not counted by the browser, and one made by a program has no place.
function hasNoPlace({ detail, clientX, clientY }: MouseEvent): boolean {
  return detail === 0 || (clientX === 0 && clientY === 0);
}

// Each next press of a row falls on whatever the one before has just opened at the same place.
export function goesOnWith(before: Press | null, press: MouseEvent): boolean {
  return (
    before !== null &&
    !hasNoPlace(press) &&
    press.timeStamp - before.at < LONGEST_MS &&
    Math.hypot(press.clientX - before.x, press.clientY - before.y) <= WIDEST_PX
  );
}
