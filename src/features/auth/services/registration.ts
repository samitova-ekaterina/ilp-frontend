import { useMutation, useQuery } from '@tanstack/react-query';
import type { CountryResponse, RegistrationRequest } from '../../../shared/models/api';
import { rememberTheAcceptedAction } from '../../../shared/services/acceptedAction';
import { owned } from '../../../shared/services/owner';
import { request } from '../../../shared/services/request';
import { aSessionHasOpened } from '../../../shared/services/session';

export const EMAIL_TAKEN = 'user.email-taken';
// Both screens tell that the terms have changed, and both tell a pause.
const TERMS = 'acceptedPolicyVersion';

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

export function useRegister() {
  return useMutation({
    ...owned(
      async (form: RegistrationRequest, asked, client) => {
        rememberTheAcceptedAction(null);
        await request<void>(
          '/api/v1/users',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(form),
          },
          { ...asked, keptAfterAChange: true },
        );
        return aSessionHasOpened(client, 'registration');
      },
      { resultKeptAfterAChange: true, action: 'registration' },
    ),
    meta: {
      refusalShownByForm: true,
      nameOfTheForm: 'auth:createAccount.title',
      mayBeOnAnotherScreen: ({ problem }) =>
        problem?.code === EMAIL_TAKEN ||
        problem?.errors?.some(({ field }) => field !== TERMS) === true,
      valuesOfTheTexts: (sent, client) => ({
        age: client
          .getQueryData<CountryResponse[]>(COUNTRIES_KEY)
          ?.find((country) => country.code === (sent as RegistrationRequest).countryCode)
          ?.consentAge,
      }),
    },
  });
}
