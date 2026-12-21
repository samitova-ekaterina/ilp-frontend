import { useEffect } from 'react';
import { create } from 'zustand';
import { useWideScreen } from '../../../shared/services/wideScreen';

// The look of the screen when the user began to type the passwords, kept while the form is in use.
const held = create<{ wide: boolean | null }>(() => ({ wide: null }));

// A phone turned on its side does not swap the form of the password for another: what is typed and sent stays.
export function usePasswordInTheRow(): boolean {
  const wide = useWideScreen();
  const kept = held((state) => state.wide);
  return kept ?? wide;
}

export function useHoldThePasswordLayout(inUse: boolean): void {
  const wide = useWideScreen();
  useEffect(() => {
    if (!inUse) {
      held.setState({ wide: null });
    } else if (held.getState().wide === null) {
      held.setState({ wide });
    }
  }, [inUse, wide]);
  useEffect(() => () => held.setState({ wide: null }), []);
}
