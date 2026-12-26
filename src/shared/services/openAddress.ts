import { create } from 'zustand';

type Addresses = {
  // The address of the page open by the router, or nothing before the router is heard. The screen follows it
  // once the texts of that page have come too: until then the form left is still seen.
  open: string | null;
  // The address the user is going to, known in the very press; the open one while nobody goes anywhere.
  chosen: string | null;
};

const addresses = create<Addresses>(() => ({ open: null, chosen: null }));

export function openAddress(): string | null {
  return addresses.getState().open;
}

// A page that asks where the user is going is drawn anew when that changes, also when nothing else does.
export function useChosenAddress(): string | null {
  return addresses((state) => state.chosen);
}

export function rememberTheAddresses(open: string | null, chosen: string | null): void {
  addresses.setState({ open, chosen });
}
