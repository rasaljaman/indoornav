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
  origin,
  destination,
  showNames = true,
  showGrid = false,
  bundle = null,
  previewLabelCategories = null,
  backgroundOverlay = null,
}) {
  const ref = useRef(null);
  const gesture = useRef(null);
  const contacts = useRef(new Map());
  const pinch = useRef(null);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState([0, 0]);
  const [size,setSize]=useState({width:900,height:580});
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
    else if (g.id)
      onSelect?.(
        features.find((f) => f.id === g.id),
        p,
      );
    else onBackground?.(p);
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
        style={{ cursor: onPoint ? 'crosshair' : 'grab' }}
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
                  <g pointerEvents="none">
                    {preview.rooms.map((r) => (
                      <polygon
                        key={`pv-r-${r.id}`}
                        points={r.points.join(' ')}
                        fill={r.color || '#F9F9F6'}
                        stroke="#76786B"
                        strokeWidth={unit * 0.6}
                        opacity={0.45}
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
                        strokeWidth={Math.max(wl.thickness, unit * 1.4)}
                        strokeLinecap="round"
                        opacity={0.55}
                      />
                    ))}
                    {showNames && preview.rooms.map((r) => {
                      if (!r.name || !activeLabelSet.has(r.category)) return null;
                      shownRoomCats.add(r.category);
                      return (
                        <text
                          key={`pv-rl-${r.id}`}
                          x={r.center[0]}
                          y={r.center[1]}
                          fontSize={9.5 * unit}
                          textAnchor="middle"
                          className="atlas-label"
                          strokeWidth={2.4 * unit}
                          opacity={0.9}
                        >
                          {r.name}
                        </text>
                      );
                    })}
                    {showNames && preview.nodes.map((n) => {
                      if (!n.label || !activeLabelSet.has(n.category)) return null;
                      if (shownRoomCats.has(n.category)) return null;
                      return (
                        <text
                          key={`pv-nl-${n.id}`}
                          x={n.x}
                          y={n.y}
                          fontSize={9.5 * unit}
                          textAnchor="middle"
                          className="atlas-label"
                          strokeWidth={2.4 * unit}
                          opacity={0.9}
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
              {type.shape === 'point' && (
                <g transform={'translate(' + pts[0].join(' ') + ') scale(' + unit + ')'}>
                  <circle r="13" fill={color} stroke="#fff" strokeWidth="2" />
                  <Icon x="-8" y="-8" width="16" height="16" color="white" strokeWidth={2} />
                </g>
              )}
              {showNames && (
                <text
                  x={center[0]}
                  y={center[1] + (type.shape === 'point' ? 25 : 4) * unit}
                  fontSize={13 * unit}
                  textAnchor="middle"
                  className="atlas-label"
                  strokeWidth={3 * unit}
                >
                  {f.name}
                </text>
              )}
            </g>
          );
        })}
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
        {route.length > 1 && (
          <polyline
            points={route.map((n) => [n.x, n.y]).join(' ')}
            fill="none"
            stroke="#D1603D"
            strokeWidth={5 * unit}
            strokeLinejoin="round"
            pointerEvents="none"
          />
        )}
        {[origin, destination].map(
          (n, i) =>
            n && (
              <circle
                key={i}
                cx={n.x}
                cy={n.y}
                r={7 * unit}
                fill={i ? '#A23E1E' : '#33450D'}
                stroke="white"
                strokeWidth={2 * unit}
                pointerEvents="none"
              />
            ),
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
        <button aria-label="Zoom out" onClick={() => setZoom((z) => Math.max(1, z / 1.5))}>
          <Minus size={18} />
        </button>
        <button
          aria-label="Fit site"
          onClick={() => {
            setZoom(1);
            setPan([0, 0]);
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
