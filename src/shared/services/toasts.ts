import { create } from 'zustand';
import type { Refusal } from './refusals';

export type ToastMessage = 'errors.network' | 'errors.server' | 'errors.unexpected';

// A refusal the server has named a reason for is shown with the text of that reason, the message is its spare text.
export type Toast = {
  id: string;
  message: ToastMessage;
  refusal?: Refusal;
};

type ToastState = {
  toasts: Toast[];
  show: (message: ToastMessage, refusal?: Refusal) => void;
  hide: (message: ToastMessage) => void;
  dismiss: (id: string) => void;
};

export const useToasts = create<ToastState>()((set) => ({
  toasts: [],
  show: (message, refusal) =>
    set((state) => {
      const isTheSame = (toast: Toast) =>
        toast.message === message && (toast.refusal?.code ?? null) === (refusal?.code ?? null);
      // A repeated refusal keeps its one message, with the time to wait of the latest answer.
      return state.toasts.some(isTheSame)
        ? {
            toasts: state.toasts.map((toast) => (isTheSame(toast) ? { ...toast, refusal } : toast)),
          }
        : { toasts: [...state.toasts, { id: crypto.randomUUID(), message, refusal }] };
    }),
  hide: (message) =>
    set((state) => ({ toasts: state.toasts.filter((toast) => toast.message !== message) })),
  dismiss: (id) => set((state) => ({ toasts: state.toasts.filter((toast) => toast.id !== id) })),
}));
