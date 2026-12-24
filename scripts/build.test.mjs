import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { checkSite } from './build.mjs';

const SCRIPT = '/assets/index-0000000a.js';
const STYLES = '/assets/index-0000000a.css';
const PAGE = `<!doctype html><html><head><script type="module" crossorigin src="${SCRIPT}"></script><link rel="stylesheet" crossorigin href="${STYLES}"></head><body><div id="root"></div></body></html>`;
const SITE = {
  '/index.html': PAGE,
  [SCRIPT]: 'import("./page-0000000c.js")',
  [STYLES]: '@font-face{src:url(/assets/inter-0000000b.woff2)format("woff2")}',
  '/assets/page-0000000c.js': 'export {};',
  '/assets/inter-0000000b.woff2': 'font',
};

const check = (changes = {}) =>
  checkSite(
    Object.fromEntries(
      Object.entries({ ...SITE, ...changes }).map(([path, text]) => [path, Buffer.from(text)]),
    ),
  );
const inPage = (text) => PAGE.replace('</body>', `${text}</body>`);

test('a whole site passes, and its addresses are counted', () => {
  // Each of the two addresses of the page is looked for from two pages.
  assert.equal(check(), 6);
  assert.equal(check({ '/assets/page-0000000c.js': 'import("https://example.com/a.js")' }), 6);
});

test('a site without its page, or with a named file that is lost or empty, fails', () => {
  for (const path of Object.keys(SITE)) {
    const { [path]: gone, ...rest } = SITE;
    assert.ok(gone);
    const files = Object.fromEntries(Object.entries(rest).map(([p, t]) => [p, Buffer.from(t)]));
    assert.throws(() => checkSite(files), /^Error: (The build gave no page|.* the build gave no )/);
    assert.throws(
      () => check({ [path]: '' }),
      /^Error: (The build gave|.* gave nothing in )/,
      path,
    );
  }
  // Also a file that nothing names.
  assert.throws(() => check({ '/assets/alone.css': '' }), /gave nothing in \/assets\/alone.css/);
});

/** What names a file, with WHERE in its place: the same text passes with a right address and fails with a wrong one. */
const NAMING = {
  [SCRIPT]: [
    'import("WHERE")',
    'import(/* the page */ "WHERE")',
    'import(\n  // the page\n  `WHERE`\n)',
    'import"WHERE"',
    'import/**/{a as b}/**/from/**/"WHERE";b()',
    'export*from"WHERE"',
    'export{a}from"WHERE"',
    'const a=/"/;import("WHERE")',
    'const a=`${import("WHERE")}`',
    'new Worker(new URL("WHERE",import.meta.url),{type:"module"})',
    'new window.Worker(new window.URL(`WHERE`,import.meta.url))',
    'image.src=""+new URL("WHERE",import.meta["url"]).href',
    'new SharedWorker(new URL("WHERE",``+import.meta.url))',
    'new window["Worker"](new window[`URL`]("WHERE",import.meta[`url`]))',
  ],
  [STYLES]: [
    'a{background:url(WHERE)}',
    'a{background:URL( "WHERE" )}',
    "a{background:u\\72l('WHERE')}",
    'a{--icon:url(WHERE)}',
    '@IMPORT/**/"WHERE";',
    'a{background:image-set("page-0000000c.js" type("image/png") calc((1 + 0)*1x),"WHERE" 2x)}',
    '@media print{a{background:/* one */url(WHERE)}}',
    '@import "WHERE";',
    '@IMPORT/**/url(WHERE) print;',
    'a{background:image-set("WHERE" 1x)}',
    'a{background:-webkit-image-set(url(WHERE) 1x)}',
    'a{background:-webkit-image-set("WHERE" 1x)}',
    '@supports (a:b){a{width:calc((1px + 2px)*2);background:URL("WHERE")}}',
    'a[b="c"]{d:e(f(g) h);background:image-set(url(#x) 1x, "WHERE" 2x)}',
    '@\\69mport"WHERE";',
  ],
};

