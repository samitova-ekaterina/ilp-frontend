import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer, request as send } from 'node:http';
import { test } from 'node:test';
import {
  checkImage,
  checkPages,
  checkRefusal,
  checkRequests,
  imagesOf,
  limits,
  pullImages,
  waitFor,
} from './image.mjs';
import { standIn } from './image-server.mjs';

// The size matters only for the real nginx.
const { body: BODY } = limits;
limits.body = 1000;

const PAGE =
  '<div id="root"></div><script type="module" crossorigin src="/assets/index-1.js"></script><link rel="modulepreload" href="/assets/part-1.js"><link rel="stylesheet" href="/assets/index-1.css">';
const TEXTS = '{"save":"Save"}';
const ALL_TEXTS = { '/locales/en/common.json': TEXTS, '/locales/ru/common.json': '{}' };

const listen = (server) =>
  new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve(`http://127.0.0.1:${server.address().port}`));
  });

/** What the site in the image answers: the code, the type, the text and the other headers. */
const FILES = {
  '/assets/index-1.js': [200, 'application/javascript', 'document.getElementById("root");'],
  '/assets/part-1.js': [200, 'application/javascript', 'export const a = 1;'],
  '/assets/index-1.css': [200, 'text/css', 'body{margin:0}'],
  '/locales/en/common.json': [200, 'application/json', TEXTS],
  '/locales/ru/common.json': [200, 'application/json', '{}'],
  '/assets/missing.js': [404, 'text/html', 'Not Found'],
};

