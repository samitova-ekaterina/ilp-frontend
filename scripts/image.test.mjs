import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer, request as send } from 'node:http';
import { test } from 'node:test';
import {
  checkPages,
  checkRefusal,
  checkRequests,
  imagesOf,
  limits,
  pullImages,
  within,
} from './image.mjs';
import { standIn } from './image-server.mjs';

const PAGE =
  '<div id="root"></div><script type="module" src="/assets/index-1.js"></script><link rel="stylesheet" href="/assets/index-1.css">';

const listen = (server) =>
  new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve(`http://127.0.0.1:${server.address().port}`));
  });

/** A site like the one in the image; the changes spoil one thing each. */
async function site(t, changes = {}) {
  const server = standIn();
  const address = await listen(server);
  const proxy = createServer((request, response) => {
    if (request.url === '/assets/index-1.js') {
      response.writeHead(changes.scriptStatus ?? 200, {
        'Content-Type': changes.scriptType ?? 'application/javascript',
      });
      response.end('');
    } else if (request.url === '/assets/index-1.css') {
      response.writeHead(changes.styleStatus ?? 200, {
        'Content-Type': changes.styleType ?? 'text/css',
      });
      response.end('');
    } else if (request.url.startsWith('/locales/')) {
      response.writeHead(changes.textsStatus ?? 200, {
        'Content-Type': changes.textsType ?? 'application/json',
      });
      response.end('{}');
    } else if (request.url.startsWith('/assets/')) {
      response.writeHead(changes.missing ?? 404);
      response.end(PAGE);
    } else if (request.url.startsWith('/api/') && changes.silent) {
      // Never answered.
    } else if (request.url.startsWith('/api/') && changes.server !== false) {
      const { method } = request;
      const headers = { ...request.headers };
      changes.request?.(headers);
      const onward = send(
        address + (changes.path?.(request.url) ?? request.url),
        { method: changes.method ?? method, headers },
        (answer) => {
          const back = { ...answer.headers };
          changes.answer?.(back);
          response.writeHead(changes.status ?? answer.statusCode, back);
          answer.pipe(response);
        },
      );
      if (changes.body) {
        request.resume();
        onward.end(changes.body);
      } else {
        request.pipe(onward);
      }
    } else if (request.url.startsWith('/api/')) {
      response.writeHead(changes.refusal ?? 502);
      response.end(changes.refusalText ?? 'Bad Gateway');
    } else {
      const spoiled = request.url === changes.at;
      response.writeHead(spoiled ? 404 : 200, { 'Cache-Control': changes.cache ?? 'no-cache' });
      response.end(changes.page ?? PAGE);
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
  await checkPages(right);
  await checkRequests(right);
  await checkRefusal(await site(t, { server: false }));
});

test('a site that does not open the application at every address fails', async (t) => {
  for (const at of ['/', '/lessons', '/lessons/7?tab=files', '/api']) {
    await assert.rejects(checkPages(await site(t, { at })), (failure) =>
      failure.message.startsWith(`${at} does not open the application: 404`),
    );
  }
  await assert.rejects(checkPages(await site(t, { cache: 'max-age=60' })), /may keep the page/);
  await assert.rejects(checkPages(await site(t, { page: 'Welcome to nginx!' })), /does not open/);
  await assert.rejects(checkPages(await site(t, { page: '<div id="root">' })), /names no script/);
  const noStyle = PAGE.replace(/<link.*/, '');
  await assert.rejects(checkPages(await site(t, { page: noStyle })), /names no style file/);
  await assert.rejects(checkPages(await site(t, { scriptType: 'text/html' })), /is not a script/);
  await assert.rejects(checkPages(await site(t, { scriptStatus: 500 })), /is not a script: 500/);
  await assert.rejects(checkPages(await site(t, { styleType: 'text/html' })), /is not a style/);
  await assert.rejects(checkPages(await site(t, { styleStatus: 500 })), /is not a style file: 500/);
  await assert.rejects(checkPages(await site(t, { textsType: 'text/html' })), /texts of the pages/);
  await assert.rejects(checkPages(await site(t, { textsStatus: 404 })), /texts of the pages/);
  await assert.rejects(checkPages(await site(t, { missing: 200 })), /A missing file is answered/);
});

test('a request that is changed on its way to the server fails', async (t) => {
  const cases = [
    [{ path: decodeURIComponent }, /another url/],
    [{ path: (url) => url.replace('/api', '') }, /another url/],
    [{ path: (url) => url.split('?')[0] }, /another url/],
    [{ method: 'PUT' }, /another method/],
    [{ request: (headers) => delete headers.cookie }, /another cookie/],
    [{ request: (headers) => delete headers['x-xsrf-token'] }, /another token/],
    [{ request: (headers) => (headers.host = 'server:8080') }, /another host/],
    [{ status: 413 }, /did not get the request: 413/],
    [{ body: 'cut', request: (headers) => (headers['content-length'] = '3') }, /another body/],
  ];
  for (const [changes, message] of cases) {
    await assert.rejects(checkRequests(await site(t, changes)), message);
  }
});

test('an answer that is changed on its way back fails', async (t) => {
  const cookies = (change) => ({ answer: (headers) => change(headers['set-cookie'], headers) });
  const cases = [
    [cookies((list) => list.pop()), /cookies/],
    [cookies((list) => list.push('OTHER=1')), /cookies/],
    [cookies((list) => (list[1] = 'XSRF-TOKEN=next')), /cookies/],
    [cookies((list) => (list[0] = 'SESSION=new; Path=/')), /cookies/],
    [cookies((list, headers) => delete headers['retry-after']), /Retry-After/],
  ];
  for (const [changes, message] of cases) {
    await assert.rejects(checkRequests(await site(t, changes)), message);
  }
});

test('without the server only a refusal with 502 passes, not the page of the application', async (t) => {
  await assert.rejects(checkRefusal(await site(t, { server: false, refusal: 200 })), /answers 200/);
  await assert.rejects(checkRefusal(await site(t, { server: false, refusal: 504 })), /answers 504/);
  await assert.rejects(checkRefusal(await site(t, { server: false, refusalText: PAGE })), /502/);
  await assert.rejects(checkRefusal(await site(t)), /answers 201/);
});

test('a site that never answers fails', async (t) => {
  t.after(() => (limits.answer = 10_000));
  limits.answer = 50;
  await assert.rejects(checkRefusal(await site(t, { silent: true })), { name: 'TimeoutError' });
});

test('a check is repeated until it passes, and its last failure is told when the time is over', async () => {
  let left = 2;
  await within(5, () => (left-- > 0 ? Promise.reject(new Error('not yet')) : Promise.resolve()), 1);
  assert.equal(left, -1);
  await assert.rejects(
    within(0.02, () => Promise.reject(new Error('still not')), 1),
    /still not/,
  );
});

test('the images are read from every form of FROM, without the stages of the file', () => {
  const file =
    'FROM node:24 AS Build\n  from --platform=linux/amd64 nginx:1\nFROM BUILD\nFROM node:24\n# FROM no:1\nCOPY --from=build /a /a\n';
  assert.deepEqual(imagesOf(file), ['node:24', 'nginx:1']);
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

test('no image, an image of someone else and a refusal of both registries fail', () => {
  assert.throws(() => pullImages([], fakeDocker().docker, quiet), /No image/);
  for (const other of ['someone/nginx:1', 'nginx', 'ghcr.io/a/b:1']) {
    const { calls, docker } = fakeDocker();
    assert.throws(() => pullImages(['node:24', other], docker, quiet), /not an official image/);
    assert.deepEqual(calls, []);
  }
  assert.throws(() => pullImages(['nginx:1'], fakeDocker(/^pull/).docker, quiet), /Neither/);
  assert.throws(
    () => pullImages(['nginx:1'], fakeDocker(/^(pull --quiet n|tag)/).docker, quiet),
    /Neither/,
  );
});

test('All checks waits for every job of the workflow', () => {
  const jobs = readFileSync('.github/workflows/checks.yml', 'utf8').split(/^jobs:$/m)[1];
  const names = [...jobs.matchAll(/^ {2}([\w-]+):$/gm)].map(([, name]) => name);
  const needs = /^ {4}needs: \[(.+)\]$/m.exec(jobs.split(/^ {2}all-checks:$/m)[1])[1].split(', ');
  assert.deepEqual(
    needs,
    names.filter((name) => name !== 'all-checks'),
  );
});
