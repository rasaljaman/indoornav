import { useState } from 'react';

const key = 'indoornav.walkingStepMetres';

export function useWalkingStepLength() {
  const [metres, setMetres] = useState(() => {
    try {
      const saved = Number(localStorage.getItem(key));
      if (saved >= 0.2 && saved <= 1.5) return saved;
    } catch {
      /* Storage may be unavailable in private browsing. */
    }
    return 0.7;
  });

  function update(value) {
    if (!(value >= 0.2 && value <= 1.5)) return;
    setMetres(value);
    try {
      localStorage.setItem(key, String(value));
    } catch {
      /* Keep the session value. */
    }
  }
  return [metres, update];
}