/** A site like the one in the image; the changes spoil one thing each. */
async function site(t, changes = {}) {
  const server = standIn();
  const address = await listen(server);
  const proxy = createServer((request, response) => {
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
          changes.answer?.(back);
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
      const page = [200, 'text/html', changes.page ?? PAGE];
      const [status, type, text] = spoiled ?? FILES[request.url] ?? page;
      response.writeHead(status, {
        'Content-Type': type,
        'Cache-Control': changes.cache ?? 'no-cache',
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

test('a right site passes every check', async (t) => {
  const right = await site(t);
  await checkPages(right, ALL_TEXTS);
  await checkRequests(right);
  await checkRefusal(await site(t, { server: false }));
});

test('a site that does not open the same application at every address fails', async (t) => {
  for (const at of ['/', '/lessons', '/lessons/7?tab=files', '/api']) {
    for (const answer of [
      [404, 'text/html', PAGE],
      [302, 'text/html', PAGE],
      [200, 'text/plain', PAGE],
      [200, 'text/html', 'Welcome to nginx!'],
    ]) {
      await assert.rejects(
        checkPages(await site(t, { files: { [at]: answer } }), ALL_TEXTS),
        (failure) => failure.message.startsWith(`${at} does not open the application: `),
      );
    }
    if (at !== '/') {
      const bare = { files: { [at]: [200, 'text/html', '<div id="root">'] } };
      await assert.rejects(checkPages(await site(t, bare), ALL_TEXTS), /opens another page than/);
    }
  }
  const kept = await site(t, { cache: 'max-age=60' });
  await assert.rejects(checkPages(kept, ALL_TEXTS), /may keep the page/);
  const noScript = await site(t, { page: PAGE.replace(/<script.*<\/script>/, '') });
  await assert.rejects(checkPages(noScript, ALL_TEXTS), /names no script/);
  const noStyle = await site(t, { page: PAGE.replace(/<link rel="stylesheet".*/, '') });
  await assert.rejects(checkPages(noStyle, ALL_TEXTS), /names no style file/);
});

test('a file of the site that is missing, empty, cut or of another kind fails', async (t) => {
  const javascript = 'application/javascript';
  const right = FILES['/assets/index-1.js'][2];
  const cases = [
    ['/assets/index-1.js', [500, javascript, right], /is not a script: 500/],
    ['/assets/index-1.js', [302, javascript, right], /is not a script: 302/],
    ['/assets/index-1.js', [200, 'text/html', right], /is not a script/],
    ['/assets/index-1.js', [200, 'application/notjavascript', right], /is not a script/],
    ['/assets/index-1.js', [200, javascript, ''], /is not a script/],
    ['/assets/index-1.js', [200, javascript, PAGE], /is not a script/],
    ['/assets/index-1.js', [200, javascript, `${right} const = 1;`], /is not a script/],
    ['/assets/index-1.js', [200, javascript, 'const a = 1;'], /starts no application/],
    ['/assets/index-1.js', 'cut', /terminated/],
    ['/assets/part-1.js', [200, javascript, PAGE], /part-1.js is not a script/],
    ['/assets/index-1.css', [500, 'text/css', 'a{}'], /is not a style file: 500/],
    ['/assets/index-1.css', [200, 'text/html', 'a{}'], /is not a style file/],
    ['/assets/index-1.css', [200, 'text/css', ''], /is not a style file/],
    ['/assets/index-1.css', [200, 'text/css', '<style>a{}</style>'], /is not a style file/],
    [
      '/locales/en/common.json',
      [404, 'application/json', TEXTS],
      /holds other texts than the project/,
    ],
    ['/locales/en/common.json', [200, 'text/html', TEXTS], /holds other texts than the project/],
    [
      '/locales/en/common.json',
      [200, 'application/json', ''],
      /holds other texts than the project/,
    ],
    [
      '/locales/en/common.json',
      [200, 'application/json', '{}'],
      /holds other texts than the project/,
    ],
    [
      '/locales/ru/common.json',
      [200, 'application/json', TEXTS],
      /holds other texts than the project/,
    ],
    ['/assets/missing.js', [200, 'text/html', PAGE], /A missing file is answered/],
  ];
  for (const [path, answer, message] of cases) {
    await assert.rejects(
      checkPages(await site(t, { files: { [path]: answer } }), ALL_TEXTS),
      message,
    );
  }
});

test('a style file may begin with a comment or with a rule that holds a sign <', async (t) => {
  for (const text of ['@media (width<=48rem){a{}}', '/* a < b */ a{}']) {
    const files = { '/assets/index-1.css': [200, 'text/css', text] };
    await checkPages(await site(t, { files }), ALL_TEXTS);
  }
});

test('the first answer that ends the waiting is checked too', async (t) => {
  const quick = { pause: 1 };
  const page = await waitFor(`${await site(t, { cache: 'max-age=60' })}/`, 200, quick);
  await assert.rejects(checkPages(await site(t), ALL_TEXTS, page), /may keep the page/);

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

test('a request that is changed on its way to the server fails', async (t) => {
  const page = [200, { 'Content-Type': 'text/html' }, PAGE];
  const cases = [
    [{ path: decodeURIComponent }, /another url/],
    [{ path: (url) => url.replace('/api', '') }, /another url/],
    [{ path: (url) => url.split('?')[0] }, /another url/],
    [{ method: 'PUT' }, /another method/],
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

/** A server that gives these codes one after the other, then the last one again and again, each after the pause. */
async function codes(t, list, pause = 0) {
  let asked = 0;
  const server = createServer((request, response) => {
    const code = list[Math.min(asked++, list.length - 1)];
    setTimeout(() => response.writeHead(code).end(), pause);
  });
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  return { address: await listen(server), asked: () => asked };
}

test('only no answer and the codes that pass by are waited out; another answer fails at once', async (t) => {
  const quick = { pause: 1, passing: [502, 504] };
  await waitFor((await codes(t, [502, 504, 201])).address, 201, quick);
  const wrong = await codes(t, [502, 500, 201]);
  await assert.rejects(waitFor(wrong.address, 201, quick), /answers with 500 and not with 201/);
  assert.equal(wrong.asked(), 2);
  const never = (await codes(t, [502])).address;
  await assert.rejects(
    waitFor(never, 201, { ...quick, seconds: 0.1 }),
    /in 0.1 seconds: the last answer was 502/,
  );
  const server = createServer();
  const closed = await listen(server);
  await new Promise((resolve) => server.close(resolve));
  await assert.rejects(
    waitFor(closed, 200, { pause: 1, seconds: 0.1 }),
    /0.1 seconds: fetch failed/,
  );
});

test('an answer after the end of the time is no success, and no new question is asked then', async (t) => {
  const slow = await codes(t, [200], 400);
  const begun = performance.now();
  await assert.rejects(waitFor(slow.address, 200, { seconds: 0.1, pause: 1 }), /did not answer/);
  assert.ok(performance.now() - begun < 350);
  const late = await codes(t, [502, 200]);
  await assert.rejects(
    waitFor(late.address, 200, { seconds: 0.1, pause: 5000, passing: [502] }),
    /did not answer/,
  );
  assert.equal(late.asked(), 1);
});

test('by the clock: an answer at the end of the time is too late, and a pause up to it ends the waiting', async (t) => {
  let time = 0;
  const clock = { now: () => time, sleep: (pause) => void (time += pause) };
  let asked = 0;
  const server = createServer((request, response) => {
    asked += 1;
    time += Number(request.url.slice(1));
    response.writeHead(asked === 1 ? 502 : 200).end();
  });
  t.after(() => server.close());
  const address = await listen(server);
  const waiting = { seconds: 10, passing: [502], clock };
  // The first answer comes after 4 seconds, the pause ends at 5, the second answer comes at 9 and then at 10.
  await waitFor(`${address}/4000`, 200, { ...waiting, pause: 1000 });
  assert.equal(time, 9000);
  [time, asked] = [0, 0];
  await assert.rejects(waitFor(`${address}/4500`, 200, { ...waiting, pause: 1000 }), /last answer/);
  assert.equal(asked, 2);
  [time, asked] = [0, 0];
  await assert.rejects(waitFor(`${address}/4000`, 200, { ...waiting, pause: 6000 }), /last answer/);
  assert.deepEqual([time, asked], [4000, 1]);
});

test('the body of the check is larger than the largest file of a lesson with the fields of its form', () => {
  assert.ok(BODY > 50 * 1024 * 1024);
});

/** Docker of a computer on which someone else uses the same names: every call is kept, one of them is refused. */
function computer(refused = () => false) {
  const calls = [];
  const made = [];
  const docker = (...args) => {
    calls.push(args.join(' '));
    if (refused(args.join(' '))) {
      throw new Error(`refused: ${args[0]}`);
    }
    if (args[0] === 'create' || args[1] === 'create') {
      made.push(String(made.length + 1).padStart(64, 'a'));
      return made.at(-1);
    }
    return args[0] === 'port' ? '127.0.0.1:49153\n[::1]:49153' : '';
  };
  return { calls, made, docker };
}

/** The whole check with this computer; the checks of the answers pass unless the test gives others. */
async function run({ docker }, checks = {}) {
  const told = { logs: [], lines: [], asked: [] };
  const pass = (name) => (address, code) => {
    told.asked.push(`${name} ${address} ${typeof code === 'number' ? code : ''}`.trim());
    return `ready ${told.asked.length}`;
  };
  const result = checkImage({
    image: 'site:1',
    node: 'node:24',
    script: '/image-server.mjs',
    name: 'check-1',
    texts: ALL_TEXTS,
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
  assert.equal(containers.length, 5);
  assert.deepEqual(removals(docker.calls), [
    ...containers.map((id) => `rm --force --volumes ${id}`),
    `network rm ${network}`,
  ]);
  const site = 'http://127.0.0.1:49153';
  const served = [`wait ${site}/api/v1/languages 201`, `requests ${site}`];
  assert.deepEqual(told.asked, [
    ...[`wait ${site}/ 200`, `pages ${site}`, `refusal ${site}`],
    ...served,
    ...served,
    ...[`wait ${site}/api/v1/languages 502`, `refusal ${site}`, `pages ${site}`],
    ...served,
  ]);
  const created = docker.calls.filter((call) => call.startsWith('create'));
  assert.ok(created.every((call) => call.startsWith('create --pull never ')));
  const published = created.filter((call) => call.includes('--publish'));
  assert.equal(published.length, 2);
  assert.ok(published.every((call) => call.includes('--publish 127.0.0.1:0:80 ')));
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
    /requests, create, start, stop, wait 201 502,504, requests, stop, wait 502 504/,
  );
  const [network, , one, two] = docker.made;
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
  const names = ['network create', '-site ', '-one ', '-two ', '-other ', '-named '];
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
  // Made, but not started: it is removed too.
  const docker = computer((call) => call.startsWith('start'));
  await run(docker);
  assert.equal(removals(docker.calls).length, 2);
});

test('what is not removed makes the check fail, and the rest is still removed', async () => {
  const wrong = { checkRequests: () => Promise.reject(new Error('another cookie')) };
  for (const refused of [/^rm .*a2$/, /^network rm/, /^(rm|network rm)/]) {
    const docker = computer((call) => refused.test(call));
    const told = await run(docker);
    assert.match(told.failure, /^Not everything of the check was removed: refused/);
    assert.equal(removals(docker.calls).length, 6);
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
});

test('the images are read from every form of FROM, without the stages of the file', () => {
  const file =
    'FROM node:24 AS Build\n  from --platform=linux/amd64 nginx:1\nFROM BUILD\nFROM node:24\n# FROM no:1\nCOPY --from=build /a /a\n';
  assert.deepEqual(imagesOf(file), ['node:24', 'nginx:1']);
  const inTwoLines =
    'FROM \\\n  node:24 \\\r\n# FROM no:1\n  AS \\\n  build\nFROM build\nFROM --platform=linux/amd64 \\ \n  nginx:1\n';
  assert.deepEqual(imagesOf(inTwoLines), ['node:24', 'nginx:1']);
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
  assert.throws(() => pullImages(['nginx:1'], fakeDocker(/^pull/).docker, quiet), /Neither/);
  assert.throws(
    () => pullImages(['nginx:1'], fakeDocker(/^(pull --quiet n|tag)/).docker, quiet),
    /gave nginx:1, but docker did not give it its usual name/,
  );
});

// A job that is added, renamed or removed changes this list too.
const JOBS = 'style build tests e2e-parts e2e mutation-parts mutation libraries image'.split(' ');

/** Whether All checks of this workflow waits for exactly the jobs of the list, and the workflow has no others. */
function waitsForAll(workflow) {
  const jobs = workflow.split(/^jobs:$/m)[1];
  // Every line of this depth names a job, in whatever form it is written; a comment does not.
  const names = [...jobs.matchAll(/^ {2}(?![ #])(.+)$/gm)].map(([, line]) =>
    line.replace(/\s+#.*$/, '').replace(/^(["']?)(.+)\1:$/, '$2'),
  );
  const last = jobs.split(/^ {2}all-checks:$/m)[1] ?? '';
  const needs = /^ {4}needs: \[(.+)\]$/m.exec(last)?.[1].split(/,\s*/) ?? [];
  const same = (one, other) => one.toSorted().join() === other.toSorted().join();
  return same(needs, JOBS) && same(names, [...JOBS, 'all-checks']);
}

test('All checks waits for every job of the workflow', () => {
  const file = readFileSync('.github/workflows/checks.yml', 'utf8').replaceAll('\r\n', '\n');
  assert.ok(waitsForAll(file));
  const change = (from, to) => {
    assert.equal(file.split(from).length, 2);
    return file.replace(from, () => to);
  };
  const alone = change(', image]', ']');
  assert.ok(waitsForAll(change('needs: [style, build,', 'needs: [build, style,')));
  assert.ok(waitsForAll(change('\n  image:\n', '\n  image: # The site.\n')));
  for (const wrong of [
    alone,
    alone.replace('\n  image:\n', '\n  image: # image\n'),
    alone.replace('\n  image:\n', '\n  "image":\n'),
    alone.replace(/\n {2}image:\n[^]*?(?=\n {2}all-checks:)/, ''),
    change('\n  image:\n', '\n  other: # new\n    needs: build\n  image:\n'),
    change(', image]', ', image, image]'),
  ]) {
    assert.notEqual(wrong, file);
    assert.ok(!waitsForAll(wrong));
  }
});
