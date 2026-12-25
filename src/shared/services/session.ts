import { type QueryClient, useMutation, useQueryClient } from '@tanstack/react-query';
import { create } from 'zustand';
import type { SignInRequest } from '../models/api';
import { type AcceptedAction, rememberTheAcceptedAction } from './acceptedAction';
import type { MeResponse } from '../models/api';
import { carryIntoTheNewSession } from './actions';
import { takeWhatTheDeviceRemembers } from './currentRole';
import { forgetTheUser, ME_KEY, showTheChange, theUserHasChanged } from './me';
import { tellTheOtherTabs } from './otherTabs';
import { owned } from './owner';
import { isApiError, request, startAnotherSession } from './request';
import { useToasts } from './toasts';

export const SIGN_IN_PATH = '/sign-in';

// The server has opened the session of a new user: answers to the earlier session are not used, other tabs ask anew.
export function aNewUserHasSignedIn(): void {
  startAnotherSession();
  takeWhatTheDeviceRemembers();
  tellTheOtherTabs();
}

// The answer of a sign-in or of a new account has set the cookie of a new session in the browser.
export function aSessionHasOpened(
  client: QueryClient,
  action: AcceptedAction,
): Promise<MeResponse | null | undefined> {
  // Kept until "who am I" names a user: after a failure and Try again the page still tells the result.
  rememberTheAcceptedAction(action);
  // A user was shown in this tab meanwhile, signed in in another tab: what was shown and typed for that user goes.
  if (client.getQueryData(ME_KEY)) {
    tellTheOtherTabs();
    const now = theUserHasChanged(client, { tellTheEnd: false });
    carryIntoTheNewSession(action);
    return now;
  }
  aNewUserHasSignedIn();
  // What a guest was refused says nothing to the user there is now.
  useToasts.getState().forgetTheRefusals();
  carryIntoTheNewSession(action);
  // Asked anew also when no page is waiting for the answer: the next page must find the new user.
  return showTheChange(client);
}

const UNAUTHORIZED = 401;
const SESSIONS_PATH = '/api/v1/sessions';
const CURRENT_SESSION_PATH = '/api/v1/sessions/current';

// The answer to a sign-in has no body, so the form waits for the new answer "who am I" before it lets the user go.
// Nobody in that answer means that the browser has not kept the session; no answer at all is shown by the frame.
export function useSignIn() {
  return useMutation({
    ...owned(
      async (form: SignInRequest, asked, client) => {
        rememberTheAcceptedAction(null);
        await request<void>(
          SESSIONS_PATH,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(form),
          },
          { ...asked, keptAfterAChange: true },
        );
        return aSessionHasOpened(client, 'sign-in');
      },
      { resultKeptAfterAChange: true, action: 'sign-in' },
    ),
    meta: { refusalShownByForm: true, nameOfTheForm: 'auth:signIn.title' },
  });
}

// While the user who signed out is on the way to the sign-in page, the frame shows no page and leads there.
const signingOut = create<{ leaving: boolean }>(() => ({ leaving: false }));

export function useSigningOut(): boolean {
  return signingOut((state) => state.leaving);
}

// The frame calls it when the sign-in page is open: the way is over.
export function arrivedAfterTheSignOut(): void {
  signingOut.setState({ leaving: false });
}

// After a sign-out the next user starts at the sign-in page itself, not at the page of the one who left.
export function useSignOut() {
  const client = useQueryClient();
  return useMutation({
    ...owned(
      async (_: void, asked) => {
        try {
          await request<void>(
            CURRENT_SESSION_PATH,
            { method: 'DELETE' },
            { ...asked, keptAfterAChange: true },
          );
        } catch (error) {
          // The session was over already: the user is signed out, as asked.
          if (!isApiError(error) || error.status !== UNAUTHORIZED) {
            throw error;
          }
        }
      },
      { resultKeptAfterAChange: true, action: 'sign-out' },
    ),
    onSuccess: () => {
      signingOut.setState({ leaving: true });
      forgetTheUser(client, { tellThatTheSessionEnded: false });
      tellTheOtherTabs();
    },
  });
}
