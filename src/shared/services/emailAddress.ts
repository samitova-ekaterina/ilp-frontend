import { z } from 'zod';

// The longest address the server takes, as in its rule of an e-mail address.
export const EMAIL_MAX = 254;

// What no address can be: no @, nothing before or after the last @, or a space or another @ in the part after it.
// The server checks the address in full; this only stops what it would refuse anyway, before anything is sent.
export function couldBeAnAddress(text: string): boolean {
  const at = text.lastIndexOf('@');
  const domain = text.slice(at + 1);
  return at > 0 && domain !== '' && !/[\s@]/.test(domain);
}

// The field of an address in every form that sends one: empty, too long or no address at all is told before sending.
export const emailRule = z
  .string()
  .min(1, { error: 'not-blank' })
  .max(EMAIL_MAX, { error: 'size' })
  .refine(couldBeAnAddress, { error: 'email' });
