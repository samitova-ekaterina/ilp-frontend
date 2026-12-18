import { afterEach, expect, it, vi } from 'vitest';
import { listenToTheOtherTabs, tellTheOtherTabs, USER_CHANGED, USER_CHANNEL } from './otherTabs';

// Another tab of the same browser: a channel of its own with the same name.
const anotherTab = new BroadcastChannel(USER_CHANNEL);

function heardByAnotherTab(): Promise<unknown> {
  return new Promise((resolve) =>
    anotherTab.addEventListener('message', (event) => resolve(event.data), { once: true }),
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

it('tells the other tabs that the user has changed and names nothing of the user', async () => {
  const heard = heardByAnotherTab();

  tellTheOtherTabs();

  await expect(heard).resolves.toBe(USER_CHANGED);
});

it('hears the message of another tab', async () => {
  const onChange = vi.fn();
  const stop = listenToTheOtherTabs(onChange);

  anotherTab.postMessage(USER_CHANGED);

  await vi.waitFor(() => expect(onChange).toHaveBeenCalledOnce());
  stop();
});

it('takes no other message for a change of the user', async () => {
  const onChange = vi.fn();
  const stop = listenToTheOtherTabs(onChange);

  anotherTab.postMessage('something else');
  anotherTab.postMessage(USER_CHANGED);

  await vi.waitFor(() => expect(onChange).toHaveBeenCalledOnce());
  stop();
});

it('stops hearing when the listener is taken away', async () => {
  const stopped = vi.fn();
  const listening = vi.fn();
  listenToTheOtherTabs(stopped)();
  const stop = listenToTheOtherTabs(listening);

  anotherTab.postMessage(USER_CHANGED);

  await vi.waitFor(() => expect(listening).toHaveBeenCalledOnce());
  expect(stopped).not.toHaveBeenCalled();
  stop();
});

it('does not hear its own message', async () => {
  const onChange = vi.fn();
  const stop = listenToTheOtherTabs(onChange);
  const heard = heardByAnotherTab();

  tellTheOtherTabs();
  await heard;
  await new Promise((resolve) => setTimeout(resolve, 20));

  expect(onChange).not.toHaveBeenCalled();
  stop();
});

it('works without the channel in a browser that has none', async () => {
  vi.stubGlobal('BroadcastChannel', undefined);
  const withoutTheChannel = await import('./otherTabs');
  const onChange = vi.fn();

  withoutTheChannel.tellTheOtherTabs();
  withoutTheChannel.listenToTheOtherTabs(onChange)();

  expect(onChange).not.toHaveBeenCalled();
});
