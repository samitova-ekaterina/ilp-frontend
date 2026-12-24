// Takes the images that the Dockerfile starts from before the build: node scripts/pull-images.mjs
import { readFileSync } from 'node:fs';
import { dockerCommand, imagesOf, pullImages } from './image.mjs';

pullImages(imagesOf(readFileSync('Dockerfile', 'utf8')), dockerCommand());
