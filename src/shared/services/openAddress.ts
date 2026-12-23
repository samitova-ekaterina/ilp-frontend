// The address of the page open by the router, or nothing before the router is heard. The screen follows it
// once the texts of that page have come too: until then the form left is still seen.
let open: string | null = null;
// The address the user is going to, known in the very press; the open one while nobody goes anywhere.
let chosen: string | null = null;

export function openAddress(): string | null {
  return open;
}

export function chosenAddress(): string | null {
  return chosen;
}

export function rememberTheAddresses(address: string | null, next: string | null): void {
  open = address;
  chosen = next;
}