test('every way in which a script or a style file names a file is seen', () => {
  for (const [path, texts] of Object.entries(NAMING)) {
    for (const text of texts) {
      for (const right of ['./page-0000000c.js', '../assets/page-0000000c.js?v=1#top']) {
        check({ [path]: text.replace('WHERE', right) });
      }
      for (const [wrong, address] of [
        ['./sub/page-0000000c.js', '/assets/sub/page-0000000c.js'],
        ['../page-0000000c.js', '/page-0000000c.js'],
        ['/page-0000000c.js', '/page-0000000c.js'],
        ['http://site/page%20c.js', '/page c.js'],
      ]) {
        assert.throws(
          () => check({ [path]: text.replace('WHERE', wrong) }),
          { message: `${path} names ${wrong}, but the build gave no ${address}.` },
          text,
        );
      }
    }
  }
});

test('a file that Vite names from the top of the site is seen in a script', () => {
  const ahead = (name) =>
    `const __vite__mapDeps=(i,m=__vite__mapDeps,d=(m.f||(m.f=["assets/page-0000000c.js","${name}"])))=>i.map(i=>d[i]);`;
  check({ [SCRIPT]: ahead('assets/index-0000000a.css') });
  assert.throws(() => check({ [SCRIPT]: ahead('assets/x.css') }), /gave no \/assets\/x.css/);
  for (const text of [
    'var a="WHERE"',
    'var a=`WHERE`',
    'var a="WHERE#sign"',
    'var a=`WHERE?v=1`',
    'new Worker("WHERE")',
    'new SharedWorker("WHERE")',
  ]) {
    check({ [SCRIPT]: text.replace('WHERE', '/assets/page-0000000c.js') });
    const lost = text.replace('WHERE', '/assets/page-0000000d.js');
    assert.throws(() => check({ [SCRIPT]: lost }), /gave no \/assets\/page-0000000d.js/, text);
  }
  // A worker without import.meta.url is counted from the page and not from the script.
  for (const worker of ['Worker', 'SharedWorker']) {
    const beside = { [SCRIPT]: `new ${worker}("./page-0000000c.js")` };
    assert.throws(() => check(beside), /gave no \/page-0000000c.js/, worker);
  }
});

test('every way in which a page names a file is seen, wherever the page is open', () => {
  for (const text of [
    '<script src="WHERE"></script>',
    '<SCRIPT TYPE = "module" SRC = "WHERE"></SCRIPT>',
    '<script src=WHERE></script>',
    '<script type="module">import("WHERE")</script>',
    '<script type="module">import{a}from"WHERE"</script>',
    '<script>import("WHERE");with(a){}</script>',
    "<link rel='icon' href='WHERE'>",
    '<link href="WHERE" rel="alternate Stylesheet">',
    ...[
      'stylesheet',
      'modulepreload',
      'preload',
      'prefetch',
      'shortcut icon',
      'apple-touch-icon',
      'mask-icon',
      'manifest',
    ].map((rel) => `<link rel="${rel}" href="WHERE">`),
    '<script type="text/JavaScript">import("WHERE")</script>',
    '<script type="application/javascript">import("WHERE")</script>',
    '<script type="Module">import{a}from"WHERE"</script>',
    ...[
      '',
      ' text/javascript\t',
      'application/x-javascript',
      'text/x-javascript',
      'application/ecmascript',
      'application/x-ecmascript',
      'text/javascript1.5',
      'text/JScript',
      'text/livescript',
    ].map((type) => `<script type="${type}" src="WHERE"></script>`),
    '<script>new window["SharedWorker"]("WHERE")</script>',
    '<style type="text/CSS">a{background:url(WHERE)}</style>',
    '<link rel="&#10;icon&#9;alternate" href=" WHERE&#32;">',
    '<svg><use xlink:href="/wrong.svg" href="WHERE"/></svg>',
    '<svg><image href="WHERE" xlink:href="/wrong.svg"/></svg>',
    '<link rel="preload" as="image" imagesrcset="WHERE 2x">',
    '<img src="WHERE">',
    '<img alt="a > b" src="WHERE">',
    '<img srcset="/assets/inter-0000000b.woff2, WHERE 2x">',
    '<picture><source srcset="WHERE 100w, /assets/inter-0000000b.woff2 200w"></picture>',
    '<video poster="WHERE"></video>',
    '<video src="WHERE"></video>',
    '<audio src="WHERE"></audio>',
    '<audio><source src="WHERE"></audio>',
    '<video><track src="WHERE"></video>',
    '<embed src="WHERE">',
    '<object data="WHERE"></object>',
    '<input type="IMAGE" src="WHERE">',
    '<svg><use href="WHERE#sign" /></svg>',
    '<svg><image xlink:href="WHERE" /></svg>',
    '<style>a{background:url(WHERE)}</style>',
    '<p style="background:url(WHERE)">Text</p>',
  ]) {
    const page = (where) => ({ '/index.html': inPage(text.replaceAll('WHERE', where)) });
    check(page('/assets/page-0000000c.js'));
    assert.throws(() => check(page('/wrong.js')), /index.html names \s*\/wrong.js.*, but/, text);
    // From /lessons/7 it leads to another folder.
    const beside = page('./assets/page-0000000c.js');
    assert.throws(() => check(beside), /gave no \/lessons\/assets\/page-0000000c.js/, text);
    // With base every page counts from one place.
    const based = beside['/index.html'].replace('<head>', '<head><base href="/">');
    check({ '/index.html': based });
    // The first base counts, also when it is empty and changes nothing.
    const empty = based.replace('<base', '<base href=""><base');
    assert.throws(() => check({ '/index.html': empty }), /gave no \/lessons\/assets/, text);
  }
});

