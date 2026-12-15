import { type ReactNode, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import styles from './Tooltip.module.css';

// The design keeps a cloud at least this far from the edges of the screen, as --space-16.
const SCREEN_EDGE = 16;

export function shiftInsideTheScreen(left: number, right: number, screenWidth: number): number {
  if (left < SCREEN_EDGE) {
    return SCREEN_EDGE - left;
  }
  if (right > screenWidth - SCREEN_EDGE) {
    return screenWidth - SCREEN_EDGE - right;
  }
  return 0;
}

// Under the element, unless there the cloud comes nearer than the edge to the bottom of the screen and above it has room.
export function opensAbove(
  cloudHeight: number,
  bottomUnder: number,
  topOfElement: number,
  screenHeight: number,
): boolean {
  return bottomUnder > screenHeight - SCREEN_EDGE && topOfElement - cloudHeight >= SCREEN_EDGE;
}

type TooltipProps = {
  text: string;
  // The text adds to the name of the element; a text equal to the name is not read twice.
  describes?: boolean;
  children: (describedBy: string | undefined) => ReactNode;
};

export function Tooltip({ text, describes = false, children }: TooltipProps) {
  const id = useId();
  const cloud = useRef<HTMLSpanElement>(null);
  const [pointerOver, setPointerOver] = useState(false);
  const [keyboardFocus, setKeyboardFocus] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const open = (pointerOver || keyboardFocus) && !dismissed;

  useEffect(() => {
    if (!open) {
      return;
    }
    // Esc hides the cloud wherever the focus is, so the user need not move the pointer away.
    const hideOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setDismissed(true);
      }
    };
    document.addEventListener('keydown', hideOnEscape);
    return () => document.removeEventListener('keydown', hideOnEscape);
  }, [open]);

  useLayoutEffect(() => {
    const element = cloud.current;
    if (!open || element === null) {
      return;
    }
    const place = () => {
      element.style.setProperty('--tooltip-shift', '0px');
      element.removeAttribute('data-above');
      const under = element.getBoundingClientRect();
      const screen = document.documentElement;
      const above = opensAbove(
        under.height,
        under.bottom,
        element.parentElement!.getBoundingClientRect().top,
        screen.clientHeight,
      );
      element.toggleAttribute('data-above', above);
      const { left, right } = element.getBoundingClientRect();
      const shift = shiftInsideTheScreen(left, right, screen.clientWidth);
      element.style.setProperty('--tooltip-shift', `${shift}px`);
    };
    place();
    // While the cloud is open, a scroll of the page or of any block around it and a change of the window move its element.
    window.addEventListener('scroll', place, { capture: true, passive: true });
    window.addEventListener('resize', place);
    return () => {
      window.removeEventListener('scroll', place, { capture: true });
      window.removeEventListener('resize', place);
    };
  }, [open, text]);

  return (
    <span
      className={styles.anchor}
      onPointerEnter={() => {
        setPointerOver(true);
        setDismissed(false);
      }}
      onPointerLeave={() => setPointerOver(false)}
      onFocus={(event) => {
        // A tap also gives focus; the cloud of a finger lasts only while the finger holds the element.
        if (event.target.matches(':focus-visible')) {
          setKeyboardFocus(true);
          setDismissed(false);
        }
      }}
      onBlur={() => setKeyboardFocus(false)}
    >
      {children(describes ? id : undefined)}
      <span
        ref={cloud}
        id={id}
        role="tooltip"
        aria-hidden={describes ? undefined : true}
        hidden={!open}
        className={styles.cloud}
      >
        <span className={styles.bubble}>{text}</span>
      </span>
    </span>
  );
}
