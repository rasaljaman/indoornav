import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { Map, QrCode, Route, Search } from 'lucide-react';
import CompoundMap from '../../components/map/CompoundMap';
import VisitorMap from '../../components/map/VisitorMap';
import QRScanner from '../../components/scanner/QRScanner';
import { supabase } from '../../lib/supabase';
import {
  findNodeByQrInOrgData,
  getFloorDataFromOrgData,
  loadOrgDataOfflineFirst,
  listenNetworkStatus,
} from '../../lib/offlineCache';
import {
  groundFloor,
  isWalkway,
  makeVenue,
  outdoorLayer,
  pinOnNetwork,
  routeVenue,
} from '../../lib/compound';
import { PositionTracker } from '../../lib/positioning';
import '../../atlas.css';

const EMPTY = [];
export default function OrgVisitorPage() {
  const { orgSlug } = useParams();
  return <VenueView key={orgSlug} slug={orgSlug} />;
}

function VenueView({ slug }) {
  const [params] = useSearchParams();
  const loc = params.get('loc');
  const [data, setData] = useState(null),
    [layer, setLayer] = useState(null),
    [error, setError] = useState('');
  const [cached, setCached] = useState(false),
    [online, setOnline] = useState(navigator.onLine);
  const [query, setQuery] = useState(''),
    [selected, setSelected] = useState(null),
    [from, setFrom] = useState(null),
    [to, setTo] = useState(null);
  const [stepFree, setStepFree] = useState(false),
    [scanner, setScanner] = useState(false),
    [notice, setNotice] = useState('');
  const [anchor, setAnchor] = useState(null),
    [live, setLive] = useState(null),
    [tracking, setTracking] = useState(false);
  const [stride, setStride] = useState(0.7);
  const tracker = useRef(null);
  useEffect(() => listenNetworkStatus(setOnline), []);
  useEffect(() => {
    let active = true;
    loadOrgDataOfflineFirst(slug, supabase)
      .then((r) => {
        if (!active) return;
        if (!r.data) throw Error('Connect once to download this map for offline use.');
        setData(r.data);
        setCached(r.fromCache);
        setLayer(r.data.compounds?.length ? outdoorLayer(r.data.compounds[0].id) : null);
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [slug]);
  const venue = useMemo(() => (data ? makeVenue(data) : null), [data]);
  const anchorAt = useCallback((n) => {
    setAnchor(n);
    setLive(null);
    setLayer(n.floor_id);
    setSelected(null);
    setQuery('');
    setNotice('');
    setFrom({ nodeId: n.id, layer: n.floor_id, name: n.label || 'Scanned location' });
  }, []);
  useEffect(() => {
    if (!data || !loc) return;
    const node = data.nodes.find((n) => n.id === loc);
    if (node) anchorAt(node);
    else setNotice('This QR location is missing from this organization’s map.');
  }, [loc, data, anchorAt]);
  const scan = useCallback(
    (value) => {
      setScanner(false);
      const n = findNodeByQrInOrgData(data, value);
      if (n) anchorAt(n);
      else setNotice('This QR code does not identify a location on this map.');
    },
    [data, anchorAt],
  );
  useEffect(() => {
    if (!anchor || !data) return;
    const floor = getFloorDataFromOrgData(data, anchor.floor_id);
    const t = new PositionTracker({
      nodes: floor.nodes,
      edges: floor.edges,
      pixelsPerMeter: floor.floor.real_width_m
        ? floor.floor.map_width / floor.floor.real_width_m
        : 35,
    });
    tracker.current = t;
    const unsub = t.onUpdate((p) => setLive({ ...p, floor_id: anchor.floor_id }));
    t.reanchor(anchor.x, anchor.y);
    if (!PositionTracker.isPermissionNeeded()) {
      t.start();
      setTracking(true);
    } else setTracking(false);
    return () => {
      t.stop();
      unsub();
      tracker.current = null;
    };
  }, [anchor, data]);
  useEffect(() => {
    tracker.current?.setStepLength(stride);
  }, [stride, anchor]);
  const floors = data?.floors || EMPTY,
    compounds = data?.compounds || EMPTY,
    features = data?.features || EMPTY;
  const floor = floors.find((f) => f.id === layer);
  const building = data?.buildings.find((b) => b.id === floor?.building_id);
  const footprint = features.find((f) => f.kind === 'building' && f.building_id === building?.id);
  const compound = compounds.find(
    (c) => outdoorLayer(c.id) === layer || c.id === footprint?.compound_id,
  );
  const floorMap = useMemo(
    () => (data && floor ? getFloorDataFromOrgData(data, floor.id) : null),
    [data, floor],
  );
  const route = useMemo(
    () => (venue ? routeVenue(venue, from, to, stepFree) : null),
    [venue, from, to, stepFree],
  );
  const [sectionIndex, setSectionIndex] = useState(0);
  const segment =
    route?.floorSegments[sectionIndex]?.floorId === layer
      ? route.floorSegments[sectionIndex]
      : route?.floorSegments.find((s) => s.floorId === layer);
  const floorNodes = useMemo(
    () =>
      floorMap
        ? [...floorMap.nodes, ...(segment?.nodes || EMPTY).filter((n) => n.id.startsWith('pin/'))]
        : EMPTY,
    [floorMap, segment],
  );
  const results = useMemo(() => {
    if (!venue || !query.trim()) return EMPTY;
    const words = query.toLowerCase().trim().split(/\s+/);
    return venue.places
      .filter((p) =>
        words.every((w) => (p.name + ' ' + p.category + ' ' + p.detail).toLowerCase().includes(w)),
      )
      .slice(0, 35);
  }, [venue, query]);
  function openBuilding(id) {
    const f = groundFloor(floors.filter((f) => f.building_id === id));
    if (f) {
      setLayer(f.id);
      setNotice('');
    } else setNotice('No floors have been mapped for this building yet.');
  }
  function choose(p, open = true) {
    if (!p) return;
    setSelected(p);
    setQuery('');
    setNotice('');
    setLayer(p.layer);
    if (open && p.feature?.kind === 'building') openBuilding(p.feature.building_id);
  }
  function pin(point) {
    const radius = floor
      ? floor.real_width_m
        ? (5 * floor.map_width) / floor.real_width_m
        : 60
      : 5;
    const place = pinOnNetwork(venue, layer, point, radius);
    if (place) choose(place);
    else {
      setSelected(null);
      setNotice('Tap a mapped path or select a named place.');
    }
  }
  function setEndpoint(start) {
    if (start) {
      setFrom(selected);
      setAnchor(null);
      setLive(null);
      setTracking(false);
    } else {
      setTo(selected);
      if (from) setLayer(from.layer);
    }
    setSectionIndex(0);
    setSelected(null);
    setNotice('');
  }
  const endpoint = (p) => p?.pin || venue?.nodes.find((n) => n.id === p?.nodeId);
  const end = endpoint(to);
  const endFloor = floors.find(f=>f.id===end?.floor_id);
  const arrival =
    anchor &&
    live &&
    end &&
    route &&
    live.floor_id === end.floor_id &&
    Math.hypot(live.x - end.x, live.y - end.y) <
      (endFloor?.real_width_m
        ? (endFloor.map_width / endFloor.real_width_m) * 1.2
        : 20);
  if (!data)
    return (
      <main className="atlas">
        <h1>Visitor map</h1>
        <p role="status">{error || 'Loading the grounds and floor plans…'}</p>
        {error && <button onClick={() => window.location.reload()}>Try again</button>}
      </main>
    );
  const listedBuildings = data.buildings.filter(
    (b) =>
      !compound ||
      features.some(
        (f) => f.kind === 'building' && f.compound_id === compound.id && f.building_id === b.id,
      ) ||
      !features.some((f) => f.kind === 'building' && f.building_id === b.id),
  );
  const layerName = (id) => venue.levels.find((l) => l.id === id)?.name || 'Map';
  return (
    <main className="atlas atlas-visitor">
      {scanner && <QRScanner onScanSuccess={scan} onClose={() => setScanner(false)} />}
      <header className="atlas-head">
        <div>
          <p>
            {data.org.name} / Visitor map{!online ? ' · Offline' : cached ? ' · Cached map' : ''}
          </p>
          <h1>{building?.name || compound?.name || data.org.name}</h1>
        </div>
        <button className="atlas-primary" onClick={() => setScanner(true)}>
          <QrCode size={17} /> Scan location QR
        </button>
      </header>
      <div className="atlas-bar">
        <div className="atlas-search">
          <label>
            <Search size={18} aria-hidden="true" /><span className="sr-only">Find a place</span>
            <input
              type="search"
              placeholder="Room, building, parking, or other place"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          {query.trim() && (
            <div className="atlas-results">
              {results.length ? (
                results.map((p) => (
                  <button key={p.id} onClick={() => choose(p)}>
                    {p.name}
                    <small>
                      {p.detail} · {p.category}
                    </small>
                  </button>
                ))
              ) : (
                <p>No matching place.</p>
              )}
            </div>
          )}
        </div>
        {compounds.length > 0 && (
          <label>
            Compound{' '}
            <select
              value={compound?.id || ''}
              onChange={(e) => {
                setLayer(outdoorLayer(e.target.value));
                setSelected(null);
              }}
            >
              <option value="" disabled>
                Choose grounds
              </option>
              {compounds.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <label>
          Building{' '}
          <select
            value={building?.id || ''}
            onChange={(e) => {
              openBuilding(e.target.value);
              setSelected(null);
            }}
          >
            <option value="" disabled>
              Select building
            </option>
            {listedBuildings.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        </label>
        {building && (
          <label>
            Floor{' '}
            <select
              value={floor.id}
              onChange={(e) => {
                setLayer(e.target.value);
                setSelected(null);
              }}
            >
              {floors
                .filter((f) => f.building_id === building.id)
                .map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
            </select>
          </label>
        )}
        {floor && compounds.length > 0 && (
          <button
            onClick={() => {
              setLayer(outdoorLayer((compound || compounds[0]).id));
              setSelected(null);
            }}
          >
            <Map size={16} /> Grounds
          </button>
        )}
      </div>
      {notice && <p role="status">{notice}</p>}
      {selected && (
        <section className="atlas-route">
          <strong>{selected.name}</strong>
          <p>
            {selected.detail || layerName(selected.layer)} · {selected.category || 'Path location'}
          </p>
          {selected.nodeId ? (
            <div className="atlas-row">
              <button onClick={() => setEndpoint(true)}>Start here</button>
              <button className="atlas-primary" onClick={() => setEndpoint(false)}>
                Directions here
              </button>
              <button onClick={() => setSelected(null)}>Close</button>
            </div>
          ) : (
            <p>
              Walking access has not been mapped for this place.{' '}
              <button onClick={() => setSelected(null)}>Close</button>
            </p>
          )}
        </section>
      )}
      {(from || to) && (
        <section className="atlas-route">
          <div className="atlas-row">
            <Route size={18} />
            <strong>
              {from?.name || 'Choose a start'} → {to?.name || 'Choose a destination'}
            </strong>
            <button
              onClick={() => {
                setFrom(null);
                setTo(null);
                setSelected(null);
                setAnchor(null);
                setLive(null);
              }}
            >
              Clear route
            </button>
          </div>
          <label className="atlas-check">
            <input
              type="checkbox"
              checked={stepFree}
              onChange={(e) => setStepFree(e.target.checked)}
            />{' '}
            Avoid stairs
          </label>
          <p role="status">
            {arrival
              ? 'You have reached your destination.'
              : from && to
                ? route
                  ? 'Follow the highlighted path.'
                  : 'No connected walking route is mapped between these places.'
                : 'Search or tap a place on the map, or scan a QR code for your starting point.'}
          </p>
          {route && (
            <>
              <div className="atlas-row">
                {route.floorSegments.map((s, i) => (
                  <button
                    key={i}
                    aria-pressed={segment === s}
                    onClick={() => {
                      setSectionIndex(i);
                      setLayer(s.floorId);
                    }}
                  >
                    {i + 1}. {s.floorName}
                    {s.metres > 0 ? ' · ' + s.metres + ' m' : ''}
                  </button>
                ))}
              </div>
              {route.connectorsUsed.map((c, i) => (
                <small key={i} style={{ display: 'block' }}>
                  {c.type === 'entrance'
                    ? 'Pass through the building entrance'
                    : 'Take the ' + c.type}{' '}
                  · {c.fromFloorName} → {c.toFloorName}
                </small>
              ))}
            </>
          )}
        </section>
      )}
      {floorMap ? (
        <VisitorMap
          key={floor.id}
          rooms={floorMap.rooms}
          walls={floorMap.walls}
          doors={floorMap.doors}
          nodes={floorNodes}
          edges={floorMap.edges}
          blueprintUrl={floor.blueprint_url}
          path={segment?.nodeIds || EMPTY}
          liveLocation={live?.floor_id === layer ? live : null}
          currentLocationNodeId={from?.layer === layer ? from.nodeId : null}
          target={
            selected?.layer === layer ? endpoint(selected) : end?.floor_id === layer ? end : null
          }
          onPickRoom={(r) => choose(venue.places.find((p) => p.id === r.id))}
          onPickPoint={(p) => pin([p.x, p.y])}
        />
      ) : compound ? (
        <CompoundMap
          key={compound.id}
          compound={compound}
          features={features.filter((f) => f.compound_id === compound.id)}
          selected={selected?.id}
          route={segment?.nodes}
          origin={from?.layer === layer ? endpoint(from) : null}
          destination={
            selected?.layer === layer ? endpoint(selected) : end?.floor_id === layer ? end : null
          }
          onSelect={(f, point) =>
            isWalkway(f.kind) ? pin(point) : choose(venue.places.find((p) => p.id === f.id))
          }
          onBackground={pin}
        />
      ) : (
        <div className="atlas-card">
          <h2>{listedBuildings.length ? 'Explore a building' : 'The map is being prepared'}</h2>
          <div className="atlas-row">
            {listedBuildings.map((b) => (
              <button key={b.id} onClick={() => openBuilding(b.id)}>
                {b.name} →
              </button>
            ))}
          </div>
        </div>
      )}
      {anchor && (
        <details>
          <summary>Walking position · {layerName(anchor.floor_id)}</summary>
          <div className="atlas-inline">
            {!tracking && (
              <button
                onClick={async () => {
                  const p = await PositionTracker.requestPermission();
                  if (p.granted) {
                    tracker.current?.start();
                    setTracking(true);
                  } else
                    setNotice(
                      'Motion permission was declined. Scan a QR sign to update your location.',
                    );
                }}
              >
                Enable motion tracking
              </button>
            )}
            <label>
              Step length (m)
              <input
                type="number"
                step=".05"
                min=".2"
                max="1.5"
                value={stride}
                onChange={(e) => {
                  const n = Number(e.target.value);
                  if (n >= 0.2 && n <= 1.5) setStride(n);
                }}
              />
            </label>
            <small>{live?.stepCount || 0} steps</small>
          </div>
          <details>
            <summary>Simulate movement</summary>
            <div className="atlas-row">
              <button onClick={() => tracker.current?.simulateTurn(-45)}>Turn left</button>
              <button onClick={() => tracker.current?.simulateStep()}>Step forward</button>
              <button onClick={() => tracker.current?.simulateTurn(45)}>Turn right</button>
            </div>
          </details>
        </details>
      )}
    </main>
  );
}
