// Starts the image of the site, first without a server and then with a stand-in, and checks the answers: node scripts/check-image.mjs <image>
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { checkPages, checkRefusal, checkRequests, imagesOf, within } from './image.mjs';

const image = process.argv[2];
if (!image) {
  throw new Error('The image is not named: node scripts/check-image.mjs <image>');
}
const name = `${process.env.CHECK_NAME ?? 'ilp-image-check'}-${process.pid}`;
const node = imagesOf(readFileSync('Dockerfile', 'utf8')).find((from) => from.startsWith('node:'));
const docker = (...args) => execFileSync('docker', args, { encoding: 'utf8' }).trim();

try {
  docker('network', 'create', name);
  // Port 0: any free port of this computer.
  docker(
    'run',
    '--detach',
    '--pull',
    'never',
    '--name',
    `${name}-site`,
    '--network',
    name,
    '--publish',
    '127.0.0.1:0:80',
    image,
  );
  const site = `http://${docker('port', `${name}-site`, '80').split('\n')[0]}`;
  await within(30, () => checkPages(site));
  await checkRefusal(site);
  console.log('Without the server the site opens and /api is refused with 502.');

  const script = fileURLToPath(new URL('image-server.mjs', import.meta.url));
  docker(
    'run',
    '--detach',
    '--pull',
    'never',
    '--name',
    `${name}-server`,
    '--network',
    name,
    '--network-alias',
    'server',
    '--volume',
    `${script}:/image-server.mjs:ro`,
    node,
    'node',
    '/image-server.mjs',
  );
  await within(30, () => checkRequests(site));
  await checkPages(site);
  console.log('A request to /api reaches the server unchanged, and its answer comes back.');

  docker('stop', '--time', '1', `${name}-server`);
  await within(30, () => checkRefusal(site));
  await checkPages(site);
  console.log('After the server has stopped, /api is refused again and the site still opens.');
} catch (failure) {
  for (const container of [`${name}-site`, `${name}-server`]) {
    spawnSync('docker', ['logs', container], { stdio: 'inherit' });
  }
  throw failure;
} finally {
  spawnSync('docker', ['rm', '--force', '--volumes', `${name}-site`, `${name}-server`], {
    stdio: 'ignore',
  });
  spawnSync('docker', ['network', 'rm', name], { stdio: 'ignore' });
}
