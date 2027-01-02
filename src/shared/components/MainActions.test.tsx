import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { Button } from './Button';
import { setInSight, sightWatchers } from '../testing/sight';
import { MainActions } from './MainActions';

it('keeps the buttons of the screen together, in their order', () => {
  render(
    <main>
      <p>No lessons yet</p>
      <MainActions>
        <Button variant="accent" onClick={() => {}}>
          Upload material
        </Button>
        <Button variant="main" onClick={() => {}}>
          Invite a student
        </Button>
      </MainActions>
    </main>,
  );

  const place = screen.getByRole('button', { name: 'Invite a student' }).parentElement!;

  expect(
    within(place)
      .getAllByRole('button')
      .map((button) => button.textContent),
  ).toEqual(['Upload material', 'Invite a student']);
  expect(screen.getByRole('main').lastElementChild).toBe(place);
});

it('is parted by a line only while it stands over the content at the bottom of the window', () => {
  const { unmount } = render(<MainActions>Upload material</MainActions>);
  const place = screen.getByText('Upload material');
  expect(place).not.toHaveAttribute('data-over');

  setInSight(place, false);
  expect(place).toHaveAttribute('data-over');
  setInSight(place, true);
  expect(place).not.toHaveAttribute('data-over');

  unmount();
  expect(sightWatchers()).toBe(0);
});

it.each([
  ['the content has come under it', [true, false], true],
  ['the page has been scrolled to its end', [false, true], false],
])('follows the last of two changes told at once: %s', (_, changes, isOver) => {
  render(<MainActions>Upload material</MainActions>);
  const place = screen.getByText('Upload material');

  setInSight(place, ...changes);

  expect(place.hasAttribute('data-over')).toBe(isOver);
});

// jsdom lays nothing out: the buttons stand from 540 down, and the field stands where the test says.
function renderAFieldAt(top: number, bottom: number) {
  const { unmount } = render(
    <main tabIndex={-1}>
      <input aria-label="Name" />
      <input aria-label="Note" />
      <MainActions>
        <button>Upload material</button>
      </MainActions>
    </main>,
  );
  const button = screen.getByRole('button');
  const place = button.parentElement!;
  const stand = (element: Element, from: number, to: number) =>
    vi
      .spyOn(element, 'getBoundingClientRect')
      .mockReturnValue(new DOMRect(0, from, 200, to - from));
  const field = screen.getByLabelText('Name');
  stand(screen.getByRole('main'), 20, 1000);
  stand(field, top, bottom);
  stand(screen.getByLabelText('Note'), 100, 160);
  stand(place, 540, 618);
  stand(button, 552, 604);
  const drawnAt = vi.fn<typeof document.elementFromPoint>(() => button);
  document.elementFromPoint = drawnAt;
  const scroll = vi.spyOn(window, 'scrollBy').mockImplementation(() => {});
  return { field, scroll, drawnAt, unmount };
}

const nextFrame = () =>
  act(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));

afterEach(() => {
  vi.restoreAllMocks();
  Reflect.deleteProperty(document, 'elementFromPoint');
});

it.each([
  { where: 'partly under the buttons', top: 516, bottom: 576, by: 36, point: [100, 541] },
  { where: 'wholly under the buttons', top: 545, bottom: 605, by: 65, point: [100, 546] },
  // Safari drops a part of a pixel: 0.84 would leave the element where it is.
  {
    where: 'under the buttons by a part of a pixel',
    top: 481,
    bottom: 540.84375,
    by: 1,
    point: [100, 541],
  },
  { where: 'higher than the place over them', top: 20, bottom: 576, by: 20, point: [100, 541] },
])('brings out what the focus has reached $where', async ({ top, bottom, by, point }) => {
  const { scroll, drawnAt } = renderAFieldAt(top, bottom);

  await userEvent.tab();
  await nextFrame();

  expect(drawnAt).toHaveBeenCalledExactlyOnceWith(...point);
  expect(scroll).toHaveBeenCalledExactlyOnceWith(0, by);
});

it('lets the browser scroll first', async () => {
  const { field, scroll } = renderAFieldAt(516, 576);

  field.focus();

  expect(scroll).not.toHaveBeenCalled();
  await nextFrame();
  expect(scroll).toHaveBeenCalledOnce();
});

it('moves nothing when something else is drawn over the buttons', async () => {
  const { field, scroll, drawnAt } = renderAFieldAt(516, 576);
  drawnAt.mockReturnValue(field);

  field.focus();
  await nextFrame();

  expect(scroll).not.toHaveBeenCalled();
});

it('moves nothing when the element in focus ends where the buttons begin', async () => {
  const { field, scroll } = renderAFieldAt(480, 540);

  field.focus();
  await nextFrame();

  expect(scroll).not.toHaveBeenCalled();
});

it.each(['button', 'main'] as const)(
  'moves nothing when the focus is on its own button or on the whole page: %s',
  async (role) => {
    const { scroll } = renderAFieldAt(100, 160);

    const element = screen.getByRole(role);
    const matches = element.matches.bind(element);
    vi.spyOn(element, 'matches').mockImplementation(
      (selector) => selector === ':focus-visible' || matches(selector),
    );

    element.focus();
    await nextFrame();

    expect(element).toHaveFocus();
    expect(scroll).not.toHaveBeenCalled();
  },
);

it('moves nothing under a press: it would miss its place', async () => {
  const { field, scroll } = renderAFieldAt(516, 576);

  await userEvent.click(field);
  await nextFrame();

  expect(field).toHaveFocus();
  expect(scroll).not.toHaveBeenCalled();
});

it('moves nothing when the focus comes back without an outline, as from a window closed with the mouse', async () => {
  const { field, scroll } = renderAFieldAt(516, 576);
  const matches = vi.spyOn(field, 'matches').mockReturnValue(false);

  field.focus();
  await nextFrame();

  expect(matches).toHaveBeenCalledExactlyOnceWith(':focus-visible');
  expect(scroll).not.toHaveBeenCalled();
});

it('moves nothing under a press that comes right after the focus', async () => {
  const { field, scroll } = renderAFieldAt(516, 576);
  field.focus();

  fireEvent.mouseDown(screen.getByLabelText('Note'));
  await nextFrame();

  expect(scroll).not.toHaveBeenCalled();
});

it('brings out what the keyboard reaches after a press', async () => {
  const { scroll } = renderAFieldAt(516, 576);
  await userEvent.click(screen.getByLabelText('Note'));

  await userEvent.tab({ shift: true });
  await nextFrame();

  expect(scroll).toHaveBeenCalledOnce();
});

it('moves nothing for an element the focus has already left', async () => {
  const { field, scroll } = renderAFieldAt(516, 576);
  field.focus();

  screen.getByRole('button').focus();
  await nextFrame();

  expect(scroll).not.toHaveBeenCalled();
});

it('asks for nothing after the page is left', async () => {
  const { field, scroll, unmount } = renderAFieldAt(516, 576);
  field.focus();

  unmount();
  await nextFrame();

  expect(scroll).not.toHaveBeenCalled();
});

it('listens to no press after the page is left', () => {
  const { unmount } = renderAFieldAt(516, 576);
  const timer = vi.spyOn(window, 'setTimeout');
  unmount();

  fireEvent.mouseDown(document.body);

  expect(timer).not.toHaveBeenCalled();
});
