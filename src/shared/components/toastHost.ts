import { create } from 'zustand';

// A window opened over the page shuts the page off: the messages then stand inside the window, where they can be closed.
export const useToastHost = create<{ host: HTMLElement | null }>(() => ({ host: null }));
