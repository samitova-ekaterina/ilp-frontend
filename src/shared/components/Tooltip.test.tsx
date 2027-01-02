import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { type Area, isSeen, opensAbove, shiftInside, Tooltip, visibleArea } from './Tooltip';

afterEach(() => {
  vi.restoreAllMocks();
});

function renderTheIconOfAState(describes = true) {
  const { container } = render(
    <>
      <Tooltip text="Not parsed. Parsing took too long." describes={describes}>
        {(describedBy) => (
          <button type="button" aria-label="Not parsed" aria-describedby={describedBy}>
            ✕
          </button>
        )}
      </Tooltip>
      <button type="button">Next</button>
    </>,
  );
  return {
    block: container,
    icon: screen.getByRole('button', { name: 'Not parsed' }),
    cloud: screen.getByText('Not parsed. Parsing took too long.'),
  };
}

// A press alone, without the move of the focus that comes with it in a browser.
function pressOn(place: HTMLElement) {
  fireEvent.pointerDown(place);
  fireEvent.pointerUp(place);
}

// jsdom lays nothing out: the stand-in puts the element 48 px high at the given top and the cloud 64 px high under it.
function placeOnAScreen(screenHeight: number) {
  const where = { top: 400, screenHeight };
  vi.spyOn(document.documentElement, 'clientHeight', 'get').mockImplementation(
    () => where.screenHeight,
  );
  vi.spyOn(document.documentElement, 'clientWidth', 'get').mockReturnValue(360);
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
    this: HTMLElement,
  ) {
    const isCloud = this.getAttribute('role') === 'tooltip';
    const top = isCloud ? where.top + 48 : where.top;
    const height = isCloud ? 64 : 48;
    return {
      x: 100,
      y: top,
      left: 100,
      top,
      right: 300,
      bottom: top + height,
      width: 200,
      height,
    } as DOMRect;
  });
  return where;
}

it('shows its text while the pointer is over the element', async () => {
  const user = userEvent.setup();
  const { icon, cloud } = renderTheIconOfAState();

  await user.hover(icon);

  expect(cloud).toBeVisible();
});

it('hides its text when the pointer leaves the element', async () => {
  const user = userEvent.setup();
  const { icon, cloud } = renderTheIconOfAState();
  await user.hover(icon);

  await user.unhover(icon);

  expect(cloud).not.toBeVisible();
});

it('stays while the pointer moves from the element onto the cloud', async () => {
  const user = userEvent.setup();
  const { icon, cloud } = renderTheIconOfAState();

  await user.hover(icon);
  await user.hover(cloud);

  expect(cloud).toBeVisible();
});

it('shows its text while the element has the focus of the keyboard', async () => {
  const user = userEvent.setup();
  const { cloud } = renderTheIconOfAState();

  await user.tab();

  expect(cloud).toBeVisible();
});

it('hides its text when the focus of the keyboard leaves the element', async () => {
  const user = userEvent.setup();
  const { cloud } = renderTheIconOfAState();
  await user.tab();

  await user.tab();

  expect(screen.getByRole('button', { name: 'Next' })).toHaveFocus();
  expect(cloud).not.toBeVisible();
});

it('stays under the pointer while the user presses and moves the focus elsewhere', async () => {
  const user = userEvent.setup();
  const { icon, cloud } = renderTheIconOfAState();
  await user.hover(icon);

  pressOn(screen.getByRole('button', { name: 'Next' }));
  await user.tab();
  await user.tab();
  expect(screen.getByRole('button', { name: 'Next' })).toHaveFocus();

  expect(cloud).toBeVisible();
});

it('does not stay after a click, when the pointer is gone and the focus is not of the keyboard', async () => {
  const user = userEvent.setup();
  const { icon, cloud } = renderTheIconOfAState();

  await user.click(icon);
  await user.unhover(icon);

  expect(icon).toHaveFocus();
  expect(cloud).not.toBeVisible();
});

it('stays with the focus of the keyboard while a press falls elsewhere', async () => {
  const user = userEvent.setup();
  const { cloud } = renderTheIconOfAState();
  await user.tab();

  pressOn(screen.getByRole('button', { name: 'Next' }));

  expect(cloud).toBeVisible();
});

