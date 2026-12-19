import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { expect, it } from 'vitest';
import { ButtonLink } from './ButtonLink';

it('is a link that leads to the page of its address', async () => {
  const user = userEvent.setup();
  render(
    <MemoryRouter initialEntries={['/sign-in']}>
      <Routes>
        <Route
          path="/sign-in"
          element={<ButtonLink to="/create-account">Create account</ButtonLink>}
        />
        <Route path="/create-account" element={<h1>Create account</h1>} />
      </Routes>
    </MemoryRouter>,
  );

  await user.click(screen.getByRole('link', { name: 'Create account' }));

  expect(screen.getByRole('heading', { level: 1, name: 'Create account' })).toBeVisible();
});
