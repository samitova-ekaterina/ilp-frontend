// The address a guest returns to after the sign-in, in the parameter of the address of a page of a guest.
export const RETURN_PARAMETER = 'from';

// The address to return to goes with the guest from one page of a guest to another: the part of the address to add.
export function keptReturn(search: string): string {
  const address = new URLSearchParams(search).get(RETURN_PARAMETER);
  return address === null ? '' : `?${new URLSearchParams({ [RETURN_PARAMETER]: address })}`;
}
