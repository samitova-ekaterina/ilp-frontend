import { create } from 'zustand';

export type ToastMessage = 'errors.network' | 'errors.server' | 'errors.unexpected';

export type Toast = {
  id: string;
  message: ToastMessage;
};

type ToastState = {
  toasts: Toast[];
  show: (message: ToastMessage) => void;
  hide: (message: ToastMessage) => void;
  dismiss: (id: string) => void;
};

export const useToasts = create<ToastState>()((set) => ({
  toasts: [],
  show: (message) =>
    set((state) =>
      state.toasts.some((toast) => toast.message === message)
        ? state
        : { toasts: [...state.toasts, { id: crypto.randomUUID(), message }] },
    ),
  hide: (message) =>
    set((state) => ({ toasts: state.toasts.filter((toast) => toast.message !== message) })),
  dismiss: (id) => set((state) => ({ toasts: state.toasts.filter((toast) => toast.id !== id) })),
}));