test('a worker of a script counts from the page with its base, a file of the script does not', () => {
  const based = { '/index.html': PAGE.replace('<head>', '<head><base href="/">') };
  for (const worker of ['Worker', 'SharedWorker']) {
    const script = { [SCRIPT]: `new ${worker}("./assets/page-0000000c.js")` };
    check({ ...based, ...script });
    assert.throws(() => check(script), /gave no \/lessons\/assets\/page-0000000c.js/, worker);
  }
  const file = { [SCRIPT]: 'new URL("./assets/page-0000000c.js",import.meta.url)' };
  assert.throws(() => check({ ...based, ...file }), /gave no \/assets\/assets\/page-0000000c.js/);
});

test('a file in a folder with a sign that means something in an address counts from this folder', () => {
  for (const sign of ['#', '?', '%20', '%', 'é']) {
    for (const [ending, text] of [
      ['css', 'a{background:url(x.png)}'],
      ['js', 'import"./x.png"'],
      ['html', '<img src="x.png">'],
    ]) {
      const path = `/assets/p${sign}1/a.${ending}`;
      check({ [path]: text, [`/assets/p${sign}1/x.png`]: 'picture' });
      assert.throws(() => check({ [path]: text, '/assets/x.png': 'picture' }), /names .*x.png/);
    }
  }
});

test('files with other endings are read too, and a page beside the one of the application counts from its own place', () => {
  for (const [path, text] of [
    ['/assets/worker.mjs', 'import"./WHERE"'],
    ['/assets/OLD.JS', 'import"./WHERE"'],
    ['/assets/more.CSS', 'a{background:url(WHERE)}'],
    ['/assets/help.html', '<img src="WHERE">'],
    ['/assets/help.HTML', '<script src="WHERE"></script>'],
    ['/assets/help.HTmL', '<link rel="stylesheet" href="WHERE"><p>url(no.jpg)</p>'],
    ['/assets/work.html', '<script>new Worker("WHERE")</script>'],
    // A script of the old kind may hold what a module may not.
    ['/old.js', 'with(a){}new Worker("/assets/WHERE")'],
  ]) {
    check({ [path]: text.replace('WHERE', 'page-0000000c.js') });
    assert.throws(() => check({ [path]: text.replace('WHERE', 'lost.js') }), /lost.js, but/, path);
  }
});

