import { useEffect, useRef, useState } from 'react';
import {
  Bike,
  Bus,
  Car,
  DoorOpen,
  Droplet,
  Flag,
  Info,
  Leaf,
  MapPin,
  TreePine,
  Armchair,
  GlassWater,
  Minus,
  Plus,
  Maximize,
} from 'lucide-react';
import { featureTypes, isWalkway } from '../../lib/compound';
import { buildGroundFloorPreview, DEFAULT_PREVIEW_LABEL_CATEGORIES } from '../../lib/buildingFootprint';

const symbols = {
  tree: TreePine,
  gate: Flag,
  entrance: DoorOpen,
  bus_stop: Bus,
  bike_rack: Bike,
  dropoff: Car,
  bench: Armchair,
  toilet: MapPin,
  drinking_water: GlassWater,
  assembly: Leaf,
  information: Info,
  water: Droplet,
};
const order = (kind) =>
  kind === 'building'
    ? 3
    : featureTypes[kind]?.shape === 'area'
      ? 0
      : kind === 'road'
        ? 1
        : isWalkway(kind)
          ? 2
          : 4;

export default function CompoundMap({
  compound,
  features,
  selected,
  onSelect,
  onPoint,
  onBackground,
  draft = [],
  draftKind,
  onVertex,
  route = [],
  routes = [],
  indoorRoutes = [],
  origin,
  destination,
  walking = false,
  heading = null,
  showNames = true,
  cleanLabels = false,
  showGrid = false,
  bundle = null,
  previewLabelCategories = null,
  backgroundOverlay = null,
  focusBuildingId = null,
  focusNonce = 0,
  routeFocusNonce = 0,
  originFocusNonce = 0,
  onClearFocus = null,
  onSelectRoom = null,
  showWalkwayNodes = false,
  selectedPathPoint = null,
  onSelectPathPoint = null,
}) {
  const ref = useRef(null);
  const gesture = useRef(null);
  const contacts = useRef(new Map());
  const pinch = useRef(null);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState([0, 0]);
  const [size,setSize]=useState({width:900,height:580});
  const sizeRef = useRef(size);
  sizeRef.current = size;
  useEffect(()=>{
    const observer=new ResizeObserver(([entry])=>{
      const {width,height}=entry.contentRect;
      if(width && height)setSize({width,height});
    });
    observer.observe(ref.current);
    return ()=>observer.disconnect();
  },[]);
  const activeLabelSet = new Set(
    previewLabelCategories || compound?.preview_label_categories || DEFAULT_PREVIEW_LABEL_CATEGORIES,
  );
  const w = compound.width_m,
    h = compound.height_m;
  const zoomStateRef = useRef({ zoom: 1, pan: [0, 0] });
  zoomStateRef.current = { zoom, pan };

  useEffect(() => {
    const svg = ref.current;
    if (!svg) return undefined;
    const handleWheel = (e) => {
      e.preventDefault();
      const rect = svg.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const { zoom: currZoom, pan: currPan } = zoomStateRef.current;
      const sensitivity = e.ctrlKey ? 0.012 : 0.0025;
      const factor = Math.exp(-e.deltaY * sensitivity);
      const nextZoom = Math.max(1, Math.min(12, currZoom * factor));
      if (Math.abs(nextZoom - currZoom) < 1e-4) return;

      const ctm = svg.getScreenCTM();
      if (ctm) {
        const worldPt = new DOMPoint(e.clientX, e.clientY).matrixTransform(ctm.inverse());
        const nextWidth = w / nextZoom;
        const nextHeight = h / nextZoom;
        const relX = (e.clientX - rect.left) / rect.width;
        const relY = (e.clientY - rect.top) / rect.height;
        const nextViewX = worldPt.x - relX * nextWidth;
        const nextViewY = worldPt.y - relY * nextHeight;
        const nextPanX = nextZoom <= 1.01 ? 0 : Math.max(-w / 2, Math.min(w / 2, nextViewX - (w - nextWidth) / 2));
        const nextPanY = nextZoom <= 1.01 ? 0 : Math.max(-h / 2, Math.min(h / 2, nextViewY - (h - nextHeight) / 2));
        setPan([nextPanX, nextPanY]);
      } else if (nextZoom <= 1.01) {
        setPan([0, 0]);
      }
      setZoom(nextZoom);
      if (nextZoom < 1.5) onClearFocus?.();
    };
    svg.addEventListener('wheel', handleWheel, { passive: false });
    return () => svg.removeEventListener('wheel', handleWheel);
  }, [w, h, onClearFocus]);

  useEffect(() => {
    if (!focusBuildingId) return;
    const bldg = features.find((f) => f.kind === 'building' && f.building_id === focusBuildingId && f.points?.length);
    if (!bldg) return;
    const xs = bldg.points.map((p) => p[0]);
    const ys = bldg.points.map((p) => p[1]);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);
    const bw = Math.max(8, maxX - minX);
    const bh = Math.max(8, maxY - minY);
    const targetZoom = Math.max(2.4, Math.min(8, Math.min(w / (bw * 1.45), h / (bh * 1.45))));
    setZoom(targetZoom);
    const mobileShift = sizeRef.current.width < 768 ? 0.12 * (h / targetZoom) : 0;
    setPan([
      Math.max(-w / 2, Math.min(w / 2, (minX + maxX) / 2 - w / 2)),
      Math.max(-h / 2, Math.min(h / 2, (minY + maxY) / 2 - h / 2 + mobileShift)),
    ]);
  }, [focusBuildingId, focusNonce, features, w, h]);

  useEffect(() => {
    if (!routeFocusNonce) return;
    const pts = [];
    const activeOutdoor = routes.length ? routes : route.length > 1 ? [route] : [];
    for (const seg of activeOutdoor) {
      for (const n of seg) if (Number.isFinite(n?.x) && Number.isFinite(n?.y)) pts.push([n.x, n.y]);
    }
    for (const item of indoorRoutes) {
      const iPts = Array.isArray(item) ? item : item?.pts || [];
      for (const p of iPts) if (Array.isArray(p) && p.length >= 2) pts.push(p);
      for (const b of item?.bridges || []) {
        for (const p of b) if (Array.isArray(p) && p.length >= 2) pts.push(p);
      }
    }
    if (origin && Number.isFinite(origin.x) && Number.isFinite(origin.y)) pts.push([origin.x, origin.y]);
    if (destination && Number.isFinite(destination.x) && Number.isFinite(destination.y)) pts.push([destination.x, destination.y]);
    if (!pts.length) return;
    const xs = pts.map((p) => p[0]);
    const ys = pts.map((p) => p[1]);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);
    const bw = Math.max(12, maxX - minX);
    const bh = Math.max(12, maxY - minY);
    const isMobile = size.width < 768;
    const targetZoom = Math.max(
      1,
      Math.min(4.2, Math.min(w / (bw * 1.45), h / (bh * (isMobile ? 2.1 : 1.55)))),
    );
    const nextHeight = h / targetZoom;
    const mobileShift = isMobile && targetZoom > 1.05 ? 0.14 * nextHeight : 0;
    setZoom(targetZoom);
    setPan([
      targetZoom <= 1.01 ? 0 : Math.max(-w / 2, Math.min(w / 2, (minX + maxX) / 2 - w / 2)),
      targetZoom <= 1.01 ? 0 : Math.max(-h / 2, Math.min(h / 2, (minY + maxY) / 2 - h / 2 + mobileShift)),
    ]);
  }, [routeFocusNonce]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!originFocusNonce || !origin || !Number.isFinite(origin.x) || !Number.isFinite(origin.y)) return;
    const isMobile = sizeRef.current.width < 768;
    const targetZoom = 3.5;
    const nextHeight = h / targetZoom;
    const mobileShift = isMobile ? 0.14 * nextHeight : 0;
    setZoom(targetZoom);
    setPan([
      Math.max(-w / 2, Math.min(w / 2, origin.x - w / 2)),
      Math.max(-h / 2, Math.min(h / 2, origin.y - h / 2 + mobileShift)),
    ]);
  }, [originFocusNonce]); // eslint-disable-line react-hooks/exhaustive-deps

  const isZoomedIn = zoom >= 2.0;
  const unit = Math.max(w / size.width, h / size.height) / zoom;
  const width = w / zoom,
    height = h / zoom;
  const viewX = (w - width) / 2 + pan[0],
    viewY = (h - height) / 2 + pan[1];
  function position(event) {
    const p = new DOMPoint(event.clientX, event.clientY).matrixTransform(
      ref.current.getScreenCTM().inverse(),
    );
    return [p.x, p.y];
  }
  function down(event) {
    if (event.button !== 0) return;
    contacts.current.set(event.pointerId, [event.clientX, event.clientY]);
    ref.current.setPointerCapture(event.pointerId);
    if (contacts.current.size > 1) {
      beginPinch();
      return;
    }
    const vertex = event.target.dataset.vertex;
    gesture.current = {
      client: [event.clientX, event.clientY],
      point: position(event),
      pan,
      vertex: vertex === undefined ? null : Number(vertex),
      walkwayVertex: event.target.dataset.walkwayPoint || null,
      roomId: event.target.closest('[data-room]')?.dataset.room || null,
      id: event.target.closest('[data-feature]')?.dataset.feature,
      moved: false,
    };
  }
  function pair() {
    const [a,b] = contacts.current.values();
    return { clientX:(a[0]+b[0])/2, clientY:(a[1]+b[1])/2,
      distance:Math.hypot(a[0]-b[0],a[1]-b[1]) };
  }
  function beginPinch() {
    const centre = pair();
    pinch.current = {world:position(centre), distance:Math.max(1,centre.distance), zoom,
      unit:1/ref.current.getScreenCTM().a};
    gesture.current = null;
  }
  function move(event) {
    if (!contacts.current.has(event.pointerId)) return;
    contacts.current.set(event.pointerId,[event.clientX,event.clientY]);
    if (pinch.current && contacts.current.size >= 2) {
      const base = pinch.current, centre = pair(), rect = ref.current.getBoundingClientRect();
      const next = Math.max(1,Math.min(12,base.zoom * centre.distance/base.distance));
      const units = base.unit*base.zoom/next;
      setZoom(next);
      setPan([
        Math.max(-w/2,Math.min(w/2,base.world[0]-w/2-(centre.clientX-rect.left-rect.width/2)*units)),
        Math.max(-h/2,Math.min(h/2,base.world[1]-h/2-(centre.clientY-rect.top-rect.height/2)*units)),
      ]);
      return;
    }
    const g = gesture.current;
    if (!g) return;
    const dx = event.clientX - g.client[0],
      dy = event.clientY - g.client[1];
    if (Math.hypot(dx, dy) > 4) g.moved = true;
    if (g.moved && g.vertex === null) {
      const scale = ref.current.getScreenCTM().a;
      setPan([
        Math.max(-w / 2, Math.min(w / 2, g.pan[0] - dx / scale)),
        Math.max(-h / 2, Math.min(h / 2, g.pan[1] - dy / scale)),
      ]);
    }
  }
  function up(event) {
    if (!contacts.current.delete(event.pointerId)) return;
    if (pinch.current) {
      if (contacts.current.size >= 2) beginPinch();
      else {
        pinch.current = null;
        const [client] = contacts.current.values();
        gesture.current = client ? {client,pan,vertex:null,moved:true} : null;
      }
      return;
    }
    const g = gesture.current;
    gesture.current = null;
    if (!g || event.type === 'pointercancel' || event.type === 'lostpointercapture') return;
    const p = position(event);
    if (g.vertex !== null && onVertex) return onVertex(g.vertex, p, unit * 12);
    if (g.moved) return;
    if (onPoint) onPoint(p, unit * 12);
    else if (g.walkwayVertex && onSelectPathPoint) {
      const [fId, vIdx] = g.walkwayVertex.split(':');
      const feat = features.find((f) => f.id === fId);
      const pt = feat?.points?.[Number(vIdx)];
      if (feat && pt) onSelectPathPoint({ feature: feat, point: pt, isVertex: true });
    } else if (g.roomId && isZoomedIn && onSelectRoom) {
      onSelectRoom({ id: g.roomId });
    } else if (g.id) {
      const clickedFeat = features.find((f) => f.id === g.id);
      if (clickedFeat && clickedFeat.id === selected && isWalkway(clickedFeat.kind) && onSelectPathPoint) {
        const snapped = snapToWalkway(p, [clickedFeat], Math.max(8, 14 * unit));
        if (snapped) {
          onSelectPathPoint({ feature: clickedFeat, point: snapped, isVertex: false });
          return;
        }
      }
      onSelect?.(clickedFeat, p);
    } else onBackground?.(p);
  }
  const ordered = [...features].sort((a, b) => order(a.kind) - order(b.kind));
  const grid = Math.pow(10, Math.floor(Math.log10(Math.max(w, h) / 12)));
  return (
    <div className="atlas-canvas">
      <svg
        ref={ref}
        viewBox={[viewX, viewY, width, height].join(' ')}
        aria-label={compound.name + ' site map'}
        role="img"
        style={{ cursor: onPoint ? 'crosshair' : 'grab', touchAction: 'none' }}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        onLostPointerCapture={up}
      >
        <defs>
          <pattern id="atlas-grid" width={grid} height={grid} patternUnits="userSpaceOnUse">
            <path
              d={'M ' + grid + ' 0 H 0 V ' + grid}
              fill="none"
              stroke="#C6C8B8"
              strokeWidth={unit}
              opacity=".45"
            />
          </pattern>
          <radialGradient id="atlas-torch-beam" cx="0" cy="0" r={28 * unit} gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#2563EB" stopOpacity="0.42" />
            <stop offset="55%" stopColor="#2563EB" stopOpacity="0.16" />
            <stop offset="100%" stopColor="#2563EB" stopOpacity="0" />
          </radialGradient>
        </defs>
        <rect
          x="0"
          y="0"
          width={w}
          height={h}
          fill="#F4F4F1"
          stroke="#C6C8B8"
          strokeWidth={unit * 2}
        />
        {compound.boundary?.length >= 3 && <polygon
          points={compound.boundary.join(' ')} fill="#E2E4D4" stroke="#33450D"
          strokeWidth={unit * 2} pointerEvents="none" aria-label="Walked site boundary"
        />}
        {backgroundOverlay?.url && (
          <image
            href={backgroundOverlay.url}
            x={backgroundOverlay.x}
            y={backgroundOverlay.y}
            width={backgroundOverlay.width}
            height={backgroundOverlay.height}
            opacity={backgroundOverlay.opacity}
            preserveAspectRatio="none"
            pointerEvents="none"
          />
        )}
        {showGrid && <rect width={w} height={h} fill="url(#atlas-grid)" />}
        {ordered.map((f) => {
          const type = featureTypes[f.kind],
            pts = f.points;
          if (!type || !pts?.length) return null;
          const active = f.id === selected,
            color = active ? '#A23E1E' : type.color;
          const center = pts.reduce(
            (p, v) => [p[0] + v[0] / pts.length, p[1] + v[1] / pts.length],
            [0, 0],
          );
          const Icon = symbols[f.kind] || MapPin;
          const lineWidth = f.kind === 'road' ? 7 : 2.4;
          return (
            <g key={f.id} data-feature={f.id} data-kind={f.kind} className="atlas-feature">
              <title>{f.name}</title>
              {type.shape === 'area' && (
                <polygon
                  points={pts.join(' ')}
                  fill={type.color}
                  stroke={active ? '#A23E1E' : '#76786B'}
                  strokeWidth={unit * (active ? 3 : 1.3)}
                  strokeLinejoin="round"
                />
              )}
              {f.kind === 'building' && f.building_id && bundle && (() => {
                const preview = buildGroundFloorPreview(f.building_id, pts, bundle);
                if (!preview) return null;
                const shownRoomCats = new Set();
                return (
                  <g pointerEvents={isZoomedIn && onSelectRoom ? 'auto' : 'none'}>
                    {preview.rooms.map((r) => (
                      <polygon
                        key={`pv-r-${r.id}`}
                        data-room={r.id}
                        points={r.points.join(' ')}
                        fill={r.color || '#F9F9F6'}
                        stroke={isZoomedIn ? '#52652A' : '#76786B'}
                        strokeWidth={unit * (isZoomedIn ? 1.0 : 0.6)}
                        opacity={isZoomedIn ? 0.92 : 0.45}
                        style={isZoomedIn && onSelectRoom ? { cursor: 'pointer' } : undefined}
                      />
                    ))}
                    {isZoomedIn && preview.edges?.map((ed) => (
                      <line
                        key={`pv-e-${ed.id}`}
                        x1={ed.x1}
                        y1={ed.y1}
                        x2={ed.x2}
                        y2={ed.y2}
                        stroke="#52652A"
                        strokeWidth={Math.max(0.35, unit * 2.2)}
                        strokeDasharray={`${unit * 4} ${unit * 3}`}
                        strokeLinecap="round"
                        opacity={0.85}
                        pointerEvents="none"
                      />
                    ))}
                    {preview.walls.map((wl) => (
                      <line
                        key={`pv-w-${wl.id}`}
                        x1={wl.x1}
                        y1={wl.y1}
                        x2={wl.x2}
                        y2={wl.y2}
                        stroke="#1A1C1B"
                        strokeWidth={Math.max(wl.thickness, unit * (isZoomedIn ? 2.0 : 1.4))}
                        strokeLinecap="round"
                        opacity={isZoomedIn ? 0.9 : 0.55}
                        pointerEvents="none"
                      />
                    ))}
                    {isZoomedIn && preview.nodes.map((n) => (
                      <circle
                        key={`pv-nd-${n.id}`}
                        cx={n.x}
                        cy={n.y}
                        r={unit * 3.5}
                        fill={n.category === 'entrance' ? '#D1603D' : '#33450D'}
                        stroke="#FFFFFF"
                        strokeWidth={unit * 1.2}
                        pointerEvents="none"
                      />
                    ))}
                    {showNames && (!cleanLabels || isZoomedIn) && preview.rooms.map((r) => {
                      if (!r.name || (!isZoomedIn && !activeLabelSet.has(r.category))) return null;
                      shownRoomCats.add(r.category);
                      return (
                        <text
                          key={`pv-rl-${r.id}`}
                          x={r.center[0]}
                          y={r.center[1]}
                          fontSize={unit * (isZoomedIn ? 10 : 9)}
                          textAnchor="middle"
                          className="atlas-label"
                          strokeWidth={2.2 * unit}
                          opacity={isZoomedIn ? 1 : 0.9}
                          pointerEvents="none"
                        >
                          {r.name}
                        </text>
                      );
                    })}
                    {showNames && (!cleanLabels || isZoomedIn) && preview.nodes.map((n) => {
                      if (!n.label || (!isZoomedIn && !activeLabelSet.has(n.category))) return null;
                      if (!isZoomedIn && shownRoomCats.has(n.category)) return null;
                      return (
                        <text
                          key={`pv-nl-${n.id}`}
                          x={n.x}
                          y={n.y}
                          fontSize={unit * (isZoomedIn ? 9.5 : 9)}
                          textAnchor="middle"
                          className="atlas-label"
                          strokeWidth={2.2 * unit}
                          opacity={isZoomedIn ? 1 : 0.9}
                          pointerEvents="none"
                        >
                          {n.label}
                        </text>
                      );
                    })}
                  </g>
                );
              })()}
              {type.shape === 'line' && (
                <>
                  <polyline
                    points={pts.join(' ')}
                    fill="none"
                    stroke={color}
                    strokeWidth={Math.max(lineWidth, 3 * unit)}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <polyline
                    points={pts.join(' ')}
                    fill="none"
                    stroke="transparent"
                    strokeWidth={12 * unit}
                  />
                </>
              )}
              {type.shape === 'point' && (() => {
                const isCompactEntrance = cleanLabels && f.kind === 'entrance' && selected !== f.id;
                const r = isCompactEntrance ? 8.5 : cleanLabels ? 11.5 : 13;
                const iconSize = isCompactEntrance ? 11 : cleanLabels ? 14 : 16;
                const half = iconSize / 2;
                return (
                  <g transform={'translate(' + pts[0].join(' ') + ') scale(' + unit + ')'}>
                    <circle r={r} fill={color} stroke="#fff" strokeWidth={isCompactEntrance ? 1.6 : 2} />
                    <Icon x={-half} y={-half} width={iconSize} height={iconSize} color="white" strokeWidth={2} />
                  </g>
                );
              })()}
              {showNames &&
                (!cleanLabels ||
                  selected === f.id ||
                  (type.shape !== 'line' && f.kind !== 'entrance')) && (
                  <text
                    x={center[0]}
                    y={
                      center[1] +
                      (type.shape === 'point' ? (cleanLabels ? 20 : 25) : 4) * unit
                    }
                    fontSize={(cleanLabels ? (selected === f.id ? 11.5 : 10.5) : 13) * unit}
                    textAnchor="middle"
                    className="atlas-label"
                    strokeWidth={(cleanLabels ? 2.4 : 3) * unit}
                  >
                    {f.name}
                  </text>
                )}
            </g>
          );
        })}
        {showWalkwayNodes &&
          !onPoint &&
          ordered
            .filter((f) => isWalkway(f.kind))
            .flatMap((f) =>
              f.points.map(([x, y], i) => {
                const isSelectedPt =
                  selectedPathPoint &&
                  Math.hypot(selectedPathPoint[0] - x, selectedPathPoint[1] - y) < 0.05;
                return (
                  <circle
                    key={`wk-pt-${f.id}-${i}`}
                    data-walkway-point={`${f.id}:${i}`}
                    cx={x}
                    cy={y}
                    r={(isSelectedPt ? 5.5 : 3.5) * unit}
                    fill={isSelectedPt ? '#D1603D' : '#FFFFFF'}
                    stroke={isSelectedPt ? '#FFFFFF' : '#33450D'}
                    strokeWidth={(isSelectedPt ? 2 : 1.4) * unit}
                    style={{ cursor: 'pointer' }}
                  />
                );
              }),
            )}
        {selectedPathPoint && (
          <circle
            cx={selectedPathPoint[0]}
            cy={selectedPathPoint[1]}
            r={6 * unit}
            fill="rgba(209, 96, 61, 0.25)"
            stroke="#D1603D"
            strokeWidth={2 * unit}
            pointerEvents="none"
          />
        )}
        {onPoint &&
          ordered
            .filter((f) => isWalkway(f.kind))
            .flatMap((f) =>
              f.points.map(([x, y], i) => (
                <circle
                  key={f.id + i}
                  cx={x}
                  cy={y}
                  r={3 * unit}
                  fill="white"
                  stroke="#33450D"
                  strokeWidth={unit}
                  pointerEvents="none"
                />
              )),
            )}
        {(routes.length ? routes : route.length > 1 ? [route] : []).map(
          (segNodes, idx) =>
            segNodes.length > 1 && (
              <polyline
                key={`outdoor-route-${idx}`}
                points={segNodes.map((n) => [n.x, n.y]).join(' ')}
                fill="none"
                stroke="#D1603D"
                strokeWidth={5 * unit}
                strokeLinejoin="round"
                strokeLinecap="round"
                pointerEvents="none"
              />
            ),
        )}
        {indoorRoutes.map((item, idx) => {
          const pts = Array.isArray(item) ? item : item?.pts;
          const bridges = Array.isArray(item) ? [] : item?.bridges || [];
          if (!pts?.length) return null;
          return (
            <g key={`indoor-route-${idx}`} pointerEvents="none">
              {pts.length > 1 && (
                <polyline
                  points={pts.join(' ')}
                  fill="none"
                  stroke="#D1603D"
                  strokeWidth={4.5 * unit}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )}
              {bridges.map((bPts, bIdx) => (
                <polyline
                  key={`indoor-bridge-${idx}-${bIdx}`}
                  points={bPts.join(' ')}
                  fill="none"
                  stroke="#D1603D"
                  strokeWidth={4.5 * unit}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              ))}
            </g>
          );
        })}
        {origin && (
          <g pointerEvents="none">
            {walking && (
              <circle
                cx={origin.x}
                cy={origin.y}
                r={15 * unit}
                fill="rgba(37, 99, 235, 0.18)"
              >
                <animate
                  attributeName="r"
                  values={`${10 * unit};${20 * unit};${10 * unit}`}
                  dur="1.8s"
                  repeatCount="indefinite"
                />
                <animate
                  attributeName="opacity"
                  values="0.5;0.15;0.5"
                  dur="1.8s"
                  repeatCount="indefinite"
                />
              </circle>
            )}
            {walking && Number.isFinite(heading) && (
              <g transform={`translate(${origin.x} ${origin.y}) rotate(${heading})`}>
                <path
                  d={`M 0 0 L ${-14 * unit} ${-24 * unit} A ${28 * unit} ${28 * unit} 0 0 1 ${14 * unit} ${-24 * unit} Z`}
                  fill="url(#atlas-torch-beam)"
                />
              </g>
            )}
            <circle
              cx={origin.x}
              cy={origin.y}
              r={7 * unit}
              fill={walking ? '#2563EB' : '#33450D'}
              stroke="white"
              strokeWidth={2 * unit}
            />
          </g>
        )}
        {destination && (
          <circle
            cx={destination.x}
            cy={destination.y}
            r={7 * unit}
            fill="#A23E1E"
            stroke="white"
            strokeWidth={2 * unit}
            pointerEvents="none"
          />
        )}
        {draft.length > 0 && (
          <g>
            {featureTypes[draftKind]?.shape === 'area' && (
              <polygon points={draft.join(' ')} fill="rgba(209, 96, 61, 0.2)" />
            )}
            <polyline
              points={draft.join(' ')}
              fill="none"
              stroke="#D1603D"
              strokeDasharray={[6 * unit, 3 * unit].join(' ')}
              strokeWidth={2.5 * unit}
            />
            {draft.map(([x, y], i) => (
              <circle
                key={i}
                data-vertex={i}
                cx={x}
                cy={y}
                r={5 * unit}
                fill="#fff"
                stroke="#D1603D"
                strokeWidth={2 * unit}
              />
            ))}
          </g>
        )}
      </svg>
      <div className="atlas-zoom">
        <button aria-label="Zoom in" onClick={() => setZoom((z) => Math.min(12, z * 1.5))}>
          <Plus size={18} />
        </button>
        <button
          aria-label="Zoom out"
          onClick={() =>
            setZoom((z) => {
              const next = Math.max(1, z / 1.5);
              if (next <= 1.01) setPan([0, 0]);
              if (next < 1.5) onClearFocus?.();
              return next;
            })
          }
        >
          <Minus size={18} />
        </button>
        <button
          aria-label="Fit site"
          onClick={() => {
            setZoom(1);
            setPan([0, 0]);
            onClearFocus?.();
          }}
        >
          <Maximize size={16} />
        </button>
      </div>
      <span className="atlas-size">
        {w} × {h} m
      </span>
    </div>
  );
}
