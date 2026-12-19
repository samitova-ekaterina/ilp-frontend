import { useMutation } from '@tanstack/react-query';
import { showTheChange } from './me';
import { owned } from './owner';
import { request } from './request';

// The answer "who am I" is asked again, so the switch of the profile and the question after 18 show the saved choice.
export function useGiveStatisticsConsent() {
  return useMutation(
    owned(async (given: boolean, owner, client) => {
      await request<void>(
        '/api/v1/users/me/statistics-consent',
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ given }),
        },
        { owner },
      );
      await showTheChange(client);
    }),
  );
}