test('what the browser does not load is not taken for a file', () => {
  for (const [path, text] of [
    [SCRIPT, 'import(`./sub/${name}.js`);new URL(`./${name}.js`,import.meta.url)'],
    [SCRIPT, 'new URL("./wrong.js",import.meta.resolve);new URL("./wrong.js",place.url)'],
    [SCRIPT, 'new URL("./wrong.js",""+place)'],
    [STYLES, '@import "page-0000000c.js";a{content:"missing.png"}'],
    [STYLES, 'a{background:image-set("page-0000000c.js" 1x);content:"missing.png"}'],
    [STYLES, 'a{background:url(page\\-0000000c.js);b:url("page\\-0000000c.js")}'],
    ['/index.html', inPage('<style>a{mask:url(#a);b:url()}</style>')],
    [
      '/index.html',
      inPage('<base target="_blank"><base href="/"><img src="assets/page-0000000c.js">'),
    ],
    ['/assets/index.html', '<img src="page-0000000c.js">'],
    [SCRIPT, 'const files=["assets/wrong.js"];new Map(["./wrong.js"])'],
    ['/index.html', inPage('<svg><use href="#sign"/></svg><img src="#"><a href="#top">Up</a>')],
    ['/index.html', inPage('<svg><use href="#sign" xlink:href="/wrong.svg"/></svg>')],
    ['/index.html', inPage('<svg><use href="" xlink:href="/wrong.svg"/></svg>')],
    ['/index.html', inPage('<link rel="icon" xlink:href="/wrong.png">')],
    ['/index.html', inPage('<script type=" " src="/wrong.js"></script>')],
    ['/index.html', inPage('<base href="data:,a"><img src="/assets/page-0000000c.js">')],
    ['/index.html', inPage('<base href="http://["><img src="/assets/page-0000000c.js">')],
    ['/index.html', inPage('<img src=" "><img src=" #sign"><input type=" image " src="/no.js">')],
    ['/index.html', inPage('<style type="text/plain">a{background:url(/wrong.png)}</style>')],
    ['/index.html', inPage('<style type=" text/css">a{background:url(/wrong.png)}</style>')],
    ['/index.html', inPage('<script type="text/javascript;a=b" src="/wrong.js"></script>')],
    ['/index.html', inPage('<script type="module text/javascript" src="/wrong.js"></script>')],
    ['/index.html', inPage('<script type="text/javascript module" src="/wrong.js"></script>')],
    ['/index.html', inPage('<script type="&#160;module" src="/wrong.js"></script>')],
    ['/index.html', inPage('<link rel="icon&#160;" href="/wrong.png">')],
    [SCRIPT, 'new window[Worker]("/wrong.js");new URL("./wrong.js",import.meta[url])'],
    ['/index.html', inPage('<script type="text/plain" src="/wrong.js"></script>')],
    ['/index.html', inPage(`<script src="${SCRIPT}">import("/wrong.js")</script>`)],
    ['/index.html', inPage('<base target="_blank"><img src="/assets/page-0000000c.js">')],
    [SCRIPT, 'const example="assets/note.js",from="missing.js",other="example-20261224.js"'],
    [SCRIPT, 'const example="/assets/",sentence="Look at /assets/page-0000000d.js"'],
    [SCRIPT, '/* import "./example.js" */// import("./example.js")\nexport{}'],
    [SCRIPT, 'const text="import(\\"./example.js\\")",sign=/import("\\.\\/a.js")/'],
    [SCRIPT, 'import("https://example.com/a.js");import(name);new URL("./a.js",place)'],
    [SCRIPT, 'const __vite__mapDeps=(i,m=__vite__mapDeps,d=(m.f||(m.f=[])))=>i.map(i=>d[i]);'],
    [STYLES, '/* url(missing.woff2) @import "a.css" */a{color:red}'],
    [STYLES, 'a{content:"url(missing.png)";quotes:"missing.png" "b"}'],
    [STYLES, `a{background:url("data:image/svg+xml,<a fill='url(%23a)'/>");mask:url(#a),url()}`],
    [STYLES, '@font-face{src:url(//example.com/a.woff2)}'],
    ['/index.html', inPage('<a href="/lessons">Lessons</a><!-- <img src="/wrong.png"> -->')],
    ['/index.html', inPage('<link rel="canonical" href="/lessons"><link href="/wrong.css">')],
    ['/index.html', inPage('<template><img src="/wrong.png"></template>')],
    ['/index.html', inPage('<script type="application/json">{"src":"/wrong.js"}</script>')],
    ['/index.html', inPage('<input type="text" src="/wrong.js"><p data-src="/wrong.js">')],
    ['/index.html', inPage('<p>&lt;img src="/wrong.png"&gt;</p>')],
    ['/index.html', inPage('<img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=">')],
  ]) {
    assert.doesNotThrow(() => check({ [path]: text }), text);
  }
});

