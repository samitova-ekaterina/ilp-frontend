import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { checkSite } from './build.mjs';

const SCRIPT = '/assets/index-0000000a.js';
const STYLES = '/assets/index-0000000a.css';
const SHARED = '/assets/shared-0000000d.js';
const SHARED_STYLES = '/assets/shared-0000000d.css';
const PAGE = `<!doctype html><html lang="en"><head><meta charset="UTF-8"><title>ILP</title><script type="module" crossorigin src="${SCRIPT}"></script><link rel="modulepreload" crossorigin href="${SHARED}"><link rel="stylesheet" crossorigin href="${SHARED_STYLES}"><link rel="stylesheet" crossorigin href="${STYLES}"></head><body><div id="root"></div></body></html>`;
const SITE = {
  '/index.html': PAGE,
  [SCRIPT]: 'import"./shared-0000000d.js";import("./page-0000000c.js")',
  [STYLES]: '@font-face{src:url(/assets/inter-0000000b.woff2)format("woff2")}',
  [SHARED]: 'import("./page-0000000c.js");',
  [SHARED_STYLES]: '@font-face{src:url(/assets/inter-0000000b.woff2)}',
  '/assets/page-0000000c.js': 'export {};',
  '/assets/inter-0000000b.woff2': 'font',
  '/locales/en/common.json': '{}',
};
/** The list that Vite writes about these files. */
const LIST = {
  'index.html': {
    file: SCRIPT.slice(1),
    isEntry: true,
    imports: ['_shared.js'],
    dynamicImports: ['src/page.tsx'],
    css: [STYLES.slice(1)],
    assets: ['assets/inter-0000000b.woff2'],
  },
  '_shared.js': { file: SHARED.slice(1), css: [SHARED_STYLES.slice(1)], imports: ['index.html'] },
  'src/page.tsx': { file: 'assets/page-0000000c.js', imports: ['_shared.js'] },
};

const asFiles = (texts) =>
  Object.fromEntries(Object.entries(texts).map(([path, text]) => [path, Buffer.from(text)]));
/** Checks the site with these files changed. A new file under /assets/ joins the list, as with Vite, and another script names it. */
const check = (changes = {}, list = LIST) => {
  const fresh = Object.keys(changes).filter((path) => path.startsWith('/assets/') && !SITE[path]);
  const naming = fresh.map((path) => {
    const address = path.split('/').map(encodeURIComponent).join('/');
    return `new URL("${address}",import.meta.url);`;
  });
  const texts = { ...SITE, [SHARED]: SITE[SHARED] + naming.join(''), ...changes };
  const parts = Object.fromEntries(fresh.map((path) => [path, { file: path.slice(1) }]));
  return checkSite(asFiles(texts), { ...list, ...parts });
};
const page = (text) => ({ '/index.html': text });
const inPage = (text) => page(PAGE.replace('</body>', `${text}</body>`));
const inHead = (text) => page(PAGE.replace('<head>', `<head>${text}`));

test('a whole site passes, and its addresses are counted', () => {
  // Four of the page, two of its script, one of the shared script and one of each style file.
  assert.equal(check(), 9);
  assert.equal(check({ '/assets/page-0000000c.js': 'import("https://example.com/a.js")' }), 9);
});

test('a site without its page, or with a file that is lost, empty or unknown, fails', () => {
  for (const path of Object.keys(SITE).filter((one) => !one.startsWith('/locales/'))) {
    const { [path]: gone, ...rest } = SITE;
    assert.ok(gone);
    assert.throws(
      () => checkSite(asFiles(rest), LIST),
      /^Error: (The build gave no page|Vite lists .*, but the build gave no such file)/,
      path,
    );
    assert.throws(
      () => check({ [path]: '' }),
      /^Error: (The build gave no page|Vite lists .*, but the build gave nothing in it)/,
      path,
    );
  }
  for (const path of [
    '/assets/alone.css',
    '/assets/note.txt',
    '/old.js',
    '/old.MJS',
    '/more.css',
  ]) {
    assert.throws(
      () => checkSite(asFiles({ ...SITE, [path]: 'text' }), LIST),
      {
        message: `The build gave ${path}, which neither the page nor a file that it leads to names.`,
      },
      path,
    );
  }
});

