import { type RefObject, useEffect, useRef } from 'react';

// A line that appears under the last field may come under the button that stands over the bottom of a phone:
// the page moves by as much as the line needs, and only when the line appears, not each time its words change.
export function useInSight<T extends HTMLElement>(): RefObject<T | null> {
  const line = useRef<T>(null);
  useEffect(() => {
    line.current?.scrollIntoView({ block: 'nearest' });
  }, []);
  return line;
}
