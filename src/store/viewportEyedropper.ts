import { create } from 'zustand';

interface ViewportEyedropperState {
  /** Settles the pick in progress; null while no pick is active. */
  resolve: ((hex: string | null) => void) | null;
  /** Lets the user pick a displayed viewport color. Resolves to #rrggbb, or null when canceled. */
  pick: () => Promise<string | null>;
  finish: (hex: string | null) => void;
}

/** Connects the color controls to the viewport overlay that samples the color. */
export const useViewportEyedropper = create<ViewportEyedropperState>((set, get) => ({
  resolve: null,
  pick: () => {
    get().finish(null);
    return new Promise(resolve => set({ resolve }));
  },
  finish: hex => {
    const { resolve } = get();
    if (!resolve) return;
    set({ resolve: null });
    resolve(hex);
  },
}));
