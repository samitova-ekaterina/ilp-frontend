import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import type { ReactElement, ReactNode } from 'react';

// A component is drawn with a store of requests of its own, so no answer passes from one test to another.
export function withRequests(children: ReactNode): ReactElement {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

export function renderWithRequests(ui: ReactElement) {
  return render(withRequests(ui));
}
