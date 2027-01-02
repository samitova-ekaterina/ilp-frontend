import { type ReactNode, useEffect, useRef } from 'react';
import styles from './MainActions.module.css';

type MainActionsProps = {
  children: ReactNode;
};

// Scrolls the page until the element in focus is out from under the buttons: Firefox leaves it partly covered.
function bringOut(focused: Element, buttons: Element): void {
  const element = focused.getBoundingClientRect();
  const place = buttons.getBoundingClientRect();
  const covered = element.bottom - place.top;
  if (covered <= 0) {
    return;
  }
  // A window over the page is drawn over the buttons too, and nothing is moved under it.
  const drawn = document.elementFromPoint(
    element.left + element.width / 2,
    Math.max(element.top, place.top) + 1,
  );
  if (buttons.contains(drawn)) {
    // An element higher than the place left for it is read from its beginning. Safari drops the part of a pixel asked
    // for and would leave it covered, so a whole one is asked for.
    window.scrollBy(0, Math.min(Math.ceil(covered), element.top));
  }
}

// The last thing on a page: the buttons stay at the bottom of the screen, on a phone above the menu.
export function MainActions({ children }: MainActionsProps) {
  const place = useRef<HTMLDivElement>(null);
  // On a computer a line parts the buttons from the content while they stand over it at the bottom of the window:
  // the last pixel of the window is not counted, so only there the place is not seen whole.
  useEffect(() => {
    const buttons = place.current!;
    const sight = new IntersectionObserver(
      // Firefox may tell of two changes at once, in their order: the last one is how it is now.
      (changes) => buttons.toggleAttribute('data-over', changes.at(-1)!.intersectionRatio < 1),
      { threshold: 1, rootMargin: '0px 0px -1px' },
    );
    sight.observe(buttons);
    return () => sight.disconnect();
  }, []);
  useEffect(() => {
    const buttons = place.current!;
    let frame = 0;
    let isPressed = false;
    // A page that moves under a press takes the press away from its place, and a field shows its focus after a press too.
    const onPress = () => {
      cancelAnimationFrame(frame);
      isPressed = true;
      // The browser gives the focus right after this event, before any timer.
      window.setTimeout(() => {
        isPressed = false;
      });
    };
    const onFocus = ({ target }: FocusEvent) => {
      cancelAnimationFrame(frame);
      const focused = target as Element;
      // A closed window gives the focus back to the button pressed with the mouse: the outline is not shown there.
      const isForTheKeyboard = !isPressed && focused.matches(':focus-visible');
      if (!isForTheKeyboard || buttons.contains(focused) || focused.contains(buttons)) {
        return;
      }
      // In the next frame, after the browser has scrolled by itself.
      frame = requestAnimationFrame(() => bringOut(focused, buttons));
    };
    const listening = new AbortController();
    document.addEventListener('mousedown', onPress, { signal: listening.signal });
    document.addEventListener('focusin', onFocus, { signal: listening.signal });
    return () => {
      cancelAnimationFrame(frame);
      listening.abort();
    };
  }, []);
  return (
    <div ref={place} className={styles.actions}>
      {children}
    </div>
  );
}
