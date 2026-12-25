import { useState } from 'react';

// The form shows the saved value and follows its changes in another tab until the first press. From then on it follows nothing:
// what was pressed is the choice of the user and stays in the field, also when it is the very value that was saved.
export function useSavedUntilThePress<T>(saved: T) {
  const [atThePress, setAtThePress] = useState<T | null>(null);
  return { values: atThePress ?? saved, keep: () => setAtThePress((first) => first ?? saved) };
}
