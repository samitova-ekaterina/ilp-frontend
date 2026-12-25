// A letter opened in the tab whose page is open: the browser changes only what stands after # and tells the page of it.
export function openAnotherLetter(address: string): void {
  window.history.pushState(null, '', address);
  window.dispatchEvent(new PopStateEvent('popstate', { state: null }));
}
