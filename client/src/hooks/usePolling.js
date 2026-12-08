import { useEffect, useRef } from 'react';

export function usePolling(callback, intervalMs = 4000, enabled = true) {
  const saved = useRef(callback);
  useEffect(() => {
    saved.current = callback;
  }, [callback]);

  useEffect(() => {
    if (!enabled) return undefined;
    let cancelled = false;
    let timerId = null;
    let failureStreak = 0;

    const scheduleNext = () => {
      if (cancelled) return;
      const delay = Math.min(15000, intervalMs * Math.pow(1.5, Math.min(failureStreak, 4)));
      timerId = setTimeout(async () => {
        if (cancelled) return;
        try {
          const result = await saved.current?.();
          // Note: callbacks that catch internally won't reject; reset streak when call returns normally
          if (result !== false) failureStreak = 0;
        } catch {
          failureStreak += 1;
        }
        scheduleNext();
      }, delay);
    };

    scheduleNext();
    return () => {
      cancelled = true;
      if (timerId) clearTimeout(timerId);
    };
  }, [intervalMs, enabled]);
}
