import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { expect, it } from 'vitest';
import { TextLink } from './TextLink';

it('leads to the page of its address', async () => {
  const user = userEvent.setup();
  render(
    <MemoryRouter initialEntries={['/sign-in']}>
      <Routes>
        <Route path="/sign-in" element={<TextLink to="/terms">Terms</TextLink>} />
        <Route path="/terms" element={<h1>Terms of use</h1>} />
      </Routes>
    </MemoryRouter>,
  );
  const link = screen.getByRole('link', { name: 'Terms' });

  await user.click(link);

  expect(screen.getByRole('heading', { level: 1, name: 'Terms of use' })).toBeVisible();
});
