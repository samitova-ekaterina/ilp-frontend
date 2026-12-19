// The tabs of one browser share the cookie of the session, so a sign-in or a sign-out in one changes the user of all.
export const USER_CHANNEL = 'ilp.user';
// The message names nothing of the user: a tab that gets it asks the server itself who is signed in now.
export const USER_CHANGED = 'user-changed';

let channel: BroadcastChannel | null = null;

// An old browser without the channel works as before: each tab learns of the change at its next request.
function theChannel(): BroadcastChannel | null {
  if (channel === null && typeof BroadcastChannel === 'function') {
    channel = new BroadcastChannel(USER_CHANNEL);
  }
  return channel;
}

export function tellTheOtherTabs(): void {
  theChannel()?.postMessage(USER_CHANGED);
}

export function listenToTheOtherTabs(onChange: () => void): () => void {
  const own = theChannel();
  if (own === null) {
    return () => {};
  }
  const heard = (event: MessageEvent) => {
    if (event.data === USER_CHANGED) {
      onChange();
    }
  };
  own.addEventListener('message', heard);
  return () => own.removeEventListener('message', heard);
}
