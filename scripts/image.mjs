// The rules of the check of the image; scripts/check-image.mjs and scripts/pull-images.mjs use them.
import { spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const SECOND = 'public.ecr.aws/docker/library';

/** The images that a Dockerfile starts from, without the names of its own stages. */
export function imagesOf(dockerfile) {
  // Docker leaves the comment lines out first; then an instruction may go on in the next line.
  const whole = dockerfile.replace(/^[ \t]*#.*$/gm, '').replace(/\\[ \t]*\r?\n\s*/g, ' ');
  const lines = [...whole.matchAll(/^\s*FROM\s+(?:--\S+\s+)*(\S+)(?:\s+AS\s+(\S+))?/gim)];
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
    if (!docker('pull', '--quiet', copy)) {
      throw new Error(`Neither Docker Hub nor ${SECOND} gave ${image}; docker says why above.`);
    }
    if (!docker('tag', copy, image)) {
      throw new Error(`${SECOND} gave ${image}, but docker did not give it its usual name.`);
    }
    log(`${image} is taken from ${SECOND}.`);
  }
}

/** How long one answer may take, in milliseconds, and the bytes sent to the server: more than a file of 50 megabytes in a form. */
export const limits = { answer: 10_000, body: 51 * 1024 * 1024 };

/** The whole answer: one that breaks off is a failure. A redirect is an answer of its own and is not followed. */
async function ask(address, options = {}, time = limits.answer) {
  const answer = await fetch(address, {
    redirect: 'manual',
    signal: AbortSignal.timeout(time),
    ...options,
  });
  const type = answer.headers.get('content-type') ?? '';
  return {
    status: answer.status,
    headers: answer.headers,
    type,
    kind: type.split(';')[0].trim().toLowerCase(),
    text: await answer.text(),
  };
}

function expect(right, message) {
  if (!right) {
    throw new Error(message);
  }
}

const realTime = {
  now: () => performance.now(),
  sleep: (pause) => new Promise((resolve) => setTimeout(resolve, pause)),
};

/**
 * Asks until the address answers with this code or the time is over, and gives this first answer back: it is checked like the later
 * ones. Only no answer and the codes that pass by are waited out, any other answer fails at once, so no wrong answer is hidden.
 */
export async function waitFor(
  address,
  code,
  { seconds = 30, passing = [], pause = 500, options = {}, clock = realTime } = {},
) {
  const end = clock.now() + seconds * 1000;
  const none = 'no answer';
  let last = none;
  for (;;) {
    const left = Math.max(1, Math.ceil(end - clock.now()));
    let answer;
    try {
      answer = await ask(address, options, Math.min(limits.answer, left));
    } catch (failure) {
      // A question that the end of the time cuts off says less than the one before it.
      if (failure.name !== 'TimeoutError' || last === none) {
        last = `${failure.message} ${failure.cause?.message ?? ''}`.trim();
      }
    }
    if (answer && answer.status !== code) {
      expect(
        passing.includes(answer.status),
        `${address} answers with ${answer.status} and not with ${code}.`,
      );
      last = `the last answer was ${answer.status}`;
    } else if (answer && clock.now() < end) {
      return answer;
    }
    // No question is begun when the time would be over after the pause.
    if (end - clock.now() <= pause) {
      throw new Error(`${address} did not answer with ${code} in ${seconds} seconds: ${last}`);
    }
    await clock.sleep(pause);
  }
}

/** A script that Node.js cannot read as a module would not start in a browser either. */
function isModule(text) {
  const folder = mkdtempSync(join(tmpdir(), 'image-check-'));
  try {
    const file = join(folder, 'script.mjs');
    writeFileSync(file, text);
    return spawnSync(process.execPath, ['--check', file], { stdio: 'ignore' }).status === 0;
  } finally {
    rmSync(folder, { recursive: true });
  }
}

const FILES = {
  js: ['script', ['text/javascript', 'application/javascript'], (text) => text && isModule(text)],
  css: ['style file', ['text/css'], (text) => !/^\s*</.test(text) && text.includes('{')],
};

/** The application opens at every address of a page with its files and its texts, and is not kept by the browser. */
export async function checkPages(site, texts, ready) {
  let first;
  const checkPage = (path, { status, kind, text, headers }) => {
    expect(
      status === 200 && kind === 'text/html' && text.includes('<div id="root">'),
      `${path} does not open the application: ${status} ${kind} ${text.slice(0, 200)}`,
    );
    first ??= text;
    expect(text === first, `${path} opens another page than /.`);
    const kept = headers.get('cache-control');
    expect(kept === 'no-cache', `The browser may keep the page of ${path}: '${kept}'.`);
  };
  if (ready) {
    checkPage('/', ready);
  }
  for (const path of ['/', '/lessons', '/lessons/7?tab=files', '/api']) {
    checkPage(path, await ask(site + path));
  }
  const start = /<script [^>]*type="module"[^>]*src="(\/assets\/[^"]+\.js)"/.exec(first)?.[1];
  expect(start, 'The page names no script of the build.');
  expect(
    /<link [^>]*rel="stylesheet"[^>]*href="\/assets\/[^"]+\.css"/.test(first),
    'The page names no style file of the build.',
  );
  const named = first.matchAll(/(?:src|href)="(\/assets\/[^"]+\.(js|css))"/g);
  for (const [, path, form] of named) {
    const [what, kinds, isRight] = FILES[form];
    const { status, kind, text } = await ask(site + path);
    expect(
      status === 200 && kinds.includes(kind) && isRight(text),
      `${path} is not a ${what}: ${status} ${kind} ${text.slice(0, 80)}`,
    );
    // The first script puts the application into the element of the page.
    expect(path !== start || text.includes('getElementById'), `${path} starts no application.`);
  }
  for (const [path, right] of Object.entries(texts)) {
    const { status, kind, text } = await ask(site + path);
    expect(
      status === 200 && kind === 'application/json' && text === right,
      `${path} holds other texts than the project: ${status} ${kind} ${text.slice(0, 80)}`,
    );
  }
  const missing = await ask(`${site}/assets/missing.js`);
  expect(missing.status === 404, `A missing file is answered with ${missing.status} and not 404.`);
}

