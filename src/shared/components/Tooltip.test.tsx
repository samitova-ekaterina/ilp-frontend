import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { opensAbove, shiftInsideTheScreen, Tooltip } from './Tooltip';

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

it('does not stay after a click, when the pointer is gone and the focus is not of the keyboard', async () => {
  const user = userEvent.setup();
  const { icon, cloud } = renderTheIconOfAState();

  await user.click(icon);
  await user.unhover(icon);

  expect(icon).toHaveFocus();
  expect(cloud).not.toBeVisible();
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

it.each([
  ['fits where it stands', 100, 300, 0],
  ['goes over the left edge', 4, 204, 12],
  ['comes nearer than 16 to the left edge', 15, 215, 1],
  ['stands right at 16 from the left edge', 16, 216, 0],
  ['goes over the right edge', 170, 380, -36],
  ['comes nearer than 16 to the right edge', 100, 345, -1],
  ['stands right at 16 from the right edge', 100, 344, 0],
])('moves a cloud that %s inside the screen 360 px wide', (_, left, right, shift) => {
  expect(shiftInsideTheScreen(left, right, 360)).toBe(shift);
});

it.each([
  ['has room under the element', 60, 500, 440, 740, false],
  ['stands right at 16 from the bottom under the element', 60, 724, 664, 740, false],
  [
    'comes nearer than 16 to the bottom under the element and has room above',
    60,
    725,
    665,
    740,
    true,
  ],
  ['goes over the bottom and has room above', 60, 800, 740, 740, true],
  ['has room neither under nor above the element', 60, 120, 70, 100, false],
  ['stands right at 16 from the top above the element', 60, 725, 76, 740, true],
  ['comes nearer than 16 to the top above the element', 60, 725, 75, 740, false],
])(
  'tells whether a cloud that %s opens above it',
  (_, height, bottomUnder, topOfElement, screenHeight, above) => {
    expect(opensAbove(height, bottomUnder, topOfElement, screenHeight)).toBe(above);
  },
);
