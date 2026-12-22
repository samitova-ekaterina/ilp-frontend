import { useState } from 'react';
import { flushSync } from 'react-dom';

// The fields close at the press of the button and open at the answer, before a refused field takes the focus.
export function useClosedWhileSending() {
  const [closed, setClosed] = useState(false);
  return {
    closed,
    close: () => setClosed(true),
    open: () => flushSync(() => setClosed(false)),
    // An action taken back has no answer, and nothing takes the focus.
    openWithoutAnAnswer: () => setClosed(false),
  };
}
