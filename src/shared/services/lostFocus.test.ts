import { afterEach, expect, it, vi } from 'vitest';
import { leadToTheContent, takeTheLostFocus } from './lostFocus';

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

// As Safari does after a press with the mouse: the button gets no focus, the content of the page around it does.
function pressedAsInSafari() {
  document.body.innerHTML =
    '<main tabindex="-1"><h1 tabindex="-1">Today</h1><button type="button"><b>Next</b></button><i>words</i></main>';
  const content = document.querySelector('main')!;
  const place = document.querySelector('h1')!;
  const button = document.querySelector('button')!;
  content.focus();
  return { content, place, button };
}

// The browser counts the presses of a mouse; a press made by Enter in a field or by a program is not counted.
function pressWithTheMouse(element: Element) {
  element.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
}

it('sees the press also when the component of the button keeps it to itself', () => {
  const { content, place, button } = pressedAsInSafari();
  // The user was at a place that stays, so only the press tells of the button.
  place.focus();
  content.focus();
  button.addEventListener('click', (press) => press.stopPropagation());
  pressWithTheMouse(button);
  button.remove();

  takeTheLostFocus(place);

  expect(place).toHaveFocus();
});

it('puts the focus into the place also when the button that has gone was pressed without a focus', () => {
  const { place, button } = pressedAsInSafari();
  pressWithTheMouse(button.querySelector('b')!);
  button.remove();

  takeTheLostFocus(place);

  expect(place).toHaveFocus();
});

it('does so when the closed window has given the focus back to the content of the page', () => {
  const { content, place, button } = pressedAsInSafari();
  button.focus();
  button.remove();
  content.focus();

  takeTheLostFocus(place);

  expect(place).toHaveFocus();
});

it('leaves the focus on the content of the page while the pressed button is there, whatever is pressed beside it', () => {
  const { content, place, button } = pressedAsInSafari();
  pressWithTheMouse(button);
  pressWithTheMouse(document.querySelector('i')!);
  document.querySelector('i')!.remove();

  takeTheLostFocus(place);

  expect(content).toHaveFocus();
});

it('does so after a link pressed without a focus has gone', () => {
  const { place, button } = pressedAsInSafari();
  button.focus();
  const link = document.createElement('a');
  document.querySelector('main')!.append(link);
  document.querySelector('main')!.focus();
  pressWithTheMouse(link);
  link.remove();

  takeTheLostFocus(place);

  expect(place).toHaveFocus();
});

it('keeps to the field the user is in when Enter there presses the button of the form', () => {
  const { place, button } = pressedAsInSafari();
  const field = document.querySelector('main')!.appendChild(document.createElement('input'));
  field.focus();
  button.click();
  field.remove();

  takeTheLostFocus(place);

  expect(place).toHaveFocus();
});

it('takes nothing from the content the application has led the user to', () => {
  const { content, place, button } = pressedAsInSafari();
  button.focus();
  button.remove();

  leadToTheContent(content);
  takeTheLostFocus(place);

  expect(content).toHaveFocus();
});
