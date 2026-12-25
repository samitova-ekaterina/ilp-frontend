import { useMutation } from '@tanstack/react-query';
import { showAndTellTheChange, showAtOnce } from './me';
import { owned } from './owner';
import { request } from './request';

// Any answer closes the question after 18.
const answered = (given: boolean) => ({
  statisticsConsent: given,
  statisticsConsentQuestionPending: false,
});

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
        // The question after 18 is answered: it goes at once, also when "who am I" then fails.
        showAtOnce(client, answered(given));
        await showAndTellTheChange(client);
      },
      // The switch of the profile and the question after 18 are one choice: one answer is waited for by both.
      {
        action: 'statistics-consent',
        outdatedBy: ['statistics-consent'],
        // "No" pressed here after a slow "yes" there is the last word of the user, and it is not lost.
        lastPressWins: true,
        takesBack: (given: boolean) => !given,
        saved: ({ statisticsConsent, statisticsConsentQuestionPending }) =>
          `${statisticsConsent} ${statisticsConsentQuestionPending}`,
        makes: answered,
      },
    ),
  );
}
