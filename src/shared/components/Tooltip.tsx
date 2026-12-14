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
    element.style.setProperty('--tooltip-shift', '0px');
    const { left, right } = element.getBoundingClientRect();
    const shift = shiftInsideTheScreen(left, right, document.documentElement.clientWidth);
    element.style.setProperty('--tooltip-shift', `${shift}px`);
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
