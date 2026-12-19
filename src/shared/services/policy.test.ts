import { renderHook, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { expect, it } from 'vitest';
import type { PolicyVersionResponse } from '../models/api';
import { newRequests, withRequests } from '../testing/render';
import { server } from '../testing/server';
import { CURRENT_POLICY_KEY, paragraphsOf, useCurrentPolicy } from './policy';

const POLICY: PolicyVersionResponse = {
  versionNumber: '1.0',
  effectiveFrom: '2026-11-16',
  policyText: 'Terms.',
};

it('gives the terms in force, under the name "policy-versions", "current", once, and the page shows its failure', async () => {
  server.use(http.get('/api/v1/policy-versions/current', () => HttpResponse.json(POLICY)));
  const requests = newRequests();
  const { result } = renderHook(() => useCurrentPolicy(), {
    wrapper: ({ children }) => withRequests(children, requests),
  });

  await waitFor(() => expect(result.current.isSuccess).toBe(true));

  expect(result.current.data).toEqual(POLICY);
  expect(CURRENT_POLICY_KEY).toEqual(['policy-versions', 'current']);
  expect(requests.getQueryData(CURRENT_POLICY_KEY)).toEqual(POLICY);
  const query = requests.getQueryCache().find({ queryKey: CURRENT_POLICY_KEY });
  expect(query?.meta).toEqual({ failureShownByThePage: true });
  // Not asked again by itself: the text does not change while the user reads it.
  expect(query?.isStale()).toBe(false);
});

it('cuts the text of the terms into paragraphs at every empty line', () => {
  expect(paragraphsOf('1. Who.\n\n2. What.\r\n\r\n3. Where.\n  \n4. Age.')).toEqual([
    '1. Who.',
    '2. What.',
    '3. Where.',
    '4. Age.',
  ]);
});

it('keeps a paragraph of several lines whole', () => {
  expect(paragraphsOf('Line one\nline two')).toEqual(['Line one\nline two']);
});

it('leaves out the empty lines at the start and at the end', () => {
  expect(paragraphsOf('\n\n  Terms.  \n\n\n')).toEqual(['Terms.']);
});