it('hides on Esc while the pointer stays over the element and the focus is elsewhere', async () => {
  const user = userEvent.setup();
  const { icon, cloud } = renderTheIconOfAState();
  await user.hover(icon);

  await user.keyboard('{Escape}');

  expect(icon).not.toHaveFocus();
  expect(cloud).not.toBeVisible();
});

it('shows its text again after Esc when the pointer comes to the element again', async () => {
  const user = userEvent.setup();
  const { icon, cloud } = renderTheIconOfAState();
  await user.hover(icon);
  await user.keyboard('{Escape}');
  await user.unhover(icon);

  await user.hover(icon);

  expect(cloud).toBeVisible();
});

it('shows its text again after Esc when the focus of the keyboard comes to the element again', async () => {
  const user = userEvent.setup();
  const { cloud } = renderTheIconOfAState();
  await user.tab();
  await user.keyboard('{Escape}');
  await user.tab();

  await user.tab({ shift: true });

  expect(cloud).toBeVisible();
});

it('gives its text to a screen reader as the description of the element', () => {
  const { icon, cloud } = renderTheIconOfAState();

  expect(icon).toHaveAccessibleDescription('Not parsed. Parsing took too long.');
  expect(cloud).not.toHaveAttribute('aria-hidden');
});

it('keeps its text from a screen reader when the text is the name of the element', () => {
  const { icon, cloud } = renderTheIconOfAState(false);

  expect(icon).not.toHaveAttribute('aria-describedby');
  expect(cloud.closest('[role="tooltip"]')).toHaveAttribute('aria-hidden', 'true');
});

it('moves an open cloud above its element when a scroll leaves no room under it, and back when the room returns', async () => {
  const where = placeOnAScreen(600);
  const user = userEvent.setup();
  const { block, icon, cloud } = renderTheIconOfAState();
  await user.hover(icon);
  const place = cloud.closest('[role="tooltip"]')!;
  expect(place).not.toHaveAttribute('data-above');

  where.top = 500;
  fireEvent.scroll(block);

  expect(place).toHaveAttribute('data-above');

  where.top = 100;
  fireEvent.scroll(window);

  expect(place).not.toHaveAttribute('data-above');
});

it('moves an open cloud above its element when the window becomes too low for it under the element', async () => {
  const where = placeOnAScreen(600);
  const user = userEvent.setup();
  const { icon, cloud } = renderTheIconOfAState();
  await user.hover(icon);

  where.screenHeight = 503;
  fireEvent(window, new Event('resize'));

  expect(cloud.closest('[role="tooltip"]')).toHaveAttribute('data-above');
});

it('hides an open cloud while its element is out of the screen and shows it when the element comes back', async () => {
  const where = placeOnAScreen(600);
  const user = userEvent.setup();
  const { icon, cloud } = renderTheIconOfAState();
  await user.hover(icon);
  const place = cloud.closest('[role="tooltip"]')!;
  expect(place).not.toHaveAttribute('data-out');

  where.top = 700;
  fireEvent.scroll(window);

  expect(place).toHaveAttribute('data-out');

  where.top = 400;
  fireEvent.scroll(window);

  expect(place).not.toHaveAttribute('data-out');
});

it('keeps the cloud of an element still seen at the very edge of the screen', async () => {
  const where = placeOnAScreen(600);
  const user = userEvent.setup();
  const { icon, cloud } = renderTheIconOfAState();
  await user.hover(icon);

  where.top = 590;
  fireEvent.scroll(window);

  expect(cloud.closest('[role="tooltip"]')).not.toHaveAttribute('data-out');
});

