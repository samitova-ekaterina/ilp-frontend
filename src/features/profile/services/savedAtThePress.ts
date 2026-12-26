import { useState } from 'react';

// After the first press the form follows the saved value no more: what was pressed is the choice of the user.
export function useSavedUntilThePress<T>(saved: T) {
  const [atThePress, setAtThePress] = useState<T | null>(null);
  return { values: atThePress ?? saved, keep: () => setAtThePress((first) => first ?? saved) };
}
