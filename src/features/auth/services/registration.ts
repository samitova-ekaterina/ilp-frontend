import { useMutation, useQuery } from '@tanstack/react-query';
import type { CountryResponse, RegistrationRequest } from '../../../shared/models/api';
import { showTheChange } from '../../../shared/services/me';
import { rememberTheAcceptedAction } from '../../../shared/services/acceptedAction';
import { owned } from '../../../shared/services/owner';
import { request } from '../../../shared/services/request';
import { aNewUserHasSignedIn } from '../../../shared/services/session';

export const COUNTRIES_KEY = ['countries'];

function fetchCountries(): Promise<CountryResponse[]> {
  return request<CountryResponse[]>('/api/v1/countries');
}

// The list of countries is the same for every user and changes with a release of the server.
export function useCountries() {
  return useQuery({
    queryKey: COUNTRIES_KEY,
    queryFn: fetchCountries,
    staleTime: Infinity,
    throwOnError: false,
    meta: { failureShownByThePage: true },
  });
}

// The server opens a session at once, so the page waits for the new answer "who am I", as after a sign-in.
// Nobody in that answer means that the account is created but the browser has not kept the session.
export const REGISTRATION_KEY = ['registration'];

export function useRegister() {
  return useMutation({
    mutationKey: REGISTRATION_KEY,
    ...owned(
      async (form: RegistrationRequest, owner, client) => {
        rememberTheAcceptedAction(null);
        await request<void>(
          '/api/v1/users',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(form),
          },
          { owner, keptAfterAChange: true },
        );
        aNewUserHasSignedIn();
        rememberTheAcceptedAction('registration');
        return showTheChange(client);
      },
      { resultKeptAfterAChange: true },
    ),
    meta: { refusalShownByForm: true },
  });
}