const sha256 = (body) => createHash('sha256').update(body).digest('hex');

const LANGUAGES = '/api/v1/languages';
const READING = { headers: { Cookie: 'SESSION=one; XSRF-TOKEN=two' } };

function checkAnswer(site, path, options, answer) {
  expect(
    answer.status === 201,
    `The server did not get the request ${path}: ${answer.status} ${answer.text.slice(0, 200)}`,
  );
  expect(answer.type === 'application/json', `The answer came back as '${answer.type}'.`);
  const seen = JSON.parse(answer.text);
  const sent = {
    method: options.method ?? 'GET',
    url: path,
    host: new URL(site).host,
    cookie: options.headers.Cookie,
    token: options.headers['X-XSRF-TOKEN'],
    type: options.headers['Content-Type'],
    body: sha256(options.body ?? ''),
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

/** Requests to /api/ reach the server as the browser sent them, and the answers come back whole; the server is scripts/image-server.mjs. */
export async function checkRequests(site, ready) {
  if (ready) {
    checkAnswer(site, LANGUAGES, READING, ready);
  }
  const sending = {
    method: 'POST',
    headers: { ...READING.headers, 'X-XSRF-TOKEN': 'two', 'Content-Type': 'application/json' },
    // More than nginx takes unless it is told otherwise.
    body: randomBytes(limits.body),
  };
  for (const [path, options] of [
    [LANGUAGES, READING],
    ['/api/', READING],
    ['/api/v1/a%2Fb/files?name=%D1%8F&empty=', sending],
  ]) {
    checkAnswer(site, path, options, await ask(site + path, options));
  }
}

/** Without the server a request to /api/ is refused; the page of the application in its place would look like an answer. */
export async function checkRefusal(site, ready) {
  const checkOne = (path, { status, text }) =>
    expect(
      status === 502 && !text.includes('<div id="root">'),
      `Without the server ${path} answers ${status}: ${text.slice(0, 200)}`,
    );
  if (ready) {
    checkOne(LANGUAGES, ready);
  }
  for (const path of [LANGUAGES, '/api/']) {
    checkOne(path, await ask(site + path));
  }
}

/**
 * Starts the image, first without a server and then with stand-ins, and checks the answers. Only what was made here is stopped, read
 * and removed, by the number that Docker gave it: a container of someone else with the same name stays as it is.
 */
export async function checkImage({
  image,
  node,
  script,
  name,
  texts,
  docker,
  showLogs,
  log,
  checks,
}) {
  const { checkPages, checkRefusal, checkRequests, waitFor } = checks;
  const containers = [];
  let network;
  const numbered = (...args) => {
    const id = docker(...args);
    expect(/^[0-9a-f]{64}$/.test(id), `docker ${args[0]} gave no number: '${id}'`);
    return id;
  };
  const start = (which, ...args) => {
    const id = numbered(
      ...['create', '--pull', 'never', '--name', `${name}-${which}`, '--network', network],
      ...args,
    );
    containers.push(id);
    docker('start', id);
    return id;
  };
  // Port 0: any free port of this computer.
  const startSite = (which, ...settings) => {
    const id = start(which, '--publish', '127.0.0.1:0:80', ...settings, image);
    return `http://${docker('port', id, '80').split('\n')[0]}`;
  };
  const startServer = (which, host, port) =>
    start(
      which,
      ...['--network-alias', host, '--env', `PORT=${port}`],
      ...['--volume', `${script}:/image-server.mjs:ro`, node, 'node', '/image-server.mjs'],
    );
  const stop = (id) => docker('stop', '--time', '1', id);
  const untilServed = (site) =>
    waitFor(site + LANGUAGES, 201, { passing: [502, 504], options: READING });

  let failure;
  try {
    network = numbered('network', 'create', name);
    const site = startSite('site');
    await checkPages(site, texts, await waitFor(`${site}/`, 200));
    await checkRefusal(site);
    log('Without the server the pages open and requests to /api/ are refused with 502.');

    const one = startServer('one', 'server', 8080);
    await checkRequests(site, await untilServed(site));
    log('Requests to /api/ reach the server unchanged, and its answers come back.');

    // The second server has another address in the network, as after a restart of the set.
    const two = startServer('two', 'server', 8080);
    stop(one);
    await checkRequests(site, await untilServed(site));
    log('A server that comes back at another address is found.');

    stop(two);
    await checkRefusal(site, await waitFor(site + LANGUAGES, 502, { passing: [504] }));
    await checkPages(site, texts);
    log(
      'After the server has stopped, requests to /api/ are refused again and the pages still open.',
    );

    // No server has the usual name now, so only the address of the setting can answer.
    startServer('other', 'other-server', 9090);
    const named = startSite('named', '--env', 'ILP_SERVER_ADDRESS=http://other-server:9090');
    await checkRequests(named, await untilServed(named));
    log('ILP_SERVER_ADDRESS leads to a server with another name and port.');
  } catch (reason) {
    failure = reason;
    containers.forEach(showLogs);
  }
  const left = [];
  const remove = (...args) => {
    try {
      docker(...args);
    } catch (reason) {
      left.push(reason.message);
    }
  };
  containers.forEach((id) => remove('rm', '--force', '--volumes', id));
  if (network) {
    remove('network', 'rm', network);
  }
  if (left.length > 0) {
    const message = `Not everything of the check was removed: ${left.join('; ')}`;
    failure ??= new Error(message);
    log(message);
  }
  if (failure) {
    throw failure;
  }
}
