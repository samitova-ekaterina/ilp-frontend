export type BirthMonth = { year: number; month: number };

const ADULT_AGE = 18;
const MONTHS_IN_A_YEAR = 12;

// The months the server takes for the group from the age of consent to 17: not yet an adult, not younger than consent.
// The server counts by the date in UTC, so the list does too, and near midnight both offer the same months.
export function monthsForAgeGroup(consentAge: number, today: Date): BirthMonth[] {
  const now = today.getUTCFullYear() * MONTHS_IN_A_YEAR + today.getUTCMonth();
  const months: BirthMonth[] = [];
  for (
    let count = now - ADULT_AGE * MONTHS_IN_A_YEAR;
    count <= now - consentAge * MONTHS_IN_A_YEAR;
    count += 1
  ) {
    months.push({
      year: Math.floor(count / MONTHS_IN_A_YEAR),
      month: (count % MONTHS_IN_A_YEAR) + 1,
    });
  }
  return months;
}

// The browser names the month in the language of the interface; the list shows "Март 2011", without "г.".
export function nameOfMonth({ year, month }: BirthMonth, language: string): string {
  const name = new Intl.DateTimeFormat(language, {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  })
    .formatToParts(new Date(Date.UTC(year, month - 1, 1)))
    .filter(({ type }) => type === 'month' || type === 'year')
    .map(({ value }) => value)
    .join(' ');
  return name.charAt(0).toLocaleUpperCase(language) + name.slice(1);
}
