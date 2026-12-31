import { mergeConfig } from 'vitest/config';
import { BaseSequencer, type TestSpecification } from 'vitest/node';
import base from './vite.config.ts';

/** The path of a file and of its tests is the same without the ending. */
const withoutEnding = (path: string) => path.replace(/(\.test)?\.tsx?$/, '');

// The mutation tests change one file at a time, and its own tests run first: they notice a change soonest, and the first failed test ends the run.
class OwnTestsFirst extends BaseSequencer {
  async sort(files: TestSpecification[]) {
    // Stryker names the changed file here.
    const changed = (this.ctx.config.related ?? []).map(withoutEnding);
    const isOwn = ({ moduleId }: TestSpecification) => changed.includes(withoutEnding(moduleId));
    const sorted = await super.sort(files);
    return [...sorted.filter(isOwn), ...sorted.filter((file) => !isOwn(file))];
  }
}

export default mergeConfig(base, { test: { sequence: { sequencer: OwnTestsFirst } } });
