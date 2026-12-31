// A plugin of Stryker for one part of the mutation tests: the part tests only the changes that are dealt out to it.
import { ANOTHER_PART, isOwn } from './mutation.mjs';

// A change that works while a file is being loaded needs all the tests, any other one only the tests that reach it.
const mostTests = ({ static: atLoading, coveredBy = [] }) =>
  atLoading ? Number.MAX_SAFE_INTEGER : coveredBy.length;

class ShareChecker {
  // Stryker gives the settings to a class that asks for them by this name.
  static inject = ['options'];

  constructor({ share }) {
    this.share = share;
  }

  async init() {}

  // Stryker tests the changes in the order of the groups. The ones that may need most tests go first: at the end they would keep one processor busy and the others waiting.
  async group(changes) {
    const own = changes.filter(({ id }) => isOwn(id, this.share));
    const others = changes.filter(({ id }) => !isOwn(id, this.share));
    own.sort((one, other) => mostTests(other) - mostTests(one));
    // Inside a group Stryker goes by the numbers of the changes, so every own change is a group of its own.
    return [...own.map(({ id }) => [id]), others.map(({ id }) => id)];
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
