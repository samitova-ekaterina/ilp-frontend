import { type ReactNode, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import styles from './Tooltip.module.css';

// The design keeps a cloud at least this far from the edges of the screen, as --space-16.
const SCREEN_EDGE = 16;

// The part of the screen where a cloud is seen, in px from the top and the left of the screen.
export type Area = { top: number; right: number; bottom: number; left: number };

export function shiftInside(left: number, right: number, area: Area): number {
  if (left < area.left) {
    return area.left - left;
  }
  if (right > area.right) {
    return area.right - right;
  }
  return 0;
}

// Under the element, unless there the cloud goes out of the area and above it has room.
export function opensAbove(
  cloudHeight: number,
  bottomUnder: number,
  topOfElement: number,
  area: Area,
): boolean {
  return bottomUnder > area.bottom && topOfElement - cloudHeight >= area.top;
}

// The screen 16 px inside its edges, cut by every block around the element that hides what goes out of it.
export function visibleArea(element: Element): Area {
  const screen = document.documentElement;
  const area = {
    top: SCREEN_EDGE,
    right: screen.clientWidth - SCREEN_EDGE,
    bottom: screen.clientHeight - SCREEN_EDGE,
    left: SCREEN_EDGE,
  };
  for (
    let block = element.parentElement;
    block && block !== document.body;
    block = block.parentElement
  ) {
    const { overflowX, overflowY } = getComputedStyle(block);
    const box = block.getBoundingClientRect();
    const top = box.top + block.clientTop;
    const left = box.left + block.clientLeft;
    if (overflowY !== 'visible') {
      area.top = Math.max(area.top, top);
      area.bottom = Math.min(area.bottom, top + block.clientHeight);
    }
    if (overflowX !== 'visible') {
      area.left = Math.max(area.left, left);
      area.right = Math.min(area.right, left + block.clientWidth);
    }
  }
  return area;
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
      const area = visibleArea(element);
      const above = opensAbove(
        under.height,
        under.bottom,
        element.parentElement!.getBoundingClientRect().top,
        area,
      );
      element.toggleAttribute('data-above', above);
      const { left, right } = element.getBoundingClientRect();
      element.style.setProperty('--tooltip-shift', `${shiftInside(left, right, area)}px`);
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
