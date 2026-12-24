// The rules of the check of the built site; scripts/check-build.mjs uses them after every build.
import { parse as parseScript } from 'acorn';
import { ident, string, tokenNames, tokenize, url } from 'css-tree';
import { parse as parsePage } from 'parse5';

/** The page of the application opens at the address of any of its pages, so what it names has to be found from each of them. */
const PAGES = ['http://site/', 'http://site/lessons/7'];

const SCRIPTS = ['js', 'mjs'];

/** The attributes of the elements of a page by which the browser loads a file. */
const LOADING = {
  script: ['src'],
  img: ['src', 'srcset'],
  source: ['src', 'srcset'],
  video: ['src', 'poster'],
  audio: ['src'],
  track: ['src'],
  embed: ['src'],
  input: ['src'],
  object: ['data'],
  image: ['href'],
  use: ['href'],
  link: ['href', 'imagesrcset'],
};

/** What a link of a page may be for when the browser loads it; the other links only tell an address. */
const LOADED_LINKS = [
  'stylesheet',
  'modulepreload',
  'preload',
  'prefetch',
  'icon',
  'apple-touch-icon',
  'mask-icon',
  'manifest',
];

/** The addresses of a list like srcset. An address goes up to a space; a comma at its end begins the next one. */
const ADDRESSES = /([^\t\n\f\r ,](?:[^\t\n\f\r ]*[^\t\n\f\r ,])?)(?:[\t\n\f\r ]+[^,]*)?(?:,|$)/g;

/** The types by which the browser knows a script of the old kind, https://mimesniff.spec.whatwg.org/#javascript-mime-type. */
const SCRIPT_TYPE =
  /^((text|application)\/(x-)?(java|ecma)script|text\/(javascript1\.[0-5]|jscript|livescript))$/;

/** The words of an attribute. Only these signs part them: any other space, as the one that does not break a line, belongs to a word. */
const wordsOf = (text = '') =>
  text
    .toLowerCase()
    .split(/[\t\n\f\r ]+/)
    .filter(Boolean);

/** Every node of a tree of a script, whatever its kind. */
export function* nodesOf(node) {
  if (Array.isArray(node)) {
    for (const one of node) {
      yield* nodesOf(one);
    }
  } else if (node && typeof node === 'object') {
    if (typeof node.type === 'string') {
      yield node;
    }
    for (const value of Object.values(node)) {
      yield* nodesOf(value);
    }
  }
}

/** The text of a node that is one: in quotes, or in backquotes with nothing to put in. */
function textOf(node) {
  if (node?.type === 'TemplateLiteral' && node.expressions.length === 0) {
    return node.quasis[0].value.cooked;
  }
  return typeof node?.value === 'string' ? node.value : undefined;
}

/** The name of a member however it is written: a.b, a['b']. In a[b] the name is not known. */
const memberOf = ({ computed, property }) => (computed ? textOf(property) : property?.name);

/** The name of what new makes: Worker, and the same one of window.Worker. */
const madeBy = ({ type, callee }) =>
  type === 'NewExpression' ? (callee.name ?? memberOf(callee)) : undefined;

/** The address of the script itself: import.meta.url, and as Vite may write it, with an empty text before. */
const isAddressOfTheFile = (node) =>
  (node?.type === 'MemberExpression' &&
    node.object.type === 'MetaProperty' &&
    memberOf(node) === 'url') ||
  (node?.type === 'BinaryExpression' && textOf(node.left) === '' && isAddressOfTheFile(node.right));

/** A script as the tree of its parts. A file does not say whether it is a module or a script of the old kind, which allows other things. */
function readScript(text, sourceType) {
  try {
    return parseScript(text, { ecmaVersion: 'latest', sourceType: sourceType ?? 'module' });
  } catch (failure) {
    if (!sourceType) {
      try {
        return parseScript(text, { ecmaVersion: 'latest', sourceType: 'script' });
      } catch {
        // The first reason is told: Vite writes modules.
      }
    }
    throw failure;
  }
}

/**
 * The addresses that a script names and the browser asks for, each with the place it is counted from: the file itself or the page. Vite writes
 * a file taken with import as a text /assets/<name>-<8 signs>.<ending>, and what to load ahead into one list without the first slash.
 */
