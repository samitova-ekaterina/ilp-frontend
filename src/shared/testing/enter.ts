import type { UserEvent } from '@testing-library/user-event';

const LONG = 60;

// A long text is pasted, as a user would do it: typed sign by sign it takes seconds, and on a busy computer the test
// runs out of its time without anything being wrong.
export async function enter(user: UserEvent, field: HTMLElement, text: string): Promise<void> {
  if (text.length <= LONG) {
    await user.type(field, text);
    return;
  }
  await user.click(field);
  await user.paste(text);
}
