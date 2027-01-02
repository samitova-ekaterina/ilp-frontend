import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { expect, it } from 'vitest';
import { GuestMenu } from './GuestMenu';

async function openTheMenuAt(address: string) {
  render(
    <MemoryRouter initialEntries={[address]}>
      <GuestMenu />
    </MemoryRouter>,
  );
  return screen.findByRole('navigation', { name: 'Account' });
}

it('offers the two pages of a guest and marks the open one', async () => {
  const menu = await openTheMenuAt('/sign-in');
  const items = within(within(menu).getByRole('list')).getAllByRole('link');

  expect(items.map((item) => item.textContent)).toEqual(['Sign in', 'Create account']);
  expect(items[0]).toHaveAttribute('aria-current', 'page');
  expect(items[1]).not.toHaveAttribute('aria-current');
});

it.each(['/SIGN-IN', '/sign-in/', '/%73ign-in'])(
  'marks the open page at the address %s, as the router opens it',
  async (address) => {
    const menu = await openTheMenuAt(address);
    const items = within(within(menu).getByRole('list')).getAllByRole('link');

    expect(items.map((item) => item.getAttribute('aria-current'))).toEqual(['page', null]);
  },
);

it.each([
  ['/sign-in', 'Create account', '/create-account'],
  ['/sign-in/', 'Create account', '/create-account'],
  ['/SIGN-IN', 'Create account', '/create-account'],
  ['/create-account', 'Sign in', '/sign-in'],
  ['/forgot-password', 'Sign in', '/sign-in'],
])(
  'offers on %s one button to the other page of a guest, for a computer',
  async (address, name, to) => {
    const menu = await openTheMenuAt(address);

    const other = within(menu).getAllByRole('link', { name }).at(-1);

    expect(other).toHaveAttribute('href', to);
    expect(other?.closest('ul')).toBeNull();
  },
);

it('takes the address to return to after the sign-in to the other page of a guest', async () => {
  const menu = await openTheMenuAt('/sign-in?from=%2Flibrary%2Fupload%3Flevel%3DA2&other=1');

  const links = within(menu).getAllByRole('link');

  for (const link of links) {
    expect(link.getAttribute('href')).toMatch(/\?from=%2Flibrary%2Fupload%3Flevel%3DA2$/);
  }
});

it('adds no address to return to when there is none', async () => {
  const menu = await openTheMenuAt('/create-account');

  for (const link of within(menu).getAllByRole('link')) {
    expect(link.getAttribute('href')).not.toContain('?');
  }
});

it('offers no button to another page on a page for everyone, which offers the sign-in itself', async () => {
  render(
    <MemoryRouter initialEntries={['/password-reset']}>
      <GuestMenu other={false} />
    </MemoryRouter>,
  );

  const menu = await screen.findByRole('navigation', { name: 'Account' });

  expect(within(menu).getAllByRole('link')).toHaveLength(2);
  expect(
    within(menu)
      .getAllByRole('link')
      .every((link) => link.closest('ul') !== null),
  ).toBe(true);
});
