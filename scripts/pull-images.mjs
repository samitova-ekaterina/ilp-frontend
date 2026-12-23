// Takes the images that the Dockerfile starts from before the build: node scripts/pull-images.mjs
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { imagesOf, pullImages } from './image.mjs';

pullImages(
  imagesOf(readFileSync('Dockerfile', 'utf8')),
  (...args) => spawnSync('docker', args, { stdio: 'inherit' }).status === 0,
);
