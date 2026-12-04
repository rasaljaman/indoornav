import { useState } from 'react';
import { trackingMessages } from '../../lib/positioning';

const format = (value, digits = 1) => Number.isFinite(value) ? value.toFixed(digits) : '—';
const axes = vector => ['x','y','z'].map(axis => axis.toUpperCase() + ' ' + format(vector?.[axis])).join(' · ');

export default function WalkReadings({ reading, detailsOnly = false }) {
  const [height, setHeight] = useState(() => {
    try { return localStorage.getItem('indoornav.measuredPhoneHeightCm') || ''; }
    catch { return ''; }
  });
  const status = reading?.status || 'waiting';
  return <>
    {!detailsOnly && <>
      <p role="status">{status === 'missing' && reading?.sensorError === 'NotAllowedError'
        ? 'Motion access is blocked. Allow motion sensors in your browser settings, then start again.'
        : trackingMessages[status]} · {reading?.stepCount || 0} steps</p>
      <p className="walking-readings">{reading?.samples
        ? `${reading.source} · ${reading.samples} readings · ${format(reading.mappedMetres)} m along the map since alignment`
        : 'Waiting for the first motion reading from this phone.'}</p>
      {reading?.fixedHeading && status === 'ready' && <p>Using your selected direction. Set a new direction when you turn.</p>}
    </>}
    <details className="motion-details">
      <summary>Step distance and phone sensors</summary>
      <dl>
        <dt>Estimated distance per step</dt><dd>{format(reading?.stepLengthMetres,2)} m</dd>
        <dt>Last step on the map</dt><dd>{format(reading?.lastMappedStepMetres,2)} m</dd>
        <dt>Estimated distance walked</dt><dd>{format(reading?.walkedMetres,2)} m</dd>
        <dt>Map heading (0° is up)</dt><dd>{format(reading?.heading,0)}°</dd>
        <dt>Phone tilt</dt><dd>Pitch {format(reading?.pitch,0)}° · Roll {format(reading?.roll,0)}°</dd>
        <dt>Acceleration {reading?.includesGravity && '(including gravity)'}</dt><dd>{axes(reading?.acceleration)} m/s²</dd>
        <dt>Rotation rate</dt><dd>{axes(reading?.rotation)} °/s</dd>
      </dl>
      <label>Measured phone height above the floor (cm, optional)
        <input type="number" min="0" step="any" value={height} placeholder="Enter your measurement"
          onChange={e => {
            const value = e.target.value;
            if (value !== '' && (!Number.isFinite(Number(value)) || Number(value) < 0)) return;
            setHeight(value);
            try { localStorage.setItem('indoornav.measuredPhoneHeightCm', value); } catch { /* Session only. */ }
          }} />
      </label>
      <small>Height is a manual reference. The motion sensors measure acceleration and rotation.</small>
    </details>
  </>;
}
