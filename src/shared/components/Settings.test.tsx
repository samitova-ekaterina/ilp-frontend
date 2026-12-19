import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { expect, it, vi } from 'vitest';
import { SettingsAction, SettingsInfo, SettingsLink, SettingsList } from './Settings';

function renderTheAccount(teach = () => {}) {
  render(
    <MemoryRouter initialEntries={['/profile']}>
      <Routes>
        <Route
          path="/profile"
          element={
            <SettingsList label="Account">
              <SettingsLink to="/profile/name" label="Name" value="Liza" />
              <SettingsInfo label="E-mail" value="liza@example.com" />
              <SettingsLink to="/profile/password" label="Change password" />
              <SettingsAction onClick={teach}>I teach</SettingsAction>
            </SettingsList>
          }
        />
        <Route path="/profile/name" element={<h1>Name</h1>} />
      </Routes>
    </MemoryRouter>,
  );
}

it('is a named part of the page with its rows', () => {
  renderTheAccount();

  const list = screen.getByRole('region', { name: 'Account' });
  expect(list).toContainElement(screen.getByRole('link', { name: 'Name Liza' }));
  expect(list).toContainElement(screen.getByRole('link', { name: 'Change password' }));
  expect(list).toContainElement(screen.getByRole('button', { name: 'I teach' }));
});

it('leads a user from a row to its page', async () => {
  const user = userEvent.setup();
  renderTheAccount();

  await user.click(screen.getByRole('link', { name: 'Name Liza' }));

  expect(screen.getByRole('heading', { level: 1, name: 'Name' })).toBeVisible();
});

it('shows a line of information that a user cannot press', () => {
  renderTheAccount();

  expect(screen.getByText('E-mail')).toBeVisible();
  expect(screen.getByText('liza@example.com')).toBeVisible();
  expect(screen.queryByRole('link', { name: /E-mail/ })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /E-mail/ })).not.toBeInTheDocument();
});

it('does the action of an action row', async () => {
  const user = userEvent.setup();
  const teach = vi.fn();
  renderTheAccount(teach);

  await user.click(screen.getByRole('button', { name: 'I teach' }));

  expect(teach).toHaveBeenCalledOnce();
});

it('marks a line of information with a tick and keeps its word for a screen reader', () => {
  render(
    <SettingsList>
      <SettingsInfo label="I teach" value="On" checkMark />
    </SettingsList>,
  );

  const word = screen.getByText('On');
  const row = word.closest('div');

  expect(row).toHaveTextContent('I teach On');
  expect(word.className).toMatch(/visuallyHidden/);
  expect(row?.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
});

it('is a part of the page without a name when it is given none', () => {
  render(
    <SettingsList>
      <SettingsInfo label="E-mail" value="liza@example.com" />
    </SettingsList>,
  );

  expect(screen.queryByRole('region')).not.toBeInTheDocument();
  expect(screen.getByText('liza@example.com').closest('section')).not.toHaveAttribute('aria-label');
});
