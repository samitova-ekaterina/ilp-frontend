import { onlineManager } from '@tanstack/react-query';
import { useToasts } from '../shared/services/toasts';

function tell(online: boolean): void {
  const toasts = useToasts.getState();
  if (online) {
    toasts.hide('errors.network');
  } else {
    toasts.show('errors.network');
  }
}

// While the browser is offline the requests wait instead of failing, so without this nothing would tell the person why.
export function watchConnection(): void {
  if (!onlineManager.isOnline()) {
    tell(false);
  }
  onlineManager.subscribe(tell);
}
