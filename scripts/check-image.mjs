// Needs the images of the Dockerfile on the machine, see scripts/pull-images.mjs.
// Checks the image of the site, see checkImage in scripts/image.mjs: node scripts/check-image.mjs <image>
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { globSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  checkImage,
  checkPages,
  checkRefusal,
  checkRequests,
  imagesOf,
  waitFor,
} from './image.mjs';

const image = process.argv[2];
if (!image) {
  throw new Error('The image is not named: node scripts/check-image.mjs <image>');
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
  node: imagesOf(readFileSync('Dockerfile', 'utf8')).find((from) => from.startsWith('node:')),
  script: fileURLToPath(new URL('image-server.mjs', import.meta.url)),
  name: `${process.env.CHECK_NAME ?? 'ilp-image-check'}-${randomBytes(6).toString('hex')}`,
  texts: Object.fromEntries(
    globSync('locales/**/*.json', { cwd: 'public' }).map((file) => [
      `/${file.replaceAll('\\', '/')}`,
      readFileSync(`public/${file}`, 'utf8'),
    ]),
  ),
  docker,
  showLogs: (id) => spawnSync('docker', ['logs', id], { stdio: 'inherit' }),
  log: console.log,
  checks: { checkPages, checkRefusal, checkRequests, waitFor },
});
