// The zones the browser knows, by name; a saved zone the browser does not know stays first, so it can be kept.
export function timeZonesWith(saved: string): string[] {
  const known = [...Intl.supportedValuesOf('timeZone')].sort();
  return known.includes(saved) || saved === '' ? known : [saved, ...known];
}
