// A pressed button that goes takes the focus with it, and a keyboard user would start from the beginning of the page.
let last: Element | null = null;

// The browser puts the focus here after a press beside everything, and Safari after any press with the mouse: no place of the user.
function isTheContent(element: Element): boolean {
  return element.matches('main');
}

document.addEventListener('focusin', ({ target }) => {
  if (!(target instanceof Element && isTheContent(target))) {
    last = target instanceof Element ? target : null;
  }
});

// Safari gives a button pressed with the mouse no focus, so the press tells where the user is; Enter in a field, counted as 0, does not.
document.addEventListener(
  'click',
  ({ target, detail }) => {
    if (detail > 0 && target instanceof Element) {
      last = target.closest('button, a') ?? last;
    }
  },
  { capture: true },
);

// The application itself leads the user to the content, as after a message closed: from there nothing takes the focus.
export function leadToTheContent(content: HTMLElement | null): void {
  content?.focus();
  last = content;
}

function hasGone(element: Element): boolean {
  return !element.isConnected || element.closest('dialog:not([open])') !== null;
}

// Chromium takes the focus out of a window as it closes; Firefox and Safari leave it there until the next drawing.
function isLost(): boolean {
  const { activeElement: now, body } = document;
  const nowhere = now === null || now === body || isTheContent(now) || hasGone(now);
  return nowhere && last !== null && hasGone(last);
}

// Nothing is moved on the screen and nothing is taken from a place that has the focus.
export function takeTheLostFocus(place: HTMLElement | null): void {
  if (place !== null && isLost()) {
    // Until the page is laid out, Safari can count a new heading as still shut off by the window that has just gone.
    place.getBoundingClientRect();
    place.focus({ preventScroll: true });
  }
}
