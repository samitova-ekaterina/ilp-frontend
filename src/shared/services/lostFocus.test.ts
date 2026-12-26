import { afterEach, expect, it, vi } from 'vitest';
import { takeTheLostFocus } from './lostFocus';

function aPlaceAndAButton() {
  document.body.innerHTML = '<h1 tabindex="-1">Today</h1><button type="button">Next</button>';
  const place = document.querySelector('h1')!;
  const button = document.querySelector('button')!;
  button.focus();
  return { place, button };
}

afterEach(() => {
  document.body.innerHTML = '';
});

it('puts the focus of a button that has gone into the place, and does not move the page', () => {
  const { place, button } = aPlaceAndAButton();
  const focus = vi.spyOn(place, 'focus');
  button.remove();

  takeTheLostFocus(place);

  expect(place).toHaveFocus();
  expect(focus.mock.calls).toEqual([[{ preventScroll: true }]]);
});

it('has the page laid out before it moves the focus: Safari can refuse a place drawn as a window goes', () => {
  const { place, button } = aPlaceAndAButton();
  const layout = vi.spyOn(place, 'getBoundingClientRect');
  const focus = vi.spyOn(place, 'focus').mockImplementation(() => {
    expect(layout).toHaveBeenCalled();
  });
  button.remove();

  takeTheLostFocus(place);

  expect(focus).toHaveBeenCalledOnce();
});

it('does the same in a browser that names no element with the focus', () => {
  const { place, button } = aPlaceAndAButton();
  button.remove();
  const nothing = vi.spyOn(document, 'activeElement', 'get').mockReturnValue(null);

  takeTheLostFocus(place);
  nothing.mockRestore();

  expect(place).toHaveFocus();
});

it('takes nothing from another element that has the focus by then', () => {
  const { place, button } = aPlaceAndAButton();
  button.remove();
  const field = document.body.appendChild(document.createElement('input'));
  const now = vi.spyOn(document, 'activeElement', 'get').mockReturnValue(field);

  takeTheLostFocus(place);
  now.mockRestore();

  expect(place).not.toHaveFocus();
});