test('a script that lost its text or took the one of another file fails, though it can be read', () => {
  for (const text of [' ', 'a()', 'import"./shared-0000000d.js"']) {
    assert.throws(
      () => check({ [SCRIPT]: text, [SHARED]: 'export {};' }),
      /The build gave \/assets\/page-0000000c.js, which neither the page/,
      text,
    );
  }
  // A picture or a font that Vite lists may stay unnamed: the code that used it was left out.
  check({ [STYLES]: 'a{}', [SHARED_STYLES]: 'a{}' });
});

test('the files that a worker takes are known though Vite does not list them', () => {
  const worker = {
    [SCRIPT]: 'new Worker(new URL("./worker-0000000e.js",import.meta.url))',
    '/assets/worker-0000000e.js': 'image.src="/assets/sign-0000000f.png"',
  };
  const own = '/assets/sign-0000000f.png';
  const list = { ...LIST, worker: { file: 'assets/worker-0000000e.js' } };
  const files = asFiles({ ...SITE, ...worker, [own]: 'picture' });
  checkSite(files, list);
  const { [own]: gone, ...rest } = files;
  assert.ok(gone);
  assert.throws(() => checkSite(rest, list), /sign-0000000f.png, but the build gave no/);
  const empty = { ...files, [own]: Buffer.alloc(0) };
  assert.throws(() => checkSite(empty, list), /sign-0000000f.png, but the build gave nothing in/);
});

test('a second page is refused, also when Vite lists it', () => {
  for (const path of [
    '/assets/help.html',
    '/assets/help.HTmL',
    '/help.html',
    '/help.HTM',
    '/help.xhtml',
  ]) {
    assert.throws(() => check({ [path]: PAGE }), {
      message: `The check does not know a second page: ${path}.`,
    });
  }
});

test('the list of Vite has to name one script of the page and every part of it', () => {
  const { 'index.html': entry, ...parts } = LIST;
  for (const list of [
    { ...parts, 'index.html': { ...entry, isEntry: false } },
    { ...parts, 'other.html': entry },
    { ...LIST, 'other.html': { ...LIST['src/page.tsx'], isEntry: true } },
  ]) {
    assert.throws(() => check({}, list), /does not name one script of the page index.html/);
  }
  const { '_shared.js': shared, ...less } = LIST;
  assert.ok(shared);
  const known = { ...less, other: { file: SHARED.slice(1), css: shared.css } };
  assert.throws(() => check({}, known), /does not say what _shared.js is/);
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
    "a{background:u\\72l( 'WHERE')}",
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
    const lost = text.replace('WHERE', '/assets/page-0000000e.js');
    assert.throws(() => check({ [SCRIPT]: lost }), /gave no \/assets\/page-0000000e.js/, text);
  }
});

