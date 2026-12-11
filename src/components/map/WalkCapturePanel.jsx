import WalkReadings from './WalkReadings';
import { useWalkingScreen } from '../../lib/useWalkingScreen';
import { useWalkingStepLength } from '../../lib/useWalkingStepLength';
import WalkCalibration from './WalkCalibration';
import { useState, useEffect, useEffectEvent, useRef } from 'react';
import { Footprints, MapPin, Check, X, RotateCcw, RotateCw, Square } from 'lucide-react';
import {
  PositionTracker,
  captureWaypoints,
  applyLinearDriftCorrection,
} from '../../lib/positioning';

const NODE_TYPES = [
  { id: 'junction', label: 'Junction', color: '#33450D', letter: 'J' },
  { id: 'room_door', label: 'Door', color: '#4A5D23', letter: 'D' },
  { id: 'stairs', label: 'Stairs', color: '#A23E1E', letter: 'S' },
  { id: 'lift', label: 'Lift', color: '#52652A', letter: 'L' },
  { id: 'ramp', label: 'Ramp', color: '#45483C', letter: 'R' },
  { id: 'entrance', label: 'Entrance', color: '#BA1A1A', letter: 'E' },
];

export default function WalkCapturePanel({
  active = false,
  startAnchor = null,
  facingAngle = 0,
  onSetFacingAngle,
  pixelsPerMeter,
  calibrated,
  existingNodes = [],
  onCommitPath,
  onCancel,
  onUpdateTrail,
}) {
  // Capture Phase: 'setup' | 'walking' | 'review'
  const [phase, setPhase] = useState('setup');
  const [minimized, setMinimized] = useState(false);

  // Selected node type for newly dropped waypoints
  const [selectedNodeType, setSelectedNodeType] = useState('junction');

  // Telemetry & Sensor Tracking State
  const [stepCount, setStepCount] = useState(0);
  const [currentPos, setCurrentPos] = useState(null);
  const [currentHeading, setCurrentHeading] = useState(0);
  const [reading, setReading] = useState(null);
  const [sensorError, setSensorError] = useState('');
  const [newHeading, setNewHeading] = useState('');
  useWalkingScreen(phase === 'walking' && reading?.status !== 'paused');
  const [trailPoints, setTrailPoints] = useState([]);
  const [waypoints, setWaypoints] = useState([]);
  const [landmarkId, setLandmarkId] = useState('');
  const [stepLengthMeters, setStepLengthMeters] = useWalkingStepLength();

  // Review & Drift Correction State
  const [snapCandidate, setSnapCandidate] = useState(null);
  const [useDriftCorrection, setUseDriftCorrection] = useState(true);
  const [correctedData, setCorrectedData] = useState(null);

  // Reference to PositionTracker instance
  const trackerRef = useRef(null);

  const lastRecordedStep = useRef(0);
  const recording = useRef(false);
  const onPosition = useEffectEvent((state) => {
    setCurrentHeading(state.heading);
    setReading(state);
    if (!recording.current || lastRecordedStep.current === state.stepCount) return;
    lastRecordedStep.current = state.stepCount;
    setStepCount(state.stepCount);
    const point = { x: state.rawX, y: state.rawY };
    setCurrentPos(point);
    setTrailPoints((previous) => [...previous, point]);
  });
  useEffect(() => {
    const tracker = new PositionTracker();
    trackerRef.current = tracker;
    const unsubscribe = tracker.onUpdate((state) => onPosition(state));
    return () => {
      tracker.stop();
      unsubscribe();
      trackerRef.current = null;
    };
  }, []);
  useEffect(() => {
    trackerRef.current?.setPixelsPerMeter(pixelsPerMeter);
    trackerRef.current?.setStepLength(stepLengthMeters);
  }, [pixelsPerMeter, stepLengthMeters]);
  // Sync start anchor to tracker
  useEffect(() => {
    if (startAnchor && trackerRef.current) {
      trackerRef.current.reanchor(startAnchor.x, startAnchor.y);
      setCurrentPos({ x: startAnchor.x, y: startAnchor.y });
      setTrailPoints([{ x: startAnchor.x, y: startAnchor.y }]);
    }
  }, [startAnchor]);

  const reportTrail = useEffectEvent((...args) => onUpdateTrail?.(...args));
  // Sync full capture state (phase, waypoints, trail, drift correction) with parent
  useEffect(() => {
    reportTrail(trailPoints, waypoints, currentPos, currentHeading, {
      phase,
      correctedData,
      snappedEndNode: snapCandidate?.node || null,
      useDriftCorrection,
    });
  }, [
    phase,
    correctedData,
    snapCandidate,
    useDriftCorrection,
    waypoints,
    trailPoints,
    currentPos,
    currentHeading,
  ]);

  // 2. Start Walking Handler
  const handleStartWalking = async () => {
    if (!startAnchor) return;

    const tracker = trackerRef.current;
    const permission = await PositionTracker.requestPermission();
    if (!tracker || tracker !== trackerRef.current) return;
    if (!permission.granted) {
      setSensorError('Allow motion access in your browser settings to start walking.');
      return;
    }
    setSensorError('');
    tracker.reset(startAnchor.x, startAnchor.y, facingAngle);
    lastRecordedStep.current = 0;
    recording.current = true;
    tracker.startWalk(facingAngle);
    // Initialize first waypoint at start anchor
    const firstWp = {
      id: `wp-${Date.now()}-start`,
      x: startAnchor.x,
      y: startAnchor.y,
      type: startAnchor.type || 'junction',
      isAnchor: true,
      trailIndex: 0,
    };

    setWaypoints([firstWp]);
    setTrailPoints([{ x: startAnchor.x, y: startAnchor.y }]);
    setStepCount(0);
    setPhase('walking');

    if (onUpdateTrail) {
      onUpdateTrail([{ x: startAnchor.x, y: startAnchor.y }], [firstWp], startAnchor, facingAngle);
    }
  };

  // 3. Drop Waypoint Handler (Large thumb button)
  const handleDropWaypoint = () => {
    if (!currentPos) return;

    if (navigator.vibrate) {
      navigator.vibrate(40);
    }

    const newWp = {
      id: `wp-${Date.now()}-${waypoints.length + 1}`,
      x: currentPos.x,
      y: currentPos.y,
      type: selectedNodeType,
      trailIndex: trailPoints.length - 1,
    };

    const updatedWps = [...waypoints, newWp];
    setWaypoints(updatedWps);

    if (onUpdateTrail) {
      onUpdateTrail(trailPoints, updatedWps, currentPos, currentHeading);
    }
  };

  // 4. Finish Walking Handler
  function confirmLandmark() {
    const node = existingNodes.find(n => n.id === landmarkId);
    const index = trailPoints.length - 1;
    if (!node || index < 1 || index !== lastRecordedStep.current) return;
    const { correctedTrail, correctedWaypoints } = applyLinearDriftCorrection(startAnchor, node, trailPoints, waypoints);
    const point = { x: node.x, y: node.y };
    const mark = { ...point, id: 'landmark-' + index, type: node.type, verifiedNodeId: node.id, trailIndex: index };
    trackerRef.current.reanchor(node.x, node.y);
    setCurrentPos(point);
    setTrailPoints(correctedTrail);
    setWaypoints([...correctedWaypoints.filter(w => w.trailIndex !== index), mark]);
    setLandmarkId('');
  }

  const handleFinishWalking = () => {
    recording.current = false;
    if (trackerRef.current) {
      trackerRef.current.stop();
    }

    const finalWps = captureWaypoints(trailPoints, waypoints, pixelsPerMeter * 0.18);
    setWaypoints(finalWps);
    const endpoint = trailPoints.at(-1);
    const nearest = existingNodes
      .filter((n) => n.id !== startAnchor.nodeId)
      .map((node) => ({
        node,
        distanceMeters: Math.hypot(node.x - endpoint.x, node.y - endpoint.y) / pixelsPerMeter,
      }))
      .sort((a, b) => a.distanceMeters - b.distanceMeters)[0];
    setSnapCandidate(nearest?.distanceMeters <= 1 ? nearest : null);
    setCorrectedData(
      nearest?.distanceMeters <= 1
        ? applyLinearDriftCorrection(startAnchor, nearest.node, trailPoints, finalWps)
        : null,
    );
    setUseDriftCorrection(false);
    setPhase('review');
  };

  // 5. Commit Path Handler
  const handleCommit = () => {
    const activeWaypoints =
      useDriftCorrection && correctedData ? correctedData.correctedWaypoints : waypoints;

    if (onCommitPath) {
      onCommitPath({
        waypoints: activeWaypoints,
        closeLoop: useDriftCorrection && !!snapCandidate?.isStart,
        snappedEndNode: useDriftCorrection ? snapCandidate?.node : null,
        startAnchor,
      });
    }
  };

  // 6. Simulator Helpers (for desktop / manual testing)
  const handleSimulateStep = () => {
    if (trackerRef.current) {
      trackerRef.current.simulateStep();
    }
  };

  const handleSimulateTurn = (deg) => {
    if (trackerRef.current) {
      trackerRef.current.simulateTurn(deg);
    }
  };

  if (!active) return null;

  const totalDistanceMeters = Math.round((reading?.walkedMetres || 0) * 10) / 10;

  return (
    <div
      id="walk-capture-panel" data-minimized={minimized}
      className="fixed bottom-16 left-1/2 -translate-x-1/2 z-40 max-h-[68dvh] overflow-y-auto w-[94vw] max-w-lg bg-white border border-light-outline-variant rounded-2xl p-4 shadow-xl text-light-on-surface select-none animate-fadeIn"
    >
      {/* Top Telemetry Header */}
      <div className="flex items-center justify-between pb-3 mb-3 border-b border-light-outline-variant text-xs">
        <div className="flex items-center gap-2">
          <div
            className={`p-1.5 rounded-xl ${phase === 'walking' ? 'bg-light-secondary-container text-light-secondary animate-pulse' : 'bg-light-on-primary-container text-light-primary'}`}
          >
            <Footprints size={16} />
          </div>
          <div>
            <div className="font-semibold text-light-on-surface flex items-center gap-1.5">
              <span>Walk-to-Draw Path Capture</span>
              {phase === 'walking' && (
                <span className="px-1.5 py-0.5 rounded bg-light-secondary-container text-light-on-secondary-container text-[10px] font-bold">
                  RECORDING
                </span>
              )}
            </div>
            <div className="text-[11px] text-light-on-surface-variant">
              {phase === 'setup' && '1. Set start position & facing direction'}
              {phase === 'walking' && `${stepCount} steps · ${totalDistanceMeters} m walked`}
              {phase === 'review' && 'Review captured draft path'}
            </div>
          </div>
        </div>

        <button type="button" className="walk-sheet-toggle" aria-expanded={!minimized}
          onClick={() => setMinimized(value => !value)}>{minimized ? 'Show' : 'Minimize'}</button>
        <button
          onClick={onCancel}
          className="p-1.5 rounded-lg text-light-on-surface-variant hover:text-light-on-surface hover:bg-light-surface-container-low transition-colors cursor-pointer"
          title="Cancel walk-to-draw"
        >
          <X size={16} />
        </button>
      </div>

      {/* PHASE 1: SETUP & ANCHOR */}
      {phase === 'setup' && (
        <div className="space-y-3 text-xs">
          {/* Start Anchor Status */}
          <div className="p-3 rounded-xl bg-light-surface-container-low border border-light-outline-variant flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <MapPin size={18} className={startAnchor ? 'text-light-primary' : 'text-light-outline'} />
              <div>
                <div className="font-medium text-light-on-surface">
                  {startAnchor
                    ? `Start Anchor: (${Math.round(startAnchor.x)}, ${Math.round(startAnchor.y)})`
                    : 'Tap canvas to set start anchor'}
                </div>
                <div className="text-[11px] text-light-on-surface-variant">
                  {startAnchor?.label ||
                    (startAnchor ? 'Known starting point' : 'Tap any corridor node, door, or position')}
                </div>
              </div>
            </div>
            {startAnchor && (
              <span className="px-2 py-0.5 rounded bg-light-on-primary-container text-light-primary text-[10px] font-bold">
                Set
              </span>
            )}
          </div>

          {/* Facing Direction Alignment */}
          {startAnchor && (
            <div className="p-3 rounded-xl bg-light-surface-container-low border border-light-outline-variant space-y-2">
              <WalkCalibration
                angle={facingAngle}
                onAngle={onSetFacingAngle}
                stride={stepLengthMeters}
                onStride={setStepLengthMeters}
              />
            </div>
          )}

          {!calibrated && (
            <p role="status" className="text-light-secondary font-medium">
              Use Set scale with a measured distance on this floor before recording a walk.
            </p>
          )}
          {sensorError && <p role="alert" className="text-light-error">{sensorError}</p>}
          {/* Start Button */}
          <button
            disabled={!startAnchor || !calibrated || facingAngle === null}
            onClick={handleStartWalking}
            className={`w-full py-3 rounded-xl font-bold text-sm transition-all flex items-center justify-center gap-2 ${
              startAnchor
                ? 'bg-light-primary hover:bg-light-primary-container text-white cursor-pointer'
                : 'bg-light-surface-container text-light-outline cursor-not-allowed'
            }`}
          >
            <Footprints size={18} />
            <span>Start Walking</span>
          </button>
        </div>
      )}

      {/* PHASE 2: ACTIVE WALKING CAPTURE */}
      {phase === 'walking' && (
        <div className="space-y-3">
          {/* Real-time Telemetry Strip */}
          <div className="grid grid-cols-3 gap-2 text-center text-xs">
            <div className="p-2 rounded-xl bg-light-surface-container-low border border-light-outline-variant">
              <div className="text-[10px] text-light-on-surface-variant uppercase font-medium">Steps</div>
              <div className="text-base font-bold text-light-on-surface font-mono mt-0.5">{stepCount}</div>
            </div>
            <div className="p-2 rounded-xl bg-light-surface-container-low border border-light-outline-variant">
              <div className="text-[10px] text-light-on-surface-variant uppercase font-medium">Distance</div>
              <div className="text-base font-bold text-light-primary font-mono mt-0.5">{totalDistanceMeters} m</div>
            </div>
            <div className="p-2 rounded-xl bg-light-surface-container-low border border-light-outline-variant">
              <div className="text-[10px] text-light-on-surface-variant uppercase font-medium">Heading</div>
              <div className="text-base font-bold text-light-secondary font-mono mt-0.5">
                {Math.round(currentHeading)}°
              </div>
            </div>
          </div>

          <WalkReadings reading={reading} />
          <details open={reading?.status === 'paused' || undefined}>
            <summary>Set walking direction or resume</summary>
            <label>Face the corridor and enter its map direction (0° is up).
              <input className="input-field" type="number" min="0" max="359" value={newHeading}
                placeholder={String(Math.round(currentHeading) % 360)} onChange={e => setNewHeading(e.target.value)} />
            </label>
            <button type="button" className="atlas-primary"
              disabled={newHeading !== '' && (Number(newHeading) < 0 || Number(newHeading) >= 360)}
              onClick={() => trackerRef.current?.startWalk(newHeading === '' ? currentHeading : Number(newHeading))}>
              Continue from this point
            </button>
          </details>
          {/* Quick Inline Node Type Selector */}
          <div>
            <div className="text-[10px] text-text-secondary uppercase font-semibold mb-1.5 flex items-center justify-between">
              <span>Next Waypoint Node Type</span>
              <span>{waypoints.length} Dropped</span>
            </div>
            <div className="grid grid-cols-4 gap-1 bg-slate-50 p-1 rounded-xl border border-border">
              {NODE_TYPES.map((nt) => (
                <button
                  key={nt.id}
                  onClick={() => setSelectedNodeType(nt.id)}
                  style={{
                    backgroundColor: selectedNodeType === nt.id ? `${nt.color}35` : 'transparent',
                    borderColor: selectedNodeType === nt.id ? nt.color : 'transparent',
                    color:
                      selectedNodeType === nt.id
                        ? 'var(--color-text-primary)'
                        : 'var(--color-text-secondary)',
                  }}
                  className="py-1.5 px-2 rounded-lg text-[11px] font-semibold border transition-all cursor-pointer text-center truncate"
                >
                  {nt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Large Thumb-Reachable Drop Waypoint Button */}
          <button
            onClick={handleDropWaypoint}
            disabled={waypoints.some(w => w.verifiedNodeId && w.trailIndex === trailPoints.length - 1)}
            className="w-full py-3.5 rounded-xl bg-light-primary hover:bg-light-primary-container active:scale-98 text-white font-bold text-sm transition-all flex items-center justify-center gap-2 cursor-pointer"
          >
            <MapPin size={18} />
            <span>Drop Waypoint ({NODE_TYPES.find((t) => t.id === selectedNodeType)?.label})</span>
          </button>

          {existingNodes.length > 0 && <details>
            <summary>Check in at a mapped point</summary>
            <label>Stop at the point, then confirm your location.
              <select className="input-field" value={landmarkId} onChange={e => setLandmarkId(e.target.value)}>
                <option value="">Choose the door or junction</option>
                {existingNodes.map(n => <option key={n.id} value={n.id}>
                  {n.label || n.type} ({Math.round(n.x)}, {Math.round(n.y)})
                </option>)}
              </select>
            </label>
            <button type="button" className="atlas-primary" onClick={confirmLandmark} disabled={!landmarkId || !stepCount}>I'm at this point</button>
          </details>}

          {/* Desktop Testing Simulator Controls & Finish Button */}
          <div className="flex items-center gap-2 pt-1">
            {/* Step Simulator Buttons for testing */}
            <div className="flex items-center gap-1 bg-slate-50 p-1 rounded-xl border border-border">
              <button
                onClick={() => handleSimulateTurn(-15)}
                className="p-2 rounded-lg bg-slate-50 hover:bg-slate-100 text-text-secondary cursor-pointer"
                title="Turn Left 15°"
              >
                <RotateCcw size={14} />
              </button>
              <button
                onClick={handleSimulateStep}
                className="px-2.5 py-1.5 rounded-lg bg-light-on-primary-container hover:bg-light-on-primary-container/80 text-light-primary text-xs font-bold cursor-pointer"
                title="Simulate 1 Step Forward"
              >
                +1 Step
              </button>
              <button
                onClick={() => handleSimulateTurn(15)}
                className="p-2 rounded-lg bg-light-surface-container-low hover:bg-light-surface-container text-light-on-surface-variant cursor-pointer"
                title="Turn Right 15°"
              >
                <RotateCw size={14} />
              </button>
            </div>

            {/* Finish Here Button */}
            <button
              disabled={stepCount === 0}
              onClick={handleFinishWalking}
              className="flex-1 py-2.5 px-4 rounded-xl bg-light-secondary hover:bg-light-secondary/90 text-white font-semibold text-xs transition-colors flex items-center justify-center gap-1.5 cursor-pointer ml-auto"
            >
              <Square size={14} />
              <span>Finish Here</span>
            </button>
          </div>
        </div>
      )}

      {/* PHASE 3: REVIEW & COMMIT */}
      {phase === 'review' && (
        <div className="space-y-3 text-xs">
          <label className="block">
            Where did you actually finish?
            <select
              className="input-field"
              value={
                useDriftCorrection ? (snapCandidate?.isStart ? 'start' : snapCandidate?.node.id) : ''
              }
              onChange={(e) => {
                const value = e.target.value;
                const node = value === 'start' ? startAnchor : existingNodes.find((n) => n.id === value);
                if (!node) {
                  setUseDriftCorrection(false);
                  return;
                }
                const last = trailPoints.at(-1);
                setSnapCandidate({
                  node,
                  isStart: value === 'start',
                  distanceMeters: Math.hypot(last.x - node.x, last.y - node.y) / pixelsPerMeter,
                });
                setCorrectedData(applyLinearDriftCorrection(startAnchor, node, trailPoints, waypoints));
                setUseDriftCorrection(true);
              }}
            >
              <option value="">Keep estimated endpoint</option>
              <option value="start">Back at the starting point (A)</option>
              {existingNodes
                .filter((n) => n.id !== startAnchor.nodeId)
                .map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.label || n.type} ({Math.round(n.x)}, {Math.round(n.y)})
                  </option>
                ))}
            </select>
          </label>
          {snapCandidate && (
            <p>
              {useDriftCorrection ? 'Endpoint correction' : 'Nearby anchor'} ·{' '}
              {snapCandidate.distanceMeters.toFixed(2)} m from the estimate.
            </p>
          )}
          {/* Draft Summary Card */}
          <div className="p-3 rounded-xl bg-light-surface-container-low border border-light-outline-variant flex items-center justify-between">
            <div>
              <div className="font-semibold text-light-on-surface">
                {waypoints.length} Nodes · {Math.max(0, waypoints.length - 1)} Edges
              </div>
              <div className="text-[11px] text-light-on-surface-variant mt-0.5">
                Total Path Length: ~{totalDistanceMeters} metres
              </div>
            </div>
            <div className="text-[10px] text-light-on-surface-variant text-right font-mono">
              {useDriftCorrection ? 'Corrected (Pinned)' : 'Raw Dead-Reckoned'}
            </div>
          </div>

          {/* Action Buttons: Commit or Discard */}
          <div className="flex items-center gap-2 pt-1">
            <button
              onClick={handleCommit}
              className="flex-1 py-3 rounded-xl bg-light-primary hover:bg-light-primary-container text-white font-bold text-sm transition-colors flex items-center justify-center gap-2 cursor-pointer"
            >
              <Check size={16} />
              <span>Commit to Map</span>
            </button>
            <button
              onClick={onCancel}
              className="py-3 px-4 rounded-xl bg-light-surface-container-low hover:bg-light-surface-container text-light-on-surface-variant hover:text-light-on-surface font-semibold text-xs transition-colors cursor-pointer"
            >
              Discard
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
