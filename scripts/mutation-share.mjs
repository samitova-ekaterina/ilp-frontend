// A plugin of Stryker for one part of the mutation tests: the part tests only the changes that are dealt out to it.
import { ANOTHER_PART, isOwn } from './mutation.mjs';

class ShareChecker {
  // Stryker gives the settings to a class that asks for them by this name.
  static inject = ['options'];

  constructor({ share }) {
    this.share = share;
  }

  async init() {}

  // One question about all the changes; without this method Stryker asks about each of them apart.
  async group(changes) {
    return [changes.map(({ id }) => id)];
  }

  async check(changes) {
    const another = { status: 'compileError', reason: ANOTHER_PART };
    return Object.fromEntries(
      changes.map(({ id }) => [id, isOwn(id, this.share) ? { status: 'passed' } : another]),
    );
  }
}

export const strykerPlugins = [{ kind: 'Checker', name: 'share', injectableClass: ShareChecker }];

const number = { type: 'integer', minimum: 1 };

export const strykerValidationSchema = {
  properties: {
    share: {
      type: 'object',
      properties: { part: number, parts: number },
      required: ['part', 'parts'],
    },
  },
};
