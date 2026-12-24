import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, request as send } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  checkBuild,
  checkImage,
  checkPages,
  checkRefusal,
  checkRequests,
  dockerCommand,
  filesOf,
  imagesOf,
  limits,
  pullImages,
  waitFor,
} from './image.mjs';
import { standIn } from './image-server.mjs';

// The size matters only for the real nginx.
const { body: BODY } = limits;
limits.body = 1000;

const PAGE = '<div id="root"></div><script type="module" src="/assets/index-1.js"></script>';
const SCRIPT = 'document.getElementById("root");';
const TEXTS = '{"save":"Save"}';
/** What the first stage of the image built. */
const BUILT = Object.fromEntries(
  Object.entries({
    '/index.html': PAGE,
    '/assets/index-1.js': SCRIPT,
    '/assets/index-1.css': 'body{margin:0}',
    '/assets/inter-1.woff2': Buffer.from([0, 255, 128, 10]),
    '/locales/en/common.json': TEXTS,
    '/locales/ru/common.json': '{}',
  }).map(([path, content]) => [path, Buffer.from(content)]),
);

const listen = (server) =>
  new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve(`http://127.0.0.1:${server.address().port}`));
  });

const TYPES = {
  html: 'text/html',
  js: 'application/javascript',
  css: 'text/css',
  woff2: 'font/woff2',
  json: 'application/json',
};
/** What the site in the image answers: the code, the type and the content. */
const FILES = {
  ...Object.fromEntries(
    Object.entries(BUILT).map(([path, content]) => [
      path,
      [200, TYPES[path.split('.')[1]], content],
    ]),
  ),
  '/assets/missing.js': [404, 'text/html', 'Not Found'],
};

const keeping = (path) =>
  path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache';

const SOURCES = Object.fromEntries(
  Object.entries(BUILT).filter(([path]) => path.startsWith('/locales/')),
);

/** A site like the one in the image; the changes spoil one thing each. */
async function site(t, changes = {}) {
  const server = standIn();
  const address = await listen(server);
  const proxy = createServer((request, response) => {
    changes.seen?.(request);
    const spoiled = changes.files?.[request.url];
    if (spoiled === 'cut') {
      response.writeHead(200, { 'Content-Type': 'application/javascript', 'Content-Length': 99 });
      response.write('document');
      setTimeout(() => response.destroy(), 20);
    } else if (request.url.startsWith('/api/') && changes.silent) {
      // Never answered.
    } else if (request.url.startsWith('/api/') && changes.server === false) {
      response.writeHead(changes.refusals?.[request.url] ?? 502);
      response.end(changes.refusalText ?? 'Bad Gateway');
    } else if (request.url.startsWith('/api/') && spoiled) {
      response.writeHead(spoiled[0], spoiled[1]);
      response.end(spoiled[2]);
    } else if (request.url.startsWith('/api/')) {
      const headers = { ...request.headers };
      changes.request?.(headers);
      const onward = send(
        address + (changes.path?.(request.url) ?? request.url),
        { method: changes.method ?? request.method, headers },
        (answer) => {
          const back = { ...answer.headers };
          changes.answer?.(back, answer.statusCode);
          response.writeHead(changes.status ?? answer.statusCode, back);
          answer.pipe(response);
        },
      );
      if (changes.body && request.method === 'POST') {
        request.resume();
        onward.end(changes.body);
      } else {
        request.pipe(onward);
      }
    } else {
      const page = [200, 'text/html', PAGE];
      const [status, type, text] = spoiled ?? FILES[request.url] ?? page;
      response.writeHead(status, {
        'Content-Type': type,
        'Cache-Control': changes.cache?.(request.url) || keeping(request.url),
        ...(status === 302 && { Location: '/' }),
      });
      response.end(text);
    }
  });
  t.after(() => {
    server.close();
    proxy.close();
    proxy.closeAllConnections();
  });
  return listen(proxy);
}

