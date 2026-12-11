import WalkReadings from './WalkReadings';
import { useWalkingStepLength } from '../../lib/useWalkingStepLength';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Footprints } from 'lucide-react';
import { BrandLogo } from '../ui/BrandMark';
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
    const unsubscribe = tracker.onUpdate((state) => {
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
  const statusText = phase === 'paused'
    ? 'The screen was hidden. Start the test again.'
    : phase === 'denied' || (phase === 'done' && !reading?.samples && reading?.sensorError === 'NotAllowedError')
      ? 'Motion access is unavailable. Open this page directly in Chrome and allow motion sensors in site settings.'
      : phase === 'done'
        ? reading?.stepCount
          ? 'This phone detected walking. Open the map and select your starting point and direction.'
          : reading?.samples
            ? reading.peakAcceleration < 0.1
              ? 'Readings arrived, but the phone reported almost no change in acceleration during the walk.'
              : 'The phone reported motion, but the step detector did not recognise a footfall.'
            : 'No motion readings reached this page. Check motion access in Chrome site settings and try again.'
        : '';

  return (
    <div className="min-h-screen bg-light-surface text-light-on-surface font-body px-4 py-6">
      <div className="max-w-md mx-auto flex flex-col gap-5">
        <header className="flex items-center justify-between">
          <Link to="/" className="flex items-center gap-2 min-h-[44px]" aria-label="IndoorNav Home">
            <BrandLogo className="w-7 h-8 text-light-primary shrink-0" />
            <span className="font-headline text-[20px] font-semibold tracking-tight">IndoorNav</span>
          </Link>
          <Link
            to={mapUrl}
            className="inline-flex items-center gap-1.5 min-h-[40px] px-3 rounded-full bg-white border border-light-outline-variant text-xs font-semibold text-light-primary hover:bg-light-surface-container-low"
          >
            <ArrowLeft size={15} /> Back to map
          </Link>
        </header>

        <section className="rounded-2xl bg-white border border-light-outline-variant p-5 flex flex-col gap-4 shadow-sm">
          <div className="flex items-center gap-3">
            <span className="w-10 h-10 rounded-xl bg-light-secondary-container text-light-on-secondary-container flex items-center justify-center shrink-0">
              <Footprints size={20} />
            </span>
            <div>
              <h1 className="font-headline text-xl font-bold text-light-on-surface">Test phone motion</h1>
              <p className="text-xs text-light-on-surface-variant">Dead-reckoning step &amp; heading check</p>
            </div>
          </div>

          <p className="text-sm text-light-on-surface-variant leading-relaxed">
            Tap the button below, hold your phone normally, and walk for 10 seconds with this screen open.
          </p>

          <button
            type="button"
            disabled={busy}
            onClick={start}
            className="w-full min-h-[48px] rounded-xl bg-light-primary text-light-on-primary hover:bg-light-primary-container font-label text-sm font-semibold transition-colors disabled:opacity-60 cursor-pointer"
          >
            {phase === 'walking'
              ? 'Measuring for 10 seconds…'
              : phase === 'permission'
                ? 'Requesting sensor access…'
                : 'Test phone motion'}
          </button>

          {reading && (
            <div className="rounded-xl bg-light-surface-container-low border border-light-outline-variant px-3.5 py-2.5 font-mono text-xs text-light-on-surface tabular-nums">
              {reading.samples} readings · {reading.stepCount} steps
              {reading.source ? ` · ${reading.source}` : ''}
            </div>
          )}

          {statusText && (
            <p role="status" className="rounded-xl bg-light-surface-container border border-light-outline-variant px-3.5 py-2.5 text-sm text-light-on-surface">
              {statusText}
            </p>
          )}

          {reading && <WalkReadings reading={reading} detailsOnly />}
        </section>
      </div>
    </div>
  );
}
