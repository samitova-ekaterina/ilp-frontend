import type { TFunction } from 'i18next';

type Named = { number: string | null; title: string | null };

// The number the document gives; without one the title; without both the page, so an exercise always has a name.
export function nameOfTheExercise(
  { number, title }: Named,
  page: number,
  t: TFunction<'library'>,
): string {
  if (number !== null) {
    return t('places.exercise', { number });
  }
  return title ?? t('places.page', { page });
}
