// Checks the image of the site, see checkImage in scripts/image.mjs: node scripts/check-image.mjs <image> <folder of the built site>
// Needs the images of the Dockerfile on the machine, see scripts/pull-images.mjs.
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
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

const [image, folder] = process.argv.slice(2);
if (!image || !folder) {
  throw new Error(
    'An image and a folder are expected: node scripts/check-image.mjs <image> <folder of the built site>',
  );
}

function docker(...args) {
  const { status, signal, error, stdout, stderr } = spawnSync('docker', args, { encoding: 'utf8' });
  if (status !== 0) {
    const reason = error?.message ?? stderr.trim();
    throw new Error(`docker ${args.join(' ')} failed (${signal ?? status}): ${reason}`);
  }
  return stdout.trim();
}

await checkImage({
  image,
  files: filesOf(folder),
  node: imagesOf(readFileSync('Dockerfile', 'utf8')).find((from) => from.startsWith('node:')),
  script: fileURLToPath(new URL('image-server.mjs', import.meta.url)),
  name: `${process.env.CHECK_NAME ?? 'ilp-image-check'}-${randomBytes(6).toString('hex')}`,
  docker,
  showLogs: (id) => spawnSync('docker', ['logs', id], { stdio: 'inherit' }),
  log: console.log,
  checks: { checkPages, checkRefusal, checkRequests, waitFor },
});
