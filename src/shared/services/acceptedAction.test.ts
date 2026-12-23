import { expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';

it('remembers no accepted action when the application opens', async () => {
  vi.resetModules();
  const { useAcceptedAction } = await import('./acceptedAction');

  const { result } = renderHook(() => useAcceptedAction());

  expect(result.current).toBeNull();
});
