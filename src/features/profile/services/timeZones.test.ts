import { afterEach, expect, it, vi } from 'vitest';
import { timeZonesWith } from './timeZones';

afterEach(() => {
  vi.restoreAllMocks();
});

function knownZones(...zones: string[]) {
  vi.spyOn(Intl, 'supportedValuesOf').mockReturnValue(zones);
}

it('lists the zones the browser knows in the order of their names', () => {
  knownZones('Europe/Vilnius', 'America/New_York', 'Asia/Tokyo');

  expect(timeZonesWith('Europe/Vilnius')).toEqual([
    'America/New_York',
    'Asia/Tokyo',
    'Europe/Vilnius',
  ]);
});

it('puts a saved zone the browser does not know first, so the user can keep it', () => {
  knownZones('Europe/Vilnius', 'Asia/Tokyo');

  expect(timeZonesWith('Europe/Kiev')).toEqual(['Europe/Kiev', 'Asia/Tokyo', 'Europe/Vilnius']);
});

it('adds nothing when no zone is saved', () => {
  knownZones('Europe/Vilnius');

  expect(timeZonesWith('')).toEqual(['Europe/Vilnius']);
});

it('asks the browser for its zones', () => {
  const asked = vi.spyOn(Intl, 'supportedValuesOf');

  const zones = timeZonesWith('Europe/Vilnius');

  expect(asked).toHaveBeenCalledWith('timeZone');
  expect(zones).toContain('Europe/Vilnius');
});
