// The rules of the check of the image; scripts/check-image.mjs and scripts/pull-images.mjs use them.
import { spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { REFUSED } from './image-server.mjs';
import { readJson } from './json.mjs';

const SECOND = 'public.ecr.aws/docker/library';

/** The instructions of a Dockerfile, each as one line: without the comments and without the texts of files that stand inside an instruction. */
function instructionsOf(dockerfile) {
  const lines = dockerfile.split(/\r?\n/);
  // The directives stand before everything else; one of them names another sign for a line that goes on.
  let sign = '\\';
  for (const line of lines) {
    const [, name, value] = /^[ \t]*#[ \t]*(\w+)[ \t]*=[ \t]*(\S+)[ \t]*$/.exec(line) ?? [];
    if (!name) {
      break;
    }
    sign = name.toLowerCase() === 'escape' ? value : sign;
  }
  const instructions = [];
  let begun = '';
  for (let at = 0; at < lines.length; at++) {
    const line = lines[at];
    if (/^\s*(#|$)/.test(line)) {
      continue;
    }
    // The parts are put together as they stand, without a space.
    if (line.trimEnd().endsWith(sign)) {
      begun += line.trimEnd().slice(0, -1);
      continue;
    }
    const whole = begun + line;
    begun = '';
    instructions.push(whole);
    if (/^\s*(RUN|COPY|ADD)\s/i.test(whole)) {
      for (const [, tabs, , end] of whole.matchAll(/<<(-?)(["']?)([A-Za-z_]\w*)\2/g)) {
        do {
          at++;
        } while (at < lines.length && (tabs ? lines[at].replace(/^\t+/, '') : lines[at]) !== end);
      }
    }
  }
  return begun ? [...instructions, begun] : instructions;
}

/** The images that a Dockerfile starts from, without the names of its own stages. */
export function imagesOf(dockerfile) {
  const from = instructionsOf(dockerfile)
    .map((line) => /^\s*FROM\s+(?:--\S+\s+)*(\S+)(?:\s+AS\s+(\S+))?/i.exec(line))
    .filter(Boolean);
  const stages = new Set(from.map(([, , stage]) => stage?.toLowerCase()));
  return [...new Set(from.map(([, image]) => image))].filter(
    (image) => !stages.has(image.toLowerCase()),
  );
}

/** Runs docker and says whether the command succeeded; without docker, or when it is stopped, there is no answer to go on with. */
export const dockerCommand =
  (run = spawnSync) =>
  (...args) => {
    const { status, signal, error } = run('docker', args, { stdio: 'inherit' });
    if (error || signal) {
      throw error ?? new Error(`docker ${args[0]} was stopped by ${signal}.`);
    }
    return status === 0;
  };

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
      throw new Error(
        `${image} could be taken neither from Docker Hub nor from ${SECOND}; docker says why above.`,
      );
    }
    if (!docker('tag', copy, image)) {
      throw new Error(`${SECOND} gave ${image}, but docker did not give it its usual name.`);
    }
    log(`${image} is taken from ${SECOND}.`);
  }
}

/** How long one answer may take, in milliseconds, and the bytes sent to the server: more than a file of 50 megabytes in a form. */
export const limits = { answer: 10_000, body: 51 * 1024 * 1024 };

/** The beginning of an answer: its code and its headers. A redirect is an answer of its own and is not followed. */
const begin = (address, options = {}, time = limits.answer) =>
  fetch(address, { redirect: 'manual', signal: AbortSignal.timeout(time), ...options });

/** The whole answer: one that breaks off is a failure, whatever its code was. */
async function whole(address, answer) {
  const type = answer.headers.get('content-type') ?? '';
  let body;
  try {
    body = Buffer.from(await answer.arrayBuffer());
  } catch (failure) {
    throw new Error(`${address} broke off its answer ${answer.status}: ${failure.message}`, {
      cause: failure,
    });
  }
  return {
    status: answer.status,
    headers: answer.headers,
    type,
    kind: type.split(';')[0].trim().toLowerCase(),
    body,
    text: body.toString(),
  };
}

const ask = async (address, options) => whole(address, await begin(address, options));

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
 * ones. Only no answer and the codes that pass by are waited out. An answer with another code and one that breaks off fail at once,
 * so no wrong answer is hidden by a later one.
 */
export async function waitFor(
  address,
  code,
  { seconds = 30, passing = [], pause = 500, options = {}, clock = realTime } = {},
) {
  const end = clock.now() + seconds * 1000;
  let last;
  let lastCode;
  for (;;) {
    // No question is begun after the end of the time, also when the pause was longer than it should be.
    const left = end - clock.now();
    if (left <= 0) {
      const seen = lastCode ? `the last answer was ${lastCode}` : last;
      throw new Error(`${address} did not answer with ${code} in ${seconds} seconds: ${seen}`);
    }
    let answer;
    try {
      answer = await begin(address, options, Math.min(limits.answer, Math.ceil(left)));
    } catch (failure) {
      last = `${failure.message} ${failure.cause?.message ?? ''}`.trim();
    }
    if (answer) {
      expect(
        [code, ...passing].includes(answer.status),
        `${address} answers with ${answer.status} and not with ${code}.`,
      );
      const got = await whole(address, answer);
      if (answer.status === code && clock.now() < end) {
        return got;
      }
      lastCode = answer.status;
    }
    const rest = end - clock.now();
    if (rest > 0) {
      await clock.sleep(Math.min(pause, rest));
    }
  }
}

/** The files of a folder by their addresses in the site. */
export function filesOf(folder) {
  const files = readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name));
  return Object.fromEntries(
    files.map((file) => [`/${relative(folder, file).replaceAll('\\', '/')}`, readFileSync(file)]),
  );
}

