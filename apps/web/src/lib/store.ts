import { useSyncExternalStore } from "react";

export function createStore<T extends object>(initial: T) {
  let state = initial;
  const subs = new Set<() => void>();
  return {
    get: () => state,
    set(patch: Partial<T>) {
      state = { ...state, ...patch };
      for (const fn of subs) fn();
    },
    use: () =>
      useSyncExternalStore(
        (fn) => {
          subs.add(fn);
          return () => subs.delete(fn);
        },
        () => state,
      ),
  };
}
