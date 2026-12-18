// jsdom draws no screen, so a test says whether the window is as wide as a computer; a phone by default.
let wide = false;
const listeners = new Set<() => void>();

export function setWideScreen(value: boolean): void {
  wide = value;
  listeners.forEach((listener) => listener());
}

// How many screens follow the width now, so a test sees that a closed one stopped.
export function screenListeners(): number {
  return listeners.size;
}

export function installScreenWidth(): void {
  window.matchMedia = (query: string) =>
    ({
      get matches() {
        return wide;
      },
      media: query,
      // Only a change of the width is told, as by a browser.
      addEventListener: (type: string, listener: () => void) => {
        if (type === 'change') {
          listeners.add(listener);
        }
      },
      removeEventListener: (type: string, listener: () => void) => {
        if (type === 'change') {
          listeners.delete(listener);
        }
      },
    }) as unknown as MediaQueryList;
}
