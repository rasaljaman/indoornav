import { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { QRCodeSVG } from 'qrcode.react';
import { ArrowLeft, Printer, Loader2 } from 'lucide-react';
import { BrandLogo } from '../../components/ui/BrandMark';
import { supabase } from '../../lib/supabase';

export default function QRPrintLayout() {
  const { buildingId, floorId } = useParams();
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [qrPoints, setQrPoints] = useState([]);
  const [format, setFormat] = useState('cards'); // 'cards' | 'posters'
  const [visitorAddress, setVisitorAddress] = useState(
    import.meta.env.VITE_PUBLIC_APP_URL || window.location.origin,
  );
  const [error, setError] = useState('');
  const [floorName, setFloorName] = useState('');
  const [floorLevel, setFloorLevel] = useState(null);

  let base;
  try {
    const url = new URL(visitorAddress);
    if (['https:', 'http:'].includes(url.protocol)) base = url.origin;
  } catch {
    /* Incomplete address while typing. */
  }

  useEffect(() => {
    async function loadData() {
      try {
        const { data: floor } = await supabase
          .from('floors')
          .select('name, level, building_id')
          .eq('id', floorId)
          .single()
          .throwOnError();
        if (floor.building_id !== buildingId) {
          throw Error('The floor belongs to another building.');
        }
        setFloorName(floor.name);
        setFloorLevel(floor.level);

        const { data: nodes } = await supabase
          .from('nodes')
          .select('id, label, type, x, y')
          .eq('floor_id', floorId)
          .throwOnError();

        if (nodes && nodes.length > 0) {
          const nodeIds = nodes.map((n) => n.id);
          const { data: qrs } = await supabase
            .from('qr_points')
            .select('*')
            .in('node_id', nodeIds)
            .throwOnError();
          if (qrs) {
            setQrPoints(qrs.map((q) => ({ ...q, node: nodes.find((n) => n.id === q.node_id) })));
          }
        }
      } catch (err) {
        setError(err.message);
      } finally {
        setLoading(false);
      }
    }
    loadData();
  }, [floorId, buildingId]);

  if (loading) {
    return (
      <div className="min-h-screen bg-light-surface text-light-on-surface flex items-center justify-center">
        <Loader2 className="animate-spin text-light-primary mr-2" size={20} />
        <span className="text-sm text-light-on-surface-variant">Loading QR anchors…</span>
      </div>
    );
  }

  const floorBadgeText = floorLevel !== null ? `L${floorLevel}` : floorName;

  return (
    <div className="min-h-screen bg-light-surface text-light-on-surface font-body flex flex-col justify-between print:bg-white">
      {/* Compact Sticky Top Bar (hidden when printing) */}
      <header className="sticky top-0 z-30 print:hidden bg-white border-b border-light-outline-variant px-3 py-2">
        <div className="max-w-5xl mx-auto flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => navigate(-1)}
              aria-label="Back"
              className="inline-flex items-center justify-center w-10 h-10 rounded-full hover:bg-light-surface-container-low text-light-on-surface shrink-0 cursor-pointer"
            >
              <ArrowLeft size={20} />
            </button>
            <div className="min-w-0">
              <h1 className="font-headline text-sm sm:text-base font-bold text-light-on-surface truncate">
                {floorName || 'Floor QR Print'}
              </h1>
              <p className="text-xs text-light-on-surface-variant tabular-nums">
                {qrPoints.length} QR {qrPoints.length === 1 ? 'anchor' : 'anchors'} ready
              </p>
            </div>
          </div>

          {/* Format Toggle (Cards / Posters) */}
          <div
            className="inline-flex p-0.5 rounded-full bg-light-surface-container border border-light-outline-variant shrink-0"
            role="group"
            aria-label="Print format"
          >
            <button
              type="button"
              aria-pressed={format === 'cards'}
              onClick={() => setFormat('cards')}
              className={`min-h-[34px] px-3 rounded-full font-label text-xs font-semibold transition-colors cursor-pointer ${
                format === 'cards'
                  ? 'bg-light-primary text-white'
                  : 'text-light-on-surface-variant hover:text-light-on-surface'
              }`}
            >
              Cards
            </button>
            <button
              type="button"
              aria-pressed={format === 'posters'}
              onClick={() => setFormat('posters')}
              className={`min-h-[34px] px-3 rounded-full font-label text-xs font-semibold transition-colors cursor-pointer ${
                format === 'posters'
                  ? 'bg-light-primary text-white'
                  : 'text-light-on-surface-variant hover:text-light-on-surface'
              }`}
            >
              Posters
            </button>
          </div>
        </div>
      </header>

      {/* Non-printable Visitor URL Config & Alerts */}
      <div className="print:hidden w-full max-w-5xl mx-auto px-4 pt-4">
        <div className="rounded-2xl bg-white border border-light-outline-variant p-4 flex flex-col gap-2">
          <label className="flex flex-col gap-1">
            <span className="font-label text-xs font-semibold text-light-on-surface">
              Visitor app base URL (embedded in printed QR links)
            </span>
            <input
              aria-label="Visitor app address"
              type="url"
              value={visitorAddress}
              onChange={(e) => setVisitorAddress(e.target.value)}
              className="w-full max-w-lg min-h-[42px] px-3 rounded-xl bg-light-surface-container-low border border-light-outline-variant font-mono text-xs text-light-on-surface focus:border-light-primary focus:outline-none"
            />
          </label>
          {!base ? (
            <p className="text-xs text-light-secondary">Enter a valid http/https address for the visitor app.</p>
          ) : (
            ['localhost', '127.0.0.1'].includes(new URL(base).hostname) && (
              <p className="text-xs text-light-on-surface-variant">
                Tip: For wall signs scanned by visitors’ phones, enter your published IndoorNav domain before printing.
              </p>
            )
          )}
          {error && (
            <p role="alert" className="text-xs text-light-error font-medium">
              {error}
            </p>
          )}
          {!error && !qrPoints.length && (
            <p className="text-xs text-light-on-surface-variant">
              Assign QR anchors to corridor waypoints in the Floor Editor and save the floor first.
            </p>
          )}
        </div>
      </div>

      {/* Printable Grid */}
      <main className="flex-1 w-full max-w-5xl mx-auto px-4 py-6 print:p-0">
        <div
          className={
            format === 'posters'
              ? 'grid grid-cols-1 md:grid-cols-2 print:grid-cols-1 gap-6 print:gap-8'
              : 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 print:grid-cols-3 gap-4 print:gap-4'
          }
        >
          {qrPoints
            .filter(() => base)
            .map((qr) => (
              <article
                key={qr.id}
                className={`rounded-2xl bg-white border border-light-outline-variant print:border-dashed print:border-neutral-400 shadow-sm print:shadow-none flex flex-col items-center text-center break-inside-avoid ${
                  format === 'posters' ? 'p-8 gap-6' : 'p-5 gap-4'
                }`}
              >
                {/* Card Header: Brand + Floor Badge */}
                <div className="w-full flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <BrandLogo className="w-5 h-6 text-light-primary shrink-0" />
                    <span className="font-headline text-sm font-semibold text-light-on-surface">
                      IndoorNav
                    </span>
                  </div>
                  <span className="font-mono text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-light-surface-container text-light-primary border border-light-outline-variant tabular-nums">
                    {floorBadgeText}
                  </span>
                </div>

                {/* High-Contrast QR Matrix */}
                <div className="p-2.5 rounded-xl bg-white border border-light-outline-variant">
                  <QRCodeSVG
                    value={
                      new URL(
                        new URL(qr.qr_code_value, window.location.origin).pathname +
                          '?loc=' +
                          encodeURIComponent(qr.node_id),
                        base,
                      ).href
                    }
                    size={format === 'posters' ? 220 : 152}
                    level="H"
                    includeMargin={true}
                    fgColor="#1A1C1B"
                    bgColor="#FFFFFF"
                  />
                </div>

                <div className="flex flex-col gap-1">
                  <h2
                    className={`font-headline font-bold text-light-on-surface ${
                      format === 'posters' ? 'text-xl' : 'text-base'
                    }`}
                  >
                    {qr.node?.label || qr.node?.type || 'Waypoint'}
                  </h2>
                  <p className="font-body text-xs text-light-on-surface-variant">
                    {floorName} · Scan to start indoor navigation
                  </p>
                  <p className="font-mono text-[11px] text-light-outline tabular-nums">
                    ({Math.round(qr.node?.x || 0)}, {Math.round(qr.node?.y || 0)})
                  </p>
                </div>
              </article>
            ))}

          {qrPoints.length === 0 && (
            <div className="col-span-full rounded-2xl bg-white border border-light-outline-variant p-10 text-center text-sm text-light-on-surface-variant">
              No QR anchors assigned on this floor yet. Add them in the Floor Editor and save.
            </div>
          )}
        </div>
      </main>

      {/* Sticky Bottom Print / Export PDF CTA */}
      <footer className="sticky bottom-0 z-30 print:hidden bg-white border-t border-light-outline-variant px-4 py-3">
        <div className="max-w-md mx-auto">
          <button
            type="button"
            disabled={!base || !qrPoints.length}
            onClick={() => window.print()}
            className="w-full inline-flex items-center justify-center gap-2 min-h-[48px] px-6 rounded-xl bg-light-primary text-white hover:bg-light-primary-container font-label text-sm font-semibold transition-colors disabled:opacity-50 cursor-pointer"
          >
            <Printer size={19} aria-hidden="true" />
            <span>Print / Export PDF</span>
          </button>
        </div>
      </footer>
    </div>
  );
}
