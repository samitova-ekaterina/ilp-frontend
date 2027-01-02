import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { isRouteErrorResponse, useRouteError } from 'react-router';
import { ErrorMessage } from '../shared/components/ErrorMessage';
import { isApiError } from '../shared/services/request';
import { queryClient } from './queryClient';

const FORBIDDEN = 403;
const NOT_FOUND = 404;

function statusOf(error: unknown): number | undefined {
  if (isApiError(error) || isRouteErrorResponse(error)) {
    return error.status;
  }
  return undefined;
}

// What this page stood in place of is asked for anew at the next opening: by then there may be an answer.
function forgetTheFailures(): void {
  queryClient.removeQueries({
    type: 'inactive',
    predicate: ({ state }) => state.status === 'error' && state.data === undefined,
  });
}

export function RouteErrorPage() {
  const { t } = useTranslation();
  const error = useRouteError();
  const status = statusOf(error);
  // At once and not at the leaving: the same address may be chosen again, and this page then stays.
  useEffect(forgetTheFailures, [error]);

  let message = <ErrorMessage title={t('errors.page.title')} text={t('errors.page.text')} />;
  if (status === FORBIDDEN) {
    message = <ErrorMessage title={t('errors.forbidden.title')} />;
  } else if (status === NOT_FOUND) {
    message = <ErrorMessage title={t('errors.notFound.title')} />;
  }
  // The mark brings back the menu of a page that has none on a phone: nothing else leads from here.
  return <div data-page-failed="">{message}</div>;
}
