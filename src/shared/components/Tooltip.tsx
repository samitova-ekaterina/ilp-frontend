import { type ReactNode, useId, useLayoutEffect, useRef, useState } from 'react';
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

// The screen `edge` px inside its edges, cut by every block around the element that hides what goes out of it.
export function visibleArea(element: Element, edge = SCREEN_EDGE): Area {
  const screen = document.documentElement;
  const area = {
    top: edge,
    right: screen.clientWidth - edge,
    bottom: screen.clientHeight - edge,
    left: edge,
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

// Whether any part of the box shows in the area: an element out of sight takes its cloud out of sight too.
export function isSeen(box: Area, area: Area): boolean {
  return (
    box.bottom > area.top && box.top < area.bottom && box.right > area.left && box.left < area.right
  );
}

// For an element whose cloud opens by a press: whether it is open, and what the press does.
type CloudByAPress = { open: boolean; toggle: () => void };

type TooltipProps = {
  text: string;
  // The text adds to the name of the element; a text equal to the name is not read twice.
  describes?: boolean;
  // Pointed at: by the pointer, the focus of the keyboard or a held finger. Pressed: only by a press, also to close it.
  opensWhen?: 'pointedAt' | 'pressed';
  children: (describedBy: string | undefined, press: CloudByAPress) => ReactNode;
};

export function Tooltip({
  text,
  describes = false,
  opensWhen = 'pointedAt',
  children,
}: TooltipProps) {
  const id = useId();
  const owner = useRef<HTMLSpanElement>(null);
  const cloud = useRef<HTMLSpanElement>(null);
  const [pointerOver, setPointerOver] = useState(false);
  const [keyboardFocus, setKeyboardFocus] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [pressed, setPressed] = useState(false);
  const open = opensWhen === 'pressed' ? pressed : (pointerOver || keyboardFocus) && !dismissed;

  // Before the cloud is seen: a key or a press at the very moment it shows must not be lost.
  useLayoutEffect(() => {
    if (!open) {
      return;
    }
    // Esc hides the cloud wherever the focus is, so the user need not move the pointer away.
    const hideOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        // The focus inside the cloud would go with it: it returns to the element first.
        if (cloud.current?.contains(document.activeElement)) {
          owner.current?.querySelector('button')?.focus();
        }
        setDismissed(true);
        setPressed(false);
      }
    };
    // A cloud opened by a press goes once the user presses or moves the focus elsewhere: it would cover what is in use.
    const hideFromElsewhere = ({ type, target }: Event) => {
      const place = target as Node;
      // A press on words gives the focus to the page around them: that is not a move to another place.
      const around = type === 'focusin' && place.contains(owner.current);
      if (!around && !owner.current?.contains(place)) {
        setPressed(false);
      }
    };
    document.addEventListener('keydown', hideOnEscape);
    document.addEventListener('pointerdown', hideFromElsewhere);
    document.addEventListener('focusin', hideFromElsewhere);
    return () => {
      document.removeEventListener('keydown', hideOnEscape);
      document.removeEventListener('pointerdown', hideFromElsewhere);
      document.removeEventListener('focusin', hideFromElsewhere);
    };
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
      const anchor = element.parentElement!;
      const around = anchor.getBoundingClientRect();
      const area = visibleArea(element);
      element.toggleAttribute(
        'data-above',
        opensAbove(under.height, under.bottom, around.top, area),
      );
      const { left, right } = element.getBoundingClientRect();
      element.style.setProperty('--tooltip-shift', `${shiftInside(left, right, area)}px`);
      // A text higher than the screen scrolls inside the cloud, from the keyboard too; while it is read it stays seen.
      const words = element.firstElementChild as HTMLElement;
      const scrolls = words.scrollHeight > words.clientHeight;
      if (scrolls) {
        words.tabIndex = 0;
      } else {
        words.removeAttribute('tabindex');
      }
      // A place the keyboard comes to is never hidden from a screen reader, also when its words are heard twice.
      if (scrolls || describes) {
        element.removeAttribute('aria-hidden');
      } else {
        element.setAttribute('aria-hidden', 'true');
      }
      const isOut = !isSeen(around, visibleArea(anchor, 0)) && document.activeElement !== words;
      element.toggleAttribute('data-out', isOut);
    };
    place();
    // While the cloud is open, a scroll of the page or of any block around it and a change of the window move its element.
    window.addEventListener('scroll', place, { capture: true, passive: true });
    window.addEventListener('resize', place);
    return () => {
      window.removeEventListener('scroll', place, { capture: true });
      window.removeEventListener('resize', place);
    };
  }, [open, text, describes]);

  return (
    <span
      ref={owner}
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
      onBlur={({ relatedTarget }) => {
        // From the element to its own cloud, to read a long text: the cloud stays.
        if (!owner.current?.contains(relatedTarget)) {
          setKeyboardFocus(false);
        }
      }}
    >
      {children(describes ? id : undefined, { open, toggle: () => setPressed(!pressed) })}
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
