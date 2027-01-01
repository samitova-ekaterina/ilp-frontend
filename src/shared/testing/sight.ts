// jsdom draws nothing, so nothing comes in sight by itself: a test tells which watched elements are in sight now.
type Watcher = {
  callback: IntersectionObserverCallback;
  observer: IntersectionObserver;
  root: Element | Document | null;
  targets: Set<Element>;
};

const watchers = new Set<Watcher>();

export function setInSight(target: Element, inSight: boolean): void {
  for (const watcher of watchers) {
    if (watcher.targets.has(target)) {
      const entry = {
        target,
        isIntersecting: inSight,
        intersectionRatio: inSight ? 1 : 0.9,
      } as IntersectionObserverEntry;
      watcher.callback([entry], watcher.observer);
    }
  }
}

// The elements watched now, in the order they began to be watched.
export function watched(): Element[] {
  return [...watchers].flatMap((watcher) => [...watcher.targets]);
}

// How many watchers still look, so a test sees that a closed element stopped.
export function sightWatchers(): number {
  return watchers.size;
}

export function installSight(): void {
  window.IntersectionObserver = class {
    readonly root: Element | Document | null;
    readonly rootMargin = '0px';
    readonly thresholds = [0];
    readonly #watcher: Watcher;

    constructor(callback: IntersectionObserverCallback, options?: IntersectionObserverInit) {
      this.root = options?.root ?? null;
      this.#watcher = {
        callback,
        observer: this as unknown as IntersectionObserver,
        root: this.root,
        targets: new Set(),
      };
    }

    observe(target: Element) {
      this.#watcher.targets.add(target);
      watchers.add(this.#watcher);
    }

    unobserve(target: Element) {
      this.#watcher.targets.delete(target);
    }

    disconnect() {
      watchers.delete(this.#watcher);
    }

    takeRecords(): IntersectionObserverEntry[] {
      return [];
    }
  } as unknown as typeof IntersectionObserver;
}