test('a right site passes every check, and every page and every file of the build is asked for', async (t) => {
  const asked = [];
  const right = await site(t, { seen: ({ url }) => asked.push(url) });
  await checkPages(right, BUILT);
  assert.deepEqual(asked, [
    ...['/', '/lessons', '/lessons/7?tab=files', '/api'],
    ...Object.keys(BUILT),
    '/assets/missing.js',
  ]);
  await checkRequests(right);
  await checkRefusal(await site(t, { server: false }));
});

test('a site that does not open the page of the build at every address fails', async (t) => {
  for (const at of ['/', '/lessons', '/lessons/7?tab=files', '/api']) {
    for (const answer of [
      [404, 'text/html', PAGE],
      [302, 'text/html', PAGE],
      [200, 'text/plain', PAGE],
      [200, 'text/html', 'Welcome to nginx!'],
      [200, 'text/html', `<!--${PAGE}-->`],
    ]) {
      await assert.rejects(
        checkPages(await site(t, { files: { [at]: answer } }), BUILT),
        (failure) => failure.message.startsWith(`${at} is not what the build gave: `),
      );
    }
  }
  // Each page and each file has its own rule for the memory of the browser.
  for (const at of ['/', '/lessons', '/api', ...Object.keys(BUILT)]) {
    const other = keeping(at) === 'no-cache' ? keeping('/assets/') : 'no-cache';
    const kept = await site(t, { cache: (path) => path === at && other });
    await assert.rejects(checkPages(kept, BUILT), (failure) =>
      failure.message.startsWith(`How long the browser may keep ${at} is wrong`),
    );
  }
});

test('a file of the site that is not the one of the build, or has another type, fails', async (t) => {
  for (const [path, [, type, content]] of Object.entries(FILES).slice(0, -1)) {
    for (const answer of [
      [500, type, content],
      [302, type, content],
      [200, 'text/plain', content],
      [200, type, ''],
      [200, type, content.subarray(0, -1)],
      [200, type, Buffer.concat([content, Buffer.from(' ')])],
      [200, type, '// getElementById'],
    ]) {
      await assert.rejects(
        checkPages(await site(t, { files: { [path]: answer } }), BUILT),
        (failure) => failure.message.startsWith(`${path} is not what the build gave: `),
      );
    }
  }
  // Bytes that are no text are compared as bytes.
  const font = {
    files: { '/assets/inter-1.woff2': [200, 'font/woff2', Buffer.from([0, 254, 128, 10])] },
  };
  await assert.rejects(checkPages(await site(t, font), BUILT), /inter-1.woff2 is not what/);
  const cut = await site(t, { files: { '/assets/index-1.js': 'cut' } });
  await assert.rejects(checkPages(cut, BUILT), /index-1.js broke off its answer 200/);
  const shown = await site(t, { files: { '/assets/missing.js': [200, 'text/html', PAGE] } });
  await assert.rejects(checkPages(shown, BUILT), /A missing file is answered/);
});

test('a build without its page, its files or its texts, or with a lost or changed file of public, fails', async (t) => {
  const without = (part) =>
    Object.fromEntries(Object.entries(BUILT).filter(([path]) => !path.startsWith(part)));
  for (const part of ['/', '/index.html', '/assets/', '/locales/']) {
    assert.throws(() => checkBuild(without(part), SOURCES), /The build gave no page or nothing in/);
  }
  checkBuild(BUILT, SOURCES);
  for (const [path, right] of Object.entries(SOURCES)) {
    for (const files of [without(path), { ...BUILT, [path]: Buffer.concat([right, right]) }]) {
      assert.throws(() => checkBuild(files, SOURCES), {
        message: `The build lost or changed public${path}.`,
      });
    }
  }
  assert.throws(() => checkBuild(BUILT, {}), /No file of the folder public/);
  const unknown = checkPages(await site(t), { ...BUILT, '/a.bin': Buffer.from('') });
  await assert.rejects(unknown, /a.bin: the check does not know the type of .bin/);
});