export function namedByScript(text, sourceType) {
  const named = [];
  const add = (node, from) => {
    const name = textOf(node);
    if (name !== undefined) {
      named.push({ name, from });
    }
  };
  for (const node of nodesOf(readScript(text, sourceType))) {
    if (/^(Import|Export(Named|All))/.test(node.type) && node.source) {
      add(node.source, 'import');
    } else if (madeBy(node) === 'URL') {
      if (isAddressOfTheFile(node.arguments[1])) {
        add(node.arguments[0], 'file');
      }
    } else if (['Worker', 'SharedWorker'].includes(madeBy(node))) {
      add(node.arguments[0], 'page');
    } else if (node.type === 'VariableDeclarator' && node.id.name === '__vite__mapDeps') {
      for (const list of nodesOf(node.init)) {
        if (list.type === 'ArrayExpression') {
          list.elements.forEach((one) => add({ value: `/${textOf(one)}` }, 'file'));
        }
      }
    } else if (/^\/assets\/\S+-[\w-]{8}\.\w+([?#]\S*)?$/.test(textOf(node) ?? '')) {
      add(node, 'file');
    }
  }
  return named;
}

/** The addresses that styles name: in url(), in @import and in image-set(). A comment, a text and a part of the same page are not among them. */
export function namedByStyles(text) {
  const named = [];
  const open = [];
  // What stood before a text: the name of the rule @import, or nothing.
  let rule = '';
  tokenize(text, (type, start, end) => {
    const kind = tokenNames[type];
    const part = text.slice(start, end);
    if (kind === 'bad-url-token' || kind === 'bad-string-token') {
      throw new Error(`the styles cannot be read: ${part.slice(0, 60)}`);
    }
    if (kind === 'comment-token' || kind === 'whitespace-token') {
      return;
    }
    if (kind === 'url-token') {
      named.push(url.decode(part));
    } else if (kind === 'string-token') {
      if (rule === '@import' || /^(url|(-webkit-)?image-set)$/.test(open.at(-1))) {
        named.push(string.decode(part));
      }
    }
    if (kind === 'function-token') {
      open.push(ident.decode(part.slice(0, -1)).toLowerCase());
    } else if (['(-token', '[-token', '{-token'].includes(kind)) {
      open.push('');
    } else if ([')-token', ']-token', '}-token'].includes(kind)) {
      open.pop();
    }
    rule = kind === 'at-keyword-token' ? ident.decode(part).toLowerCase() : '';
  });
  return named
    .filter((name) => name.trim() && !name.trim().startsWith('#'))
    .map((name) => ({ name, from: 'file' }));
}

/** The elements of a page with their attributes and the text in them. What stands in a comment or in a template is not part of the page yet. */
export function elementsOf(page) {
  const found = [];
  const walk = (node) => {
    if (node.tagName) {
      found.push({
        name: node.tagName,
        // The values stand as they are written: a space at an end is a part of an id. In a picture xlink:href is a second name, elsewhere it means nothing.
        has: Object.fromEntries(
          node.attrs.map(({ prefix, name, value }) => [prefix ? `${prefix} ${name}` : name, value]),
        ),
        text: (node.childNodes ?? []).map((one) => one.value ?? '').join(''),
      });
    }
    node.childNodes?.forEach(walk);
  };
  walk(parsePage(page));
  return found;
}

/** What the browser does with an element script: runs it as a module or as a script of the old kind, or keeps its text as data. */
function kindOfScript({ type = '' }) {
  const [word = '', ...more] = wordsOf(type);
  if (word === 'importmap') {
    throw new Error('the check does not know the list importmap');
  }
  if (word === 'module' && more.length === 0) {
    return 'module';
  }
  return type === '' || (SCRIPT_TYPE.test(word) && more.length === 0) ? 'script' : 'data';
}

/** The addresses that a page names and the browser asks for, those of the scripts and the styles inside the page included. */
export function namedByPage(page) {
  const named = [];
  for (const { name, has, text } of elementsOf(page)) {
    const script = name === 'script' && kindOfScript(has);
    if (script && script !== 'data' && has.src === undefined) {
      named.push(...namedByScript(text, script));
    }
    if (name === 'style' && /^(text\/css)?$/i.test(has.type ?? '')) {
      named.push(...namedByStyles(text));
    }
    named.push(...namedByStyles(has.style ?? ''));
    const loaded =
      (name !== 'link' || wordsOf(has.rel).some((word) => LOADED_LINKS.includes(word))) &&
      (name !== 'input' || has.type?.toLowerCase() === 'image') &&
      script !== 'data';
    for (const attribute of loaded ? (LOADING[name] ?? []) : []) {
      // The older name of an address in a picture counts only without the newer one.
      const value = has[attribute] ?? has[`xlink ${attribute}`];
      if (value && attribute.endsWith('srcset')) {
        for (const [, address] of value.matchAll(ADDRESSES)) {
          named.push({ name: address, from: 'file' });
        }
      } else if (value && !/^[\0- ]*(#|$)/.test(value)) {
        named.push({ name: value, from: 'file' });
      }
    }
  }
  return named;
}

/** The address of the first element base that has one, also an empty one: from it a page counts what it names. */
const baseOf = (page) =>
  elementsOf(page).find(({ name, has }) => name === 'base' && has.href !== undefined)?.has.href;

/** The place that the base gives; one that is no address, or an address of data or of a script, changes nothing. */
function placeWith(base, place) {
  const moved = base !== undefined && URL.canParse(base, place) ? new URL(base, place) : undefined;
  return moved && !/^(data|javascript):$/.test(moved.protocol) ? moved : place;
}

const formOf = (path) => path.split('.').at(-1).toLowerCase();

/**
 * The files of the site that a file loads, by their addresses, each with the name that leads to it. An address of another site is left out.
 * The base is the one of the page of the application: a worker of its scripts is counted from it too.
 */
function loadsOf(path, text, pageBase) {
  const form = formOf(path);
  const isPage = form === 'html';
  const named = isPage
    ? namedByPage(text)
    : SCRIPTS.includes(form)
      ? namedByScript(text)
      : namedByStyles(text);
  // A name of a file is not an address yet: signs like # and % have a meaning there.
  const own = `http://site${path.split('/').map(encodeURIComponent).join('/')}`;
  return named.flatMap(({ name, from }) => {
    // The browser takes only a whole address or one with a slash: the name of a library means nothing to it.
    if (from === 'import' && !/^(\.{0,2}\/|[a-z][a-z\d+.-]*:)/i.test(name)) {
      throw new Error(`the browser cannot find what is imported as '${name}'`);
    }
    const places = path === '/index.html' || (from === 'page' && !isPage) ? PAGES : [own];
    const base = isPage ? baseOf(text) : from === 'page' ? pageBase : undefined;
    return places.map((place) => {
      try {
        const { host, pathname } = new URL(name, placeWith(base, place));
        return { name, address: host === 'site' ? decodeURIComponent(pathname) : '' };
      } catch (failure) {
        throw new Error(`'${name}' is not an address`, { cause: failure });
      }
    });
  });
}

function checkPage(page) {
  const elements = elementsOf(page);
  const has = (name, right) => elements.some((one) => one.name === name && right(one.has));
  const isAsset = (address, ending) =>
    new RegExp(`^[\\0- ]*/assets/[^?#]+\\.${ending}([?#\\0- ]|$)`).test(address ?? '');
  for (const [what, found] of Object.entries({
    'element for the application': has('div', ({ id }) => id === 'root'),
    'script of the application': has(
      'script',
      (script) => kindOfScript(script) === 'module' && isAsset(script.src, 'js'),
    ),
    'styles of the application': has(
      'link',
      ({ rel, href }) => wordsOf(rel).includes('stylesheet') && isAsset(href, 'css'),
    ),
  })) {
    if (!found) {
      throw new Error(`The page of the build has no ${what}.`);
    }
  }
}

/** The site is whole: its page starts the application, and every file that a page, a script or a style file names is there and not empty. */
export function checkSite(files) {
  if (!files['/index.html']?.length) {
    throw new Error('The build gave no page.');
  }
  const page = files['/index.html'].toString();
  checkPage(page);
  let checked = 0;
  for (const [path, content] of Object.entries(files)) {
    if (!/\.(html|css|m?js)$/i.test(path)) {
      continue;
    }
    if (content.length === 0) {
      throw new Error(`The build gave nothing in ${path}.`);
    }
    let loads;
    try {
      loads = loadsOf(path, content.toString(), baseOf(page));
    } catch (failure) {
      throw new Error(`${path} cannot be checked: ${failure.message}`, { cause: failure });
    }
    for (const { name, address } of loads) {
      if (address && !files[address]?.length) {
        throw new Error(
          `${path} names ${name}, but the build gave ${files[address] ? 'nothing in' : 'no'} ${address}.`,
        );
      }
      checked += address ? 1 : 0;
    }
  }
  return checked;
}
