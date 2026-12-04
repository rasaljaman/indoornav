import { useEffect } from 'react';

export function useWalkingScreen(active) {
  useEffect(() => {
    if (!active || !navigator.wakeLock) return;
    let ended = false, lock;
    navigator.wakeLock.request('screen').then(acquired => {
      if (ended) void acquired.release();
      else lock = acquired;
    }).catch(() => { /* The browser can decline in power-saving mode. */ });
    return () => { ended = true; void lock?.release(); };
  }, [active]);
}