test('the files of the build are read from every depth, with their addresses in the site', (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'image-test-'));
  t.after(() => rmSync(folder, { recursive: true }));
  mkdirSync(join(folder, 'locales/en'), { recursive: true });
  writeFileSync(join(folder, 'index.html'), PAGE);
  writeFileSync(join(folder, 'locales/en/common.json'), TEXTS);
  assert.deepEqual(filesOf(folder), {
    '/index.html': Buffer.from(PAGE),
    '/locales/en/common.json': Buffer.from(TEXTS),
  });
});

test('the first answer that ends the waiting is checked too', async (t) => {
  const quick = { pause: 1 };
  const page = await waitFor(`${await site(t, { cache: () => 'max-age=60' })}/`, 200, quick);
  await assert.rejects(checkPages(await site(t), BUILT, page), /may keep \/ is wrong/);

  const options = { headers: { Cookie: 'SESSION=one; XSRF-TOKEN=two' } };
  let count = 0;
  const once = await site(t, {
    answer: (headers) => count++ === 0 && headers['set-cookie'].pop(),
  });
  const first = await waitFor(`${once}/api/v1/languages`, 201, { ...quick, options });
  await assert.rejects(checkRequests(once, first), /cookies/);
  await checkRequests(once, await waitFor(`${once}/api/v1/languages`, 201, { ...quick, options }));

  const closed = await site(t, { server: false });
  const wrong = await site(t, { server: false, refusalText: PAGE });
  const refusal = await waitFor(`${wrong}/api/v1/languages`, 502, quick);
  await assert.rejects(checkRefusal(closed, refusal), /answers 502/);
});

test('the requests of the application are sent as they should be, with the largest body', async (t) => {
  t.after(() => (limits.body = 1000));
  const cookie = 'SESSION=one; XSRF-TOKEN=two';
  const form = { cookie, token: 'two', type: 'application/json' };
  const seen = [];
  const right = await site(t, {
    seen: (request) => {
      const { cookie, 'x-xsrf-token': token, 'content-type': type } = request.headers;
      const one = { method: request.method, url: request.url, size: 0 };
      seen.push(Object.assign(one, cookie && { cookie }, token && { token }, type && { type }));
      request.on('data', (part) => (one.size += part.length));
    },
  });
  // The size matters only for the real nginx, so the other tests send less.
  limits.body = BODY;
  await checkRequests(right);
  assert.deepEqual(seen, [
    { method: 'GET', url: '/api/v1/languages', size: 0, cookie },
    { method: 'GET', url: '/api/', size: 0, cookie },
    {
      method: 'POST',
      url: '/api/v1/a%2Fb/files?name=%D1%8F&empty=',
      size: 51 * 1024 * 1024,
      ...form,
    },
    { method: 'PUT', url: '/api/v1/profile', size: 14, ...form },
    { method: 'PATCH', url: '/api/v1/profile', size: 14, ...form },
    { method: 'DELETE', url: '/api/v1/session', size: 0, cookie, token: 'two' },
    { method: 'POST', url: '/api/v1/refused', size: 14, ...form },
  ]);
});

test('a method of the application that the site refuses fails', async (t) => {
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
    const refusing = await site(t, {
      seen: (request) => request.method === method && (request.url = '/api/closed'),
      files: { '/api/closed': [405, {}, ''] },
    });
    await assert.rejects(checkRequests(refusing), /did not get the request .*: 405/);
  }
});

