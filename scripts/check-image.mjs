// Needs the images of the Dockerfile on the machine, see scripts/pull-images.mjs.
// Checks the image of the site, see checkImage in scripts/image.mjs: node scripts/check-image.mjs <image> <image of its first stage>
// The second one is built with: docker build --target build --tag <image of its first stage> .
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  checkImage,
  checkPages,
  checkRefusal,
  checkRequests,
  filesOf,
  imagesOf,
  waitFor,
} from './image.mjs';

const [image, built] = process.argv.slice(2);
if (!image || !built) {
  throw new Error(
    'An image is not named: node scripts/check-image.mjs <image> <image of its first stage>',
  );
}

function run(program, ...args) {
  const { status, signal, error, stdout, stderr } = spawnSync(program, args, { encoding: 'utf8' });
  if (status !== 0) {
    const reason = error?.message ?? stderr.trim();
    throw new Error(`${program} ${args.join(' ')} failed (${signal ?? status}): ${reason}`);
  }
  return stdout.trim();
}
const docker = (...args) => run('docker', ...args);

/** The files of the folder public that belong to the repository, by their addresses in the site. */
function readSources() {
  const names = run('git', 'ls-files', '-z', '--', 'public').split('\0').filter(Boolean);
  return Object.fromEntries(names.map((name) => [name.slice('public'.length), readFileSync(name)]));
}

/** The files that the first stage built, taken out of its container. */
function readBuilt(container) {
  const folder = mkdtempSync(join(tmpdir(), 'image-check-'));
  try {
    docker('cp', `${container}:/site/dist/.`, folder);
    return filesOf(folder);
  } finally {
    rmSync(folder, { recursive: true });
  }
}

await checkImage({
  image,
  built,
  node: imagesOf(readFileSync('Dockerfile', 'utf8')).find((from) => from.startsWith('node:')),
  script: fileURLToPath(new URL('image-server.mjs', import.meta.url)),
  name: `${process.env.CHECK_NAME ?? 'ilp-image-check'}-${randomBytes(6).toString('hex')}`,
  readBuilt,
  sources: readSources(),
  docker,
  showLogs: (id) => spawnSync('docker', ['logs', id], { stdio: 'inherit' }),
  log: console.log,
  checks: { checkPages, checkRefusal, checkRequests, waitFor },
});
