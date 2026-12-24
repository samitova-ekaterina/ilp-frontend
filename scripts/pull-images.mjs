// Takes the images that the Dockerfile starts from before the build: node scripts/pull-images.mjs
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { imagesOf, pullImages } from './image.mjs';

pullImages(imagesOf(readFileSync('Dockerfile', 'utf8')), (...args) => {
  const { status, error } = spawnSync('docker', args, { stdio: 'inherit' });
  // Docker did not start at all: that is no refusal of a registry.
  if (error) {
    throw error;
  }
  return status === 0;
});
