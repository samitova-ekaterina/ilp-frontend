import { useMutation, useQuery } from '@tanstack/react-query';
import type { CountryResponse, RegistrationRequest } from '../../../shared/models/api';
import { rememberTheAcceptedAction } from '../../../shared/services/acceptedAction';
import { owned } from '../../../shared/services/owner';
import { monthsForAgeGroup } from '../../../shared/services/comingOfAge';
import { ApiError, request } from '../../../shared/services/request';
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

const BAD_REQUEST = 400;

// The refusal the server would answer with, known before the request is sent.
class MonthOutOfRange extends ApiError {
  constructor() {
    super(BAD_REQUEST, {
      code: 'common.validation',
      detail: 'The month of birth no longer fits the age.',
      errors: [{ field: 'birthMonth', code: 'out-of-range' }],
      requestId: '',
      status: BAD_REQUEST,
      title: 'Not sent',
    });
  }
}

// Only a user under 18 names the month of birth. Without the list of countries the server alone decides.
export function isTheMonthStillOffered(
  { birthYear, birthMonth, countryCode }: RegistrationRequest,
  countries: CountryResponse[] | undefined,
): boolean {
  const country = countries?.find(({ code }) => code === countryCode);
  return (
    birthMonth === undefined ||
    country === undefined ||
    monthsForAgeGroup(country.consentAge, new Date()).some(
      ({ year, month }) => year === birthYear && month === birthMonth,
    )
  );
}

// The server opens a session at once, so the page waits for the new answer "who am I", as after a sign-in.
// Nobody in that answer means that the account is created but the browser has not kept the session.

export function useRegister() {
  return useMutation({
    ...owned(
      async (form: RegistrationRequest, asked, client) => {
        rememberTheAcceptedAction(null);
        // The request may have waited for the network over the end of a month: what was offered then may not be now.
        const beforeSending = async () => {
          if (!isTheMonthStillOffered(form, client.getQueryData(COUNTRIES_KEY))) {
            throw new MonthOutOfRange();
          }
          await asked.beforeSending();
        };
        await request<void>(
          '/api/v1/users',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(form),
          },
          { ...asked, beforeSending, keptAfterAChange: true },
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
