import WalkReadings from '../../components/map/WalkReadings';
import { useWalkingScreen } from '../../lib/useWalkingScreen';
import { useWalkingStepLength } from '../../lib/useWalkingStepLength';
import WalkCalibration from '../../components/map/WalkCalibration';
import PhoneMotionCheck from '../../components/map/PhoneMotionCheck';
import BuildingThumbnail from '../../components/ui/BuildingThumbnail';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { Building2, Check, ChevronRight, DoorOpen, Layers, Map, MapPin, QrCode, Route, Search } from 'lucide-react';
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
import { PositionTracker, mapBearing } from '../../lib/positioning';
import { DEFAULT_FLOOR_PPM } from '../../lib/buildingFootprint';
import '../../atlas.css';

const EMPTY = [];
export default function OrgVisitorPage() {
  const { orgSlug } = useParams();
  const [params] = useSearchParams();
  if (params.get('check') === 'motion') return <PhoneMotionCheck mapUrl={'/' + encodeURIComponent(orgSlug)} />;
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
  const [avoidStairs, setAvoidStairs] = useState(false),
    [avoidLift, setAvoidLift] = useState(false),
    [routeMode, setRouteMode] = useState('auto'),
    [scanner, setScanner] = useState(false),
    [notice, setNotice] = useState('');
  const [anchor, setAnchor] = useState(null),
    [live, setLive] = useState(null),
    [tracking, setTracking] = useState(false);
  const [searchGroup, setSearchGroup] = useState('All');
  const [alignment, setAlignment] = useState(null);
  const [stride, setStride] = useWalkingStepLength();
  const tracker = useRef(null);
  useWalkingScreen(tracking && live?.status !== 'paused');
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
  const anchorLevel = venue?.levels.find(level => level.id === anchor?.floor_id);
  const anchorScale = anchorLevel?.id.startsWith('grounds/')
    ? 1
    : anchorLevel?.real_width_m > 0
      ? anchorLevel.map_width / anchorLevel.real_width_m
      : DEFAULT_FLOOR_PPM;
  const measured = Number.isFinite(anchorScale) && anchorScale > 0;
  const anchorAt = useCallback((n, place) => {
    setAnchor({...n});
    setTracking(false);
    setAlignment(null);
    setLive(null);
    setLayer(n.floor_id);
    setSelected(null);
    setQuery('');
    setNotice('');
    setFrom(place || { nodeId: n.id, layer: n.floor_id, name: n.label || 'Scanned location' });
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
    if (!anchor || !venue) return;
    const t = new PositionTracker({
      constrainToGraph: true,
      nodes: venue.nodes.filter(n => n.floor_id === anchor.floor_id),
      edges: venue.edges,
      pixelsPerMeter: measured ? anchorScale : 1,
    });
    tracker.current = t;
    const unsub = t.onUpdate((p) => setLive({ ...p, floor_id: anchor.floor_id }));
    t.reanchor(anchor.x, anchor.y, anchor.id, anchor.edgeNodes);
    setTracking(false);
    return () => {
      t.stop();
      unsub();
      tracker.current = null;
    };
  }, [anchor, venue, anchorScale, measured]);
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
  const stairsRoute = useMemo(
    () => (venue && !avoidStairs ? routeVenue(venue, from, to, { avoidStairs: false, avoidLift: true }) : null),
    [venue, from, to, avoidStairs],
  );
  const liftRoute = useMemo(
    () => (venue && !avoidLift ? routeVenue(venue, from, to, { avoidStairs: true, avoidLift: false }) : null),
    [venue, from, to, avoidLift],
  );
  const defaultRoute = useMemo(
    () => (venue ? routeVenue(venue, from, to, { avoidStairs, avoidLift }) : null),
    [venue, from, to, avoidStairs, avoidLift],
  );
  const hasBothVerticalOptions =
    !avoidStairs &&
    !avoidLift &&
    Boolean(stairsRoute?.connectorsUsed?.some((c) => c.type === 'stairs')) &&
    Boolean(liftRoute?.connectorsUsed?.some((c) => c.type === 'lift' || c.type === 'elevator'));
  const route = useMemo(() => {
    if (avoidStairs && !avoidLift) return liftRoute || defaultRoute;
    if (avoidLift && !avoidStairs) return stairsRoute || defaultRoute;
    if (hasBothVerticalOptions && routeMode === 'lift') return liftRoute;
    if (hasBothVerticalOptions && routeMode === 'stairs') return stairsRoute;
    return defaultRoute;
  }, [avoidStairs, avoidLift, hasBothVerticalOptions, routeMode, liftRoute, stairsRoute, defaultRoute]);
  const totalRouteMetres = (r) =>
    r?.floorSegments?.length && r.floorSegments.every((s) => Number.isFinite(s.metres))
      ? r.floorSegments.reduce((sum, segment) => sum + segment.metres, 0)
      : null;
  const altRoute =
    hasBothVerticalOptions && routeMode === 'auto'
      ? route === stairsRoute
        ? liftRoute
        : stairsRoute
      : null;
  const altSegment = altRoute?.floorSegments.find((s) => s.floorId === layer);
  const routeMetres = totalRouteMetres(route);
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
      .filter(p => searchGroup === 'All' || (searchGroup === 'Rooms' ? p.room : searchGroup === 'Buildings' ? p.category === 'Building' : !p.room && p.category !== 'Building'))
      .filter((p) =>
        words.every((w) => (p.name + ' ' + p.category + ' ' + p.detail).toLowerCase().includes(w)),
      )
      .slice(0, 35);
  }, [venue, query, searchGroup]);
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
      const startPoint = endpoint(selected);
      if (startPoint) {
        anchorAt(startPoint, selected);
      } else {
        setFrom(selected);
        setAnchor(null);
        setLive(null);
        setTracking(false);
      }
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
  const directionPoint = !tracking && live?.floor_id === anchor?.floor_id ? live : null;
  const walkingDirections = useMemo(() => {
    if (!anchor || !venue) return [];
    const point = directionPoint || anchor;
    const nodeId = directionPoint ? directionPoint.nodeId : anchor.id;
    const exits = new Set(point.edgeNodes || []);
    if (!exits.size) {
      for (const edge of venue.edges) {
        if (edge.from_node === nodeId) exits.add(edge.to_node);
        if (edge.to_node === nodeId) exits.add(edge.from_node);
      }
    }
    return venue.nodes.filter(n => exits.has(n.id) && n.floor_id === anchor.floor_id &&
      (n.x !== point.x || n.y !== point.y)).map(n => {
      const angle = Math.round(mapBearing(point, n)) % 360;
      const direction = ['Up','Upper right','Right','Lower right','Down','Lower left','Left','Upper left'][Math.round(angle / 45) % 8];
      return { id: n.id, angle, label: n.label ? n.label + ' · ' + direction : direction + ' · ' + angle + '°' };
    });
  }, [anchor, venue, directionPoint]);

  async function startWalking(heading) {
    const t = tracker.current;
    if (!t || heading == null) return;
    const permission = await PositionTracker.requestPermission();
    if (t !== tracker.current) return;
    if (!permission.granted) {
      setNotice('Motion access is unavailable. Allow motion sensors for this site, then try again.');
      return;
    }
    t.startWalk(heading);
    setLayer(anchor.floor_id);
    setTracking(true);
    setNotice('');
  }

  function chooseDirectionAgain() {
    tracker.current?.stop();
    setTracking(false);
    setAlignment(null);
  }

  const arrival =
    anchor &&
    live &&
    end &&
    route &&
    (live.nodeId === end.id || live.edgeNodes?.includes(end.id) ||
      (to?.pin && (to.pin.edgeNodes.includes(live.nodeId) || to.pin.edgeNodes.every(id => live.edgeNodes?.includes(id))))) &&
    live.floor_id === end.floor_id &&
    Math.hypot(live.x - end.x, live.y - end.y) <
      (endFloor?.real_width_m
        ? (endFloor.map_width / endFloor.real_width_m) * stride / 2
        : end.floor_id.startsWith('grounds/') ? stride / 2 : 20);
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
          <Link className="nav-link" to={'/' + encodeURIComponent(slug) + '/admin/login'}>Org Admin Login</Link>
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
              onChange={(e) => { setQuery(e.target.value); if (!e.target.value.trim()) setSearchGroup('All'); }}
            />
          </label>
          {query.trim() && (
            <div className="atlas-results">
              <div className="search-groups" aria-label="Destination types">
                {['All','Rooms','Buildings','Facilities'].map(group => <button type="button" key={group}
                  aria-pressed={searchGroup === group} onClick={() => setSearchGroup(group)}>{group}</button>)}
              </div>
              {results.length ? (
                results.map((p) => (
                  <button className="place-result" key={p.id} onClick={() => { choose(p); setSearchGroup('All'); }}>
                    <span className="symbol">{p.room ? <DoorOpen size={17} /> : p.category === 'Building' ? <Building2 size={17} /> : <MapPin size={17} />}</span>
                    <span><strong>{p.name}</strong><small>{p.detail} · {p.category}</small></span>
                    <ChevronRight size={15} />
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
            Site{' '}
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
      <div className="venue-layout">
        <div className="venue-map">
          {anchor?.floor_id === layer && !tracking && measured && walkingDirections.length > 0 &&
            <button className="walking-map-start" onClick={() => {
              if (walkingDirections.length === 1) {
                startWalking(walkingDirections[0].angle);
                return;
              }
              const first = document.querySelector('.visitor-tracking > .walk-directions button');
              first?.focus({preventScroll:true});
              first?.scrollIntoView({block:'center',behavior:'smooth'});
            }}>{walkingDirections.length === 1 ? 'Walk · ' + walkingDirections[0].label : 'Choose walking direction'}</button>}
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
              alternatePath={altSegment?.nodeIds || EMPTY}
              liveLocation={live?.floor_id === layer ? live : null}
              walking={tracking && live?.floor_id === layer && live?.status !== 'paused'}
              pixelsPerMetre={floor.real_width_m > 0 ? floor.map_width / floor.real_width_m : DEFAULT_FLOOR_PPM}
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
              bundle={data}
              selected={selected?.id}
              route={segment?.nodes}
              origin={live?.floor_id === layer ? live : from?.layer === layer ? endpoint(from) : null}
              destination={
                selected?.layer === layer ? endpoint(selected) : end?.floor_id === layer ? end : null
              }
              onSelect={(f, point) =>
                isWalkway(f.kind) ? pin(point) : choose(venue.places.find((p) => p.id === f.id))
              }
              onBackground={pin}
            />
          ) : (
            <div className="map-awaiting"><Map size={34} /><p>{listedBuildings.length ? 'Select a building to open its floor plan.' : 'The map is being prepared.'}</p></div>
          )}
        </div>
        <div className="venue-sheet">
          {notice && <p role="status">{notice}</p>}
          {anchor && (
            <section className="visitor-tracking">
              <h2>{tracking ? 'Walking position' : 'Start live walking'} · {layerName(anchor.floor_id)}</h2>
              {!tracking ? (
                !measured ?
                  <p>The floor needs a measured scale before it can show walking distance.</p> :
                !walkingDirections.length ?
                  <p>This point has no connected walking path. Choose a point on a mapped corridor or scan another QR.</p> :
                <>
                  <p>Stand at the blue marker. Point the top of your phone along the corridor, then tap the direction you face to start.</p>
                  <div className="walk-directions">{walkingDirections.map(d =>
                    <button type="button" key={d.id} onClick={() => startWalking(d.angle)}>Start walking · {d.label}</button>
                  )}</div>
                  <details><summary>Step length and other directions</summary>
                    <WalkCalibration angle={alignment} onAngle={setAlignment} stride={stride} onStride={setStride} directions={walkingDirections} />
                    <button className="atlas-primary" disabled={alignment == null} onClick={() => startWalking(alignment)}>Start walking</button>
                  </details>
                </>
              ) : <>
                <WalkReadings reading={live} />
                {live?.samples >= 60 && live.stepsSinceAlignment === 0 && <p>Motion data is reaching the map. Walk a few normal steps with the phone in your hand.</p>}
                {(live?.status === 'missing' || (live?.samples >= 60 && live.stepsSinceAlignment === 0)) &&
                  <a href="?check=motion">Test phone motion for 10 seconds</a>}
                <div className="atlas-row">
                  <button onClick={chooseDirectionAgain}>{live?.status === 'paused' ? 'Resume at this spot' : 'Set walking direction'}</button>
                  <button onClick={() => setScanner(true)}>Scan to re-anchor</button>
                </div>
              </>}
              <details>
                <summary>Simulate movement</summary>
                <div className="atlas-row">
                  <button onClick={() => tracker.current?.simulateTurn(-45)}>Turn left</button>
                  <button onClick={() => tracker.current?.simulateStep()}>Step forward</button>
                  <button onClick={() => tracker.current?.simulateTurn(45)}>Turn right</button>
                </div>
              </details>
            </section>
          )}
          {selected && (
            <section className="atlas-route">
              <h2><MapPin size={20} />{selected.name}</h2>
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
              {(arrival || (anchor && !to)) && <div className="location-confirmed"><span><Check size={20} /></span>{arrival ? 'You have arrived' : 'Location found'}</div>}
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
                  {arrival ? 'Done' : 'Clear route'}
                </button>
              </div>
              {routeMetres !== null && <p className="route-distance"><Route size={16} /><strong>{routeMetres} m</strong> of mapped paths</p>}
              <div className="atlas-row">
                <label className="atlas-check">
                  <input
                    type="checkbox"
                    checked={avoidStairs}
                    onChange={(e) => {
                      setAvoidStairs(e.target.checked);
                      if (e.target.checked) setRouteMode('auto');
                    }}
                  />{' '}
                  Avoid stairs
                </label>
                <label className="atlas-check">
                  <input
                    type="checkbox"
                    checked={avoidLift}
                    onChange={(e) => {
                      setAvoidLift(e.target.checked);
                      if (e.target.checked) setRouteMode('auto');
                    }}
                  />{' '}
                  Avoid lift
                </label>
              </div>
              {hasBothVerticalOptions && (
                <div className="atlas-row">
                  <button
                    type="button"
                    aria-pressed={routeMode === 'stairs' || (routeMode === 'auto' && route === stairsRoute)}
                    onClick={() => setRouteMode(routeMode === 'stairs' ? 'auto' : 'stairs')}
                  >
                    Via Stairs{totalRouteMetres(stairsRoute) !== null ? ` · ${totalRouteMetres(stairsRoute)} m` : ''}
                  </button>
                  <button
                    type="button"
                    aria-pressed={routeMode === 'lift' || (routeMode === 'auto' && route === liftRoute)}
                    onClick={() => setRouteMode(routeMode === 'lift' ? 'auto' : 'lift')}
                  >
                    Via Lift{totalRouteMetres(liftRoute) !== null ? ` · ${totalRouteMetres(liftRoute)} m` : ''}
                  </button>
                </div>
              )}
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
          {!selected && !from && !to && (
            <section className="building-picker">
              <h2>{building ? 'Select a floor' : 'Choose a building'}</h2>
              {building ? floors.filter(f => f.building_id === building.id).map(f => (
                <button key={f.id} className="venue-building" aria-pressed={f.id === floor.id} onClick={() => setLayer(f.id)}>
                  <span className="symbol"><Layers size={18} /></span><strong>{f.name}</strong><small>L{f.level}</small>
                </button>
              )) : listedBuildings.length ? listedBuildings.map(b => {
                const count = floors.filter(f => f.building_id === b.id).length;
                return <button key={b.id} className="venue-building" onClick={() => openBuilding(b.id)}>
                  <BuildingThumbnail type={data.org.type} /><span><strong>{b.name}</strong><small>{count} {count === 1 ? 'floor' : 'floors'}</small></span>
                  <ChevronRight size={16} />
                </button>;
              }) : <p>No buildings have been added here yet.</p>}
            </section>
          )}

        </div>
      </div>
    </main>
  );
}
