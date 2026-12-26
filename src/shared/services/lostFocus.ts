// A pressed button that goes takes the focus with it, and a keyboard user would start from the beginning of the page.
let last: Element | null = null;

document.addEventListener('focusin', ({ target }) => {
  last = target instanceof Element ? target : null;
});

function hasGone(element: Element): boolean {
  return !element.isConnected || element.closest('dialog:not([open])') !== null;
}

// Chromium takes the focus out of a window as it closes; Firefox and Safari leave it there until the next drawing.
function isLost(): boolean {
  const { activeElement: now, body } = document;
  return (now === null || now === body || hasGone(now)) && last !== null && hasGone(last);
}

// Nothing is moved on the screen and nothing is taken from a place that has the focus.
export function takeTheLostFocus(place: HTMLElement | null): void {
  if (place !== null && isLost()) {
    // Until the page is laid out, Safari can count a new heading as still shut off by the window that has just gone.
    place.getBoundingClientRect();
    place.focus({ preventScroll: true });
  }
}
