import { useState } from 'react';

const key = 'indoornav.walkingStepMetres';

export const STRIDE_BOUNDS = {
  min: 0.2,
  max: 1.5,
  realisticMin: 0.45,
  realisticMax: 1.05,
  heightFactor: 0.415,
};

export function clampStride(value) {
  if (!Number.isFinite(value)) return null;
  const clamped = Math.max(STRIDE_BOUNDS.min, Math.min(STRIDE_BOUNDS.max, value));
  return Math.round(clamped * 100) / 100;
}

export function estimateStrideFromHeight(heightValue) {
  const num = Number(heightValue);
  if (!Number.isFinite(num) || num <= 0) {
    return { stride: null, unrealistic: true, note: 'Enter a valid height in cm (e.g. 170).' };
  }
  const heightMeters = num > 3 ? num / 100 : num;
  const raw = heightMeters * STRIDE_BOUNDS.heightFactor;
  const stride = clampStride(raw);
  const unrealistic = raw < STRIDE_BOUNDS.realisticMin || raw > STRIDE_BOUNDS.realisticMax;
  return {
    stride,
    unrealistic,
    note: unrealistic ? `Estimated ${raw.toFixed(2)} m looks unusual; clamped to ${stride.toFixed(2)} m.` : '',
  };
}

export function computeWalkCalibratedStride(distanceMeters, stepCount) {
  const dist = Number(distanceMeters);
  const steps = Number(stepCount);
  if (!Number.isFinite(dist) || dist <= 0 || !Number.isFinite(steps) || steps <= 0) {
    return { stride: null, unrealistic: true, note: 'Walk at least 1 step over a positive distance.' };
  }
  const raw = dist / steps;
  const stride = clampStride(raw);
  const unrealistic = raw < STRIDE_BOUNDS.realisticMin || raw > STRIDE_BOUNDS.realisticMax;
  return {
    stride,
    unrealistic,
    note: unrealistic
      ? `Measured ${raw.toFixed(2)} m/step looks unrealistic (${steps} steps for ${dist} m).`
      : '',
  };
}

export function useWalkingStepLength() {
  const [metres, setMetres] = useState(() => {
    try {
      const saved = Number(localStorage.getItem(key));
      if (saved >= STRIDE_BOUNDS.min && saved <= STRIDE_BOUNDS.max) return saved;
    } catch {
      /* Storage may be unavailable in private browsing. */
    }
    return 0.7;
  });

  function update(valueOrFn) {
    setMetres((prev) => {
      const raw = typeof valueOrFn === 'function' ? valueOrFn(prev) : valueOrFn;
      const clamped = clampStride(Number(raw));
      if (clamped === null) return prev;
      try {
        localStorage.setItem(key, String(clamped));
      } catch {
        /* Keep the session value. */
      }
      return clamped;
    });
  }
  return [metres, update];
}