it('lets a text higher than the screen be scrolled from the keyboard, and stays seen while it is', async () => {
  const where = placeOnAScreen(600);
  const words = { scrolled: 900 };
  vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockImplementation(() => words.scrolled);
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function (
    this: HTMLElement,
  ) {
    return this === document.documentElement ? where.screenHeight : 500;
  });
  const user = userEvent.setup();
  const { icon, cloud } = renderTheIconOfAState();
  await user.tab();
  expect(icon).toHaveFocus();

  await user.tab();
  expect(cloud).toHaveFocus();
  expect(cloud).toBeVisible();
  where.top = 700;
  fireEvent.scroll(window);
  expect(cloud.closest('[role="tooltip"]')).not.toHaveAttribute('data-out');

  await user.keyboard('{Escape}');
  expect(icon).toHaveFocus();
  expect(cloud).not.toBeVisible();

  await user.tab();
  expect(screen.getByRole('button', { name: 'Next' })).toHaveFocus();
  expect(cloud).not.toBeVisible();

  // A text that fits takes no stop of the keyboard.
  words.scrolled = 500;
  where.top = 400;
  await user.hover(icon);
  expect(cloud).not.toHaveAttribute('tabindex');
});

it('is not hidden from a screen reader where its words add to the name, however short', async () => {
  placeOnAScreen(600);
  const user = userEvent.setup();
  const { icon, cloud } = renderTheIconOfAState(true);

  await user.hover(icon);

  expect(cloud).toBeVisible();
  expect(cloud.closest('[aria-hidden]')).toBeNull();
});

it('is never hidden from a screen reader while the keyboard can come into it', async () => {
  placeOnAScreen(600);
  const words = { scrolled: 500 };
  const user = userEvent.setup();
  const { icon, cloud } = renderTheIconOfAState(false);
  Object.defineProperty(cloud, 'scrollHeight', { get: () => words.scrolled });
  Object.defineProperty(cloud, 'clientHeight', { value: 500 });
  const hidden = () => cloud.closest('[aria-hidden="true"]');
  await user.hover(icon);
  await user.tab();
  expect(cloud).toBeVisible();
  expect(hidden()).not.toBeNull();

  words.scrolled = 900;
  fireEvent(window, new Event('resize'));
  await user.tab();
  expect(cloud).toHaveFocus();
  expect(hidden()).toBeNull();

  await user.keyboard('{Escape}');
  expect(icon).toHaveFocus();
  words.scrolled = 500;
  await user.unhover(icon);
  await user.hover(icon);
  expect(cloud).not.toHaveAttribute('tabindex');
  expect(hidden()).not.toBeNull();
});

it('leaves a closed cloud as it is when the page scrolls and the window changes', async () => {
  const where = placeOnAScreen(600);
  const user = userEvent.setup();
  const { icon, cloud } = renderTheIconOfAState();
  await user.hover(icon);
  await user.unhover(icon);

  where.top = 500;
  where.screenHeight = 503;
  fireEvent.scroll(window);
  fireEvent(window, new Event('resize'));

  expect(cloud.closest('[role="tooltip"]')).not.toHaveAttribute('data-above');
});

// A phone screen 360 by 740 px seen 16 px inside its edges, and a block in it that hides what goes out of it.
const SCREEN: Area = { top: 16, right: 344, bottom: 724, left: 16 };
const BLOCK: Area = { top: 163, right: 297, bottom: 577, left: 17 };

it.each([
  ['fits where it stands', 100, 300, SCREEN, 0],
  ['goes over the left edge of the screen', 4, 204, SCREEN, 12],
  ['comes nearer than 16 to the left edge of the screen', 15, 215, SCREEN, 1],
  ['stands right at 16 from the left edge of the screen', 16, 216, SCREEN, 0],
  ['goes over the right edge of the screen', 170, 380, SCREEN, -36],
  ['comes nearer than 16 to the right edge of the screen', 100, 345, SCREEN, -1],
  ['stands right at 16 from the right edge of the screen', 100, 344, SCREEN, 0],
  ['goes over the left edge of a block that hides it', -163, 87, BLOCK, 180],
  ['goes over the right edge of a block that hides it', 60, 310, BLOCK, -13],
  ['stands right at the edges of a block', 17, 267, BLOCK, 0],
])(
  'moves a cloud that %s inside the part of the screen where it is seen',
  (_, left, right, area, shift) => {
    expect(shiftInside(left, right, area)).toBe(shift);
  },
);

