import { isTheEndOfTheSession } from '../../../shared/services/me';
import { failureKey, isApiError, UnreadableAnswer } from '../../../shared/services/request';
import { useToasts } from '../../../shared/services/toasts';

// For a reading whose failure the page tells itself. The common handler ends the session without it,
// and an answer that came for the earlier user says nothing to the user there is now.
export function tellTheFailure(error: unknown): void {
  if (error instanceof UnreadableAnswer || (isApiError(error) && !isTheEndOfTheSession(error))) {
    useToasts.getState().show(failureKey(error));
  }
}
