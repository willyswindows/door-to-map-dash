import { useCallback, useEffect, useState } from "react";

const STORAGE_PREFIX = "tour-completed:";

export function useTour(tourId: string, autoStart: boolean = true) {
  const [open, setOpen] = useState(false);

  const key = `${STORAGE_PREFIX}${tourId}`;

  useEffect(() => {
    if (!autoStart) return;
    if (typeof window === "undefined") return;
    try {
      const done = window.localStorage.getItem(key);
      if (!done) {
        // small delay so target elements have time to mount
        const id = window.setTimeout(() => setOpen(true), 600);
        return () => window.clearTimeout(id);
      }
    } catch {
      // ignore
    }
  }, [key, autoStart]);

  const start = useCallback(() => setOpen(true), []);
  const finish = useCallback(() => {
    try {
      window.localStorage.setItem(key, new Date().toISOString());
    } catch {
      // ignore
    }
  }, [key]);
  const close = useCallback(() => setOpen(false), []);
  const reset = useCallback(() => {
    try {
      window.localStorage.removeItem(key);
    } catch {
      // ignore
    }
  }, [key]);

  return { open, start, close, finish, reset };
}
