import { LocateFixed, Plus, Minus } from 'lucide-react';
import { CATEGORY_COLORS } from '../../lib/theme';
import { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import { Stage, Layer, Image as KonvaImage, Line, Circle, Group, Text, Wedge } from 'react-konva';
import { getRoomCenter } from '../../lib/pathfinding';

// Helper: Calculate solid wall sub-segments by cutting gaps for doors
function getWallSegmentsWithDoors(wall, wallDoors) {
  const dx = wall.x2 - wall.x1;
  const dy = wall.y2 - wall.y1;
  const len = Math.hypot(dx, dy);

  if (!wallDoors || wallDoors.length === 0 || len < 5) {
    return [{ x1: wall.x1, y1: wall.y1, x2: wall.x2, y2: wall.y2 }];
  }

  const intervals = wallDoors
    .map((d) => {
      const halfT = (d.width || 40) / len / 2;
      const t = d.position_along_wall || 0.5;
      return {
        start: Math.max(0, t - halfT),
        end: Math.min(1, t + halfT),
        door: d,
      };
    })
    .sort((a, b) => a.start - b.start);

  const segments = [];
  let currentT = 0;

  for (const iv of intervals) {
    if (iv.start > currentT + 0.005) {
      segments.push({
        x1: wall.x1 + currentT * dx,
        y1: wall.y1 + currentT * dy,
        x2: wall.x1 + iv.start * dx,
        y2: wall.y1 + iv.start * dy,
      });
    }
    currentT = Math.max(currentT, iv.end);
  }

  if (currentT < 0.995) {
    segments.push({
      x1: wall.x1 + currentT * dx,
      y1: wall.y1 + currentT * dy,
      x2: wall.x2,
      y2: wall.y2,
    });
  }

  return segments;
}

// Google Maps Aesthetic Theme
const THEME = {
  background: '#e9edf2',
  rooms: {
    washroom: { fill: '#BDE3F4', stroke: '#90C7DF' },
    entrance: { fill: '#F9E5A3', stroke: '#E3C966' },
    stairs: { fill: '#D3D3D3', stroke: '#A9A9A9' },
    lift: { fill: '#D3D3D3', stroke: '#A9A9A9' },
    office: { fill: '#F2ECE4', stroke: '#E8EAED' },
    department: { fill: '#E6E1D8', stroke: '#D7D1C6' },
    lab: { fill: '#F2ECE4', stroke: '#E8EAED' },
    other: { fill: '#F8F9FA', stroke: '#E8EAED' }
  },
  path: {
    color: '#8AB4F8',
    width: 6,
    outline: '#FFFFFF',
    outlineWidth: 10
  },
  route: {
    color: '#097aff', // Blue route
    width: 8,
    glow: '#60A5FA',
    glowWidth: 16
  }
};

export default function VisitorMap({
  blueprintUrl,
  rooms = [],
  walls = [],
  doors = [],
  nodes = [],
  edges = [],
  currentLocationNodeId = null,
  liveLocation = null, // { x, y, heading }
  path = [],
  onPickRoom, onPickPoint, target,
}) {
  const stageRef = useRef(null);
  const containerRef = useRef(null);
  const [image, setImage] = useState(null);
  const [dimensions, setDimensions] = useState({
    width: typeof window !== 'undefined' ? window.innerWidth : 800,
    height: typeof window !== 'undefined' ? Math.max(420, window.innerHeight - 260) : 500,
  });

  // Viewport State
  const [scale, setScale] = useState(1);
  const [position, setPosition] = useState({ x: 0, y: 0 });
  const [isAnimating, setIsAnimating] = useState(false);

  // Smooth Live Position State & Ref
  const [displayPos, setDisplayPos] = useState(null);
  const displayPosRef = useRef(null);
  const animFrameRef = useRef(null);

  // Radar Pulse State
  const [pulseRadius, setPulseRadius] = useState(12);

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      if (width && height) setDimensions({ width, height });
    });
    observer.observe(containerRef.current);
    return () => observer.disconnect();
  }, []);

  // Load Blueprint Image
  useEffect(() => {
    if (!blueprintUrl) return;
    const img = new window.Image();
    img.src = blueprintUrl;
    img.crossOrigin = 'anonymous';
    img.onload = () => setImage(img);
  }, [blueprintUrl]);

  // Smooth interpolation for live position & heading
  useEffect(() => {
    let target = null;
    if (liveLocation && typeof liveLocation.x === 'number' && typeof liveLocation.y === 'number') {
      target = {
        x: liveLocation.x,
        y: liveLocation.y,
        heading: liveLocation.heading ?? 0
      };
    } else if (currentLocationNodeId) {
      const node = nodes.find(n => n.id === currentLocationNodeId);
      if (node) {
        target = {
          x: node.x,
          y: node.y,
          heading: 0
        };
      }
    }

    if (!target) { displayPosRef.current=null; setDisplayPos(null); return; }

    // Instant snap for the very first reading
    if (!displayPosRef.current || liveLocation?.stepCount === 0) {
      displayPosRef.current = target;
      setDisplayPos(target);
      return;
    }

    if (animFrameRef.current) {
      cancelAnimationFrame(animFrameRef.current);
    }

    const animate = () => {
      const cur = displayPosRef.current;
      if (!cur) return;

      const dx = target.x - cur.x;
      const dy = target.y - cur.y;
      const dist = Math.hypot(dx, dy);

      // Shortest path circular angle difference for heading
      const diffHeading = ((target.heading - cur.heading + 540) % 360) - 180;

      if (dist < 0.2 && Math.abs(diffHeading) < 0.3) {
        displayPosRef.current = target;
        setDisplayPos(target);
        return;
      }

      // Smooth lerp factor (~15% per frame at 60fps)
      const nextPos = {
        x: cur.x + dx * 0.15,
        y: cur.y + dy * 0.15,
        heading: (cur.heading + diffHeading * 0.15 + 360) % 360
      };

      displayPosRef.current = nextPos;
      setDisplayPos(nextPos);
      animFrameRef.current = requestAnimationFrame(animate);
    };

    animFrameRef.current = requestAnimationFrame(animate);

    return () => {
      if (animFrameRef.current) {
        cancelAnimationFrame(animFrameRef.current);
      }
    };
  }, [liveLocation, currentLocationNodeId, nodes]);

  // Radar Pulse Loop
  useEffect(() => {
    const interval = setInterval(() => {
      setPulseRadius(r => (r >= 22 ? 12 : r + 1.5));
    }, 100);
    return () => clearInterval(interval);
  }, []);

  // Calculate bounding box and fit map to viewport
  const fitToContent = useCallback(() => {
    const allX = [];
    const allY = [];

    rooms.forEach((r) => {
      if (!r.shape_data) return;
      if (typeof r.shape_data[0] === 'number') {
        for (let i = 0; i < r.shape_data.length; i += 2) {
          allX.push(r.shape_data[i]);
          allY.push(r.shape_data[i + 1]);
        }
      } else if (Array.isArray(r.shape_data[0])) {
        r.shape_data.forEach((pt) => {
          allX.push(pt[0]);
          allY.push(pt[1]);
        });
      }
    });

    nodes.forEach((n) => {
      allX.push(n.x);
      allY.push(n.y);
    });

    walls.forEach((w) => {
      allX.push(w.x1, w.x2);
      allY.push(w.y1, w.y2);
    });

    if (image) {
      allX.push(0, image.width);
      allY.push(0, image.height);
    }

    if (allX.length === 0) {
      setScale(1);
      setPosition({ x: 0, y: 0 });
      return;
    }

    const minX = Math.min(...allX);
    const maxX = Math.max(...allX);
    const minY = Math.min(...allY);
    const maxY = Math.max(...allY);

    const padding = 50;
    const contentW = Math.max(maxX - minX, 60);
    const contentH = Math.max(maxY - minY, 60);

    const fitScaleX = (dimensions.width - padding * 2) / contentW;
    const fitScaleY = (dimensions.height - padding * 2) / contentH;
    const fitScale = Math.min(Math.max(Math.min(fitScaleX, fitScaleY), 0.2), 3.0);

    const contentCenterX = (minX + maxX) / 2;
    const contentCenterY = (minY + maxY) / 2;

    setScale(fitScale);
    setPosition({
      x: dimensions.width / 2 - contentCenterX * fitScale,
      y: dimensions.height / 2 - contentCenterY * fitScale,
    });
  }, [rooms, nodes, walls, image, dimensions]);

  const nodeIndex=useMemo(()=>new Map(nodes.map(n=>[n.id,n])),[nodes]);
  useEffect(() => {
    const points=path.map(id=>nodeIndex.get(id)).filter(Boolean);
    if(points.length < 2) { fitToContent(); return; }
    const xs=points.map(n=>n.x), ys=points.map(n=>n.y);
    const left=Math.min(...xs), top=Math.min(...ys), right=Math.max(...xs), bottom=Math.max(...ys);
    const scale=Math.min(4,(dimensions.width-72)/Math.max(1,right-left),(dimensions.height-72)/Math.max(1,bottom-top));
    setScale(scale);
    setPosition({x:dimensions.width/2-(left+right)/2*scale,y:dimensions.height/2-(top+bottom)/2*scale});
  }, [path,nodeIndex,dimensions,fitToContent]);
  // Recenter helper: focus on live user location or re-fit content
  const handleRecenter = useCallback(() => {
    const target =
      displayPos ||
      (currentLocationNodeId ? nodes.find((n) => n.id === currentLocationNodeId) : null);

    if (target && stageRef.current) {
      const targetX = dimensions.width / 2 - target.x * scale;
      const targetY = dimensions.height / 2 - target.y * scale;
      setPosition({ x: targetX, y: targetY });
    } else {
      fitToContent();
    }
  }, [displayPos, currentLocationNodeId, nodes, dimensions, scale, fitToContent]);

  // Handle Zoom
  const handleWheel = useCallback((e) => {
    e.evt.preventDefault();
    const stage = stageRef.current;
    if (!stage) return;

    const scaleBy = 1.1;
    const oldScale = stage.scaleX();
    const pointer = stage.getPointerPosition();

    const mousePointTo = {
      x: (pointer.x - stage.x()) / oldScale,
      y: (pointer.y - stage.y()) / oldScale,
    };

    const newScale = e.evt.deltaY > 0 ? oldScale / scaleBy : oldScale * scaleBy;
    const clampedScale = Math.max(0.2, Math.min(newScale, 5));

    setScale(clampedScale);
    setPosition({
      x: pointer.x - mousePointTo.x * clampedScale,
      y: pointer.y - mousePointTo.y * clampedScale,
    });
  }, []);

  // Dynamic Route Line Points (shortening behind the visitor as they walk)
  const routePoints = useMemo(() => {
    if (!path || path.length === 0) return [];
    const nodesMap = new Map(nodes.map(n => [n.id, n]));

    // If no live position, render the standard path
    if (!displayPos) {
      const pts = [];
      path.forEach(nodeId => {
        const node = nodesMap.get(nodeId);
        if (node) pts.push(node.x, node.y);
      });
      return pts;
    }

    if (path.length === 1) {
      const target = nodesMap.get(path[0]);
      return target ? [displayPos.x, displayPos.y, target.x, target.y] : [];
    }

    // Find the closest path segment to displayPos
    let bestSegIndex = -1;
    let minSegDist = Infinity;

    for (let i = 0; i < path.length - 1; i++) {
      const a = nodesMap.get(path[i]);
      const b = nodesMap.get(path[i + 1]);
      if (!a || !b) continue;

      if (liveLocation?.nodeId && a.id !== liveLocation.nodeId && b.id !== liveLocation.nodeId) continue;
      if (liveLocation?.edgeNodes && ![a,b].every(n => liveLocation.edgeNodes.includes(n.id) || n.edgeNodes?.every(id => liveLocation.edgeNodes.includes(id)))) continue;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const lenSq = dx * dx + dy * dy;
      let t = 0;
      if (lenSq > 0) {
        t = Math.max(0, Math.min(1, ((displayPos.x - a.x) * dx + (displayPos.y - a.y) * dy) / lenSq));
      }
      const projX = a.x + t * dx;
      const projY = a.y + t * dy;
      const dist = Math.hypot(displayPos.x - projX, displayPos.y - projY);

      if (dist < minSegDist) {
        minSegDist = dist;
        bestSegIndex = i;
      }
    }

    // Polyline begins directly from the visitor's live location
    // and continues along the remaining destination nodes
    if (bestSegIndex < 0) return path.flatMap(id => {
      const n = nodesMap.get(id);
      return n ? [n.x,n.y] : [];
    });
    const pts = [displayPos.x, displayPos.y];
    for (let j = bestSegIndex + 1; j < path.length; j++) {
      const node = nodesMap.get(path[j]);
      if (node) {
        pts.push(node.x, node.y);
      }
    }

    return pts;
  }, [path, nodes, displayPos, liveLocation]);

  // Route pulse glow animation
  useEffect(() => {
    if (path.length > 0) {
      const interval = setInterval(() => {
        setIsAnimating(a => !a);
      }, 800);
      return () => clearInterval(interval);
    }
  }, [path]);

  // Directional wedge start angle in Konva degrees
  // Konva 0° is +X (East). Our heading 0° is North (-90° Konva).
  // A 60° beam centered on heading starts at (heading - 90 - 30) = (heading - 120)
  const wedgeRotation = displayPos ? (displayPos.heading - 120) : 0;

  return (
    <div ref={containerRef} className="visitor-floor-canvas w-full overflow-hidden relative" style={{ background: THEME.background }}>
      <Stage
        ref={stageRef}
        onClick={event=>{if(event.target === event.target.getStage()) onPickPoint?.(event.target.getRelativePointerPosition());}}
        onTap={event=>{if(event.target === event.target.getStage()) onPickPoint?.(event.target.getRelativePointerPosition());}}
        width={dimensions.width}
        height={dimensions.height}
        scaleX={scale}
        scaleY={scale}
        x={position.x}
        y={position.y}
        onWheel={handleWheel}
        draggable
        onDragEnd={(e) => {
          setPosition({ x: e.target.x(), y: e.target.y() });
        }}
      >
        <Layer>
          {/* Blueprint Image */}
          {image && (
            <KonvaImage
              listening={false} image={image}
              opacity={0.8}
            />
          )}

          {/* Walls */}
          {walls && walls.length > 0 && (
            <Group key="visitor-walls">
              {walls.map((wall) => {
                const wallDoors = (doors || []).filter((d) => d.wall_id === wall.id);
                const segments = getWallSegmentsWithDoors(wall, wallDoors);
                const thickness = Math.max(3, (wall.thickness || 12)) / scale;

                return (
                  <Group key={`vwall-${wall.id}`}>
                    {segments.map((seg, sIdx) => (
                      <Line
                        key={`${wall.id}-seg-${sIdx}`}
                        points={[seg.x1, seg.y1, seg.x2, seg.y2]}
                        stroke="#1E293B"
                        strokeWidth={thickness}
                        lineCap="round"
                        lineJoin="round"
                        listening={false}
                      />
                    ))}
                  </Group>
                );
              })}
            </Group>
          )}

          {/* Rooms - Pass 1: Polygons (sorted by area descending so larger rooms render first and smaller embedded rooms like baths render on top) */}
          <Group id="room-polygons">
            {[...rooms]
              .sort((a, b) => {
                const getArea = (r) => {
                  if (!r.shape_data) return 0;
                  const pts = typeof r.shape_data[0] === 'number' ? r.shape_data : r.shape_data.flat();
                  if (pts.length < 6) return 0;
                  let area = 0;
                  for (let i = 0; i < pts.length; i += 2) {
                    const x1 = pts[i];
                    const y1 = pts[i + 1];
                    const x2 = pts[(i + 2) % pts.length];
                    const y2 = pts[(i + 3) % pts.length];
                    area += x1 * y2 - x2 * y1;
                  }
                  return Math.abs(area) / 2;
                };
                return getArea(b) - getArea(a);
              })
              .map((room) => {
                const style = THEME.rooms[room.category] || {fill:CATEGORY_COLORS[room.category] || THEME.rooms.other.fill,stroke:"#9da99b"};
                const pts = room.shape_data
                  ? typeof room.shape_data[0] === 'number'
                    ? room.shape_data
                    : room.shape_data.flat()
                  : [];

                return (
                  <Line
                    key={`room-poly-${room.id}`}
                    points={pts}
                    onClick={()=>onPickRoom?.(room)}
                    onTap={()=>onPickRoom?.(room)}
                    fill={room.color || style.fill}
                    stroke={style.stroke}
                    shadowColor="#41546c"
                    shadowOpacity={0.18}
                    shadowBlur={2 / scale}
                    shadowOffsetY={2 / scale}
                    strokeWidth={2 / scale}
                    closed
                    opacity={0.88}
                    tension={0}
                  />
                );
              })}
          </Group>

          <Group listening={false}>{edges.map(edge=>{
            const a=nodeIndex.get(edge.from_node), b=nodeIndex.get(edge.to_node);
            return a && b && <Line key={edge.id} points={[a.x,a.y,b.x,b.y]} stroke="#7c958d" opacity={0.62} strokeWidth={2/scale} dash={[4/scale,4/scale]} />;
          })}</Group>
          {/* Rooms - Pass 2: Labels (rendered in dedicated group above all room polygons for maximum contrast) */}
          <Group id="room-labels">
            {rooms.map((room) => {
              if (!room.name) return null;
              const center = getRoomCenter(room);
              if (!center) return null;

              // Responsive font sizing: scales naturally with zoom,
              // clamped to 11px-15px equivalent screen size so it is always crisp, legible and never huge
              const screenFontSize = Math.max(11, Math.min(15, 12 * Math.sqrt(scale)));
              const canvasFontSize = screenFontSize / scale;
              const labelWidth = Math.max(120 / scale, (room.name?.length || 0) * canvasFontSize * 0.75);

              return (
                <Text
                  key={`room-label-${room.id}`}
                  x={center.x - labelWidth / 2}
                  y={center.y - canvasFontSize * 0.55}
                  width={labelWidth}
                  align="center"
                  verticalAlign="middle"
                  text={room.name}
                  fontSize={canvasFontSize}
                  fill="#111827"
                  fontFamily="Inter, system-ui, -apple-system, sans-serif"
                  fontStyle="bold"
                  listening={false}
                />
              );
            })}
          </Group>

          {/* Active Route Overlay (Shortening behind the user) */}
          {target && <Circle x={target.x} y={target.y} radius={7/scale} fill="#16a365" stroke="white" strokeWidth={2/scale} listening={false}/>}
          {routePoints.length > 2 && (
            <Group>
              <Line
                points={routePoints}
                stroke={isAnimating ? THEME.route.glow : "#FFFFFF"}
                strokeWidth={(isAnimating ? THEME.route.glowWidth : THEME.route.width) / scale}
                lineCap="round"
                lineJoin="round"
                opacity={0.85}
                tension={0}
              />
              <Line
                points={routePoints}
                stroke={THEME.route.color}
                strokeWidth={5 / scale}
                lineCap="round"
                lineJoin="round"
                tension={0}
              />
            </Group>
          )}

          {/* Destination Marker */}
          {path.length > 0 && (
            nodes.map(node => {
              if (node.id === path[path.length - 1]) {
                return (
                  <Group key="dest-loc">
                    <Circle
                      x={node.x}
                      y={node.y - (10 / scale)}
                      radius={6 / scale}
                      fill="#147c50"
                      stroke="#FFFFFF"
                      strokeWidth={2 / scale}
                      listening={false}
                    />
                    <Text
                      x={node.x - (15 / scale)}
                      y={node.y + (5 / scale)}
                      text={target?.id===node.id ? "Destination" : "Continue"}
                      fontSize={10 / scale}
                      fill="#147c50"
                      fontStyle="bold"
                      listening={false}
                    />
                  </Group>
                );
              }
              return null;
            })
          )}

          {/* Live Mobile Tracking Marker */}
          {displayPos && (
            <Group key="live-tracking-marker">
              {/* Directional Flashlight / Heading Beam */}
              <Wedge
                x={displayPos.x}
                y={displayPos.y}
                radius={42 / scale}
                angle={60}
                rotation={wedgeRotation}
                fill="rgba(59, 130, 246, 0.22)"
                listening={false}
              />

              {/* Pulsing Radar Signal Ring */}
              <Circle
                x={displayPos.x}
                y={displayPos.y}
                radius={pulseRadius / scale}
                fill="rgba(59, 130, 246, 0.2)"
                stroke="rgba(59, 130, 246, 0.4)"
                strokeWidth={1 / scale}
                listening={false}
              />

              {/* White Outline Ring */}
              <Circle
                x={displayPos.x}
                y={displayPos.y}
                radius={7 / scale}
                fill="#FFFFFF"
                shadowColor="rgba(0, 0, 0, 0.35)"
                shadowBlur={4}
                listening={false}
              />

              {/* Vibrant Blue Location Dot */}
              <Circle
                x={displayPos.x}
                y={displayPos.y}
                radius={5 / scale}
                fill="#2563EB"
                listening={false}
              />

              {/* "You" Indicator Badge */}
              <Text
                x={displayPos.x - (14 / scale)}
                y={displayPos.y + (10 / scale)}
                text={liveLocation ? "You" : "Start"}
                fontSize={10 / scale}
                fill="#1D4ED8"
                fontStyle="bold"
                listening={false}
              />
            </Group>
          )}

        </Layer>
      </Stage>
      
      {/* Overlay UI Controls */}
      <div className="atlas-zoom z-10">
        <button 
          onClick={handleRecenter}
          title="Recenter Map"
          aria-label="Recenter map"
        >
          <LocateFixed size={18} />
        </button>
        <button 
          onClick={() => setScale(s => Math.min(s * 1.4, 5))}
          title="Zoom In"
          aria-label="Zoom in"
        ><Plus size={18} /></button>
        <button 
          onClick={() => setScale(s => Math.max(s / 1.4, 0.2))}
          title="Zoom Out"
          aria-label="Zoom out"
        ><Minus size={18} /></button>
      </div>
    </div>
  );
}