test('a request that is changed on its way to the server fails', async (t) => {
  const page = [200, { 'Content-Type': 'text/html' }, PAGE];
  const cases = [
    [{ path: decodeURIComponent }, /another url/],
    [{ path: (url) => url.replace('/api', '') }, /another url/],
    [{ path: (url) => url.split('?')[0] }, /another url/],
    [{ method: 'OPTIONS' }, /another method/],
    [{ request: (headers) => delete headers.cookie }, /another cookie/],
    [{ request: (headers) => delete headers['x-xsrf-token'] }, /another token/],
    [{ request: (headers) => delete headers['content-type'] }, /another type/],
    [{ request: (headers) => (headers.host = 'server:8080') }, /another host/],
    [{ status: 413 }, /did not get the request .*: 413/],
    [
      {
        body: 'cut',
        request: (headers) => headers['content-type'] && delete headers['content-length'],
      },
      /another body/,
    ],
    // Reading does not work, though sending does; the address /api/ itself opens the page; a redirect leads to a right answer.
    [{ files: { '/api/v1/languages': [502, {}, ''] } }, /request \/api\/v1\/languages: 502/],
    [{ files: { '/api/': page } }, /request \/api\/: 200/],
    [{ files: { '/api/': [307, { Location: '/api/v1/a' }, ''] } }, /request \/api\/: 307/],
  ];
  for (const [changes, message] of cases) {
    await assert.rejects(checkRequests(await site(t, changes)), message);
  }
});

