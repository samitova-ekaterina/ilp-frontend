import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createRef } from 'react';
import { expect, it, vi } from 'vitest';
import { Select } from './Select';

const LANGUAGES = [
  { value: 'en', label: 'English' },
  { value: 'pl', label: 'Polski', lang: 'pl' },
];

it('is named by its name above it and offers its options', () => {
  render(<Select label="Study language" options={LANGUAGES} />);

  const list = screen.getByRole('combobox', { name: 'Study language' });

  expect(list).toHaveValue('en');
  expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual([
    'English',
    'Polski',
  ]);
});

it('tells which option the user chooses', async () => {
  const user = userEvent.setup();
  const chosen = vi.fn();
  render(
    <Select
      label="Study language"
      options={LANGUAGES}
      onChange={(event) => chosen(event.target.value)}
    />,
  );

  await user.selectOptions(screen.getByRole('combobox', { name: 'Study language' }), 'Polski');

  expect(chosen).toHaveBeenCalledWith('pl');
});

it('marks the language of an option written in another language', () => {
  render(<Select label="Study language" options={LANGUAGES} />);

  expect(screen.getByRole('option', { name: 'Polski' })).toHaveAttribute('lang', 'pl');
  expect(screen.getByRole('option', { name: 'English' })).not.toHaveAttribute('lang');
});

it('gives the list to the reference of a form and shows an error under the field', () => {
  const reference = createRef<HTMLSelectElement>();
  render(
    <Select
      label="Study language"
      options={LANGUAGES}
      ref={reference}
      error="Choose the study language."
    />,
  );

  const list = screen.getByRole('combobox', { name: 'Study language' });

  expect(reference.current).toBe(list);
  expect(list).toHaveAttribute('aria-invalid', 'true');
  expect(list).toHaveAccessibleDescription('Choose the study language.');
});
