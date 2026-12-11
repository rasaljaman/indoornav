import { useState } from 'react';
import { trackingMessages } from '../../lib/positioning';

const format = (value, digits = 1) => (Number.isFinite(value) ? value.toFixed(digits) : '—');
const axes = (vector) => ['x', 'y', 'z'].map((axis) => axis.toUpperCase() + ' ' + format(vector?.[axis])).join(' · ');

export default function WalkReadings({ reading, detailsOnly = false }) {
  const [height, setHeight] = useState(() => {
    try {
      return localStorage.getItem('indoornav.measuredPhoneHeightCm') || '';
    } catch {
      return '';
    }
  });
  const status = reading?.status || 'waiting';

  return (
    <div className="flex flex-col gap-2">
      {!detailsOnly && (
        <>
          <p role="status" className="text-xs font-medium text-light-on-surface">
            {status === 'missing' && reading?.sensorError === 'NotAllowedError'
              ? 'Motion access is blocked. Allow motion sensors in your browser settings, then start again.'
              : trackingMessages[status]}{' '}
            · <span className="font-mono tabular-nums">{reading?.stepCount || 0} steps</span>
          </p>
          <p className="rounded-lg bg-light-surface-container px-2.5 py-1.5 font-mono text-[11px] text-light-on-surface-variant tabular-nums">
            {reading?.samples
              ? `${reading.source} · ${reading.samples} readings · ${format(reading.mappedMetres)} m mapped`
              : 'Waiting for the first motion reading from this phone.'}
          </p>
          {reading?.fixedHeading && status === 'ready' && (
            <p className="text-xs text-light-on-surface-variant">
              Using your selected direction. Set a new direction when you turn.
            </p>
          )}
        </>
      )}
      <details className="rounded-lg bg-white border border-light-outline-variant p-2.5 text-xs text-light-on-surface-variant">
        <summary className="cursor-pointer font-semibold text-light-on-surface">
          Step distance and phone sensors
        </summary>
        <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5 mt-2 pt-2 border-t border-light-outline-variant">
          <dt className="text-light-on-surface-variant">Estimated step</dt>
          <dd className="font-mono text-right text-light-on-surface tabular-nums">{format(reading?.stepLengthMetres, 2)} m</dd>
          <dt className="text-light-on-surface-variant">Last mapped step</dt>
          <dd className="font-mono text-right text-light-on-surface tabular-nums">{format(reading?.lastMappedStepMetres, 2)} m</dd>
          <dt className="text-light-on-surface-variant">Distance walked</dt>
          <dd className="font-mono text-right text-light-on-surface tabular-nums">{format(reading?.walkedMetres, 2)} m</dd>
          <dt className="text-light-on-surface-variant">Map heading</dt>
          <dd className="font-mono text-right text-light-on-surface tabular-nums">{format(reading?.heading, 0)}°</dd>
          <dt className="text-light-on-surface-variant">Phone tilt</dt>
          <dd className="font-mono text-right text-light-on-surface tabular-nums">
            P {format(reading?.pitch, 0)}° · R {format(reading?.roll, 0)}°
          </dd>
          <dt className="text-light-on-surface-variant">Acceleration</dt>
          <dd className="font-mono text-right text-light-on-surface tabular-nums">{axes(reading?.acceleration)} m/s²</dd>
          <dt className="text-light-on-surface-variant">Rotation rate</dt>
          <dd className="font-mono text-right text-light-on-surface tabular-nums">{axes(reading?.rotation)} °/s</dd>
        </dl>
        <label className="flex flex-col gap-1 mt-3 pt-2 border-t border-light-outline-variant">
          <span className="font-semibold text-light-on-surface">Measured phone height (cm, optional)</span>
          <input
            type="number"
            min="0"
            step="any"
            value={height}
            placeholder="Enter your measurement"
            onChange={(e) => {
              const value = e.target.value;
              if (value !== '' && (!Number.isFinite(Number(value)) || Number(value) < 0)) return;
              setHeight(value);
              try {
                localStorage.setItem('indoornav.measuredPhoneHeightCm', value);
              } catch {
                /* Session only. */
              }
            }}
            className="w-full min-h-[38px] px-2.5 rounded-lg bg-light-surface-container-low border border-light-outline-variant text-xs text-light-on-surface"
          />
        </label>
        <small className="block mt-1 text-[11px] text-light-outline">
          Height is a manual reference. The motion sensors measure acceleration and rotation.
        </small>
      </details>
    </div>
  );
}