const KINDS = {
  html: ['text/html'],
  js: ['text/javascript', 'application/javascript'],
  css: ['text/css'],
  json: ['application/json'],
  woff2: ['font/woff2'],
  svg: ['image/svg+xml'],
  png: ['image/png'],
  ico: ['image/x-icon'],
  txt: ['text/plain'],
};

/** The ending of a name, by which the type of a file is told; capital letters do not matter. */
const formOf = (path) => path.split('.').at(-1).toLowerCase();

/** Where a script or a style file names what it loads: beside itself, or from the top of the site as Vite lists what to load ahead. */
const LOADED = {
  js: /(?:\bimport\s*\(?|\bfrom)\s*(["'`])(?<beside>\.{0,2}\/[^"'`]+)\1|(["'`])(?<top>\/?assets\/[^"'`\s]+)\3/g,
  css: /\burl\(\s*(?:"(?<two>[^"]*)"|'(?<one>[^']*)'|(?<beside>[^"')\s]+))\s*\)/g,
};

/** The elements of a page; what stands in a comment or in a template is not part of it yet. */
function tagsOf(page) {
  const seen = page.replace(/<!--[\s\S]*?(-->|$)|<template\b[\s\S]*?(<\/template>|$)/g, '');
  return [...seen.matchAll(/<(\w+)([^>]*)>/g)].map(([, name, rest]) => ({ name, rest }));
}

/** The files of the site that a file loads, by their addresses: found as the browser finds them. An address of another site is left out. */
function loadsOf(path, text) {
  const form = formOf(path);
  const names =
    form === 'html'
      ? tagsOf(text)
          .filter(({ name }) => ['script', 'link'].includes(name))
          .flatMap(({ rest }) => /\s(?:src|href)=["']?([^"'\s>]+)/.exec(rest)?.[1] ?? [])
      : [...text.replace(form === 'css' ? /\/\*[\s\S]*?\*\//g : '', '').matchAll(LOADED[form])].map(
          ({ groups: { beside, two, one, top } }) =>
            beside ?? two ?? one ?? `/${top.replace(/^\//, '')}`,
        );
  return names
    .map((name) => new URL(name, `http://site${path}`))
    .filter(({ host }) => host === 'site')
    .map(({ pathname }) => decodeURIComponent(pathname));
}

/** The first stage lost nothing: its page, every file that another one loads, and every file of the folder public as it lies in the repository. */
export function checkBuild(files, sources) {
  for (const folder of ['/assets/', '/locales/']) {
    expect(
      files['/index.html']?.length > 0 &&
        Object.keys(files).some((path) => path.startsWith(folder)),
      `The build gave no page or nothing in ${folder}.`,
    );
  }
  for (const [path, content] of Object.entries(files)) {
    if (['html', 'js', 'css'].includes(formOf(path))) {
      expect(content.length > 0, `The build gave nothing in ${path}.`);
      for (const address of loadsOf(path, content.toString())) {
        expect(files[address], `${path} names ${address}, which the build did not give.`);
        expect(files[address].length > 0, `The build gave nothing in ${address}.`);
      }
    }
  }
  const tags = tagsOf(files['/index.html'].toString());
  const has = (name, ...parts) =>
    tags.some((tag) => tag.name === name && parts.every((part) => part.test(tag.rest)));
  for (const [what, found] of Object.entries({
    'element for the application': has('div', /\sid=("root"|'root'|root(?=\s|$))/),
    'script of the application': has(
      'script',
      /\stype="module"/,
      /\ssrc="\/assets\/[^"?]+\.js(\?[^"]*)?"/,
    ),
    'styles of the application': has(
      'link',
      /\srel="stylesheet"/,
      /\shref="\/assets\/[^"?]+\.css(\?[^"]*)?"/,
    ),
  })) {
    expect(found, `The page of the build has no ${what}.`);
  }
  expect(Object.keys(sources).length > 0, 'No file of the folder public is known.');
  for (const [path, source] of Object.entries(sources)) {
    expect(files[path]?.equals(source), `The build lost or changed public${path}.`);
  }
}

/**
 * The site gives every file of the build as it is and with its type, opens the page of the build at every address of a page, and does not
 * let the browser keep that page. The files come from the first stage of the image, where they were built.
 */
export async function checkPages(site, files, ready) {
  const page = files['/index.html'];
  const checkFile = (path, right, form, { status, kind, body, text, headers }) => {
    expect(KINDS[form], `${path}: the check does not know the type of .${form}, see KINDS.`);
    expect(
      status === 200 && KINDS[form].includes(kind) && body.equals(right),
      `${path} is not what the build gave: ${status} ${kind} ${text.slice(0, 80)}`,
    );
    // The name of a file of /assets/ changes with its content; anything else is asked for anew.
    const wanted = path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache';
    const kept = headers.get('cache-control');
    expect(kept === wanted, `How long the browser may keep ${path} is wrong: '${kept}'.`);
  };
  const checkPage = (path, answer) => checkFile(path, page, 'html', answer);
  if (ready) {
    checkPage('/', ready);
  }
  // The image of nginx has a page of its own at the last one.
  for (const path of ['/', '/lessons', '/lessons/7?tab=files', '/api', '/50x.html']) {
    checkPage(path, await ask(site + path));
  }
  for (const [path, right] of Object.entries(files)) {
    // A name is not an address yet: signs like # and % have a meaning there.
    const address = site + path.split('/').map(encodeURIComponent).join('/');
    checkFile(path, right, formOf(path), await ask(address));
  }
  let name = 'missing';
  while (files[`/assets/${name}.js`]) {
    name += '-too';
  }
  const missing = await ask(`${site}/assets/${name}.js`);
  expect(missing.status === 404, `A missing file is answered with ${missing.status} and not 404.`);
}

const sha256 = (body) => createHash('sha256').update(body).digest('hex');

const LANGUAGES = '/api/v1/languages';
const READING = { headers: { Cookie: 'SESSION=one; XSRF-TOKEN=two' } };

function checkAnswer(site, path, options, answer, code = 201) {
  expect(
    answer.status === code,
    `The server did not get the request ${path}: ${answer.status} ${answer.text.slice(0, 200)}`,
  );
  expect(answer.type === 'application/json', `The answer came back as '${answer.type}'.`);
  const seen = readJson(answer.text);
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
  const token = { ...READING.headers, 'X-XSRF-TOKEN': 'two' };
  const headers = { ...token, 'Content-Type': 'application/json' };
  const body = '{"name":"one"}';
  // Every method that the application uses; the largest body is more than nginx takes unless it is told otherwise.
  for (const [path, options, code] of [
    [LANGUAGES, READING],
    ['/api/', READING],
    [
      '/api/v1/a%2Fb/files?name=%D1%8F&empty=',
      { method: 'POST', headers, body: randomBytes(limits.body) },
    ],
    ['/api/v1/profile', { method: 'PUT', headers, body }],
    ['/api/v1/profile', { method: 'PATCH', headers, body }],
    ['/api/v1/session', { method: 'DELETE', headers: token }],
    // A refusal of the server is an answer too: the application reads from it when to try again.
    [REFUSED, { method: 'POST', headers, body }, 429],
  ]) {
    checkAnswer(site, path, options, await ask(site + path, options), code);
  }
}

/** Without the server a request to /api/ is refused; the page of the application in its place would look like an answer. */
export async function checkRefusal(site, page, ready) {
  const checkOne = (path, { status, body, text }) =>
    expect(
      status === 502 && !body.includes(page),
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
 * Starts the image, first without a server and then with stand-ins, and checks the answers; the files of the site are compared with
 * those of the image of its first stage. Only what was made here is stopped, read
 * and removed, by the number that Docker gave it: a container of someone else with the same name stays as it is.
 */
export async function checkImage({
  image,
  built,
  node,
  script,
  name,
  readBuilt,
  sources,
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
  const create = (which, ...args) => {
    const id = numbered('create', '--pull', 'never', '--name', `${name}-${which}`, ...args);
    containers.push(id);
    return id;
  };
  const start = (which, ...args) => {
    const id = create(which, '--network', network, ...args);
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
    const files = readBuilt(create('built', built));
    checkBuild(files, sources);
    const page = files['/index.html'];
    const site = startSite('site');
    await checkPages(site, files, await waitFor(`${site}/`, 200));
    await checkRefusal(site, page);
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
    await checkRefusal(site, page, await waitFor(site + LANGUAGES, 502, { passing: [504] }));
    await checkPages(site, files);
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
