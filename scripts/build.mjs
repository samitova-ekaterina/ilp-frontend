// The rules of the check of the built site; scripts/check-build.mjs uses them after every build.
import { parse as parseScript } from 'acorn';
import { ident, string, tokenNames, tokenize, url } from 'css-tree';
import { parse as parsePage } from 'parse5';

/**
 * What the page of the application may hold: its elements with their attributes. Anything else is refused, because the browser could do with it
 * what the check does not know: base moves every address, a second element with the same id hides the first, media turns styles off. What the
 * page needs later is added here together with its check.
 */
const PAGE_MAY_HOLD = {
  html: ['lang'],
  head: [],
  meta: ['charset', 'name', 'content'],
  title: [],
  script: ['type', 'crossorigin', 'src'],
  link: ['rel', 'crossorigin', 'href'],
  body: [],
  div: ['id'],
};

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

/**
 * The addresses that a script names and the browser asks for. Vite writes modules, and in them a file taken with import as a text
 * /assets/<name>-<8 signs>.<ending>, and what to load ahead into one list without the first slash.
 */
function namedByScript(text) {
  const named = [];
  const add = (name) => {
    if (name !== undefined) {
      named.push(name);
    }
  };
  for (const node of nodesOf(parseScript(text, { ecmaVersion: 'latest', sourceType: 'module' }))) {
    if (/^(Import|Export(Named|All))/.test(node.type) && node.source) {
      const name = textOf(node.source);
      // The browser takes only a whole address or one with a slash: the name of a library means nothing to it.
      if (name !== undefined && !/^(\.{0,2}\/|[a-z][a-z\d+.-]*:)/i.test(name)) {
        throw new Error(`the browser cannot find what is imported as '${name}'`);
      }
      add(name);
    } else if (madeBy(node) === 'URL') {
      if (isAddressOfTheFile(node.arguments[1])) {
        add(textOf(node.arguments[0]));
      }
    } else if (['Worker', 'SharedWorker'].includes(madeBy(node))) {
      const name = textOf(node.arguments[0]);
      // Such an address is counted from the page that is open, or from the worker that starts another one, and not from the file.
      if (name !== undefined && !/^(\/|[a-z][a-z\d+.-]*:)/i.test(name)) {
        throw new Error(
          `'${name}' of a worker has to begin with / or to stand in new URL(..., import.meta.url)`,
        );
      }
      add(name);
    } else if (node.type === 'VariableDeclarator' && node.id.name === '__vite__mapDeps') {
      for (const list of nodesOf(node.init)) {
        if (list.type === 'ArrayExpression') {
          list.elements.forEach((one) => add(`/${textOf(one)}`));
        }
      }
    } else if (/^\/assets\/\S+-[\w-]{8}\.\w+([?#]\S*)?$/.test(textOf(node) ?? '')) {
      add(textOf(node));
    }
  }
  return named;
}

/** The addresses that styles name: in url(), in @import and in image-set(). A comment, a text and a part of the same page are not among them. */
function namedByStyles(text) {
  const named = [];
  const open = [];
  // What stood before a text: the name of the rule @import, or nothing.
  let rule = '';
  // The function url that has just begun: a text has to follow.
  let begun = '';
  tokenize(text, (type, start, end) => {
    const kind = tokenNames[type];
    const part = text.slice(start, end);
    if (kind === 'bad-url-token' || kind === 'bad-string-token') {
      throw new Error(`the styles cannot be read: ${part.slice(0, 60)}`);
    }
    if (kind === 'whitespace-token') {
      return;
    }
    // With a sign written by its number in the name, u\72l(a.png), the parser gives the address in pieces.
    if (begun && kind !== 'string-token') {
      throw new Error(`the address in ${begun} cannot be read: write the address in quotes`);
    }
    begun = '';
    if (kind === 'comment-token') {
      if (!part.endsWith('*/')) {
        throw new Error('the styles are cut: a comment has no end');
      }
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
      begun = open.at(-1) === 'url' ? part : '';
    } else if (['(-token', '[-token', '{-token'].includes(kind)) {
      open.push('');
    } else if ([')-token', ']-token', '}-token'].includes(kind)) {
      open.pop();
    }
    rule = kind === 'at-keyword-token' ? ident.decode(part).toLowerCase() : '';
  });
  if (open.length > 0) {
    throw new Error('the styles are cut: a bracket has no end');
  }
  // Only these signs around an address mean nothing: any other space, as the one that does not break a line, belongs to it.
  return named.filter((name) => !/^[\0- ]*(#|$)/.test(name));
}

/** The elements of a page with their attributes and the text in them. What stands in a comment is not part of the page. */
function elementsOf(page) {
  const found = [];
  const walk = (node) => {
    if (node.tagName) {
      found.push({
        name: node.tagName,
        has: Object.fromEntries(
          node.attrs.map(({ prefix, name, value }) => [prefix ? `${prefix}:${name}` : name, value]),
        ),
        text: (node.childNodes ?? []).map((one) => one.value ?? '').join(''),
      });
    }
    node.childNodes?.forEach(walk);
  };
  walk(parsePage(page));
  return found;
}

/** What Vite says about the page: its script, and in the order of the page the scripts and the styles that the script takes with it at once. */
function startOf(list) {
  const entries = Object.values(list).filter(({ isEntry }) => isEntry);
  if (entries.length !== 1 || !entries[0].file || list['index.html'] !== entries[0]) {
    throw new Error('The list of Vite does not name one script of the page index.html.');
  }
  const scripts = new Set();
  const styles = new Set();
  const take = (part) => {
    scripts.add(part.file);
    for (const name of part.imports ?? []) {
      if (!list[name]) {
        throw new Error(`The list of Vite does not say what ${name} is.`);
      }
      if (!scripts.has(list[name].file)) {
        take(list[name]);
      }
    }
    part.css?.forEach((one) => styles.add(one));
  };
  take(entries[0]);
  const [script, ...ahead] = scripts;
  return { script, ahead, styles: [...styles] };
}

/** The page starts the application: it has the element of the application and names exactly what Vite lists for it, each in the usual way. Returns these files. */
function checkPage(page, list) {
  if (parsePage(page).mode !== 'no-quirks') {
    throw new Error('The page of the build does not begin with <!doctype html>.');
  }
  const elements = elementsOf(page);
  for (const { name, has } of elements) {
    const known = Object.hasOwn(PAGE_MAY_HOLD, name) ? PAGE_MAY_HOLD[name] : undefined;
    const other = Object.keys(has).find((one) => !known?.includes(one));
    if (!known || other !== undefined || has.crossorigin) {
      throw new Error(
        `The check does not know <${other ? `${name} ${other}` : name}> in the page: see PAGE_MAY_HOLD in scripts/build.mjs.`,
      );
    }
  }
  const words = elements.find(
    ({ name, text }) => !['title', 'script'].includes(name) && text.trim(),
  );
  if (words) {
    throw new Error(
      `The check does not know the text in <${words.name}> of the page: ${words.text.trim().slice(0, 60)}`,
    );
  }
  const { script, ahead, styles } = startOf(list);
  const all = (name) => elements.filter((one) => one.name === name);
  const compare = (what, found, right) => {
    if (JSON.stringify(found) !== JSON.stringify(right)) {
      throw new Error(
        `The page of the build has not the right ${what}: ${JSON.stringify(found)}, and Vite lists ${JSON.stringify(right)}.`,
      );
    }
  };
  const links = all('link').map(({ has }) => [has.rel, has.href]);
  const linked = (rel) => links.filter(([one]) => one === rel).map(([, href]) => href);
  const inSite = (paths) => paths.map((path) => `/${path}`);
  compare(
    'element for the application',
    all('div').map(({ has }) => has.id),
    ['root'],
  );
  compare(
    'script of the application',
    all('script').map(({ has, text }) => [has.type, has.src, text]),
    [['module', `/${script}`, '']],
  );
  // The later of two styles is the stronger one, so their order counts.
  compare('styles of the application', linked('stylesheet'), inSite(styles));
  compare('scripts to load ahead', linked('modulepreload').toSorted(), inSite(ahead).toSorted());
  const other = links.find(([rel]) => !['stylesheet', 'modulepreload'].includes(rel));
  if (other) {
    throw new Error(`The check does not know <link rel="${other[0]}"> in the page of the build.`);
  }
  return inSite([script, ...styles, ...ahead]);
}

/** The addresses of the site that a file names, each with the name that leads to it. An address of another site is left out. */
function loadsOf(path, text) {
  const named = /\.css$/i.test(path) ? namedByStyles(text) : namedByScript(text);
  // A name of a file is not an address yet: signs like # and % have a meaning there.
  const own = `http://site${path.split('/').map(encodeURIComponent).join('/')}`;
  return named.flatMap((name) => {
    try {
      const { host, pathname } = new URL(name, own);
      return host === 'site' ? [{ name, address: decodeURIComponent(pathname) }] : [];
    } catch (failure) {
      throw new Error(`'${name}' is not an address`, { cause: failure });
    }
  });
}

/**
 * The site is whole: every file that Vite lists is there and not empty; the page starts the application; every file of the site that a script or
 * a style file names is there; and no script and no style file is left that nothing names. Returns how many addresses were looked for.
 */
export function checkSite(files, list) {
  // The browser passes over the mark of the encoding at the beginning.
  const page = files['/index.html']?.toString().replace(/^\uFEFF/, '');
  if (!page) {
    throw new Error('The build gave no page.');
  }
  const listed = Object.values(list)
    .flatMap(({ file, css = [], assets = [] }) => [file, ...css, ...assets])
    .map((path) => `/${path}`);
  for (const path of listed) {
    if (!files[path]?.length) {
      throw new Error(
        `Vite lists ${path}, but the build gave ${files[path] ? 'nothing in it' : 'no such file'}.`,
      );
    }
  }
  // The files that the page leads to, one after another: a file joins them when another one names it. So also the files that a worker takes
  // are known, which Vite does not list.
  const known = new Set(checkPage(page, list));
  let checked = known.size;
  for (const path of known) {
    if (!/\.(css|[cm]?js)$/i.test(path)) {
      continue;
    }
    let loads;
    try {
      loads = loadsOf(path, files[path].toString());
    } catch (failure) {
      throw new Error(`${path} cannot be checked: ${failure.message}`, { cause: failure });
    }
    for (const { name, address } of loads) {
      if (!files[address]?.length) {
        throw new Error(
          `${path} names ${name}, but the build gave ${files[address] ? 'nothing in' : 'no'} ${address}.`,
        );
      }
      known.add(address);
      checked += 1;
    }
  }
  for (const path of Object.keys(files)) {
    if (path !== '/index.html' && /\.x?html?$/i.test(path)) {
      throw new Error(`The check does not know a second page: ${path}.`);
    }
    // A script that nothing names any more means that another file lost its text. The folder public gives texts and pictures only: its scripts
    // and styles would be read by nobody here. A picture may stay unnamed: Vite writes it also when the code that used it was left out.
    const isCode = /\.([cm]?js|css)$/i.test(path);
    const isStrange = isCode || (path.startsWith('/assets/') && !listed.includes(path));
    if (!known.has(path) && isStrange) {
      throw new Error(
        `The build gave ${path}, which neither the page nor a file that it leads to names.`,
      );
    }
  }
  return checked;
}