test('what cannot be read or found by a browser fails with the name of the file', () => {
  for (const [path, text, message] of [
    [SCRIPT, 'import(', /index-0000000a.js cannot be checked: Unexpected token/],
    [SCRIPT, 'import"react"', /the browser cannot find what is imported as 'react'/],
    [SCRIPT, 'import("page-0000000c.js")', /cannot find what is imported as 'page-0000000c.js'/],
    [SCRIPT, 'import("./%E0%A4%A.js")', /'.\/%E0%A4%A.js' is not an address/],
    [STYLES, 'a{background:url(a b)}', /index-0000000a.css cannot be checked: the styles/],
    [STYLES, 'a{content:"a\n"}', /the styles cannot be read/],
    ['/index.html', inPage('<script type="ImportMap">{}</script>'), /does not know .* importmap/],
    // A space that does not break a line is a part of the address.
    [
      '/index.html',
      inPage('<img srcset="/assets/page-0000000c.js&#160; 2x">'),
      /but the build gave no/,
    ],
    ['/index.html', inPage('<img srcset="a 1x, /assets/page-0000000c.js 2x">'), /names a, but/],
    ['/index.html', inPage('<img src="/assets/page-0000000c.js&#160;">'), /but the build gave no/],
  ]) {
    assert.throws(() => check({ [path]: text }), message, text);
  }
});

test('a page that does not start the application fails', () => {
  for (const [from, to, what] of [
    [/^/, '<!--', 'element'],
    [/(<div.*<\/div>)/, '<template>$1</template>', 'element'],
    ['id="root"', 'id="other"', 'element'],
    ['id="root"', 'id="root-2"', 'element'],
    ['id="root"', 'data-id="root"', 'element'],
    // A space inside the quotes belongs to the name, so the application would not find its element.
    ...[' root', 'root ', ' root ', 'root\t', 'root&#32;', 'root&#160;', 'Root'].map((id) => [
      'id="root"',
      `id="${id}"`,
      'element',
    ]),
    ['rel="stylesheet"', 'rel="stylesheet&#160;"', 'styles'],
    ['rel="stylesheet"', 'rel="alternate&#160;stylesheet"', 'styles'],
    [' type="module"', ' type="module&#160;"', 'script'],
    [/<script.*script>/, '', 'script'],
    [/<script.*script>/, (tag) => `<!-- ${tag} -->`, 'script'],
    [' type="module"', '', 'script'],
    [`src="${SCRIPT}"`, '', 'script'],
    ['src="/', 'src="https://example.com/', 'script'],
    [/<link[^>]*>/, '', 'styles'],
    ['rel="stylesheet"', 'rel="preload"', 'styles'],
    [`href="${STYLES}"`, 'href="/assets/page-0000000c.js"', 'styles'],
    [`src="${SCRIPT}"`, 'src="/assets/inter-0000000b.woff2"', 'script'],
    ['<div id="root"></div>', '<p id="root"></p>', 'element'],
  ]) {
    const page = PAGE.replace(from, to);
    assert.notEqual(page, PAGE);
    assert.throws(
      () => check({ '/index.html': page }),
      new RegExp(`The page of the build has no ${what}`),
      page,
    );
  }
  check({ '/index.html': PAGE.replace('"module"', '" Module "') });
  check({ '/index.html': PAGE.replace('<div id="root"', '<div\n id = "root"\t') });
  check({ '/index.html': PAGE.replace(SCRIPT, ` ${SCRIPT}\n`).replace(STYLES, `\t${STYLES} `) });
  check({ '/index.html': PAGE.replace('"stylesheet"', '"\n Stylesheet\tpreload "') });
  check({ '/index.html': PAGE.replaceAll('"', "'").replace(SCRIPT, `${SCRIPT}?v=1`) });
});

test('the check that npm run build ends with fails on a folder with a lost file', (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'build-check-'));
  t.after(() => rmSync(folder, { recursive: true }));
  mkdirSync(join(folder, 'assets'));
  const run = (...args) =>
    spawnSync(
      process.execPath,
      [fileURLToPath(new URL('check-build.mjs', import.meta.url)), ...args],
      { encoding: 'utf8' },
    );
  for (const [path, text] of Object.entries(SITE)) {
    writeFileSync(join(folder, path), text);
  }
  const { status, stdout } = run(folder);
  assert.deepEqual([status, stdout], [0, 'The build is whole: 5 files, 6 addresses.\n']);
  rmSync(join(folder, 'assets/page-0000000c.js'));
  const lost = run(folder);
  assert.equal(lost.status, 1);
  assert.match(lost.stderr, /names .\/page-0000000c.js, but the build gave no/);
  assert.match(run().stderr, /The folder is not named/);
});
