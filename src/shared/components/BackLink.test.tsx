import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import i18n from 'i18next';
import { MemoryRouter, Route, Routes } from 'react-router';
import { expect, it } from 'vitest';
import { BackLink } from './BackLink';

function renderOnTheCardOfAGroup() {
  render(
    <MemoryRouter initialEntries={['/students/groups/4']}>
      <Routes>
        <Route path="/students/groups/4" element={<BackLink to="/students" />} />
        <Route path="/students" element={<h1>Students</h1>} />
      </Routes>
    </MemoryRouter>,
  );
}

it('leads back to the page of its address', async () => {
  const user = userEvent.setup();
  renderOnTheCardOfAGroup();

  await user.click(screen.getByRole('link', { name: 'Back' }));

  expect(screen.getByRole('heading', { level: 1, name: 'Students' })).toBeVisible();
});

it('says its word in the language of the interface', async () => {
  renderOnTheCardOfAGroup();

  await act(() => i18n.changeLanguage('ru'));

  expect(screen.getByRole('link', { name: 'Назад' })).toHaveAttribute('href', '/students');
});
