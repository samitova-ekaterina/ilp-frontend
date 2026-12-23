// The rules of the check of the image; scripts/check-image.mjs and scripts/pull-images.mjs use them.
import { randomBytes } from 'node:crypto';

const SECOND = 'public.ecr.aws/docker/library';

/** The images that a Dockerfile starts from, without the names of its own stages. */
export function imagesOf(dockerfile) {
  const lines = [...dockerfile.matchAll(/^\s*FROM\s+(?:--\S+\s+)*(\S+)(?:\s+AS\s+(\S+))?/gim)];
  const stages = new Set(lines.map(([, , stage]) => stage?.toLowerCase()));
  return [...new Set(lines.map(([, image]) => image))].filter(
    (image) => !stages.has(image.toLowerCase()),
  );
}

/** Takes official images from Docker Hub or, after a refusal, from the registry of Amazon, where Docker publishes them too. */
export function pullImages(images, docker, log = console.log) {
  if (images.length === 0) {
    throw new Error('No image is named in the Dockerfile.');
  }
  for (const image of images) {
    if (!/^[a-z0-9]+([._-][a-z0-9]+)*:\w[\w.-]*$/.test(image)) {
      throw new Error(`'${image}' is not an official image with a tag.`);
    }
  }
  for (const image of images) {
    if (docker('pull', '--quiet', image)) {
      log(`${image} is taken from Docker Hub.`);
      continue;
    }
    const copy = `${SECOND}/${image}`;
    if (!docker('pull', '--quiet', copy) || !docker('tag', copy, image)) {
      throw new Error(`Neither Docker Hub nor ${SECOND} gave ${image}.`);
    }
    log(`${image} is taken from ${SECOND}.`);
  }
}

// No answer within ten seconds is a failure too.
const ask = (address, options) =>
  fetch(address, { signal: AbortSignal.timeout(10_000), ...options });

function expect(right, message) {
  if (!right) {
    throw new Error(message);
  }
}

/** A page of the site answers with the application, also at an address that only the application knows. */
export async function checkPages(site) {
  const pages = await Promise.all(
    ['/', '/lessons', '/lessons/7?tab=files'].map(async (path) => {
      const answer = await ask(site + path);
      const text = await answer.text();
      expect(
        answer.status === 200 && text.includes('<div id="root">'),
        `${path} does not open the application: ${answer.status} ${text.slice(0, 200)}`,
      );
      return text;
    }),
  );
  const script = /<script [^>]*src="(\/assets\/[^"]+\.js)"/.exec(pages[0])?.[1];
  expect(script, 'The page names no script of the build.');
  const answer = await ask(site + script);
  const type = answer.headers.get('content-type') ?? '';
  expect(
    answer.status === 200 && type.includes('javascript'),
    `${script} is not a script: ${answer.status} ${type}`,
  );
}

/** A request to /api reaches the server as the browser sent it, and the answer comes back whole; the server is scripts/image-server.mjs. */
export async function checkRequests(site) {
  const path = '/api/v1/a%2Fb/files?name=%D1%8F&empty=';
  // More than the one megabyte that nginx takes unless it is told otherwise.
  const body = randomBytes(3 * 1024 * 1024);
  const answer = await ask(site + path, {
    method: 'POST',
    headers: { Cookie: 'SESSION=one; XSRF-TOKEN=two', 'X-XSRF-TOKEN': 'two' },
    body,
  });
  const text = await answer.text();
  expect(
    answer.status === 201,
    `The server did not get the request: ${answer.status} ${text.slice(0, 200)}`,
  );
  const seen = JSON.parse(text);
  const sent = {
    method: 'POST',
    url: path,
    host: new URL(site).host,
    cookie: 'SESSION=one; XSRF-TOKEN=two',
    token: 'two',
    length: body.length,
  };
  for (const [name, value] of Object.entries(sent)) {
    expect(
      seen[name] === value,
      `The server got another ${name}: '${seen[name]}' and not '${value}'.`,
    );
  }
  const cookies = answer.headers.getSetCookie();
  expect(
    cookies.length === 2 &&
      cookies[0] === 'SESSION=new; Path=/; HttpOnly; SameSite=Strict' &&
      cookies[1] === 'XSRF-TOKEN=next; Path=/',
    `The cookies of the server came back changed: ${JSON.stringify(cookies)}`,
  );
  expect(
    answer.headers.get('retry-after') === '58',
    'The header Retry-After of the server is lost.',
  );
}

/** Without the server a request to /api is refused; the page of the application in its place would look like an answer. */
export async function checkRefusal(site) {
  const answer = await ask(`${site}/api/v1/languages`);
  const text = await answer.text();
  expect(
    answer.status === 502 && !text.includes('<div id="root">'),
    `Without the server /api answers ${answer.status}: ${text.slice(0, 200)}`,
  );
}

/** Repeats a check until it passes or the time is over; then its last failure is the result. */
export async function within(seconds, check, pause = 500) {
  const end = Date.now() + seconds * 1000;
  for (;;) {
    try {
      return await check();
    } catch (failure) {
      if (Date.now() >= end) {
        throw failure;
      }
    }
    await new Promise((resolve) => setTimeout(resolve, pause));
  }
}
