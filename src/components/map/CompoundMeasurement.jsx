import { useEffect, useRef, useState } from 'react';
import { Footprints, Image as ImageIcon, Ruler, Undo2, ArrowLeft } from 'lucide-react';
import { PositionTracker } from '../../lib/positioning';
import { GpsPdrFusion } from '../../lib/gpsFusion';
import { measureBoundary, computeTracedBoundary } from '../../lib/compoundBoundary';
import { useWalkingStepLength } from '../../lib/useWalkingStepLength';
import { useWalkingScreen } from '../../lib/useWalkingScreen';

const origin = { x: 0, y: 0, metres: 0 };
const metres = (value) => value.toFixed(1) + ' m';

export default function CompoundMeasurement({ busy, initialMode = 'choose' }) {
  const [mode, setMode] = useState(initialMode); // 'choose' | 'manual' | 'setup' | 'walking' | 'trace' | 'review'
  const [stride, setStride] = useWalkingStepLength();
  const [corners, setCorners] = useState([origin]);
  const [reading, setReading] = useState(null);
  const [fused, setFused] = useState(null);
  const [gpsInfo, setGpsInfo] = useState({ fixes: 0, accuracy: null, error: '' });
  const [result, setResult] = useState(null);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState('');

  // Trace-from-map-image state
  const [traceImg, setTraceImg] = useState(null); // { url, width, height }
  const [scalePts, setScalePts] = useState([]);
  const [scaleMeters, setScaleMeters] = useState('100');
  const [traceStage, setTraceStage] = useState('scale'); // 'scale' | 'corners'
  const [traceCorners, setTraceCorners] = useState([]);
  const traceSvgRef = useRef(null);
  const traceGroupRef = useRef(null);

  const tracker = useRef(null);
  const fusionRef = useRef(new GpsPdrFusion());
  const geoWatch = useRef(null);
  const bearingListener = useRef(null);

  useWalkingScreen(mode === 'walking' && reading?.status !== 'paused');

  function stopSensors() {
    tracker.current?.stop();
    tracker.current = null;
    if (geoWatch.current !== null && typeof navigator !== 'undefined' && navigator.geolocation) {
      navigator.geolocation.clearWatch(geoWatch.current);
      geoWatch.current = null;
    }
    if (bearingListener.current && typeof window !== 'undefined') {
      window.removeEventListener('deviceorientationabsolute', bearingListener.current);
      bearingListener.current = null;
    }
  }

  useEffect(() => () => {
    stopSensors();
    if (traceImg?.url) URL.revokeObjectURL(traceImg.url);
  }, []);

  function reset(nextMode) {
    stopSensors();
    fusionRef.current.reset(0);
    setStarting(false);
    setCorners([origin]);
    setReading(null);
    setFused(null);
    setGpsInfo({ fixes: 0, accuracy: null, error: '' });
    setResult(null);
    setError('');
    setScalePts([]);
    setTraceCorners([]);
    setTraceStage('scale');
    setMode(nextMode);
  }

  function handleTraceImageChange(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (traceImg?.url) URL.revokeObjectURL(traceImg.url);
    const url = URL.createObjectURL(file);
    const img = new window.Image();
    img.onload = () => {
      setTraceImg({ url, width: img.naturalWidth || 1000, height: img.naturalHeight || 800 });
      setScalePts([]);
      setTraceCorners([]);
      setTraceStage('scale');
      setError('');
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      setError('Could not load that image file.');
    };
    img.src = url;
  }

  function handleTraceSvgClick(e) {
    const targetEl = traceGroupRef.current || traceSvgRef.current;
    if (!targetEl || !traceImg) return;
    const ctm = targetEl.getScreenCTM();
    let x, y;
    if (ctm) {
      const pt = new DOMPoint(e.clientX, e.clientY).matrixTransform(ctm.inverse());
      x = pt.x;
      y = pt.y;
    } else {
      const rect = targetEl.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      x = ((e.clientX - rect.left) / rect.width) * traceImg.width;
      y = ((e.clientY - rect.top) / rect.height) * traceImg.height;
    }
    if (x < 0 || x > traceImg.width || y < 0 || y > traceImg.height) return;
    setError('');
    if (traceStage === 'scale') {
      setScalePts((prev) => (prev.length >= 2 ? [{ x, y }] : [...prev, { x, y }]));
    } else if (traceStage === 'corners') {
      setTraceCorners((prev) => [...prev, { x, y }]);
    }
  }

  const scalePx =
    scalePts.length === 2
      ? Math.hypot(scalePts[1].x - scalePts[0].x, scalePts[1].y - scalePts[0].y)
      : 0;
  const parsedScaleMeters = parseFloat(scaleMeters);
  const tracePpm =
    scalePx > 1 && parsedScaleMeters > 0 ? scalePx / parsedScaleMeters : 0;

  function finishTrace() {
    try {
      const boundary = computeTracedBoundary(traceCorners, tracePpm);
      setError('');
      setResult(boundary);
      setMode('review');
    } catch (err) {
      setError(err.message);
    }
  }

  async function start() {
    const walk = new PositionTracker({ pixelsPerMeter: 1, stepLengthMeters: stride });
    tracker.current = walk;
    fusionRef.current.reset(0);
    setStarting(true);
    setError('');
    try {
      const permission = await PositionTracker.requestPermission();
      if (tracker.current !== walk) return;
      if (!permission.granted) {
        throw Error('Allow motion access on your phone, or enter the dimensions manually.');
      }

      const onAbsBearing = (e) => {
        if (Number.isFinite(e.alpha)) {
          fusionRef.current.setBearing((360 - e.alpha) % 360);
          window.removeEventListener('deviceorientationabsolute', onAbsBearing);
          bearingListener.current = null;
        }
      };
      bearingListener.current = onAbsBearing;
      window.addEventListener('deviceorientationabsolute', onAbsBearing);

      if (typeof navigator !== 'undefined' && navigator.geolocation) {
        geoWatch.current = navigator.geolocation.watchPosition(
          (pos) => {
            if (tracker.current !== walk) return;
            const next = fusionRef.current.addGpsFix(pos.coords);
            setGpsInfo({
              fixes: fusionRef.current.gpsFixes,
              accuracy: pos.coords.accuracy,
              error: '',
            });
            if (next) setFused({ ...next });
          },
          (err) => {
            if (tracker.current !== walk) return;
            setGpsInfo((prev) => ({ ...prev, error: err.message || 'Location unavailable' }));
          },
          { enableHighAccuracy: true, maximumAge: 0, timeout: 10000 },
        );
      }

      walk.onUpdate((r) => {
        setReading(r);
        const next = fusionRef.current.updatePdr(r.rawX, r.rawY, r.walkedMetres);
        setFused({ ...next });
      });
      walk.reset(0, 0, 0);
      walk.startWalk(0);
      setMode('walking');
    } catch (err) {
      if (tracker.current === walk) {
        stopSensors();
        setError(err.message);
      }
    } finally {
      if (tracker.current === walk) setStarting(false);
    }
  }

  const current = fused || (reading && { x: reading.rawX, y: reading.rawY, metres: reading.walkedMetres });
  const sensorsReady = reading?.status === 'ready' || gpsInfo.fixes > 0;
  const canMark = sensorsReady && !reading?.fixedHeading && current && current.metres > corners.at(-1).metres;
  const canFinish =
    sensorsReady &&
    !reading?.fixedHeading &&
    ((corners.length >= 3 && current && current.metres > corners.at(-1).metres) || corners.length >= 4);

  function finish() {
    try {
      const hasTrailingLeg = current && current.metres > corners.at(-1).metres;
      const boundary = hasTrailingLeg
        ? measureBoundary(corners, current)
        : measureBoundary(corners.slice(0, -1), corners.at(-1));
      stopSensors();
      setError('');
      setResult(boundary);
      setMode('review');
    } catch (err) {
      setError(err.message);
    }
  }

  const chooseCards = (
    <div className="flex flex-col gap-2.5">
      <button
        type="button"
        onClick={() => reset('manual')}
        className="p-3.5 rounded-xl bg-light-surface-container-low border border-light-outline-variant hover:border-light-primary flex items-center gap-3.5 text-left transition-colors cursor-pointer"
      >
        <span className="w-11 h-11 rounded-lg bg-white border border-light-outline-variant flex items-center justify-center text-light-primary shrink-0">
          <Ruler size={20} />
        </span>
        <div>
          <div className="font-label text-sm font-semibold text-light-on-surface">
            1. Enter dimensions manually
          </div>
          <div className="font-body text-xs text-light-on-surface-variant">
            Set exact site width &amp; depth in metres
          </div>
        </div>
      </button>

      <button
        type="button"
        onClick={() => reset('setup')}
        className="p-3.5 rounded-xl bg-light-surface-container-low border border-light-outline-variant hover:border-light-primary flex items-center gap-3.5 text-left transition-colors cursor-pointer"
      >
        <span className="w-11 h-11 rounded-lg bg-white border border-light-outline-variant flex items-center justify-center text-light-secondary shrink-0">
          <Footprints size={20} />
        </span>
        <div>
          <div className="font-label text-sm font-semibold text-light-on-surface">
            2. Walk to measure
          </div>
          <div className="font-body text-xs text-light-on-surface-variant">
            GPS + Motion fusion with live straight-line preview
          </div>
        </div>
      </button>

      <button
        type="button"
        onClick={() => reset('trace')}
        className="p-3.5 rounded-xl bg-light-surface-container-low border border-light-outline-variant hover:border-light-primary flex items-center gap-3.5 text-left transition-colors cursor-pointer"
      >
        <span className="w-11 h-11 rounded-lg bg-white border border-light-outline-variant flex items-center justify-center text-light-primary shrink-0">
          <ImageIcon size={20} />
        </span>
        <div>
          <div className="font-label text-sm font-semibold text-light-on-surface">
            3. Trace from map image
          </div>
          <div className="font-body text-xs text-light-on-surface-variant">
            Upload screenshot, 2-point scale calibration, click corners
          </div>
        </div>
      </button>
    </div>
  );

  return (
    <div className="flex flex-col gap-3">
      {mode === 'choose' && chooseCards}

      {mode === 'manual' && (
        <div className="flex flex-col gap-3">
          <button
            type="button"
            onClick={() => reset('choose')}
            className="inline-flex items-center gap-1 self-start text-xs font-semibold text-light-primary hover:underline cursor-pointer"
          >
            <ArrowLeft size={14} /> Other measurement methods
          </button>
          <div className="grid grid-cols-2 gap-3">
            <label className="flex flex-col gap-1">
              <span className="font-label text-xs font-semibold text-light-on-surface">Width (m)</span>
              <input
                type="number"
                name="width"
                min="10"
                max="20000"
                defaultValue="200"
                required
                className="w-full min-h-[44px] px-3 rounded-xl bg-white border border-light-outline-variant font-mono text-sm"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-label text-xs font-semibold text-light-on-surface">Depth (m)</span>
              <input
                type="number"
                name="height"
                min="10"
                max="20000"
                defaultValue="150"
                required
                className="w-full min-h-[44px] px-3 rounded-xl bg-white border border-light-outline-variant font-mono text-sm"
              />
            </label>
          </div>
        </div>
      )}

      {mode !== 'choose' && mode !== 'manual' && (
        <button
          type="button"
          disabled={busy}
          onClick={() => reset('choose')}
          className="inline-flex items-center gap-1 self-start text-xs font-semibold text-light-primary hover:underline cursor-pointer"
        >
          <ArrowLeft size={14} /> Change method
        </button>
      )}

      {mode === 'setup' && (
        <div className="flex flex-col gap-3 rounded-xl bg-light-surface-container-low border border-light-outline-variant p-3.5">
          <p className="text-xs text-light-on-surface-variant leading-relaxed">
            Stand at the first corner. Point the top of your phone along the first side—this direction will be up on your site map.
          </p>
          <label className="flex flex-col gap-1">
            <span className="font-label text-xs font-semibold text-light-on-surface">Length of one step (m)</span>
            <select
              value={stride}
              onChange={(e) => setStride(Number(e.target.value))}
              className="w-full min-h-[42px] px-3 rounded-xl bg-white border border-light-outline-variant font-mono text-xs"
            >
              {[...new Set([stride, ...Array.from({ length: 27 }, (_, i) => (20 + i * 5) / 100)])]
                .sort((a, b) => a - b)
                .map((v) => (
                  <option key={v} value={v}>
                    {v.toFixed(2)} m
                  </option>
                ))}
            </select>
          </label>
          <button
            type="button"
            disabled={starting}
            onClick={start}
            className="w-full min-h-[44px] rounded-xl bg-light-primary text-white hover:bg-light-primary-container font-label text-sm font-semibold disabled:opacity-60 cursor-pointer"
          >
            {starting ? 'Checking sensors…' : 'Start at corner 1'}
          </button>
        </div>
      )}

      {mode === 'walking' && (() => {
        const previewPts = current ? [...corners, current] : corners;
        const xs = previewPts.map((p) => p.x);
        const ys = previewPts.map((p) => p.y);
        const minX = Math.min(...xs);
        const minY = Math.min(...ys);
        const span = Math.max(4, Math.max(...xs) - minX, Math.max(...ys) - minY);
        const pad = span * 0.15;
        const r = span * 0.025;
        return (
          <div className="flex flex-col gap-2.5 rounded-xl bg-light-surface-container-low border border-light-outline-variant p-3.5">
            <strong className="font-mono text-xs text-light-on-surface tabular-nums">
              {metres(current?.metres || 0)} walked · {corners.length} corners marked
            </strong>
            <p role="status" className="text-xs font-medium text-light-primary">
              {gpsInfo.fixes > 0 && gpsInfo.accuracy !== null
                ? `GPS + Motion active (±${Math.round(gpsInfo.accuracy)} m)`
                : gpsInfo.error
                  ? 'Motion sensors only — enable Location for higher outdoor accuracy.'
                  : 'Acquiring GPS lock alongside motion sensors…'}
            </p>
            <p className="text-xs text-light-on-surface-variant">
              {corners.length >= 3
                ? 'Tap at each new corner. When back at corner 1, tap Finish at corner 1 (do not mark corner 1 again).'
                : 'Tap at each corner to drop a point. Straight border lines connect each corner in order.'}
            </p>
            <svg
              aria-label="Live site border preview"
              role="img"
              viewBox={`${minX - pad} ${minY - pad} ${span + pad * 2} ${span + pad * 2}`}
              className="w-full h-44 rounded-xl bg-[#F4F4F1] border border-light-outline-variant"
            >
              {corners.length >= 2 && (
                <polyline
                  points={corners.map((p) => `${p.x},${p.y}`).join(' ')}
                  fill="none"
                  stroke="#33450D"
                  strokeWidth="2.5"
                  strokeLinejoin="round"
                  vectorEffect="non-scaling-stroke"
                />
              )}
              {current && (
                <line
                  x1={corners.at(-1).x}
                  y1={corners.at(-1).y}
                  x2={current.x}
                  y2={current.y}
                  stroke="#4A5D23"
                  strokeWidth="2"
                  strokeDasharray="5 4"
                  vectorEffect="non-scaling-stroke"
                />
              )}
              {corners.length >= 3 && current && (
                <line
                  x1={current.x}
                  y1={current.y}
                  x2={corners[0].x}
                  y2={corners[0].y}
                  stroke="#76786B"
                  strokeWidth="1.5"
                  strokeDasharray="3 4"
                  vectorEffect="non-scaling-stroke"
                />
              )}
              {corners.map((p, i) => (
                <circle key={i} cx={p.x} cy={p.y} r={i === 0 ? r * 1.3 : r} fill={i === 0 ? '#A23E1E' : '#33450D'} />
              ))}
              {current && <circle cx={current.x} cy={current.y} r={r * 0.9} fill="#D1603D" />}
            </svg>
            {reading?.status === 'paused' ? (
              <p role="status" className="text-xs text-light-error">
                The walk was interrupted. Restart at corner 1.
              </p>
            ) : (
              reading?.status === 'missing' &&
              gpsInfo.fixes === 0 && (
                <p role="status" className="text-xs text-light-secondary">
                  Waiting for motion and direction readings. Check your phone’s sensor permissions.
                </p>
              )
            )}
            {reading?.fixedHeading && (
              <p role="status" className="text-xs text-light-on-surface-variant">
                Waiting for a direction sensor to register your turns.
              </p>
            )}
            <div className="flex flex-col gap-2">
              <button
                type="button"
                disabled={!canMark}
                onClick={() => {
                  setCorners([...corners, current]);
                  setError('');
                }}
                className="w-full min-h-[44px] rounded-xl bg-light-primary text-white text-sm font-semibold disabled:opacity-45 cursor-pointer"
              >
                Mark corner {corners.length + 1}
              </button>
              <button
                type="button"
                disabled={!canFinish}
                onClick={finish}
                className="w-full min-h-[42px] rounded-xl bg-white border border-light-outline-variant text-sm font-semibold text-light-on-surface disabled:opacity-45 cursor-pointer"
              >
                Finish at corner 1
              </button>
              {corners.length > 1 && (
                <button
                  type="button"
                  onClick={() => {
                    setCorners(corners.slice(0, -1));
                    setError('');
                  }}
                  className="w-full min-h-[38px] rounded-xl bg-white border border-light-outline-variant text-xs font-semibold text-light-on-surface-variant cursor-pointer"
                >
                  Undo last corner
                </button>
              )}
            </div>
          </div>
        );
      })()}

      {mode === 'trace' && (
        <div className="flex flex-col gap-2.5 rounded-xl bg-light-surface-container-low border border-light-outline-variant p-3.5">
          <p className="text-xs text-light-on-surface-variant">
            Upload a Google Maps screenshot or site plan, calibrate one known distance, then tap each corner of your site in order.
          </p>
          <label className="flex flex-col gap-1">
            <span className="font-label text-xs font-semibold text-light-on-surface">Reference map image</span>
            <input
              type="file"
              accept="image/*"
              onChange={handleTraceImageChange}
              className="text-xs file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:bg-light-primary file:text-white file:text-xs file:font-semibold cursor-pointer"
            />
          </label>
          {traceImg && (
            <>
              <div className="flex flex-wrap items-end gap-2">
                <label className="flex flex-col gap-1 flex-1 min-w-[120px]">
                  <span className="font-label text-xs font-semibold text-light-on-surface">Known distance (m)</span>
                  <input
                    type="number"
                    min="1"
                    step="any"
                    value={scaleMeters}
                    onChange={(e) => setScaleMeters(e.target.value)}
                    className="w-full min-h-[40px] px-3 rounded-xl bg-white border border-light-outline-variant font-mono text-xs"
                  />
                </label>
                {traceStage === 'scale' ? (
                  <button
                    type="button"
                    disabled={!(tracePpm > 0)}
                    onClick={() => {
                      setTraceStage('corners');
                      setError('');
                    }}
                    className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 rounded-xl bg-light-primary text-white text-xs font-semibold disabled:opacity-45 cursor-pointer"
                  >
                    <Ruler size={15} /> {tracePpm > 0 ? 'Set scale & trace corners' : 'Tap 2 scale points'}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setTraceStage('scale')}
                    className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 rounded-xl bg-white border border-light-outline-variant text-xs font-semibold text-light-on-surface cursor-pointer"
                  >
                    <Ruler size={15} /> Redo scale
                  </button>
                )}
              </div>
              <p role="status" className="text-xs font-medium text-light-on-surface">
                {traceStage === 'scale'
                  ? `Step 1: Tap 2 points on the image that are ${scaleMeters || '?'} m apart (${scalePts.length}/2 selected).`
                  : `Step 2: Tap each corner of the site boundary in order (${traceCorners.length} corners marked).`}
              </p>
              <svg
                ref={traceSvgRef}
                onClick={handleTraceSvgClick}
                viewBox={`0 0 ${traceImg.width} ${traceImg.height}`}
                style={{
                  width: '100%',
                  height: 'auto',
                  display: 'block',
                  borderRadius: '12px',
                  border: '1px solid #C6C8B8',
                  cursor: 'crosshair',
                  touchAction: 'manipulation',
                  background: '#F4F4F1',
                }}
              >
                <g ref={traceGroupRef}>
                  <image href={traceImg.url} x="0" y="0" width={traceImg.width} height={traceImg.height} />
                  {scalePts.length === 2 && (
                    <line
                      x1={scalePts[0].x}
                      y1={scalePts[0].y}
                      x2={scalePts[1].x}
                      y2={scalePts[1].y}
                      stroke="#D1603D"
                      strokeWidth="3"
                      vectorEffect="non-scaling-stroke"
                    />
                  )}
                  {scalePts.map((p, i) => (
                    <circle
                      key={`sc-${i}`}
                      cx={p.x}
                      cy={p.y}
                      r={Math.max(4, traceImg.width * 0.007)}
                      fill="#D1603D"
                      stroke="#fff"
                      strokeWidth="2"
                      vectorEffect="non-scaling-stroke"
                    />
                  ))}
                  {traceCorners.length >= 2 && (
                    <polyline
                      points={traceCorners.map((p) => `${p.x},${p.y}`).join(' ')}
                      fill="none"
                      stroke="#33450D"
                      strokeWidth="3"
                      vectorEffect="non-scaling-stroke"
                    />
                  )}
                  {traceCorners.length >= 3 && (
                    <line
                      x1={traceCorners.at(-1).x}
                      y1={traceCorners.at(-1).y}
                      x2={traceCorners[0].x}
                      y2={traceCorners[0].y}
                      stroke="#33450D"
                      strokeWidth="2"
                      strokeDasharray="6 4"
                      vectorEffect="non-scaling-stroke"
                    />
                  )}
                  {traceCorners.map((p, i) => (
                    <circle
                      key={`tc-${i}`}
                      cx={p.x}
                      cy={p.y}
                      r={Math.max(4.5, traceImg.width * 0.008)}
                      fill={i === 0 ? '#A23E1E' : '#33450D'}
                      stroke="#fff"
                      strokeWidth="2"
                      vectorEffect="non-scaling-stroke"
                    />
                  ))}
                </g>
              </svg>
              {traceStage === 'corners' && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={!traceCorners.length}
                    onClick={() => setTraceCorners((prev) => prev.slice(0, -1))}
                    className="inline-flex items-center gap-1 min-h-[40px] px-3 rounded-xl bg-white border border-light-outline-variant text-xs font-semibold disabled:opacity-45 cursor-pointer"
                  >
                    <Undo2 size={14} /> Undo corner
                  </button>
                  <button
                    type="button"
                    disabled={traceCorners.length < 3}
                    onClick={finishTrace}
                    className="flex-1 min-h-[40px] px-3 rounded-xl bg-light-primary text-white text-xs font-semibold disabled:opacity-45 cursor-pointer"
                  >
                    Finish boundary ({traceCorners.length})
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {mode === 'review' && result && (
        <div className="flex flex-col gap-2.5 rounded-xl bg-light-surface-container-low border border-light-outline-variant p-3.5">
          <strong className="font-mono text-xs text-light-on-surface tabular-nums">
            Estimated boundary · {metres(result.perimeter)}
          </strong>
          <svg
            aria-label="Measured site outline"
            role="img"
            viewBox={[-1, -1, result.width + 2, result.depth + 2].join(' ')}
            className="w-full h-36 rounded-xl bg-white border border-light-outline-variant"
          >
            <polygon
              points={result.points.join(' ')}
              fill="#E2E4D4"
              stroke="#33450D"
              strokeWidth="2"
              vectorEffect="non-scaling-stroke"
            />
          </svg>
          <p className="font-mono text-xs text-light-on-surface-variant tabular-nums">
            {metres(result.width)} wide × {metres(result.depth)} deep · {result.area.toFixed(1)} m²
          </p>
          <details className="text-xs">
            <summary className="cursor-pointer font-semibold text-light-on-surface">
              Side lengths · {result.sides.length} sides
            </summary>
            <ol className="mt-1.5 pl-4 list-decimal space-y-0.5 font-mono text-[11px] text-light-on-surface-variant">
              {result.sides.map((side, i) => (
                <li key={i}>
                  Corner {i + 1} to {((i + 1) % result.sides.length) + 1} · {metres(side)}
                </li>
              ))}
            </ol>
          </details>
          <input type="hidden" name="boundary" value={JSON.stringify(result.points)} />
          <input type="hidden" name="width" value={Math.max(10, Math.ceil(result.width))} />
          <input type="hidden" name="height" value={Math.max(10, Math.ceil(result.depth))} />
        </div>
      )}

      {error && (
        <p role="alert" className="rounded-xl bg-light-error-container text-light-on-error-container px-3 py-2 text-xs font-medium">
          {error}
        </p>
      )}

      {(mode === 'walking' || mode === 'review') && (
        <button
          type="button"
          disabled={busy}
          onClick={() => reset('setup')}
          className="w-full min-h-[38px] rounded-xl bg-white border border-light-outline-variant text-xs font-semibold text-light-on-surface cursor-pointer"
        >
          Restart walk measurement
        </button>
      )}

      {(mode === 'manual' || mode === 'review') && (
        <button
          type="submit"
          disabled={busy}
          className="w-full min-h-[46px] rounded-xl bg-light-primary text-white hover:bg-light-primary-container font-label text-sm font-semibold disabled:opacity-60 cursor-pointer"
        >
          {busy ? 'Creating site…' : 'Create site'}
        </button>
      )}
    </div>
  );
}
