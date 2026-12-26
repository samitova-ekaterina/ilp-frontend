import type { OnceAtATime } from '../services/actions';
import {
  type ActionDone,
  type Correction,
  LINKS_CHANGED,
  NEW_PASSWORD,
  PROFILE_CHANGED,
  USER_CHANGED,
  USER_CHANNEL,
} from '../services/otherTabs';

// Another tab of the same browser: it hears what the tested tab tells and tells it of a sign-in or a sign-out.
export function anotherTab() {
  const channel = new BroadcastChannel(USER_CHANNEL);
  const heard: unknown[] = [];
  channel.addEventListener('message', (event) => heard.push(event.data));
  return {
    heard,
    signsInOrOut: () => channel.postMessage(USER_CHANGED),
    setsANewPassword: () => channel.postMessage(NEW_PASSWORD),
    leavesAGroup: () => channel.postMessage(LINKS_CHANGED),
    changesTheProfile: () => channel.postMessage(PROFILE_CHANGED),
    saves: (done: OnceAtATime) =>
      channel.postMessage({ done, pressedAt: Date.now() } satisfies ActionDone),
    correctsTheAddress: (correction: Correction) => channel.postMessage(correction),
    close: () => channel.close(),
  };
}

// A message between tabs comes on a later turn: a test that expects none waits for that turn first.
export function aTurnForTheMessages(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 20));
}