test('an answer that is changed on its way back fails, also when only the first one is', async (t) => {
  const answer = (change) => ({ answer: (headers) => change(headers['set-cookie'], headers) });
  let count = 0;
  const cases = [
    [answer((list) => list.pop()), /cookies/],
    [answer((list) => list.push('OTHER=1')), /cookies/],
    [answer((list) => (list[1] = 'XSRF-TOKEN=next')), /cookies/],
    [answer((list) => (list[0] = 'SESSION=new; Path=/')), /cookies/],
    [answer((list, headers) => delete headers['retry-after']), /Retry-After/],
    [answer((list, headers) => (headers['content-type'] = 'text/plain')), /came back as 'text/],
    [answer((list) => count++ === 0 && list.pop()), /cookies/],
    // The refusal of the server alone loses a header or its code.
    [{ answer: (back, code) => code === 429 && delete back['retry-after'] }, /Retry-After/],
    [{ files: { '/api/v1/refused': [502, {}, ''] } }, /request \/api\/v1\/refused: 502/],
    [{ files: { '/api/v1/refused': [201, {}, ''] } }, /request \/api\/v1\/refused: 201/],
  ];
  for (const [changes, message] of cases) {
    await assert.rejects(checkRequests(await site(t, changes)), message);
  }
});

test('without the server only a refusal with 502 passes, not the page of the application', async (t) => {
  for (const path of ['/api/v1/languages', '/api/']) {
    for (const code of [200, 504, 302]) {
      const wrong = await site(t, { server: false, refusals: { [path]: code } });
      await assert.rejects(checkRefusal(wrong), new RegExp(`${path} answers ${code}`));
    }
  }
  await assert.rejects(checkRefusal(await site(t, { server: false, refusalText: PAGE })), /502/);
  await assert.rejects(checkRefusal(await site(t)), /answers 201/);
});

test('a site that never answers fails', async (t) => {
  t.after(() => (limits.answer = 10_000));
  limits.answer = 50;
  await assert.rejects(checkRefusal(await site(t, { silent: true })), { name: 'TimeoutError' });
});

/** A clock that only the pauses and the test itself move, so a slow computer changes nothing. */
function fakeClock(late = 0) {
  const clock = { time: 0, now: () => clock.time };
  clock.sleep = async (pause) => void (clock.time += pause + late);
  return clock;
}

/**
 * A server that gives these answers one after the other, then the last one again and again. An answer is a code, or 'cut 500': the
 * code and a part of the text, then the connection breaks off. Before each answer the hook is called.
 */
async function answers(t, list, hook = () => {}) {
  let asked = 0;
  const server = createServer((request, response) => {
    const [code, cut] = String(list[Math.min(asked++, list.length - 1)])
      .split(' ')
      .reverse();
    hook(asked);
    if (cut) {
      response.writeHead(Number(code), { 'Content-Length': 100 });
      response.write('start');
      setTimeout(() => response.destroy(), 20);
    } else {
      response.writeHead(Number(code)).end('whole');
    }
  });
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  return { address: await listen(server), asked: () => asked };
}

const waiting = (clock, more) => ({ clock, pause: 1000, passing: [502, 504], ...more });

test('only no answer and the codes that pass by are waited out; another answer fails at once', async (t) => {
  const right = await answers(t, [502, 504, 201]);
  assert.equal((await waitFor(right.address, 201, waiting(fakeClock()))).text, 'whole');
  assert.equal(right.asked(), 3);
  const wrong = await answers(t, [502, 500, 201]);
  await assert.rejects(
    waitFor(wrong.address, 201, waiting(fakeClock())),
    /with 500 and not with 201/,
  );
  assert.equal(wrong.asked(), 2);
  const never = await answers(t, [502]);
  await assert.rejects(
    waitFor(never.address, 201, waiting(fakeClock(), { seconds: 5 })),
    /in 5 seconds: the last answer was 502/,
  );
  assert.equal(never.asked(), 5);
  const server = createServer();
  const closed = await listen(server);
  await new Promise((resolve) => server.close(resolve));
  await assert.rejects(waitFor(closed, 200, waiting(fakeClock())), /30 seconds: fetch failed/);
});

test('an answer that breaks off after its code is not hidden by the next one', async (t) => {
  for (const [first, code, message] of [
    ['cut 500', 201, /answers with 500 and not with 201/],
    ['cut 302', 201, /answers with 302 and not with 201/],
    ['cut 201', 201, /broke off its answer 201/],
    ['cut 200', 200, /broke off its answer 200/],
    ['cut 502', 502, /broke off its answer 502/],
    ['cut 502', 201, /broke off its answer 502/],
  ]) {
    const server = await answers(t, [first, code]);
    await assert.rejects(waitFor(server.address, code, waiting(fakeClock())), message);
    assert.equal(server.asked(), 1);
  }
});

test('an answer at the end of the time is too late, and no question is asked after it', async (t) => {
  // Every case: the seconds that the first and the second answer take, how late the pause ends, and what comes out of ten seconds.
  for (const [first, second, late, asked, passes] of [
    [4, 4, 0, 2, true],
    [4, 5, 0, 2, false],
    [4, 6, 0, 2, false],
    [9, 0, 0, 1, false],
    [4, 0, 5, 1, false],
    [4, 0, 60, 1, false],
  ]) {
    const clock = fakeClock(late * 1000);
    const server = await answers(
      t,
      [502, 200],
      (n) => (clock.time += [first, second][n - 1] * 1000),
    );
    const result = waitFor(server.address, 200, waiting(clock, { seconds: 10 }));
    await (passes ? result : assert.rejects(result, /did not answer with 200 in 10 seconds/));
    assert.equal(server.asked(), asked);
  }
});

/** Docker of a computer on which someone else uses the same names: every call is kept, one of them is refused. */
function computer(refused = () => false) {
  const calls = [];
  const made = [];
  const portOf = (id) => 49_000 + made.indexOf(id);
  const docker = (...args) => {
    calls.push(args.join(' '));
    if (refused(args.join(' '))) {
      throw new Error(`refused: ${args[0]}`);
    }
    if (args[0] === 'create' || args[1] === 'create') {
      made.push(String(made.length + 1).padStart(64, 'a'));
      return made.at(-1);
    }
    return args[0] === 'port' ? `127.0.0.1:${portOf(args[1])}\n[::1]:1` : '';
  };
  return { calls, made, docker, portOf };
}

/** The whole check with this computer; the checks of the answers pass unless the test gives others. */
async function run({ docker }, checks = {}) {
  const told = { logs: [], lines: [], asked: [], files: [], read: [] };
  const pass = (name) => (address, code) => {
    if (name === 'pages') {
      told.files.push(code);
    }
    told.asked.push(`${name} ${address} ${typeof code === 'number' ? code : ''}`.trim());
    return `ready ${told.asked.length}`;
  };
  const result = checkImage({
    image: 'site:1',
    built: 'built:1',
    node: 'node:24',
    script: '/image-server.mjs',
    name: 'check-1',
    readBuilt: (id) => (told.read.push(id), checks.built ?? BUILT),
    sources: SOURCES,
    docker,
    showLogs: (id) => told.logs.push(id),
    log: (line) => told.lines.push(line),
    checks: {
      checkPages: pass('pages'),
      checkRefusal: pass('refusal'),
      checkRequests: pass('requests'),
      waitFor: pass('wait'),
      ...checks,
    },
  });
  await result.catch((failure) => (told.failure = failure.message));
  return told;
}
const removals = (calls) => calls.filter((call) => /^(rm|network rm)/.test(call));

test('the check removes everything that it made, by its number', async () => {
  const docker = computer();
  const told = await run(docker);
  assert.equal(told.failure, undefined);
  const [network, ...containers] = docker.made;
  assert.equal(containers.length, 6);
  assert.deepEqual(removals(docker.calls), [
    ...containers.map((id) => `rm --force --volumes ${id}`),
    `network rm ${network}`,
  ]);
  const [built, first, , , , second] = containers;
  // The files of the build are read once, from the image of the first stage, and compared both times.
  assert.deepEqual(told.read, [built]);
  assert.deepEqual(told.files, [BUILT, BUILT]);
  const [site, named] = [first, second].map((id) => `http://127.0.0.1:${docker.portOf(id)}`);
  assert.notEqual(site, named);
  const served = (address) => [`wait ${address}/api/v1/languages 201`, `requests ${address}`];
  assert.deepEqual(told.asked, [
    ...[`wait ${site}/ 200`, `pages ${site}`, `refusal ${site}`],
    ...served(site),
    ...served(site),
    ...[`wait ${site}/api/v1/languages 502`, `refusal ${site}`, `pages ${site}`],
    ...served(named),
  ]);
  const created = docker.calls.filter((call) => call.startsWith('create'));
  assert.ok(created.every((call) => call.startsWith('create --pull never ')));
  const published = created.filter((call) => call.includes('--publish'));
  assert.equal(published.length, 2);
  assert.ok(published.every((call) => call.includes('--publish 127.0.0.1:0:80 ')));
  // The first two servers can stand for one another, the third has another name and another port.
  const servers = created.filter((call) => call.includes('/image-server.mjs:ro'));
  assert.deepEqual(
    servers.map((call) => /--network-alias (\S+) --env (\S+)/.exec(call).slice(1)),
    [
      ['server', 'PORT=8080'],
      ['server', 'PORT=8080'],
      ['other-server', 'PORT=9090'],
    ],
  );
  assert.ok(created[0].endsWith('--name check-1-built built:1'));
  assert.equal(told.lines.length, 5);
});

test('the second server is asked only after the first one has stopped, and every first answer is handed on', async () => {
  const docker = computer();
  const events = [];
  const handed = [];
  const note = (name) => (address, ready, third) => {
    events.push(name);
    handed.push(third ?? ready);
    return 'ready';
  };
  const kept = (...args) => {
    events.push(args[0]);
    return docker.docker(...args);
  };
  await run(
    { docker: kept },
    {
      checkPages: note('pages'),
      checkRefusal: note('refusal'),
      checkRequests: note('requests'),
      waitFor: (address, code, { passing = [] } = {}) => (
        events.push(`wait ${code} ${passing}`.trim()),
        'ready'
      ),
    },
  );
  const text = events.join(', ');
  assert.match(
    text,
    /requests, create, start, stop, wait 201 502,504, requests, stop, wait 502 504, refusal, pages, create/,
  );
  const [network, , , one, two] = docker.made;
  assert.ok(network);
  assert.deepEqual(
    docker.calls.filter((call) => call.startsWith('stop')),
    [`stop --time 1 ${one}`, `stop --time 1 ${two}`],
  );
  assert.equal(handed.filter((ready) => ready === 'ready').length, 5);
});

test('the site also gets the address of a server with another name, when no server has the usual one', async () => {
  const { calls, docker } = computer();
  await run({ docker });
  const usual = calls.findLastIndex((call) => call.startsWith('stop'));
  const other = calls.slice(usual);
  assert.ok(other.some((call) => call.includes('--network-alias other-server --env PORT=9090')));
  assert.ok(
    other.some((call) => call.includes('--env ILP_SERVER_ADDRESS=http://other-server:9090')),
  );
  assert.ok(!other.some((call) => call.includes('--network-alias server ')));
});

test('after a refusal of docker only what was made before it is read, stopped and removed', async () => {
  const names = ['network create', '-built ', '-site ', '-one ', '-two ', '-other ', '-named '];
  for (const [made, name] of names.entries()) {
    const docker = computer((call) => call.includes('create') && call.includes(name));
    const told = await run(docker);
    assert.match(told.failure, /^refused: /);
    const [network, ...containers] = docker.made;
    assert.equal(docker.made.length, made);
    assert.deepEqual(told.logs, containers);
    assert.deepEqual(removals(docker.calls), [
      ...containers.map((id) => `rm --force --volumes ${id}`),
      ...(network ? [`network rm ${network}`] : []),
    ]);
    // A name could belong to someone else, so no command after the creation uses one.
    const later = docker.calls.filter((call) => !/^(network )?create /.test(call));
    assert.ok(later.every((call) => !call.includes('check-1')));
  }
  // A build without a text of the repository is refused before the site is started.
  const lost = computer();
  const { failure } = await run(lost, {
    built: { ...BUILT, '/locales/ru/common.json': undefined },
  });
  assert.match(failure, /lost or changed public\/locales\/ru\/common.json/);
  assert.equal(removals(lost.calls).length, 2);
  // Made, but not started: it is removed too.
  const docker = computer((call) => call.startsWith('start'));
  await run(docker);
  assert.equal(removals(docker.calls).length, 3);
});

test('what is not removed makes the check fail, and the rest is still removed', async () => {
  const wrong = { checkRequests: () => Promise.reject(new Error('another cookie')) };
  for (const refused of [/^rm .*a2$/, /^network rm/, /^(rm|network rm)/]) {
    const docker = computer((call) => refused.test(call));
    const told = await run(docker);
    assert.match(told.failure, /^Not everything of the check was removed: refused/);
    assert.equal(removals(docker.calls).length, 7);
    // The first reason stays the result, and the log names the other one.
    const both = await run(
      computer((call) => refused.test(call)),
      wrong,
    );
    assert.equal(both.failure, 'another cookie');
    assert.match(both.lines.at(-1), /^Not everything of the check was removed/);
  }
});

test('an answer of docker without a number is not used', async () => {
  const calls = [];
  const told = await run({ docker: (...args) => (calls.push(args.join(' ')), 'check-1') });
  assert.match(told.failure, /gave no number: 'check-1'/);
  assert.deepEqual(calls, ['network create check-1']);
  const other = computer();
  const named = await run({
    docker: (...args) => (args[0] === 'create' ? 'check-1-built' : other.docker(...args)),
  });
  assert.match(named.failure, /docker create gave no number: 'check-1-built'/);
  assert.deepEqual(removals(other.calls), [`network rm ${other.made[0]}`]);
});

test('the images are read from every form of FROM, without the stages of the file', () => {
  const file =
    'FROM node:24 AS Build\n  from --platform=linux/amd64 nginx:1\nFROM BUILD\nFROM node:24\n# FROM no:1\nCOPY --from=build /a /a\n';
  assert.deepEqual(imagesOf(file), ['node:24', 'nginx:1']);
  const inTwoLines =
    'FROM \\\n  node:24 \\\r\n# FROM no:1\n  AS \\\n  build\nFROM build\nFROM --platform=linux/amd64 \\ \n  nginx:1\n';
  assert.deepEqual(imagesOf(inTwoLines), ['node:24', 'nginx:1']);
  // The parts are put together as they stand: a break inside a word leaves no space in it.
  for (const broken of [
    'FROM node:2\\\n4-slim AS bu\\\r\nild\nFROM build\nFROM nginx:1\n',
    'FROM node:24-\\\n# a comment\n\nslim \\\n  AS build\nFR\\\nOM build\nFROM nginx:1\n',
  ]) {
    assert.deepEqual(imagesOf(broken), ['node:24-slim', 'nginx:1']);
  }
  // A comment does not go on in the next line.
  assert.deepEqual(imagesOf('# Built with \\\nFROM node:24 AS build\nFROM nginx:1\n'), [
    'node:24',
    'nginx:1',
  ]);
});

test('the Dockerfile builds with the version of Node.js that the project names', () => {
  const version = readFileSync('.node-version', 'utf8').trim();
  const [builder] = imagesOf(readFileSync('Dockerfile', 'utf8'));
  assert.match(builder, new RegExp(`^node:${version}(-|$)`));
});

/** A docker command that refuses the calls that match; it keeps every call. */
function fakeDocker(refused = /^$/) {
  const calls = [];
  const docker = (...args) => {
    calls.push(args.join(' '));
    return !refused.test(args.join(' '));
  };
  return { calls, docker };
}
const quiet = () => {};

test('an image comes from Docker Hub, and after its refusal from the second registry under its usual name', () => {
  const { calls, docker } = fakeDocker(/^pull --quiet nginx:1$/);
  pullImages(['node:24', 'nginx:1'], docker, quiet);
  assert.deepEqual(calls, [
    'pull --quiet node:24',
    'pull --quiet nginx:1',
    'pull --quiet public.ecr.aws/docker/library/nginx:1',
    'tag public.ecr.aws/docker/library/nginx:1 nginx:1',
  ]);
});

test('no image, an image of someone else, a refusal of both registries and one of docker itself fail', () => {
  assert.throws(() => pullImages([], fakeDocker().docker, quiet), /No image/);
  for (const other of ['someone/nginx:1', 'nginx', 'ghcr.io/a/b:1']) {
    const { calls, docker } = fakeDocker();
    assert.throws(() => pullImages(['node:24', other], docker, quiet), /not an official image/);
    assert.deepEqual(calls, []);
  }
  assert.throws(
    () => pullImages(['nginx:1'], fakeDocker(/^pull/).docker, quiet),
    /nginx:1 could be taken neither from Docker Hub nor from .*; docker says why above/,
  );
  assert.throws(
    () => pullImages(['nginx:1'], fakeDocker(/^(pull --quiet n|tag)/).docker, quiet),
    /gave nginx:1, but docker did not give it its usual name/,
  );
});

test('docker that is missing or stopped ends the work; its refusal is an answer', () => {
  const calls = [];
  const saying = (result) => dockerCommand((...args) => (calls.push(args), result));
  assert.equal(saying({ status: 0 })('pull', 'a'), true);
  assert.equal(saying({ status: 1 })('pull', 'a'), false);
  assert.deepEqual(calls[0], ['docker', ['pull', 'a'], { stdio: 'inherit' }]);
  const missing = { status: null, error: new Error('spawnSync docker ENOENT') };
  const stopped = { status: null, signal: 'SIGTERM' };
  for (const [result, message] of [
    [missing, /ENOENT/],
    [stopped, /docker pull was stopped by SIGTERM/],
  ]) {
    calls.length = 0;
    assert.throws(() => pullImages(['nginx:1'], saying(result), quiet), message);
    assert.equal(calls.length, 1);
  }
});
