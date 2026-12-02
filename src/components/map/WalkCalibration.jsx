import { useState } from 'react';

export default function WalkCalibration({ angle, onAngle, stride, onStride, directions = [] }) {
  const [metres, setMetres] = useState('');
  const [steps, setSteps] = useState('');
  const measured = Number(metres) / Number(steps);
  return (
    <div className="walk-calibration">
      <label>
        Direction you face on the floor plan (0° is up)
        <input
          type="number"
          min="0"
          max="359"
          step="any"
          value={angle ?? ''}
          onChange={(e) =>
            onAngle(e.target.value === '' ? null : Math.max(0, Math.min(359, Number(e.target.value))))
          }
        />
      </label>
      <div className="walk-directions">
        {(directions.length
          ? directions
          : [
              { label: 'Up', angle: 0 },
              { label: 'Right', angle: 90 },
              { label: 'Down', angle: 180 },
              { label: 'Left', angle: 270 },
            ]
        ).map(({ label, angle: degrees }, i) => (
          <button
            type="button"
            key={i}
            aria-pressed={angle === degrees}
            onClick={() => onAngle(degrees)}
          >
            {label}
          </button>
        ))}
      </div>
      <p>
        Stand at the anchor. Hold the phone face up with its top pointing along your first corridor. Keep
        it facing your walking direction through each turn.
      </p>
      <details>
        <summary>Calibrate step length · {stride.toFixed(2)} m</summary>
        <p>Walk a measured distance at your usual indoor pace. Count each footfall.</p>
        <label>
          Measured distance (m)
          <input
            type="number"
            min="0.1"
            step="any"
            value={metres}
            onChange={(e) => setMetres(e.target.value)}
          />
        </label>
        <label>
          Steps taken
          <input
            type="number"
            min="1"
            step="1"
            value={steps}
            onChange={(e) => setSteps(e.target.value)}
          />
        </label>
        <button
          type="button"
          disabled={!(measured >= 0.2 && measured <= 1.5 && Number.isInteger(Number(steps)))}
          onClick={() => onStride(measured)}
        >
          Use measured step length
        </button>
      </details>
    </div>
  );
}
