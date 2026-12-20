import { create } from 'zustand';

export type AcceptedAction = 'sign-in' | 'registration';

// The server has accepted a sign-in or a new account; "who am I" has not yet told whether the browser kept the session.
const accepted = create<{ action: AcceptedAction | null }>(() => ({ action: null }));

export function rememberTheAcceptedAction(action: AcceptedAction | null): void {
  accepted.setState({ action });
}

export function useAcceptedAction(): AcceptedAction | null {
  return accepted((state) => state.action);
}
