import { useMutation } from '@tanstack/react-query';
import { showTheChange } from './me';
import { owned } from './owner';
import { request } from './request';

// The answer "who am I" is asked again, so the switch of the profile and the question after 18 show the saved choice.
export function useGiveStatisticsConsent() {
  return useMutation(
    owned(
      async (given: boolean, asked, client) => {
        await request<void>(
          '/api/v1/users/me/statistics-consent',
          {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ given }),
          },
          asked,
        );
        await showTheChange(client);
      },
      // The switch of the profile and the question after 18 are one choice: one answer is waited for by both.
      { action: 'statistics-consent' },
    ),
  );
}
