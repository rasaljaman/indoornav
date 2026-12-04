import WalkReadings from './WalkReadings';
import { useWalkingStepLength } from '../../lib/useWalkingStepLength';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { PositionTracker } from '../../lib/positioning';

export default function PhoneMotionCheck({ mapUrl }) {
  const session = useRef(null);
  const [stride] = useWalkingStepLength();
  const [phase, setPhase] = useState('idle');
  const [reading, setReading] = useState(null);
  useEffect(() => () => {
    clearTimeout(session.current?.timer);
    session.current?.tracker.stop();
    session.current = null;
  }, []);

  async function start() {
    const tracker = new PositionTracker({ stepLengthMeters: stride });
    const run = { tracker };
    session.current = run;
    setReading(null);
    setPhase('permission');
    const { granted } = await PositionTracker.requestPermission();
    if (session.current !== run) return;
    if (!granted) {
      setPhase('denied');
      return;
    }
    tracker.reset();
    const unsubscribe = tracker.onUpdate(state => {
      setReading(state);
      if (state.status === 'paused') finish('paused');
    });
    function finish(result) {
      clearTimeout(run.timer);
      unsubscribe();
      tracker.stop();
      setPhase(result);
    }
    setPhase('walking');
    tracker.startWalk(0);
    run.timer = setTimeout(() => {
      tracker.notifyUpdate();
      finish('done');
    }, 10000);
  }

  const busy = phase === 'permission' || phase === 'walking';
  return <main className="atlas motion-check">
    <h1>Test phone motion</h1>
    <p>Tap the button, hold your phone and walk normally for 10 seconds with this screen open.</p>
    <button className="atlas-primary" disabled={busy} onClick={start}>
      {phase === 'walking' ? 'Measuring for 10 seconds…' : phase === 'permission' ? 'Requesting access…' : 'Test phone motion'}
    </button>
    {reading && <p className="walking-readings">{reading.samples} readings · {reading.stepCount} steps{reading.source && ' · ' + reading.source}</p>}
    <p role="status">{phase === 'paused' ? 'The screen was hidden. Start the test again.' :
      phase === 'denied' || (phase === 'done' && !reading?.samples && reading?.sensorError === 'NotAllowedError')
        ? 'Motion access is unavailable. Open this page directly in Chrome and allow motion sensors in site settings.' :
      phase === 'done' ? reading?.stepCount ? 'This phone detected walking. Open the map and select your starting point and direction.' :
        reading?.samples ? (reading.peakAcceleration < 0.1
          ? 'Readings arrived, but the phone reported almost no change in acceleration during the walk.'
          : 'The phone reported motion, but the step detector did not recognise a footfall.') :
          'No motion readings reached this page. Check motion access in Chrome site settings and try again.' : ''}</p>
    {reading && <WalkReadings reading={reading} detailsOnly />}
    <Link to={mapUrl}>Open visitor map</Link>
  </main>;
}