test('the address of a worker that the browser would count from another place is refused', () => {
  for (const name of ['page-0000000c.js', './page-0000000c.js', '../assets/page-0000000c.js']) {
    for (const text of [
      `new Worker("${name}")`,
      `new SharedWorker("${name}")`,
      `new window["Worker"]("${name}",{type:"module"})`,
    ]) {
      assert.throws(() => check({ [SCRIPT]: text }), /of a worker has to begin with \//, text);
    }
  }
  check({ [SCRIPT]: 'new Worker("https://example.com/a.js");new Worker(name);new Worker()' });
});

test('the page holds only what the check knows, also when the files that it names are there', () => {
  const FILE = '/assets/page-0000000c.js';
  for (const text of [
    '<base href="/">',
    '<base target="_blank">',
    '<script type="module" src="FILE"></script>',
    '<script src="FILE"></script>',
    '<script type="module">import("FILE")</script>',
    '<script type="application/json">{}</script>',
    '<script language="json" src="/missing.js"></script>',
    '<script type="importmap">{}</script>',
    '<link rel="icon" href="FILE">',
    '<link rel="preload" href="FILE">',
    '<link rel="stylesheet" href="/assets/index-0000000a.css">',
    '<link rel="modulepreload" href="FILE">',
    '<link rel="stylesheet&#160;" href="/assets/index-0000000a.css">',
    '<link href="FILE">',
    '<meta http-equiv="refresh" content="0;url=/other">',
    '<style>a{color:red}</style>',
    '<template id="root"></template>',
    '<noscript>Text</noscript>',
  ]) {
    for (const changed of [inHead, inPage]) {
      assert.throws(
        () => check(changed(text.replace('FILE', FILE))),
        /^Error: The (check does not know <|page of the build has not the right )/,
        text,
      );
    }
  }
  for (const text of [
    '<div id="root"></div>',
    '<div></div>',
    '<input type="hidden" id="root">',
    '<p>Text</p>',
    '<img src="FILE">',
    '<svg><use href="FILE"/></svg>',
    '<iframe src="FILE"></iframe>',
    '<constructor a="b"></constructor>',
    'Text',
    '<div id="other"><div id="root"></div></div>',
  ]) {
    const extra = text.replace('FILE', FILE);
    assert.throws(() => check(inPage(extra)), /^Error: The (check|page)/, text);
    assert.throws(
      () => check(page(PAGE.replace('<body>', `<body>${extra}`))),
      /^Error: The (check|page)/,
      text,
    );
  }
  // What the browser passes over changes nothing.
  check(inPage('<!-- <img src="/wrong.png"> -->\n'));
  check(page(PAGE.replaceAll('"', "'").replace("<div id='root'", '<DIV\n id = root\t')));
});

test('an attribute that the check does not know is refused on every element', () => {
  for (const [from, more] of [
    ['<link rel="stylesheet"', ['disabled', 'media="print"', 'type="text/plain"', 'title="a"']],
    ['<script type="module"', ['async', 'nomodule', 'language="json"', 'integrity="sha256-a"']],
    ['<div id="root"', ['hidden', 'style="display:none"', 'class="a"', 'data-id="root"']],
    ['<body', ['hidden', 'onload="a()"', 'style="background:url(/a.png)"']],
    ['<html lang="en"', ['manifest="/a"']],
    ['<head', ['profile="/a"']],
    ['<title', ['id="root"']],
    ['<meta charset="UTF-8"', ['http-equiv="refresh"']],
  ]) {
    for (const one of more) {
      const [name] = one.split('=');
      assert.throws(
        () => check(page(PAGE.replace(from, `${from} ${one}`))),
        new RegExp(`does not know <\\w+ ${name}> in the page`),
        `${from} ${one}`,
      );
    }
  }
  const asked = page(PAGE.replace('crossorigin', 'crossorigin="use-credentials"'));
  assert.throws(() => check(asked), /does not know <script>/);
});

test('a file in a folder with a sign that means something in an address counts from this folder', () => {
  for (const sign of ['#', '?', '%20', '%', 'é']) {
    for (const [ending, text] of [
      ['css', 'a{background:url(x.png)}'],
      ['js', 'import"./x.png"'],
    ]) {
      const path = `/assets/p${sign}1/a.${ending}`;
      check({ [path]: text, [`/assets/p${sign}1/x.png`]: 'picture' });
      assert.throws(() => check({ [path]: text, '/assets/x.png': 'picture' }), /names .*x.png/);
    }
  }
});

test('a script and styles with another ending are read too', () => {
  for (const [path, text] of [
    ['/assets/worker.mjs', 'import"./WHERE"'],
    ['/assets/worker.cjs', 'import"./WHERE"'],
    ['/assets/OLD.JS', 'import"./WHERE"'],
    ['/assets/more.CSS', 'a{background:url(WHERE)}'],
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
    [SCRIPT, 'const files=["assets/wrong.js"];new Map(["./wrong.js"])'],
    [STYLES, 'a{mask:url(#a);b:url();c:url( "#a" );d:url("")}'],
    [SCRIPT, 'new window[Worker]("/wrong.js");new URL("./wrong.js",import.meta[url])'],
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
  ]) {
    assert.doesNotThrow(() => check({ [path]: text }), text);
  }
});

test('what cannot be read or found by a browser fails with the name of the file', () => {
  for (const [path, text, message] of [
    [SCRIPT, 'import(', /index-0000000a.js cannot be checked: Unexpected token/],
    // Vite writes modules, and a module may not hold these.
    [SCRIPT, 'with(window){}', /index-0000000a.js cannot be checked: /],
    [SCRIPT, 'const eval=2', /index-0000000a.js cannot be checked: /],
    [SCRIPT, 'import"react"', /the browser cannot find what is imported as 'react'/],
    [SCRIPT, 'import("page-0000000c.js")', /cannot find what is imported as 'page-0000000c.js'/],
    [SCRIPT, 'import("./%E0%A4%A.js")', /'.\/%E0%A4%A.js' is not an address/],
    [STYLES, 'a{background:url(a b)}', /index-0000000a.css cannot be checked: the styles/],
    [STYLES, 'a{content:"a\n"}', /the styles cannot be read/],
    [STYLES, 'a{color:red', /the styles are cut: a bracket has no end/],
    [STYLES, 'a{color:red}/* b{}', /the styles are cut: a comment has no end/],
    // The browser reads these three; the parser does not, so they are refused and not passed over.
    [STYLES, 'a{background:u\\72l(page-0000000c.js)}', /the address in u\\72l\( cannot be read/],
    [STYLES, 'a{background:\\75rl( page-0000000c.js)}', /the address in \\75rl\( cannot be read/],
    [STYLES, 'a{background:u\\72l(/**/"page-0000000c.js")}', /cannot be read/],
    // A space that does not break a line is a part of the address.
    [STYLES, 'a{background:url("\u00A0#sign")}', /names \u00A0#sign, but the build gave no/],
    [STYLES, 'a{background:url("\u00A0")}', /names \u00A0, but the build gave no/],
  ]) {
    assert.throws(() => check({ [path]: text }), message, text);
  }
});

test('a page that does not start the application as Vite lists it fails', () => {
  const OTHER = '/assets/page-0000000c.js';
  const tag = (address) => `<link rel="stylesheet" crossorigin href="${address}">`;
  const ahead = `<link rel="modulepreload" crossorigin href="${SHARED}">`;
  const element = '<div id="root"></div>';
  for (const [from, to, what] of [
    [element, '', 'element'],
    [element, `<!-- ${element} -->`, 'element'],
    ...[
      'other',
      'root-2',
      '',
      ' root',
      'root ',
      ' root ',
      'root\t',
      'root&#32;',
      'root&#160;',
      'Root',
    ].map((id) => ['id="root"', `id="${id}"`, 'element']),
    [/<script.*script>/, '', 'script'],
    [/<script.*script>/, (one) => `<!-- ${one} -->`, 'script'],
    [/<script.*script>/, (one) => one + one, 'script'],
    [' type="module"', '', 'script'],
    ...['module&#160;', ' Module ', 'text/javascript'].map((type) => [
      'type="module"',
      `type="${type}"`,
      'script',
    ]),
    [`src="${SCRIPT}"`, '', 'script'],
    ['></script>', '>a()</script>', 'script'],
    ...[
      // Another script of the site is there, but the application would not start.
      OTHER,
      SHARED,
      STYLES,
      `https://example.com${SCRIPT}`,
      SCRIPT.slice(1),
      `..${SCRIPT}`,
      ` ${SCRIPT}`,
      `${SCRIPT} .txt`,
      `${SCRIPT}?v=1`,
    ].map((address) => [`src="${SCRIPT}"`, `src="${address}"`, 'script']),
    [tag(STYLES), '', 'styles'],
    [tag(SHARED_STYLES), '', 'styles'],
    [tag(STYLES), tag(SHARED_STYLES), 'styles'],
    [tag(STYLES), tag(STYLES) + tag(STYLES), 'styles'],
    // The later styles are stronger.
    [tag(SHARED_STYLES) + tag(STYLES), tag(STYLES) + tag(SHARED_STYLES), 'styles'],
    [tag(STYLES), tag(`${STYLES} .txt`), 'styles'],
    [tag(STYLES), tag(`https://example.com${STYLES}`), 'styles'],
    [tag(STYLES), tag(STYLES).replace('stylesheet', 'preload'), 'styles'],
    [ahead, '', 'scripts to load ahead'],
    [ahead, ahead.replace(SHARED, OTHER), 'scripts to load ahead'],
    [ahead, ahead.replace(SHARED, SCRIPT), 'scripts to load ahead'],
  ]) {
    const changed = PAGE.replace(from, to);
    assert.notEqual(changed, PAGE);
    assert.throws(
      () => check(page(changed)),
      new RegExp(`The page of the build has not the right ${what}`),
      changed,
    );
  }
  for (const begin of [
    '',
    '<!doctype html PUBLIC "-//W3C//DTD XHTML 1.0 Transitional//EN" "http://www.w3.org/TR/xhtml1/DTD/xhtml1-transitional.dtd">',
  ]) {
    assert.throws(
      () => check(page(PAGE.replace('<!doctype html>', begin))),
      /does not begin with <!doctype html>/,
    );
  }
  // The browser passes over the mark of the encoding.
  check(page(`\uFEFF${PAGE}`));
  // What is left after a merge or of a cut tag would be shown to the user.
  for (const [from, to, place] of [
    ['</html>', '</html>\n>>>>>>> other', 'body'],
    ['<head>', '<head>&lt;', 'body'],
  ]) {
    assert.throws(
      () => check(page(PAGE.replace(from, to))),
      new RegExp(`does not know the text in <${place}>`),
    );
  }
});

test('the check that npm run build ends with reads the list of Vite and takes it out of the site', (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'build-check-'));
  t.after(() => rmSync(folder, { recursive: true }));
  const run = (...args) =>
    spawnSync(
      process.execPath,
      [fileURLToPath(new URL('check-build.mjs', import.meta.url)), ...args],
      { encoding: 'utf8' },
    );
  const write = (path, text) => {
    mkdirSync(dirname(join(folder, path)), { recursive: true });
    writeFileSync(join(folder, path), text);
  };
  const list = '.vite/manifest.json';
  for (const [path, text] of Object.entries(SITE)) {
    write(path, text);
  }
  assert.match(run(folder).stderr, /Vite wrote no list of its files/);
  write(list, JSON.stringify(LIST));
  const { status, stdout } = run(folder);
  assert.deepEqual([status, stdout], [0, 'The build is whole: 8 files, 9 addresses.\n']);
  assert.ok(!existsSync(join(folder, '.vite')));
  write(list, JSON.stringify(LIST).replace('{', '{"index.html":{},'));
  assert.match(run(folder).stderr, /A value is named twice: index.html/);
  write(list, JSON.stringify(LIST));
  rmSync(join(folder, 'assets/page-0000000c.js'));
  const lost = run(folder);
  assert.equal(lost.status, 1);
  assert.match(
    lost.stderr,
    /Vite lists \/assets\/page-0000000c.js, but the build gave no such file/,
  );
  assert.match(run().stderr, /The folder is not named/);
});
