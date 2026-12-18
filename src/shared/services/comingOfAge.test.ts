import { afterEach, describe, expect, it, vi } from 'vitest';
import { type BirthMonth, monthsForAgeGroup, nameOfMonth } from './comingOfAge';

const TODAY = new Date(Date.UTC(2026, 11, 18, 12));

afterEach(() => {
  vi.restoreAllMocks();
});

// The rule of the server, class ComingOfAge: an adult from the first day of the month after the 18th birthday;
// younger than the age of consent while the month of birth plus that age is after the current month.
function serverTakes({ year, month }: BirthMonth, consentAge: number, today: Date): boolean {
  const now = today.getUTCFullYear() * 12 + today.getUTCMonth();
  const born = year * 12 + month - 1;
  const adultFrom = born + 18 * 12 + 1;
  const adult = adultFrom <= now;
  const younger = born + consentAge * 12 > now;
  return !adult && !younger;
}

describe('the months of birth of the group from the age of consent to 17', () => {
  it.each([
    [13, { year: 2008, month: 12 }, { year: 2013, month: 12 }, 61],
    [14, { year: 2008, month: 12 }, { year: 2012, month: 12 }, 49],
    [16, { year: 2008, month: 12 }, { year: 2010, month: 12 }, 25],
  ])('at the age of consent %i run from %o to %o, %i months', (consentAge, first, last, count) => {
    const months = monthsForAgeGroup(consentAge, TODAY);

    expect(months[0]).toEqual(first);
    expect(months.at(-1)).toEqual(last);
    expect(months).toHaveLength(count);
  });

  it('go one by one, from January after December', () => {
    const months = monthsForAgeGroup(16, TODAY);

    expect(months.slice(0, 3)).toEqual([
      { year: 2008, month: 12 },
      { year: 2009, month: 1 },
      { year: 2009, month: 2 },
    ]);
  });

  it('are exactly the months the server takes, on every day where the month changes', () => {
    const days = [
      new Date(Date.UTC(2026, 0, 1)),
      new Date(Date.UTC(2026, 0, 31, 23, 59)),
      new Date(Date.UTC(2026, 1, 1)),
      new Date(Date.UTC(2026, 11, 31, 23, 59)),
      new Date(Date.UTC(2027, 0, 1)),
    ];
    for (const today of days) {
      for (const consentAge of [13, 14, 15, 16]) {
        const offered = monthsForAgeGroup(consentAge, today).map(
          ({ year, month }) => `${year}-${month}`,
        );
        const taken: string[] = [];
        for (let year = today.getUTCFullYear() - 25; year <= today.getUTCFullYear(); year += 1) {
          for (let month = 1; month <= 12; month += 1) {
            if (serverTakes({ year, month }, consentAge, today)) {
              taken.push(`${year}-${month}`);
            }
          }
        }
        expect(offered).toEqual(taken);
      }
    }
  });

  // The zone of the machine is not changed: in some runners of the tests a change of TZ does not reach the clock.
  it('count by the date in UTC, as the server does, wherever the user is', () => {
    const lastHourOf2026 = new Date(Date.UTC(2026, 11, 31, 23));
    vi.spyOn(Date.prototype, 'getFullYear').mockReturnValue(2027);
    vi.spyOn(Date.prototype, 'getMonth').mockReturnValue(0);

    expect(monthsForAgeGroup(14, lastHourOf2026).at(-1)).toEqual({ year: 2012, month: 12 });
  });
});

describe('the name of a month in the list', () => {
  it('is given by the browser in English', () => {
    expect(nameOfMonth({ year: 2011, month: 3 }, 'en')).toBe('March 2011');
  });

  it('starts with a capital letter in Russian and has no "г."', () => {
    expect(nameOfMonth({ year: 2011, month: 3 }, 'ru')).toBe('Март 2011');
  });

  it('is the month asked for in every time zone: the browser names it by UTC', () => {
    const named = vi.spyOn(Intl, 'DateTimeFormat');

    expect(nameOfMonth({ year: 2011, month: 1 }, 'en')).toBe('January 2011');
    expect(nameOfMonth({ year: 2011, month: 12 }, 'en')).toBe('December 2011');
    expect(named).toHaveBeenCalledWith('en', expect.objectContaining({ timeZone: 'UTC' }));
  });
});
