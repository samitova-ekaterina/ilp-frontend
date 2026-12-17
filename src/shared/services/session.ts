import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import { create } from 'zustand';
import type { SignInRequest } from '../models/api';
import { fetchMe, forgetTheUser, ME_KEY } from './me';
import { request } from './request';

export const SIGN_IN_PATH = '/sign-in';

const SESSIONS_PATH = '/api/v1/sessions';
const CURRENT_SESSION_PATH = '/api/v1/sessions/current';

// The answer to a sign-in has no body, so the form waits for the new answer "who am I" before it lets the user go.
export function useSignIn() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (form: SignInRequest) => {
      await request<void>(SESSIONS_PATH, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      });
      // Asked anew also when no page is waiting for the answer: the next page must find the new user.
      await client.fetchQuery({ queryKey: ME_KEY, queryFn: fetchMe, staleTime: 0 });
    },
    meta: { refusalShownByForm: true },
  });
}

// While the user who signed out is on the way to the sign-in page, the frame shows no page and sends nowhere else.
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
  const navigate = useNavigate();
  return useMutation({
    mutationFn: () => request<void>(CURRENT_SESSION_PATH, { method: 'DELETE' }),
    onSuccess: () => {
      signingOut.setState({ leaving: true });
      forgetTheUser(client, { tellThatTheSessionEnded: false });
      void navigate(SIGN_IN_PATH, { replace: true });
    },
  });
}
