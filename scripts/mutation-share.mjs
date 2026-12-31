// A plugin of Stryker for one part of the mutation tests: the part tests only the changes that are dealt out to it.
import { ANOTHER_PART, isOwn } from './mutation.mjs';

class ShareChecker {
  // Stryker gives the settings to a class that asks for them by this name.
  static inject = ['options'];

  constructor({ share }) {
    this.share = share;
  }

  async init() {}

  // Stryker tests the changes group by group, and inside a group by their numbers. The changes that work while a file is being loaded need all the tests of the file, so each of them stands before the others: at the end it would keep one processor busy and the rest waiting.
  async group(changes) {
    const isFirst = (change) => change.static && isOwn(change.id, this.share);
    return [
      ...changes.filter(isFirst).map(({ id }) => [id]),
      changes.filter((change) => !isFirst(change)).map(({ id }) => id),
    ];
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
