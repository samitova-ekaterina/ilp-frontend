import { useMutation, useQueryClient } from '@tanstack/react-query';
import { fetchMe, ME_KEY } from './me';
import { request } from './request';

// The answer "who am I" is asked again, so the switch of the profile and the question after 18 show the saved choice.
export function useGiveStatisticsConsent() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (given: boolean) => {
      await request<void>('/api/v1/users/me/statistics-consent', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ given }),
      });
      await client.fetchQuery({ queryKey: ME_KEY, queryFn: fetchMe, staleTime: 0 });
    },
  });
}
