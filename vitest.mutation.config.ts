import { availableParallelism } from 'node:os';
import { mergeConfig } from 'vitest/config';
import { BaseSequencer, type TestSpecification } from 'vitest/node';
import base from './vite.config.ts';

/** The path of a file and of its tests is the same without the ending. */
const withoutEnding = (path: string) => path.replace(/(\.test)?\.tsx?$/, '');

// Stryker runs the tests once before any change and then for every change of the code; before each run vitest asks here for the order of the files.
class MutationSequencer extends BaseSequencer {
  async sort(files: TestSpecification[]) {
    // For a change Stryker names the changed file here, and for the first run all the files that it is going to change.
    const changed = (this.ctx.config.related ?? []).map(withoutEnding);
    const isFirstRun = changed.length > 1;
    // Nothing else works beside the first run, so it takes every processor; the changes are tested side by side, one processor for each.
    this.ctx.projects.forEach(({ config }) => {
      config.maxWorkers = isFirstRun ? availableParallelism() : 1;
    });
    const sorted = await super.sort(files);
    if (isFirstRun) {
      // Files that run at the same time need processes of their own: the channel between the tabs reaches all the threads of one process.
      return sorted.map(({ project, moduleId }) =>
        project.createSpecification(moduleId, undefined, 'forks'),
      );
    }
    // The first failed test ends a run, so the tests of the changed file go first: they notice a change soonest.
    const isOwn = ({ moduleId }: TestSpecification) => changed.includes(withoutEnding(moduleId));
    return [...sorted.filter(isOwn), ...sorted.filter((file) => !isOwn(file))];
  }
}

export default mergeConfig(base, { test: { sequence: { sequencer: MutationSequencer } } });
