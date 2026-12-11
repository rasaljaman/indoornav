import { useState } from 'react';

export default function WalkCalibration({ angle, onAngle, stride, onStride, directions = [] }) {
  const [metres, setMetres] = useState('');
  const [steps, setSteps] = useState('');
  const measured = Number(metres) / Number(steps);
  const dirs = directions.length
    ? directions
    : [
        { label: 'N', full: 'Up', angle: 0 },
        { label: 'E', full: 'Right', angle: 90 },
        { label: 'S', full: 'Down', angle: 180 },
        { label: 'W', full: 'Left', angle: 270 },
      ];

  return (
    <div className="flex flex-col gap-2.5 text-xs">
      <div className="flex items-center justify-between gap-2">
        <span className="text-light-on-surface-variant font-medium">Facing direction</span>
        <div className="inline-flex flex-wrap gap-1 justify-end">
          {dirs.map((d, i) => {
            const active = angle === d.angle;
            return (
              <button
                type="button"
                key={i}
                aria-pressed={active}
                title={d.full || d.label}
                onClick={() => onAngle(d.angle)}
                className={`min-w-[32px] h-8 px-2 rounded-md font-label text-[11px] font-semibold border transition-colors cursor-pointer ${
                  active
                    ? 'bg-light-primary text-light-on-primary border-light-primary'
                    : 'bg-white text-light-on-surface border-light-outline-variant hover:bg-light-surface-container-low'
                }`}
              >
                {d.label}
              </button>
            );
          })}
        </div>
      </div>

      <label className="flex items-center justify-between gap-2">
        <span className="text-light-on-surface-variant font-medium">Custom heading (°)</span>
        <input
          type="number"
          min="0"
          max="359"
          step="any"
          placeholder="0–359"
          value={angle ?? ''}
          onChange={(e) =>
            onAngle(e.target.value === '' ? null : Math.max(0, Math.min(359, Number(e.target.value))))
          }
          className="w-24 min-h-[34px] px-2.5 rounded-lg bg-white border border-light-outline-variant font-mono text-xs text-light-on-surface"
        />
      </label>

      <details className="rounded-lg bg-white border border-light-outline-variant p-2.5">
        <summary className="cursor-pointer font-semibold text-light-on-surface">
          Calibrate step length · {stride.toFixed(2)} m
        </summary>
        <p className="mt-1.5 text-[11px] text-light-on-surface-variant">
          Walk a measured distance at your usual indoor pace and count each footfall.
        </p>
        <div className="grid grid-cols-2 gap-2 mt-2">
          <label className="flex flex-col gap-1">
            <span className="text-[11px] font-medium text-light-on-surface">Distance (m)</span>
            <input
              type="number"
              min="0.1"
              step="any"
              value={metres}
              onChange={(e) => setMetres(e.target.value)}
              className="w-full min-h-[34px] px-2 rounded-lg bg-light-surface-container-low border border-light-outline-variant font-mono text-xs"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-[11px] font-medium text-light-on-surface">Steps taken</span>
            <input
              type="number"
              min="1"
              step="1"
              value={steps}
              onChange={(e) => setSteps(e.target.value)}
              className="w-full min-h-[34px] px-2 rounded-lg bg-light-surface-container-low border border-light-outline-variant font-mono text-xs"
            />
          </label>
        </div>
        <button
          type="button"
          disabled={!(measured >= 0.2 && measured <= 1.5 && Number.isInteger(Number(steps)))}
          onClick={() => onStride(measured)}
          className="mt-2 w-full min-h-[36px] rounded-lg bg-light-primary text-white text-xs font-semibold disabled:opacity-45 cursor-pointer"
        >
          Use measured step length
        </button>
      </details>
    </div>
  );
}
