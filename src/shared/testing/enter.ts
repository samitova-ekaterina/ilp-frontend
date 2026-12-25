import type { UserEvent } from '@testing-library/user-event';

const LONG = 60;

// A long text is pasted: typed sign by sign it takes seconds, and a busy computer runs out of the time of the test.
export async function enter(user: UserEvent, field: HTMLElement, text: string): Promise<void> {
  if (text.length <= LONG) {
    await user.type(field, text);
    return;
  }
  await user.click(field);
  await user.paste(text);
}