it.each([
  ['has room under the element', 60, 500, 440, SCREEN, false],
  [
    'stands right at 16 from the bottom of the screen under the element',
    60,
    724,
    664,
    SCREEN,
    false,
  ],
  [
    'comes nearer than 16 to the bottom of the screen under the element and has room above',
    60,
    725,
    665,
    SCREEN,
    true,
  ],
  ['goes over the bottom of the screen and has room above', 60, 800, 740, SCREEN, true],
  ['has room neither under nor above the element', 60, 120, 70, { ...SCREEN, bottom: 84 }, false],
  ['stands right at 16 from the top of the screen above the element', 60, 725, 76, SCREEN, true],
  ['comes nearer than 16 to the top of the screen above the element', 60, 725, 75, SCREEN, false],
  ['goes out of the bottom of a block and has room above in the block', 64, 638, 526, BLOCK, true],
  ['has room under the element inside a block', 64, 500, 384, BLOCK, false],
  ['has room neither under nor above the element inside a block', 64, 638, 200, BLOCK, false],
])(
  'tells whether a cloud that %s opens above it',
  (_, height, bottomUnder, topOfElement, area, above) => {
    expect(opensAbove(height, bottomUnder, topOfElement, area)).toBe(above);
  },
);

// A box 48 by 48 px, as the element, against the whole screen 360 by 740 px.
const WHOLE_SCREEN: Area = { top: 0, right: 360, bottom: 740, left: 0 };

it.each([
  ['stands inside the area', { top: 400, right: 148, bottom: 448, left: 100 }, true],
  [
    'shows 1 px of itself at the bottom of the area',
    { top: 739, right: 148, bottom: 787, left: 100 },
    true,
  ],
  [
    'touches the bottom of the area from outside',
    { top: 740, right: 148, bottom: 788, left: 100 },
    false,
  ],
  [
    'touches the top of the area from outside',
    { top: -48, right: 148, bottom: 0, left: 100 },
    false,
  ],
  [
    'shows 1 px of itself at the top of the area',
    { top: -47, right: 148, bottom: 1, left: 100 },
    true,
  ],
  ['stands past the left edge of the area', { top: 400, right: 0, bottom: 448, left: -48 }, false],
  [
    'stands past the right edge of the area',
    { top: 400, right: 408, bottom: 448, left: 360 },
    false,
  ],
])('tells whether a box that %s is seen', (_, box, seen) => {
  expect(isSeen(box, WHOLE_SCREEN)).toBe(seen);
});

function aScreen360By740() {
  vi.spyOn(document.documentElement, 'clientWidth', 'get').mockReturnValue(360);
  vi.spyOn(document.documentElement, 'clientHeight', 'get').mockReturnValue(740);
}

it('sees the whole screen 16 px inside its edges where no block around the element hides what goes out of it', () => {
  aScreen360By740();
  render(
    <div>
      <span data-testid="element" />
    </div>,
  );

  expect(visibleArea(screen.getByTestId('element'))).toEqual(SCREEN);
});

// jsdom does not spread the shorthand overflow into its two longhands, so the test sets them itself.
function renderInABlock(overflowX: string, overflowY: string) {
  aScreen360By740();
  render(
    <div data-testid="block">
      <p>
        <span data-testid="element" />
      </p>
    </div>,
  );
  const block = screen.getByTestId('block');
  block.style.overflowX = overflowX;
  block.style.overflowY = overflowY;
  vi.spyOn(block, 'getBoundingClientRect').mockReturnValue({ top: 162, left: 16 } as DOMRect);
  Object.defineProperties(block, {
    clientTop: { value: 1 },
    clientLeft: { value: 1 },
    clientWidth: { value: 280 },
    clientHeight: { value: 414 },
  });
  return screen.getByTestId('element');
}

it('sees the whole screen, edges included, where the element itself is seen', () => {
  aScreen360By740();
  render(
    <div>
      <span data-testid="element" />
    </div>,
  );

  expect(visibleArea(screen.getByTestId('element'), 0)).toEqual(WHOLE_SCREEN);
});

it('cuts the part of the screen to the inside of a block around the element that scrolls', () => {
  const element = renderInABlock('auto', 'auto');

  expect(visibleArea(element)).toEqual(BLOCK);
});

it('cuts only the sides where a block around the element clips only what goes out to the side', () => {
  const element = renderInABlock('clip', 'visible');

  expect(visibleArea(element)).toEqual({ ...SCREEN, left: BLOCK.left, right: BLOCK.right });
});
