import { useCanvasTouch } from './useCanvasTouch';
import { CATEGORY_LABELS, CATEGORY_COLORS } from '../../lib/theme';
import { sitePointToFloor } from '../../lib/buildingFootprint';
import { featureTypes } from '../../lib/compound';
import { projectPointToSegment } from '../../lib/positioning';
import { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import { Stage, Layer, Image as KonvaImage, Line, Circle, Group, Text, Shape, Arc, Rect } from 'react-konva';
import { Maximize2, ZoomIn, ZoomOut, RotateCcw, Check, Undo2, X, Trash2 } from 'lucide-react';

// Node type visual config
const NODE_STYLES = {
  junction:  { fill: '#FFFFFF', stroke: '#33450D', label: 'J' },
  stairs:    { fill: '#FFDBD1', stroke: '#A23E1E', label: 'S' },
  lift:      { fill: '#E2FAAF', stroke: '#33450D', label: 'L' },
  entrance:  { fill: '#FFDBD1', stroke: '#BA1A1A', label: 'E' },
  ramp:      { fill: '#E2E4D4', stroke: '#45483C', label: 'R' },
  room_door: { fill: '#E2FAAF', stroke: '#4A5D23', label: 'D' },
};

// IndoorNav Architectural Theme
const THEME = {
  background: '#F9F9F6',
  grid: 'rgba(198, 200, 184, 0.35)',
  guideLine: '#A23E1E',
  rooms: {
    washroom: { fill: '#E2FAAF', stroke: '#C6C8B8' },
    entrance: { fill: '#FFDBD1', stroke: '#C6C8B8' },
    stairs: { fill: '#E8E8E5', stroke: '#C6C8B8' },
    lift: { fill: '#E2FAAF', stroke: '#C6C8B8' },
    office: { fill: '#FFFFFF', stroke: '#C6C8B8' },
    department: { fill: '#F9F9F6', stroke: '#C6C8B8' },
    lab: { fill: '#EEEEEB', stroke: '#C6C8B8' },
    other: { fill: '#F9F9F6', stroke: '#C6C8B8' }
  },
  path: {
    color: '#52652A',
    width: 6,
    outline: '#FFFFFF',
    outlineWidth: 10,
    selectedOutline: '#D1603D',
  }
};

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

// Helper: Render architectural door symbol with open leaf and 90-degree swing arc
function renderDoorSymbol(door, wall, scale, isSelected, onSelect) {
  const dx = wall.x2 - wall.x1;
  const dy = wall.y2 - wall.y1;
  const len = Math.hypot(dx, dy);
  if (len < 5) return null;

  const t = door.position_along_wall || 0.5;
  const width = door.width || 40;
  const halfT = width / len / 2;
  const angleRad = Math.atan2(dy, dx);
  const angleDeg = (angleRad * 180) / Math.PI;

  const hx = wall.x1 + (t - halfT) * dx;
  const hy = wall.y1 + (t - halfT) * dy;
  const lx = wall.x1 + (t + halfT) * dx;
  const ly = wall.y1 + (t + halfT) * dy;

  const isOut = door.swing_direction?.includes('out');
  const normalAngle = angleRad + (isOut ? -Math.PI / 2 : Math.PI / 2);
  const leafEndX = hx + width * Math.cos(normalAngle);
  const leafEndY = hy + width * Math.sin(normalAngle);

  return (
    <Group
      key={door.id}
      onClick={onSelect}
      onTap={onSelect}
    >
      {/* Hit / click area across the opening */}
      <Line
        points={[hx, hy, lx, ly]}
        stroke={isSelected ? '#D1603D' : 'rgba(74, 93, 35, 0.16)'}
        strokeWidth={14 / scale}
        lineCap="round"
        hitStrokeWidth={24 / scale}
      />

      {/* 90-degree Swing Arc */}
      <Arc
        x={hx}
        y={hy}
        innerRadius={0}
        outerRadius={width}
        angle={90}
        rotation={isOut ? angleDeg - 90 : angleDeg}
        stroke={isSelected ? '#A23E1E' : 'rgba(74, 93, 35, 0.65)'}
        strokeWidth={1.5 / scale}
        dash={[3 / scale, 3 / scale]}
        listening={false}
      />

      {/* Open Door Leaf */}
      <Line
        points={[hx, hy, leafEndX, leafEndY]}
        stroke={isSelected ? '#A23E1E' : '#4A5D23'}
        strokeWidth={2.5 / scale}
        lineCap="round"
        listening={false}
      />

      {/* Hinge Pin */}
      <Circle
        x={hx}
        y={hy}
        radius={3 / scale}
        fill={isSelected ? '#A23E1E' : '#4A5D23'}
        listening={false}
      />
    </Group>
  );
}

export default function CanvasManager({
  currentTool,
  onSwitchTool,
  nodeType = 'junction',
  roomType = 'room',
  blueprintUrl,
  rooms = [],
  nodes = [],
  edges = [],
  qrPoints = [],
  walls = [],
  doors = [],
  layers = { walls: true, rooms: true, graph: true, blueprint: true },
  pixelsPerMeter = 1,
  siteContext = null,
  belowFloorData = null,
  lockedIds = new Set(),
  hiddenIds = new Set(),
  selection = { type: null, id: null, ids: new Set() },
  onSelect,
  onRoomsChange,
  onNodesChange,
  onEdgesChange,
  onWallsChange,
  onDoorsChange,
  onAddDoorWithSuggestion,
  onScaleCalibrated,
  onNodeQrClick,
  onDeleteSelected,
  onSplitEdgeAtPoint,
  gridVisible = true,
  gridSize = 20,
  snapEnabled = true,
  onRoomLiveUpdate,
  routeHighlightNodeIds = [],
  warningEdgeIds = [],
  warningNodeIds = [],
  walkCaptureState = null,
  onWalkAnchorSelect = null,
}) {
  const stageRef = useRef(null);
  const containerRef = useRef(null);

  // Container Dimensions
  const [dimensions, setDimensions] = useState({
    width: window.innerWidth,
    height: window.innerHeight,
  });

  useEffect(() => {
    const element = containerRef.current;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      if (width && height) setDimensions({ width, height });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const [image, setImage] = useState(null);

  // Viewport State (Zoom & Pan)
  const [scale, setScale] = useState(1);
  const [position, setPosition] = useState({ x: 0, y: 0 });

  // Spacebar pan state
  const [isSpacePressed, setIsSpacePressed] = useState(false);
  const [isMiddleMouseDown, setIsMiddleMouseDown] = useState(false);



  // Drawing State
  const [currentRoomPts, setCurrentRoomPts] = useState([]);
  const [currentWallPts, setCurrentWallPts] = useState([]); // [x1, y1] for current wall chain start
  const [doorHoverPreview, setDoorHoverPreview] = useState(null); // { wallId, wall, t, x, y, width }
  const [currentScalePts, setCurrentScalePts] = useState([]);
  const [edgeStartNodeId, setEdgeStartNodeId] = useState(null);
  const [mousePos, setMousePos] = useState({ x: 0, y: 0 });

  // Room Vertex Reshaping & Quick Rectangle Drag States
  const [reshapingRoom, setReshapingRoom] = useState(null); // { id, shape_data }
  const [boxDragStart, setBoxDragStart] = useState(null);
  const [boxPreview, setBoxPreview] = useState(null);
  const isDraggingBoxRef = useRef(false);
  const [nodeSnapPreview, setNodeSnapPreview] = useState(null); // { x, y, type, label, snapped }

  // Smart Alignment Guides State
  const [activeGuides, setActiveGuides] = useState([]);

  // Simulated / Active Route highlight segments on this floor
  const routeSegmentsOnThisFloor = useMemo(() => {
    if (!routeHighlightNodeIds || routeHighlightNodeIds.length < 2) return [];
    const segments = [];
    const nodesMap = new Map(nodes.map((n) => [n.id, n]));
    for (let i = 0; i < routeHighlightNodeIds.length - 1; i++) {
      const n1 = nodesMap.get(routeHighlightNodeIds[i]);
      const n2 = nodesMap.get(routeHighlightNodeIds[i + 1]);
      if (n1 && n2) {
        segments.push([n1.x, n1.y, n2.x, n2.y]);
      }
    }
    return segments;
  }, [routeHighlightNodeIds, nodes]);

  // Load Blueprint Image
  useEffect(() => {
    if (!blueprintUrl) {
      setImage(null);
      return;
    }
    const img = new window.Image();
    img.src = blueprintUrl;
    img.crossOrigin = 'anonymous';
    img.onload = () => setImage(img);
  }, [blueprintUrl]);

  // Track Spacebar and Escape keys
  useEffect(() => {
    function handleKeyDown(e) {
      if (e.code === 'Space' && !e.repeat) {
        if (e.target.tagName !== 'INPUT' && e.target.tagName !== 'TEXTAREA') {
          e.preventDefault();
          setIsSpacePressed(true);
        }
      }
      if (e.key === 'Escape') {
        setCurrentWallPts([]);
        setCurrentRoomPts([]);
        setCurrentScalePts([]);
        setEdgeStartNodeId(null);
        setDoorHoverPreview(null);
      }
    }
    function handleKeyUp(e) {
      if (e.code === 'Space') {
        setIsSpacePressed(false);
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
    };
  }, []);

  // Snapping helper
  const snapCoord = useCallback((val) => {
    if (!snapEnabled || !gridSize || gridSize <= 0) return val;
    return Math.round(val / gridSize) * gridSize;
  }, [snapEnabled, gridSize]);

  // Direct point snap to existing door openings, wall corners, room vertices, and nodes
  const snapPointToElements = useCallback((rawX, rawY, excludeWallId = null) => {
    const threshold = 16 / scale;

    // 1. Door openings (highest priority for corridor connectivity)
    for (const d of (doors || [])) {
      const wall = (walls || []).find((w) => w.id === d.wall_id);
      if (!wall) continue;
      const dx = wall.x2 - wall.x1;
      const dy = wall.y2 - wall.y1;
      const t = d.position_along_wall || 0.5;
      const doorX = wall.x1 + t * dx;
      const doorY = wall.y1 + t * dy;
      if (Math.hypot(rawX - doorX, rawY - doorY) <= threshold) {
        return { x: doorX, y: doorY, snapped: true, type: 'door', label: 'Door Opening' };
      }
    }

    // 2. Existing wall endpoints (for clean room/corridor corners)
    for (const w of (walls || [])) {
      if (w.id === excludeWallId) continue;
      if (Math.hypot(rawX - w.x1, rawY - w.y1) <= threshold) {
        return { x: w.x1, y: w.y1, snapped: true, type: 'wall_corner', label: 'Wall Corner' };
      }
      if (Math.hypot(rawX - w.x2, rawY - w.y2) <= threshold) {
        return { x: w.x2, y: w.y2, snapped: true, type: 'wall_corner', label: 'Wall Corner' };
      }
    }

    // 2B. Existing wall segments (so walls can start/end anywhere along an existing wall)
    let bestWallSnap = null;
    let bestWallDist = Infinity;
    for (const w of (walls || [])) {
      if (w.id === excludeWallId) continue;
      const wallThreshold = Math.max(threshold, ((w.thickness || 12) / 2) + 6 / scale);
      const proj = projectPointToSegment(rawX, rawY, w.x1, w.y1, w.x2, w.y2);
      if (proj.dist <= wallThreshold && proj.dist < bestWallDist) {
        bestWallDist = proj.dist;
        bestWallSnap = {
          x: Math.round(proj.x * 10) / 10,
          y: Math.round(proj.y * 10) / 10,
          snapped: true,
          type: 'wall_line',
          label: 'Existing Wall',
        };
      }
    }
    if (bestWallSnap) return bestWallSnap;

    // 3. Room vertices
    for (const r of (rooms || [])) {
      if (!r.shape_data) continue;
      for (let i = 0; i < r.shape_data.length; i += 2) {
        const rx = r.shape_data[i];
        const ry = r.shape_data[i + 1];
        if (Math.hypot(rawX - rx, rawY - ry) <= threshold) {
          return { x: rx, y: ry, snapped: true, type: 'room_vertex', label: 'Room Vertex' };
        }
      }
    }

    // 4. Existing Nodes
    for (const n of (nodes || [])) {
      if (Math.hypot(rawX - n.x, rawY - n.y) <= threshold) {
        return { x: n.x, y: n.y, snapped: true, type: 'node', label: 'Node' };
      }
    }

    // 5. Default grid snap
    return {
      x: snapCoord(rawX),
      y: snapCoord(rawY),
      snapped: false,
      type: 'grid',
      label: 'Grid',
    };
  }, [walls, rooms, nodes, doors, scale, snapCoord]);

  // Compute Alignment Candidates
  const getAlignmentCandidates = useCallback((excludeId, excludeType) => {
    const xTargets = [];
    const yTargets = [];

    nodes.forEach((n) => {
      if (excludeType === 'node' && n.id === excludeId) return;
      xTargets.push({ pos: n.x, label: 'Node' });
      yTargets.push({ pos: n.y, label: 'Node' });
    });

    walls.forEach((w) => {
      if (excludeType === 'wall' && w.id === excludeId) return;
      xTargets.push({ pos: w.x1, label: 'Wall Corner' });
      xTargets.push({ pos: w.x2, label: 'Wall Corner' });
      yTargets.push({ pos: w.y1, label: 'Wall Corner' });
      yTargets.push({ pos: w.y2, label: 'Wall Corner' });
    });

    rooms.forEach((r) => {
      if (excludeType === 'room' && r.id === excludeId) return;
      if (!r.shape_data || r.shape_data.length < 4) return;
      const xs = [];
      const ys = [];
      for (let i = 0; i < r.shape_data.length; i += 2) {
        xs.push(r.shape_data[i]);
        ys.push(r.shape_data[i + 1]);
      }
      const minX = Math.min(...xs);
      const maxX = Math.max(...xs);
      const midX = (minX + maxX) / 2;
      const minY = Math.min(...ys);
      const maxY = Math.max(...ys);
      const midY = (minY + maxY) / 2;

      xTargets.push({ pos: minX, label: 'Room Edge' });
      xTargets.push({ pos: midX, label: 'Room Center' });
      xTargets.push({ pos: maxX, label: 'Room Edge' });

      yTargets.push({ pos: minY, label: 'Room Edge' });
      yTargets.push({ pos: midY, label: 'Room Center' });
      yTargets.push({ pos: maxY, label: 'Room Edge' });
    });

    return { xTargets, yTargets };
  }, [nodes, rooms]);

  // Zoom centered on pointer
  const zoomAtPointer = useCallback((newScale, pointerPos) => {
    const stage = stageRef.current;
    if (!stage) return;

    const clampedScale = Math.min(Math.max(newScale, 0.1), 10);
    const oldScale = stage.scaleX();
    const pointer = pointerPos || {
      x: dimensions.width / 2,
      y: dimensions.height / 2,
    };

    const mousePointTo = {
      x: (pointer.x - stage.x()) / oldScale,
      y: (pointer.y - stage.y()) / oldScale,
    };

    const newPos = {
      x: pointer.x - mousePointTo.x * clampedScale,
      y: pointer.y - mousePointTo.y * clampedScale,
    };

    setScale(clampedScale);
    setPosition(newPos);
  }, [dimensions]);

  // Wheel zoom
  const handleWheel = useCallback((e) => {
    e.evt.preventDefault();
    const stage = stageRef.current;
    if (!stage) return;

    const scaleBy = 1.12;
    const oldScale = stage.scaleX();
    const newScale = e.evt.deltaY < 0 ? oldScale * scaleBy : oldScale / scaleBy;
    zoomAtPointer(newScale, stage.getPointerPosition());
  }, [zoomAtPointer]);

  const navigatingTouch = useCanvasTouch(stageRef, 0.1, 10, (zoom, pan) => {
    setScale(zoom);
    setPosition(pan);
  }, () => {
    setActiveGuides([]);
    setReshapingRoom(null);
    onRoomLiveUpdate?.(null);
  });

  // Fit to screen / Reset View
  const handleFitToScreen = useCallback(() => {
    const allX = [];
    const allY = [];

    rooms.forEach((r) => {
      if (!r.shape_data) return;
      for (let i = 0; i < r.shape_data.length; i += 2) {
        allX.push(r.shape_data[i]);
        allY.push(r.shape_data[i + 1]);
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

    if (siteContext?.footprint?.points?.length) {
      for (const pt of siteContext.footprint.points) {
        const [fx, fy] = sitePointToFloor(pt, siteContext.origin, siteContext.ppm);
        allX.push(fx);
        allY.push(fy);
      }
    }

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

    const padding = 60;
    const contentW = Math.max(maxX - minX, 100);
    const contentH = Math.max(maxY - minY, 100);

    const fitScaleX = (dimensions.width - padding * 2) / contentW;
    const fitScaleY = (dimensions.height - padding * 2) / contentH;
    const fitScale = Math.min(Math.max(Math.min(fitScaleX, fitScaleY), 0.05), 3);

    const contentCenterX = (minX + maxX) / 2;
    const contentCenterY = (minY + maxY) / 2;

    setScale(fitScale);
    setPosition({
      x: dimensions.width / 2 - contentCenterX * fitScale,
      y: dimensions.height / 2 - contentCenterY * fitScale,
    });
  }, [rooms, nodes, walls, siteContext, image, dimensions]);

  const didAutoFitRef = useRef(false);
  useEffect(() => {
    if (didAutoFitRef.current || !dimensions.width || !dimensions.height) return;
    if (walls.length > 0 || rooms.length > 0 || nodes.length > 0 || siteContext?.footprint?.points?.length >= 3) {
      didAutoFitRef.current = true;
      handleFitToScreen();
    }
  }, [dimensions.width, dimensions.height, walls.length, rooms.length, nodes.length, siteContext, handleFitToScreen]);

  // Stage mouse events
  const handleMouseDown = (e) => {
    const btn = e?.evt ? e.evt.button : e?.button;
    if (btn === 1) {
      setIsMiddleMouseDown(true);
      return;
    }
    // Quick Rectangle Drag Start in Room Mode
    if (currentTool === 'room' && currentRoomPts.length === 0 && (btn === 0 || btn === undefined)) {
      const stage = stageRef.current;
      const ptr = stage?.getPointerPosition();
      if (ptr) {
        const rawX = (ptr.x - stage.x()) / stage.scaleX();
        const rawY = (ptr.y - stage.y()) / stage.scaleY();
        const snap = snapPointToElements(rawX, rawY);
        setBoxDragStart({ x: snap.x, y: snap.y });
        isDraggingBoxRef.current = false;
      }
    }
  };

  const handleMouseUp = (e) => {
    const btn = e?.evt ? e.evt.button : e?.button;
    if (btn === 1) {
      setIsMiddleMouseDown(false);
    }
    // Quick Rectangle Drag Finish in Room Mode
    if (currentTool === 'room' && boxPreview && isDraggingBoxRef.current) {
      const w = Math.abs(boxPreview.x2 - boxPreview.x1);
      const h = Math.abs(boxPreview.y2 - boxPreview.y1);
      if (w >= 15 / scale && h >= 15 / scale) {
        const minX = Math.min(boxPreview.x1, boxPreview.x2);
        const maxX = Math.max(boxPreview.x1, boxPreview.x2);
        const minY = Math.min(boxPreview.y1, boxPreview.y2);
        const maxY = Math.max(boxPreview.y1, boxPreview.y2);

        const newRoom = {
          id: crypto.randomUUID(),
          name: CATEGORY_LABELS[roomType] || 'Room',
          category: roomType,
          shape_data: [minX, minY, maxX, minY, maxX, maxY, minX, maxY],
          color: null,
        };
        onRoomsChange([...rooms, newRoom]);
        onSelect({ type: 'room', id: newRoom.id });
        if (onSwitchTool) onSwitchTool('select');
      }
      setBoxDragStart(null);
      setBoxPreview(null);
      setTimeout(() => {
        isDraggingBoxRef.current = false;
      }, 80);
      return;
    }
    setBoxDragStart(null);
    setBoxPreview(null);
  };

  const handleMouseMove = (e) => {
    const stage = e.target.getStage();
    if (!stage) return;
    const pointerPosition = stage.getPointerPosition();
    if (!pointerPosition) return;

    const rawX = (pointerPosition.x - stage.x()) / stage.scaleX();
    const rawY = (pointerPosition.y - stage.y()) / stage.scaleY();

    // Quick Rectangle Drag Move in Room Mode
    if (currentTool === 'room' && boxDragStart && currentRoomPts.length === 0) {
      const dist = Math.hypot(rawX - boxDragStart.x, rawY - boxDragStart.y);
      if (dist > 8 / scale) {
        isDraggingBoxRef.current = true;
        const snap = snapPointToElements(rawX, rawY);
        setBoxPreview({
          x1: boxDragStart.x,
          y1: boxDragStart.y,
          x2: snap.x,
          y2: snap.y,
        });
      }
    }

    if (currentTool === 'wall') {
      const snap = snapPointToElements(rawX, rawY);
      setMousePos({ x: snap.x, y: snap.y, snapped: snap.snapped });
    } else if (currentTool === 'door') {
      let bestWall = null;
      let bestT = 0.5;
      let bestDist = Infinity;
      const threshold = 35 / scale;

      for (const w of walls) {
        const dx = w.x2 - w.x1;
        const dy = w.y2 - w.y1;
        const lenSq = dx * dx + dy * dy;
        if (lenSq < 4) continue;

        let t = ((rawX - w.x1) * dx + (rawY - w.y1) * dy) / lenSq;
        t = Math.max(0.08, Math.min(0.92, t));

        const projX = w.x1 + t * dx;
        const projY = w.y1 + t * dy;
        const dist = Math.hypot(rawX - projX, rawY - projY);

        if (dist < threshold && dist < bestDist) {
          bestDist = dist;
          bestWall = w;
          bestT = t;
        }
      }

      if (bestWall) {
        const defaultDoorWidth = Math.max(25, Math.round(pixelsPerMeter > 1 ? pixelsPerMeter * 0.9 : 40));
        const projX = bestWall.x1 + bestT * (bestWall.x2 - bestWall.x1);
        const projY = bestWall.y1 + bestT * (bestWall.y2 - bestWall.y1);
        setDoorHoverPreview({
          wallId: bestWall.id,
          wall: bestWall,
          t: bestT,
          x: projX,
          y: projY,
          width: defaultDoorWidth,
        });
      } else {
        setDoorHoverPreview(null);
      }
      setMousePos({ x: rawX, y: rawY });
    } else if (currentTool === 'node') {
      const snap = snapPointToElements(rawX, rawY);
      setNodeSnapPreview(snap.snapped ? snap : null);
      setMousePos({ x: snap.x, y: snap.y });
    } else {
      if (nodeSnapPreview) setNodeSnapPreview(null);
      const x = snapCoord(rawX);
      const y = snapCoord(rawY);
      setMousePos({ x, y });
    }
  };

  // Stage DragEnd: sync stage position state so zooming never jumps
  const handleStageDragEnd = (e) => {
    if (e.target === stageRef.current) {
      setPosition({ x: e.target.x(), y: e.target.y() });
    }
  };

  // ==========================================
  // ROOM COMPLETION & IN-PROGRESS EDITING
  // ==========================================

  // Finish and commit the in-progress room polygon
  const finishRoomDrawing = useCallback(() => {
    if (currentRoomPts.length < 6) {
      setCurrentRoomPts([]);
      return;
    }

    // Clean duplicate consecutive points
    const cleanedPts = [];
    for (let i = 0; i < currentRoomPts.length; i += 2) {
      const px = currentRoomPts[i];
      const py = currentRoomPts[i + 1];
      const lastX = cleanedPts[cleanedPts.length - 2];
      const lastY = cleanedPts[cleanedPts.length - 1];
      if (lastX === undefined || Math.hypot(px - lastX, py - lastY) > 3) {
        cleanedPts.push(px, py);
      }
    }

    if (cleanedPts.length < 6) {
      setCurrentRoomPts([]);
      return;
    }

    const newRoom = {
      id: crypto.randomUUID(),
      name: CATEGORY_LABELS[roomType] || 'Room',
      category: roomType,
      shape_data: cleanedPts,
      color: null,
    };

    const updatedRooms = [...rooms, newRoom];
    onRoomsChange(updatedRooms);
    setCurrentRoomPts([]);

    onSelect({ type: 'room', id: newRoom.id });
    if (onSwitchTool) {
      onSwitchTool('select');
    }
  }, [roomType, currentRoomPts, rooms, onRoomsChange, onSelect, onSwitchTool]);

  // Undo the last drawn vertex point
  const undoLastRoomPoint = useCallback(() => {
    setCurrentRoomPts((prev) => (prev.length > 2 ? prev.slice(0, -2) : []));
  }, []);

  // Cancel in-progress room drawing
  const cancelRoomDrawing = useCallback(() => {
    setCurrentRoomPts([]);
  }, []);

  // Keyboard handler for in-progress drawing (Esc to cancel, Backspace to undo point)
  useEffect(() => {
    function handleKeyDown(e) {
      if (currentRoomPts.length > 0) {
        if (e.key === 'Escape') {
          e.preventDefault();
          cancelRoomDrawing();
        } else if (e.key === 'Backspace' && e.target.tagName !== 'INPUT') {
          e.preventDefault();
          undoLastRoomPoint();
        } else if (e.key === 'Enter') {
          e.preventDefault();
          finishRoomDrawing();
        }
      } else if (currentWallPts.length > 0) {
        if (e.key === 'Escape' || e.key === 'Enter') {
          e.preventDefault();
          setCurrentWallPts([]);
        }
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [currentRoomPts, currentWallPts, cancelRoomDrawing, undoLastRoomPoint, finishRoomDrawing]);

  // Canvas Click (handling tools)
  const handleStageClick = (e) => {
    const btn = e?.evt ? e.evt.button : e?.button;
    if (btn === 1 || btn === 2) return;
    if (isSpacePressed || isMiddleMouseDown) return;

    const stage = e.target.getStage();
    const pointerPosition = stage?.getPointerPosition();
    if (!pointerPosition) return;

    let rawX = (pointerPosition.x - stage.x()) / stage.scaleX();
    let rawY = (pointerPosition.y - stage.y()) / stage.scaleY();

    // Walk-to-Draw Tool: Tap canvas/elements to set Start Anchor
    if (currentTool === 'walk') {
      const snap = snapPointToElements(rawX, rawY);
      if (onWalkAnchorSelect) {
        const x = snap.snapped ? snap.x : rawX;
        const y = snap.snapped ? snap.y : rawY;
        const node = nodes.find(n => n.x === x && n.y === y);
        onWalkAnchorSelect({ x, y, nodeId: node?.id,
          type: node?.type || (snap.type === 'door' ? 'room_door' : 'junction'),
        });
      }
      return;
    }

    // Wall Tool: Continuous chaining
    if (currentTool === 'wall') {
      const snap = snapPointToElements(rawX, rawY);
      const targetX = snap.x;
      const targetY = snap.y;

      if (currentWallPts.length === 0) {
        setCurrentWallPts([targetX, targetY]);
      } else {
        const [x1, y1] = currentWallPts;
        if (Math.hypot(targetX - x1, targetY - y1) >= 5) {
          const defaultThickness = Math.max(6, Math.round(pixelsPerMeter > 1 ? pixelsPerMeter * 0.12 : 12));
          const newWall = {
            id: crypto.randomUUID(),
            x1,
            y1,
            x2: targetX,
            y2: targetY,
            thickness: defaultThickness,
          };
          onWallsChange([...walls, newWall]);
          // Continuous chaining: next segment starts at this end point
          setCurrentWallPts([targetX, targetY]);
        }
      }
      return;
    }

    // Door Tool: Click on wall to place door
    if (currentTool === 'door') {
      let targetWall = null;
      let targetT = 0.5;
      let targetX = rawX;
      let targetY = rawY;

      if (doorHoverPreview) {
        targetWall = doorHoverPreview.wall;
        targetT = doorHoverPreview.t;
        targetX = doorHoverPreview.x;
        targetY = doorHoverPreview.y;
      } else {
        // Fallback: search nearest wall within threshold
        let bestDist = Infinity;
        const threshold = 45 / scale;
        for (const w of walls) {
          const dx = w.x2 - w.x1;
          const dy = w.y2 - w.y1;
          const lenSq = dx * dx + dy * dy;
          if (lenSq < 4) continue;
          let t = ((rawX - w.x1) * dx + (rawY - w.y1) * dy) / lenSq;
          t = Math.max(0.08, Math.min(0.92, t));
          const px = w.x1 + t * dx;
          const py = w.y1 + t * dy;
          const dist = Math.hypot(rawX - px, rawY - py);
          if (dist < threshold && dist < bestDist) {
            bestDist = dist;
            targetWall = w;
            targetT = t;
            targetX = px;
            targetY = py;
          }
        }
      }

      if (targetWall) {
        const defaultDoorWidth = Math.max(25, Math.round(pixelsPerMeter > 1 ? pixelsPerMeter * 0.9 : 40));
        const newDoor = {
          id: crypto.randomUUID(),
          wall_id: targetWall.id,
          position_along_wall: targetT,
          width: defaultDoorWidth,
          swing_direction: 'right_in',
        };
        onAddDoorWithSuggestion(newDoor, { x: targetX, y: targetY });
        setDoorHoverPreview(null);
      }
      return;
    }

    const x = snapCoord(rawX);
    const y = snapCoord(rawY);

    if (currentTool === 'room') {
      if (isDraggingBoxRef.current) {
        isDraggingBoxRef.current = false;
        return;
      }
      if (currentRoomPts.length >= 6) {
        const startX = currentRoomPts[0];
        const startY = currentRoomPts[1];
        const distToStart = Math.hypot(x - startX, y - startY);
        if (distToStart <= 22 / scale) {
          finishRoomDrawing();
          return;
        }
      }
      setCurrentRoomPts([...currentRoomPts, x, y]);
      return;
    } else if (currentTool === 'node') {
      const snap = snapPointToElements(rawX, rawY);
      const targetX = snap.x;
      const targetY = snap.y;
      const newNode = {
        id: crypto.randomUUID(),
        x: targetX,
        y: targetY,
        type: snap.type === 'door' ? 'room_door' : nodeType,
      };
      const updatedNodes = [...nodes, newNode];
      onNodesChange(updatedNodes);
      setNodeSnapPreview(null);
    } else if (currentTool === 'scale') {
      const newPts = [...currentScalePts, x, y];
      if (newPts.length === 4) {
        onScaleCalibrated(newPts);
        setCurrentScalePts([]);
      } else {
        setCurrentScalePts(newPts);
      }
    } else if (currentTool === 'select') {
      if (e.target === stage || e.target.getParent() === stage) {
        onSelect({ type: null, id: null });
      }
    }
  };

  // Double click closes Room Polygon or finishes Wall chain
  const handleStageDblClick = (e) => {
    if (currentTool === 'room' && currentRoomPts.length >= 6) {
      finishRoomDrawing();
    } else if (currentTool === 'wall') {
      setCurrentWallPts([]);
    }
  };

  // Select handlers
  const handleWallClick = (e, wallId) => {
    if (currentTool === 'door') {
      const wall = walls.find((w) => w.id === wallId);
      if (wall) {
        const stage = e.target.getStage();
        const pointerPosition = stage?.getPointerPosition();
        if (pointerPosition) {
          const rawX = (pointerPosition.x - stage.x()) / stage.scaleX();
          const rawY = (pointerPosition.y - stage.y()) / stage.scaleY();
          const dx = wall.x2 - wall.x1;
          const dy = wall.y2 - wall.y1;
          const lenSq = dx * dx + dy * dy;
          if (lenSq > 4) {
            let t = ((rawX - wall.x1) * dx + (rawY - wall.y1) * dy) / lenSq;
            t = Math.max(0.08, Math.min(0.92, t));
            const projX = wall.x1 + t * dx;
            const projY = wall.y1 + t * dy;
            const defaultDoorWidth = Math.max(25, Math.round(pixelsPerMeter > 1 ? pixelsPerMeter * 0.9 : 40));
            const newDoor = {
              id: crypto.randomUUID(),
              wall_id: wall.id,
              position_along_wall: t,
              width: defaultDoorWidth,
              swing_direction: 'right_in',
            };
            onAddDoorWithSuggestion(newDoor, { x: projX, y: projY });
            setDoorHoverPreview(null);
            e.cancelBubble = true;
            return;
          }
        }
      }
    }

    // Only select walls when the Select tool is active; drawing tools bubble to the stage.
    if (currentTool !== 'select') return;
    e.cancelBubble = true;
    onSelect({
      type: 'wall',
      id: wallId,
      isMulti: Boolean(e.evt?.shiftKey || e.evt?.ctrlKey || e.evt?.metaKey),
    });
  };

  const handleWallDragEnd = (e, wallId) => {
    if (navigatingTouch.current) return;
    const dx = e.target.x();
    const dy = e.target.y();
    e.target.position({ x: 0, y: 0 });

    if (dx === 0 && dy === 0) return;

    const updated = walls.map((w) => {
      if (w.id === wallId) {
        return {
          ...w,
          x1: w.x1 + dx,
          y1: w.y1 + dy,
          x2: w.x2 + dx,
          y2: w.y2 + dy,
        };
      }
      return w;
    });
    onWallsChange(updated);
  };

  const handleWallEndpointDrag = (e, wallId, endpoint) => {
    e.cancelBubble = true;
    const rawX = e.target.x();
    const rawY = e.target.y();
    const snap = snapPointToElements(rawX, rawY, wallId);
    e.target.x(snap.x);
    e.target.y(snap.y);
  };

  const handleWallEndpointDragEnd = (e, wallId, endpoint) => {
    if (navigatingTouch.current) return;
    e.cancelBubble = true;
    const rawX = e.target.x();
    const rawY = e.target.y();
    const snap = snapPointToElements(rawX, rawY, wallId);

    const updated = walls.map((w) => {
      if (w.id === wallId) {
        return endpoint === 1
          ? { ...w, x1: snap.x, y1: snap.y }
          : { ...w, x2: snap.x, y2: snap.y };
      }
      return w;
    });
    onWallsChange(updated);
  };

  const handleDoorClick = (e, doorId) => {
    if (!['select', 'door', 'walk'].includes(currentTool)) return;
    e.cancelBubble = true;
    if (currentTool === 'walk') {
      const door = doors.find((d) => d.id === doorId);
      const wall = door ? walls.find((w) => w.id === door.wall_id) : null;
      if (door && wall && onWalkAnchorSelect) {
        const t = door.position_along_wall || 0.5;
        const x = wall.x1 + t * (wall.x2 - wall.x1);
        const y = wall.y1 + t * (wall.y2 - wall.y1);
        onWalkAnchorSelect({
          x: Math.round(x),
          y: Math.round(y),
          doorId: door.id,
          type: 'room_door',
        });
      }
      return;
    }
    if (currentTool === 'select' || currentTool === 'door') {
      onSelect({
        type: 'door',
        id: doorId,
        isMulti: Boolean(e.evt?.shiftKey || e.evt?.ctrlKey || e.evt?.metaKey),
      });
      if (currentTool === 'door' && onSwitchTool) {
        onSwitchTool('select');
      }
    }
  };

  const handleRoomClick = (e, roomId) => {
    if (currentTool !== 'select') return;
    e.cancelBubble = true;
    onSelect({
      type: 'room',
      id: roomId,
      isMulti: Boolean(e.evt?.shiftKey || e.evt?.ctrlKey || e.evt?.metaKey),
    });
  };

  const handleNodeClick = (e, node) => {
    if (e.type === 'tap' && !['select', 'node', 'edge', 'qr', 'walk'].includes(currentTool)) return;
    e.cancelBubble = true;
    if (currentTool === 'walk') {
      if (onWalkAnchorSelect) {
        onWalkAnchorSelect({
          x: node.x,
          y: node.y,
          nodeId: node.id,
          type: node.type || 'junction',
        });
      }
      return;
    }
    if (currentTool === 'edge') {
      if (!edgeStartNodeId) {
        setEdgeStartNodeId(node.id);
      } else {
        if (edgeStartNodeId !== node.id) {
          const exists = edges.some(
            (edge) =>
              (edge.from_node === edgeStartNodeId && edge.to_node === node.id) ||
              (edge.from_node === node.id && edge.to_node === edgeStartNodeId)
          );
          if (!exists) {
            const startNode = nodes.find((n) => n.id === edgeStartNodeId);
            const pDist = startNode ? Math.hypot(node.x - startNode.x, node.y - startNode.y) : 0;
            const ppm = pixelsPerMeter > 1 ? pixelsPerMeter : 1;
            const realWeight = Math.round((pDist / ppm) * 100) / 100;
            const newEdge = {
              id: crypto.randomUUID(),
              from_node: edgeStartNodeId,
              to_node: node.id,
              weight: realWeight,
            };
            const updatedEdges = [...edges, newEdge];
            onEdgesChange(updatedEdges);
          }
        }
        setEdgeStartNodeId(null);
      }
    } else if (currentTool === 'qr') {
      onNodeQrClick(node.id);
    } else if (currentTool === 'select' || (currentTool === 'node')) {
      onSelect({
        type: 'node',
        id: node.id,
        isMulti: Boolean(e.evt?.shiftKey || e.evt?.ctrlKey || e.evt?.metaKey),
      });
      if (currentTool === 'node' && onSwitchTool) {
        onSwitchTool('select');
      }
    }
  };

  const handleEdgeClick = (e, edgeId) => {
    if (currentTool !== 'select' && currentTool !== 'qr') return;
    e.cancelBubble = true;
    const isAlreadySelected = selection.id === edgeId || selection.ids?.has(edgeId);
    if ((currentTool === 'qr' || isAlreadySelected) && onSplitEdgeAtPoint) {
      const stage = stageRef.current;
      const pointer = stage ? getRelativePointerPosition(stage) : null;
      if (pointer) {
        onSplitEdgeAtPoint(edgeId, pointer, { attachQr: currentTool === 'qr' });
        return;
      }
    }
    onSelect({
      type: 'edge',
      id: edgeId,
      isMulti: Boolean(e.evt?.shiftKey || e.evt?.ctrlKey || e.evt?.metaKey),
    });
  };

  // ==========================================
  // DRAGGING LOGIC WITH SNAPPING & GUIDES
  // ==========================================

  // Drag Node
  const handleNodeDragMove = (e, nodeId) => {
    const rawX = e.target.x();
    const rawY = e.target.y();
    const snap = snapPointToElements(rawX, rawY);
    let targetX = snap.snapped ? snap.x : snapCoord(rawX);
    let targetY = snap.snapped ? snap.y : snapCoord(rawY);

    const guides = [];
    if (!snap.snapped) {
      const threshold = 6 / scale;
      const { xTargets, yTargets } = getAlignmentCandidates(nodeId, 'node');

      for (const cand of xTargets) {
        if (Math.abs(targetX - cand.pos) <= threshold) {
          targetX = cand.pos;
          guides.push({ orientation: 'v', pos: cand.pos });
          break;
        }
      }

      for (const cand of yTargets) {
        if (Math.abs(targetY - cand.pos) <= threshold) {
          targetY = cand.pos;
          guides.push({ orientation: 'h', pos: cand.pos });
          break;
        }
      }
    }

    e.target.x(targetX);
    e.target.y(targetY);
    setActiveGuides(guides);

    // Dynamic live updating of node coordinates
    const updated = nodes.map((n) => (n.id === nodeId ? { ...n, x: targetX, y: targetY } : n));
    if (!e.evt?.type?.startsWith('touch')) onNodesChange(updated);
  };

  const handleNodeDragEnd = (e, nodeId) => {
    if (navigatingTouch.current) return;
    setActiveGuides([]);
    const rawX = e.target.x();
    const rawY = e.target.y();
    const snap = snapPointToElements(rawX, rawY);
    const targetX = snap.snapped ? snap.x : snapCoord(rawX);
    const targetY = snap.snapped ? snap.y : snapCoord(rawY);
    const updatedNodes = nodes.map((n) => (n.id === nodeId ? { ...n, x: targetX, y: targetY } : n));
    onNodesChange(updatedNodes);

    // Update weights of connected edges in real-world meters
    const ppm = pixelsPerMeter > 1 ? pixelsPerMeter : 1;
    const updatedEdges = edges.map((edge) => {
      if (edge.from_node === nodeId || edge.to_node === nodeId) {
        const otherId = edge.from_node === nodeId ? edge.to_node : edge.from_node;
        const other = updatedNodes.find((n) => n.id === otherId);
        if (other) {
          const pDist = Math.hypot(other.x - targetX, other.y - targetY);
          return { ...edge, weight: Math.round((pDist / ppm) * 100) / 100 };
        }
      }
      return edge;
    });
    if (onEdgesChange) onEdgesChange(updatedEdges);
  };

  // Drag Room
  const handleRoomDragMove = (e, roomId) => {
    const room = rooms.find((r) => r.id === roomId);
    if (!room || !room.shape_data) return;

    let groupDx = e.target.x();
    let groupDy = e.target.y();

    const center = getPolygonCenter(room.shape_data);
    let candidateCenterX = center.x + groupDx;
    let candidateCenterY = center.y + groupDy;

    const snappedCenterX = snapCoord(candidateCenterX);
    const snappedCenterY = snapCoord(candidateCenterY);
    groupDx += (snappedCenterX - candidateCenterX);
    groupDy += (snappedCenterY - candidateCenterY);

    const guides = [];
    const threshold = 6 / scale;
    const { xTargets, yTargets } = getAlignmentCandidates(roomId, 'room');

    for (const cand of xTargets) {
      if (Math.abs(snappedCenterX - cand.pos) <= threshold) {
        groupDx += (cand.pos - snappedCenterX);
        guides.push({ orientation: 'v', pos: cand.pos });
        break;
      }
    }

    for (const cand of yTargets) {
      if (Math.abs(snappedCenterY - cand.pos) <= threshold) {
        groupDy += (cand.pos - snappedCenterY);
        guides.push({ orientation: 'h', pos: cand.pos });
        break;
      }
    }

    e.target.x(groupDx);
    e.target.y(groupDy);
    setActiveGuides(guides);
  };

  const handleRoomDragEnd = (e, roomId) => {
    if (navigatingTouch.current) return;
    setActiveGuides([]);
    const groupDx = e.target.x();
    const groupDy = e.target.y();

    e.target.x(0);
    e.target.y(0);

    if (groupDx === 0 && groupDy === 0) return;

    const updatedRooms = rooms.map((r) => {
      if (r.id === roomId && r.shape_data) {
        const shiftedPts = r.shape_data.map((val, idx) => (idx % 2 === 0 ? val + groupDx : val + groupDy));
        return { ...r, shape_data: shiftedPts };
      }
      return r;
    });

    onRoomsChange(updatedRooms);
  };

  // Drag Individual Room Vertex (Reshaping)
  const handleRoomVertexDragMove = (e, roomId, vertexIdx) => {
    e.cancelBubble = true;
    const room = rooms.find((r) => r.id === roomId);
    if (!room || !room.shape_data) return;

    const rawX = e.target.x();
    const rawY = e.target.y();
    const snap = snapPointToElements(rawX, rawY);
    e.target.x(snap.x);
    e.target.y(snap.y);

    const basePts = (reshapingRoom && reshapingRoom.id === roomId ? reshapingRoom.shape_data : room.shape_data);
    const newPts = [...basePts];
    newPts[vertexIdx * 2] = snap.x;
    newPts[vertexIdx * 2 + 1] = snap.y;

    setReshapingRoom({ id: roomId, shape_data: newPts });
    if (onRoomLiveUpdate) onRoomLiveUpdate({ id: roomId, shape_data: newPts });
  };

  const handleRoomVertexDragEnd = (e, roomId, vertexIdx) => {
    if (navigatingTouch.current) return;
    e.cancelBubble = true;
    const room = rooms.find((r) => r.id === roomId);
    if (!room || !room.shape_data) return;

    const rawX = e.target.x();
    const rawY = e.target.y();
    const snap = snapPointToElements(rawX, rawY);

    const basePts = (reshapingRoom && reshapingRoom.id === roomId ? reshapingRoom.shape_data : room.shape_data);
    const finalPts = [...basePts];
    finalPts[vertexIdx * 2] = snap.x;
    finalPts[vertexIdx * 2 + 1] = snap.y;

    setReshapingRoom(null);
    if (onRoomLiveUpdate) onRoomLiveUpdate(null);

    const updatedRooms = rooms.map((r) =>
      r.id === roomId ? { ...r, shape_data: finalPts } : r
    );
    onRoomsChange(updatedRooms);
  };

  // Helper: polygon center
  function getPolygonCenter(pts) {
    let cx = 0, cy = 0;
    const count = pts.length / 2;
    for (let i = 0; i < pts.length; i += 2) {
      cx += pts[i];
      cy += pts[i + 1];
    }
    return { x: cx / count, y: cy / count };
  }

  const isStageDraggable = isSpacePressed || isMiddleMouseDown || (currentTool === 'select' && currentRoomPts.length === 0);
  const getCursor = () => {
    if (isSpacePressed || isMiddleMouseDown) return 'grabbing';
    if (currentTool === 'select') return 'default';
    return 'crosshair';
  };

  // Render Grid Layer efficiently
  const renderGrid = useMemo(() => {
    if (!gridVisible) return null;

    return (
      <Shape
        sceneFunc={(context, shape) => {
          const step = gridSize || 20;
          const stageX = position.x;
          const stageY = position.y;
          const stageScale = scale;

          const viewWidth = dimensions.width / stageScale;
          const viewHeight = dimensions.height / stageScale;
          const startX = Math.floor((-stageX / stageScale) / step) * step;
          const startY = Math.floor((-stageY / stageScale) / step) * step;
          const endX = startX + viewWidth + step * 2;
          const endY = startY + viewHeight + step * 2;

          context.beginPath();
          for (let gx = startX; gx <= endX; gx += step) {
            context.moveTo(gx, startY);
            context.lineTo(gx, endY);
          }
          for (let gy = startY; gy <= endY; gy += step) {
            context.moveTo(startX, gy);
            context.lineTo(endX, gy);
          }

          context.strokeStyle = THEME.grid;
          context.lineWidth = 1 / stageScale;
          context.stroke();
        }}
        listening={false}
      />
    );
  }, [gridVisible, gridSize, position, scale, dimensions]);

  // Selected room object if any
  const selectedRoom = useMemo(() => {
    if (selection.type === 'room' && selection.id) {
      return rooms.find((r) => r.id === selection.id);
    }
    return null;
  }, [selection, rooms]);

  const selectedRoomCenter = useMemo(() => {
    if (selectedRoom?.shape_data?.length >= 6) {
      return getPolygonCenter(selectedRoom.shape_data);
    }
    return null;
  }, [selectedRoom]);

  return (
    <div
      ref={containerRef}
      className="floor-drawing w-full h-full relative overflow-hidden select-none"
      style={{
        backgroundColor: THEME.background,
        cursor: getCursor(),
      }}
    >
      {/* IN-PROGRESS ROOM DRAWING BANNER */}
      {currentRoomPts.length > 0 && (
        <div className="drawing-actions absolute top-20 left-1/2 -translate-x-1/2 bg-white border border-light-outline-variant px-4 py-2 rounded-full shadow-md z-30 flex items-center gap-3 animate-fadeIn">
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-route-primary animate-pulse" />
            <span className="text-xs font-semibold text-light-on-surface whitespace-nowrap">
              Drawing Space: {currentRoomPts.length / 2} pts
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            {currentRoomPts.length >= 6 && (
              <button
                onClick={finishRoomDrawing}
                className="bg-light-primary hover:bg-light-primary-container text-white text-xs font-semibold px-3 py-1.5 rounded-full flex items-center gap-1 transition-all cursor-pointer"
              >
                <Check size={14} /> Finish
              </button>
            )}

            <button
              onClick={undoLastRoomPoint}
              className="bg-light-surface-container-low hover:bg-light-surface-container text-light-on-surface-variant text-xs px-2.5 py-1.5 rounded-full flex items-center gap-1 transition-all cursor-pointer"
              title="Undo last point (Backspace)"
            >
              <Undo2 size={13} /> Undo
            </button>

            <button
              onClick={cancelRoomDrawing}
              className="bg-light-error-container hover:bg-light-error-container/80 text-light-on-error-container text-xs px-2.5 py-1.5 rounded-full flex items-center gap-1 transition-all cursor-pointer"
              title="Cancel drawing (Esc)"
            >
              <X size={13} /> Cancel
            </button>
          </div>
        </div>
      )}

      {/* IN-PROGRESS WALL DRAWING BANNER */}
      {currentWallPts.length > 0 && (
        <div className="drawing-actions absolute top-20 left-1/2 -translate-x-1/2 bg-white border border-light-outline-variant px-4 py-2 rounded-full shadow-md z-30 flex items-center gap-3 animate-fadeIn">
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-route-primary animate-pulse" />
            <span className="text-xs font-semibold text-light-on-surface whitespace-nowrap">
              Wall chain active — double-click or Esc to finish
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              onClick={() => setCurrentWallPts([])}
              className="bg-light-primary hover:bg-light-primary-container text-white text-xs font-semibold px-3 py-1.5 rounded-full flex items-center gap-1 transition-all cursor-pointer"
            >
              <Check size={14} /> Finish Wall
            </button>

            <button
              onClick={() => setCurrentWallPts([])}
              className="bg-light-error-container hover:bg-light-error-container/80 text-light-on-error-container text-xs px-2.5 py-1.5 rounded-full flex items-center gap-1 transition-all cursor-pointer"
              title="Cancel drawing (Esc)"
            >
              <X size={13} /> Cancel
            </button>
          </div>
        </div>
      )}

      {/* QUICK DELETE BADGE FOR SELECTED ROOM */}
      {selectedRoom && selectedRoomCenter && currentRoomPts.length === 0 && (
        <div
          style={{
            position: 'absolute',
            left: `${position.x + selectedRoomCenter.x * scale}px`,
            top: `${position.y + selectedRoomCenter.y * scale - 42}px`,
            transform: 'translate(-50%, -100%)',
            zIndex: 25,
            pointerEvents: 'auto',
          }}
          className="animate-fadeIn"
        >
          <div className="flex items-center gap-1.5 bg-white border border-red-500/30 px-2.5 py-1 rounded-xl shadow-xl">
            <span className="text-xs text-text-secondary font-medium">{selectedRoom.name}</span>
            <button
              onClick={() => onDeleteSelected()}
              className="p-1 text-red-800 hover:text-red-800 hover:bg-red-500/20 rounded-lg transition-all cursor-pointer"
              title="Delete Room (Del)"
            >
              <Trash2 size={14} />
            </button>
          </div>
        </div>
      )}

      <Stage
        ref={stageRef}
        width={dimensions.width}
        height={dimensions.height}
        onWheel={handleWheel}
        onMouseDown={handleMouseDown}
        onMouseUp={handleMouseUp}
        onMouseMove={handleMouseMove}
        draggable={isStageDraggable}
        onDragEnd={handleStageDragEnd}
        x={position.x}
        y={position.y}
        scaleX={scale}
        scaleY={scale}
        onClick={handleStageClick}
        onTap={handleStageClick}
        onDblTap={handleStageDblClick}
        onDblClick={handleStageDblClick}
      >
        {/* 1. GRID LAYER */}
        <Layer>{renderGrid}</Layer>

        {/* 1B. OUTSIDE SITE CONTEXT & BUILDING FOOTPRINT HIGHLIGHT */}
        {siteContext && (
          <Layer listening={false}>
            {(() => {
              const { compound, features = [], footprint, origin, ppm } = siteContext;
              const toPts = (pts) => pts.flatMap((p) => sitePointToFloor(p, origin, ppm));
              const siteBoundary = compound?.boundary?.length >= 3
                ? compound.boundary
                : compound
                  ? [[0, 0], [compound.width_m, 0], [compound.width_m, compound.height_m], [0, compound.height_m]]
                  : null;
              return (
                <>
                  {siteBoundary && (
                    <Line
                      points={toPts(siteBoundary)}
                      closed
                      fill="rgba(222, 235, 221, 0.28)"
                      stroke="#64748B"
                      strokeWidth={2 / scale}
                      dash={[10 / scale, 6 / scale]}
                      opacity={0.7}
                    />
                  )}
                  {features
                    .filter((f) => f.id !== footprint?.id && f.points?.length)
                    .map((f) => {
                      const ft = featureTypes[f.kind];
                      const color = ft?.color || '#94A3B8';
                      if (ft?.shape === 'point') {
                        const [px, py] = sitePointToFloor(f.points[0], origin, ppm);
                        return (
                          <Group key={f.id} opacity={0.55}>
                            <Circle x={px} y={py} radius={6 / scale} fill={color} stroke="#FFFFFF" strokeWidth={1.5 / scale} />
                            {f.name && (
                              <Text
                                x={px}
                                y={py + 9 / scale}
                                text={f.name}
                                fontSize={11 / scale}
                                fill="#475569"
                                fontFamily="Inter, sans-serif"
                              />
                            )}
                          </Group>
                        );
                      }
                      const flat = toPts(f.points);
                      const isArea = ft?.shape === 'area';
                      const cx = f.points.reduce((s, p) => s + p[0], 0) / f.points.length;
                      const cy = f.points.reduce((s, p) => s + p[1], 0) / f.points.length;
                      const [lx, ly] = sitePointToFloor([cx, cy], origin, ppm);
                      return (
                        <Group key={f.id} opacity={0.48}>
                          <Line
                            points={flat}
                            closed={isArea}
                            fill={isArea ? color : undefined}
                            stroke={isArea ? '#475569' : color}
                            strokeWidth={(isArea ? 1.5 : 4) / scale}
                            lineCap="round"
                            lineJoin="round"
                          />
                          {f.name && (
                            <Text
                              x={lx}
                              y={ly}
                              text={f.name}
                              fontSize={12 / scale}
                              fill="#334155"
                              fontFamily="Inter, sans-serif"
                              fontStyle="600"
                            />
                          )}
                        </Group>
                      );
                    })}
                  {footprint?.points?.length >= 3 && (
                    <Line
                      points={toPts(footprint.points)}
                      closed
                      fill="rgba(249, 249, 246, 0.78)"
                      stroke="#33450D"
                      strokeWidth={3 / scale}
                      dash={[10 / scale, 6 / scale]}
                      opacity={0.88}
                    />
                  )}
                </>
              );
            })()}
          </Layer>
        )}

        {/* 1C. SHADED UNDERLAY OF FLOOR BELOW (NON-EDITABLE GUIDE) */}
        {belowFloorData && (
          <Layer listening={false} opacity={0.26}>
            {(belowFloorData.rooms || []).map((room) => {
              const pts = room.shape_data;
              if (!pts || pts.length < 6) return null;
              const center = getPolygonCenter(pts);
              return (
                <Group key={`underlay-room-${room.id}`}>
                  <Line
                    points={pts}
                    fill={room.color || '#CBD5E1'}
                    stroke="#64748B"
                    strokeWidth={1.5 / scale}
                    dash={[6 / scale, 4 / scale]}
                    closed
                  />
                  {center && room.name && (
                    <Text
                      x={center.x}
                      y={center.y}
                      text={room.name}
                      fontSize={12 / scale}
                      fill="#334155"
                      fontFamily="Inter, sans-serif"
                    />
                  )}
                </Group>
              );
            })}
            {(belowFloorData.walls || []).map((wall) => (
              <Line
                key={`underlay-wall-${wall.id}`}
                points={[wall.x1, wall.y1, wall.x2, wall.y2]}
                stroke="#475569"
                strokeWidth={wall.thickness || 12}
                lineCap="round"
                dash={[8 / scale, 4 / scale]}
              />
            ))}
          </Layer>
        )}

        {/* 2. BLUEPRINT BACKGROUND LAYER */}
        {layers.blueprint !== false && (
          <Layer>
            {image && <KonvaImage image={image} opacity={0.65} listening={false} />}
          </Layer>
        )}

        {/* 3. ROOMS LAYER */}
        {layers.rooms !== false && (
          <Layer>
            {rooms.map((room) => {
              if (hiddenIds.has(room.id)) return null;
              const isLocked = lockedIds.has(room.id);
              const style = THEME.rooms[room.category] || {fill:CATEGORY_COLORS[room.category] || THEME.rooms.other.fill,stroke:"#9da99b"};
              const isSelected =
                selection.id === room.id || selection.ids?.has(room.id);
              const shapeData =
                reshapingRoom && reshapingRoom.id === room.id
                  ? reshapingRoom.shape_data
                  : room.shape_data;
              const center =
                shapeData?.length >= 6 ? getPolygonCenter(shapeData) : null;

              return (
                <Group key={room.id}>
                  {/* Draggable Room Body */}
                  <Group
                    touchEditable={isSelected && !isLocked}
                    draggable={currentTool === 'select' && !isLocked}
                    onClick={(e) => handleRoomClick(e, room.id)}
                    onTap={(e) => handleRoomClick(e, room.id)}
                    onDragMove={(e) => handleRoomDragMove(e, room.id)}
                    onDragEnd={(e) => handleRoomDragEnd(e, room.id)}
                  >
                    <Line
                      points={shapeData}
                      fill={room.color || style.fill}
                      stroke={isSelected ? '#D1603D' : style.stroke}
                      strokeWidth={(isSelected ? 3.5 : 2) / scale}
                      closed
                      opacity={0.94}
                      dash={isSelected ? [8 / scale, 4 / scale] : undefined}
                      hitStrokeWidth={14 / scale}
                      shadowColor={isSelected ? '#D1603D' : undefined}
                      shadowBlur={isSelected ? 10 : 0}
                      shadowOpacity={0.45}
                    />
                    {center && (
                      <Text
                        x={center.x}
                        y={center.y}
                        text={room.name}
                        fontSize={13 / scale}
                        fill="#1A1C1B"
                        align="center"
                        offsetX={(room.name.length * 3.6) / scale}
                        offsetY={7 / scale}
                        fontFamily="Instrument Sans, sans-serif"
                        fontStyle="600"
                        listening={false}
                      />
                    )}
                  </Group>

                  {/* Vertex Reshaping Handles for Single Selected Room in Select Mode */}
                  {isSelected && !isLocked && (!selection.ids || selection.ids.size <= 1) && currentTool === 'select' && shapeData && (
                    <Group listening={true}>
                      {Array.from({ length: shapeData.length / 2 }).map((_, vIdx) => (
                        <Circle
                          key={`room-${room.id}-v-${vIdx}`}
                          x={shapeData[vIdx * 2]}
                          y={shapeData[vIdx * 2 + 1]}
                          radius={6.5 / scale}
                          fill="#D1603D"
                          stroke="#FFFFFF"
                          strokeWidth={2 / scale}
                          touchEditable
                          draggable
                          onDragMove={(e) => handleRoomVertexDragMove(e, room.id, vIdx)}
                          onDragEnd={(e) => handleRoomVertexDragEnd(e, room.id, vIdx)}
                        />
                      ))}
                    </Group>
                  )}
                </Group>
              );
            })}

            {/* Quick Rectangle Click-Drag Preview */}
            {boxPreview && currentTool === 'room' && (
              <Group listening={false}>
                <Rect
                  x={Math.min(boxPreview.x1, boxPreview.x2)}
                  y={Math.min(boxPreview.y1, boxPreview.y2)}
                  width={Math.abs(boxPreview.x2 - boxPreview.x1)}
                  height={Math.abs(boxPreview.y2 - boxPreview.y1)}
                  fill="rgba(209, 96, 61, 0.18)"
                  stroke="#D1603D"
                  strokeWidth={2.5 / scale}
                  dash={[6 / scale, 4 / scale]}
                />
                <Text
                  x={Math.min(boxPreview.x1, boxPreview.x2) + 8 / scale}
                  y={Math.min(boxPreview.y1, boxPreview.y2) + 8 / scale}
                  text={`${Math.round((Math.abs(boxPreview.x2 - boxPreview.x1) / (pixelsPerMeter > 1 ? pixelsPerMeter : 1)) * 10) / 10}m × ${Math.round((Math.abs(boxPreview.y2 - boxPreview.y1) / (pixelsPerMeter > 1 ? pixelsPerMeter : 1)) * 10) / 10}m`}
                  fontSize={12 / scale}
                  fill="#A23E1E"
                  fontStyle="bold"
                  fontFamily="Fragment Mono, monospace"
                />
              </Group>
            )}

            {/* Active Room Drawing Line */}
            {currentRoomPts.length > 0 && (
              <Group>
                <Line
                  points={currentRoomPts}
                  stroke="#D1603D"
                  strokeWidth={3 / scale}
                  dash={[8 / scale, 4 / scale]}
                  closed={false}
                />
                {/* Dynamic rubberband line to cursor */}
                <Line
                  points={[
                    currentRoomPts[currentRoomPts.length - 2],
                    currentRoomPts[currentRoomPts.length - 1],
                    mousePos.x,
                    mousePos.y,
                  ]}
                  stroke="#D1603D"
                  strokeWidth={2 / scale}
                  dash={[4 / scale, 4 / scale]}
                  opacity={0.8}
                  listening={false}
                />
                {/* Pulsating Start Point Circle (Click to close) */}
                <Circle
                  x={currentRoomPts[0]}
                  y={currentRoomPts[1]}
                  radius={8 / scale}
                  fill="#D1603D"
                  stroke="#FFFFFF"
                  strokeWidth={2 / scale}
                  listening={false}
                />
                {currentRoomPts.length >= 6 && (
                  <Text
                    x={currentRoomPts[0] + 12 / scale}
                    y={currentRoomPts[1] - 8 / scale}
                    text="Click to close"
                    fontSize={11 / scale}
                    fill="#A23E1E"
                    fontStyle="bold"
                    fontFamily="Instrument Sans, sans-serif"
                    listening={false}
                  />
                )}
              </Group>
            )}

            {/* Active Scale Line */}
            {currentScalePts.length > 0 && (
              <Line
                points={currentScalePts}
                stroke="#DC2626"
                strokeWidth={4 / scale}
                dash={[6 / scale, 4 / scale]}
                closed={false}
              />
            )}
          </Layer>
        )}

        {/* 4. WALLS & DOORS LAYER */}
        {layers.walls !== false && (
          <Layer>
            {/* Render Walls */}
            {walls.map((wall) => {
              if (hiddenIds.has(wall.id)) return null;
              const isLocked = lockedIds.has(wall.id);
              const wallDoors = doors.filter((d) => d.wall_id === wall.id);
              const segments = getWallSegmentsWithDoors(wall, wallDoors);
              const isSelected =
                selection.id === wall.id || selection.ids?.has(wall.id);
              const thickness = wall.thickness || 12;

              return (
                <Group
                  key={wall.id}
                  touchEditable={isSelected && !isLocked}
                  draggable={currentTool === 'select' && !isLocked}
                  onClick={(e) => handleWallClick(e, wall.id)}
                  onTap={(e) => handleWallClick(e, wall.id)}
                  onDragEnd={(e) => handleWallDragEnd(e, wall.id)}
                >
                  {/* Selection glow */}
                  {isSelected && (
                    <Line
                      points={[wall.x1, wall.y1, wall.x2, wall.y2]}
                      stroke="#D1603D"
                      strokeWidth={(thickness + 8) / scale}
                      lineCap="round"
                      opacity={0.32}
                      listening={false}
                    />
                  )}

                  {/* Solid Wall Segments (with gaps cut for doors) */}
                  {segments.map((seg, sIdx) => (
                    <Line
                      key={`w-${wall.id}-seg-${sIdx}`}
                      points={[seg.x1, seg.y1, seg.x2, seg.y2]}
                      stroke={isSelected ? '#D1603D' : '#1A1C1B'}
                      strokeWidth={thickness}
                      lineCap="round"
                      lineJoin="round"
                      hitStrokeWidth={Math.max(16, thickness + 10 / scale)}
                    />
                  ))}

                  {/* Metre length pill badge on selected wall */}
                  {isSelected && pixelsPerMeter > 0 && (
                    <Group
                      x={(wall.x1 + wall.x2) / 2}
                      y={(wall.y1 + wall.y2) / 2 - 18 / scale}
                      listening={false}
                    >
                      <Rect
                        x={-26 / scale}
                        y={-10 / scale}
                        width={52 / scale}
                        height={20 / scale}
                        fill="#D1603D"
                        cornerRadius={10 / scale}
                      />
                      <Text
                        x={-26 / scale}
                        y={-5.5 / scale}
                        width={52 / scale}
                        align="center"
                        text={`${(Math.hypot(wall.x2 - wall.x1, wall.y2 - wall.y1) / pixelsPerMeter).toFixed(1)} m`}
                        fontSize={11 / scale}
                        fontStyle="700"
                        fill="#FFFFFF"
                        fontFamily="Fragment Mono, monospace"
                      />
                    </Group>
                  )}

                  {/* Endpoint drag handles when single-selected */}
                  {isSelected && !isLocked && (!selection.ids || selection.ids.size <= 1) && currentTool === 'select' && (
                    <>
                      <Circle
                        x={wall.x1}
                        y={wall.y1}
                        radius={7 / scale}
                        fill="#D1603D"
                        stroke="#FFFFFF"
                        strokeWidth={2 / scale}
                        touchEditable
                        draggable
                        onDragMove={(e) => handleWallEndpointDrag(e, wall.id, 1)}
                        onDragEnd={(e) => handleWallEndpointDragEnd(e, wall.id, 1)}
                      />
                      <Circle
                        x={wall.x2}
                        y={wall.y2}
                        radius={7 / scale}
                        fill="#D1603D"
                        stroke="#FFFFFF"
                        strokeWidth={2 / scale}
                        touchEditable
                        draggable
                        onDragMove={(e) => handleWallEndpointDrag(e, wall.id, 2)}
                        onDragEnd={(e) => handleWallEndpointDragEnd(e, wall.id, 2)}
                      />
                    </>
                  )}
                </Group>
              );
            })}

            {/* Render Doors */}
            {doors.map((door) => {
              if (hiddenIds.has(door.id)) return null;
              const wall = walls.find((w) => w.id === door.wall_id);
              if (!wall) return null;
              const isSelected =
                selection.id === door.id || selection.ids?.has(door.id);
              return renderDoorSymbol(door, wall, scale, isSelected, (e) =>
                handleDoorClick(e, door.id)
              );
            })}

            {/* Door Hover Placement Preview */}
            {currentTool === 'door' && doorHoverPreview && (
              <Group listening={false} opacity={0.8}>
                <Circle
                  x={doorHoverPreview.x}
                  y={doorHoverPreview.y}
                  radius={6 / scale}
                  fill="#4A5D23"
                  stroke="#FFFFFF"
                  strokeWidth={1.5 / scale}
                />
                <Text
                  x={doorHoverPreview.x + 10 / scale}
                  y={doorHoverPreview.y - 10 / scale}
                  text="Click to place door"
                  fontSize={11 / scale}
                  fill="#33450D"
                  fontStyle="bold"
                  fontFamily="Instrument Sans, sans-serif"
                />
              </Group>
            )}

            {/* In-progress Wall Chaining preview & rubberband */}
            {currentWallPts.length >= 2 && currentTool === 'wall' && (
              <Group listening={false}>
                {/* Rubberband to mouse position */}
                <Line
                  points={[
                    currentWallPts[0],
                    currentWallPts[1],
                    mousePos.x,
                    mousePos.y,
                  ]}
                  stroke="#D1603D"
                  strokeWidth={Math.max(6, Math.round(pixelsPerMeter > 1 ? pixelsPerMeter * 0.12 : 12))}
                  dash={[6 / scale, 4 / scale]}
                  opacity={0.85}
                />
                {/* Start Point Pin */}
                <Circle
                  x={currentWallPts[0]}
                  y={currentWallPts[1]}
                  radius={6 / scale}
                  fill="#D1603D"
                  stroke="#FFFFFF"
                  strokeWidth={2 / scale}
                />
              </Group>
            )}

            {/* Snapping indicator when hovering near a corner/node */}
            {currentTool === 'wall' && mousePos.snapped && (
              <Group listening={false}>
                <Circle
                  x={mousePos.x}
                  y={mousePos.y}
                  radius={7 / scale}
                  fill="rgba(74, 93, 35, 0.35)"
                  stroke="#33450D"
                  strokeWidth={2 / scale}
                />
              </Group>
            )}
          </Layer>
        )}

        {/* 5. GRAPH LAYER (Edges & Nodes) */}
        {layers.graph !== false && (
          <Layer>
          {/* Edges */}
          {edges.map((edge) => {
            const n1 = nodes.find((n) => n.id === edge.from_node);
            const n2 = nodes.find((n) => n.id === edge.to_node);
            if (!n1 || !n2) return null;

            const isSelected =
              selection.id === edge.id || selection.ids?.has(edge.id);
            const isWarningEdge = warningEdgeIds.includes(edge.id);

            return (
              <Group key={edge.id} onClick={(e) => handleEdgeClick(e, edge.id)} onTap={(e)=>handleEdgeClick(e,edge.id)}>
                <Line
                  points={[n1.x, n1.y, n2.x, n2.y]}
                  stroke={isSelected ? THEME.path.selectedOutline : isWarningEdge ? 'rgba(209, 96, 61, 0.35)' : THEME.path.outline}
                  strokeWidth={(THEME.path.outlineWidth + (isSelected ? 4 : isWarningEdge ? 5 : 0)) / scale}
                  lineCap="round"
                  lineJoin="round"
                  hitStrokeWidth={16 / scale}
                />
                <Line
                  points={[n1.x, n1.y, n2.x, n2.y]}
                  stroke={isSelected || isWarningEdge ? '#D1603D' : THEME.path.color}
                  strokeWidth={THEME.path.width / scale}
                  lineCap="round"
                  lineJoin="round"
                  listening={false}
                />
              </Group>
            );
          })}

          {/* Active edge in-progress line */}
          {currentTool === 'edge' && edgeStartNodeId && (
            <Line
              points={[
                nodes.find((n) => n.id === edgeStartNodeId)?.x || 0,
                nodes.find((n) => n.id === edgeStartNodeId)?.y || 0,
                mousePos.x || 0,
                mousePos.y || 0,
              ]}
              stroke="#D1603D"
              strokeWidth={THEME.path.width / scale}
              dash={[5 / scale, 5 / scale]}
              listening={false}
            />
          )}

          {/* Active Simulated Route Highlight Overlay */}
          {routeSegmentsOnThisFloor.map((pts, idx) => (
            <Group key={`route-seg-${idx}`} listening={false}>
              <Line
                points={pts}
                stroke="rgba(209, 96, 61, 0.3)"
                strokeWidth={14 / scale}
                lineCap="round"
                lineJoin="round"
              />
              <Line
                points={pts}
                stroke="#D1603D"
                strokeWidth={5 / scale}
                lineCap="round"
                lineJoin="round"
              />
              <Line
                points={pts}
                stroke="#FFDBD1"
                strokeWidth={1.5 / scale}
                lineCap="round"
                lineJoin="round"
              />
            </Group>
          ))}

          {/* Nodes */}
          {nodes.map((node) => {
            if (hiddenIds.has(node.id)) return null;
            const isLocked = lockedIds.has(node.id);
            const hasQr = qrPoints.some((q) => q.node_id === node.id);
            const ns = NODE_STYLES[node.type] || NODE_STYLES.junction;
            const isSelected =
              selection.id === node.id || selection.ids?.has(node.id);
            const isConnectingEdge = edgeStartNodeId === node.id;
            const isRouteNode = routeHighlightNodeIds.includes(node.id);
            const isWarningNode = warningNodeIds.includes(node.id);

            return (
              <Group
                key={node.id}
                x={isNaN(node.x) ? 0 : node.x}
                y={isNaN(node.y) ? 0 : node.y}
                touchEditable={isSelected && !isLocked}
                draggable={currentTool === 'select' && !isLocked}
                onClick={(e) => handleNodeClick(e, node)}
                onTap={(e) => handleNodeClick(e, node)}
                onDragMove={(e) => handleNodeDragMove(e, node.id)}
                onDragEnd={(e) => handleNodeDragEnd(e, node.id)}
              >
                {(isSelected || isConnectingEdge || isRouteNode || isWarningNode) && (
                  <Circle
                    radius={(isWarningNode ? 16 : 14) / scale}
                    fill={isRouteNode ? 'rgba(209, 96, 61, 0.22)' : isWarningNode ? 'rgba(209, 96, 61, 0.16)' : 'rgba(209, 96, 61, 0.25)'}
                    stroke="#D1603D"
                    strokeWidth={(isRouteNode || isWarningNode ? 2 : 1.5) / scale}
                    dash={isWarningNode && !isSelected ? [4 / scale, 3 / scale] : undefined}
                    listening={false}
                  />
                )}

                <Circle
                  radius={(isConnectingEdge || isSelected ? 8.5 : 6.5) / scale}
                  fill={isConnectingEdge ? THEME.path.color : hasQr ? '#A23E1E' : ns.fill}
                  stroke={hasQr ? '#5F1600' : isSelected ? '#D1603D' : ns.stroke}
                  strokeWidth={(isSelected ? 2.5 : 2) / scale}
                  shadowColor={isSelected ? '#D1603D' : undefined}
                  shadowBlur={isSelected ? 8 : 0}
                />

                {node.type !== 'junction' && (
                  <Text
                    x={-4.5 / scale}
                    y={-4 / scale}
                    text={ns.label}
                    fontSize={8.5 / scale}
                    fill={hasQr ? '#FFFFFF' : ns.stroke}
                    fontStyle="bold"
                    listening={false}
                  />
                )}

                {hasQr && (
                  <Text
                    x={-7 / scale}
                    y={-18 / scale}
                    text="QR"
                    fontSize={9.5 / scale}
                    fill="#A23E1E"
                    fontStyle="bold"
                    listening={false}
                  />
                )}

                {isRouteNode && (node.type === 'stairs' || node.type === 'lift' || node.type === 'ramp') && (
                  <Group y={-24 / scale} listening={false}>
                    <Rect
                      x={-42 / scale}
                      y={-9 / scale}
                      width={84 / scale}
                      height={18 / scale}
                      fill="#1A1C1B"
                      stroke="#D1603D"
                      strokeWidth={1.2 / scale}
                      cornerRadius={5 / scale}
                    />
                    <Text
                      x={-40 / scale}
                      y={-5 / scale}
                      width={80 / scale}
                      text={node.type === 'stairs' ? 'Stairs' : node.type === 'lift' ? 'Lift' : 'Ramp'}
                      fontSize={8.5 / scale}
                      fill="#FFDBD1"
                      fontStyle="bold"
                      fontFamily="Instrument Sans, sans-serif"
                      align="center"
                    />
                  </Group>
                )}
              </Group>
            );
          })}

          {/* Node Placement Geometry Snap Indicator */}
          {currentTool === 'node' && nodeSnapPreview && nodeSnapPreview.snapped && (
            <Group x={nodeSnapPreview.x} y={nodeSnapPreview.y} listening={false}>
              <Circle
                radius={13 / scale}
                stroke="#33450D"
                strokeWidth={2 / scale}
                dash={[4 / scale, 3 / scale]}
                fill="rgba(74, 93, 35, 0.22)"
              />
              <Circle
                radius={4.5 / scale}
                fill="#33450D"
                stroke="#FFFFFF"
                strokeWidth={1.5 / scale}
              />
              <Text
                x={-60 / scale}
                y={-22 / scale}
                text={`Snap: ${nodeSnapPreview.label}`}
                fontSize={10 / scale}
                fill="#33450D"
                fontStyle="bold"
                fontFamily="Instrument Sans, sans-serif"
                align="center"
                width={120 / scale}
              />
            </Group>
          )}
        </Layer>
      )}

        {/* 4b. WALK-TO-DRAW LIVE CAPTURE OVERLAY LAYER */}
        {walkCaptureState?.active && (
          <Layer listening={false}>
            {/* 1. Start Anchor Ring, Direction Arrow & Label */}
            {walkCaptureState.startAnchor && (
              <Group>
                {/* Pulsing halo */}
                <Circle
                  x={walkCaptureState.startAnchor.x}
                  y={walkCaptureState.startAnchor.y}
                  radius={18 / scale}
                  stroke="#EC4899"
                  strokeWidth={2 / scale}
                  dash={[4 / scale, 3 / scale]}
                  fill="rgba(236, 72, 153, 0.16)"
                />
                {/* Center anchor pin */}
                <Circle
                  x={walkCaptureState.startAnchor.x}
                  y={walkCaptureState.startAnchor.y}
                  radius={6 / scale}
                  fill="#EC4899"
                  stroke="#FFFFFF"
                  strokeWidth={2 / scale}
                />
                {/* Start badge */}
                <Text
                  x={walkCaptureState.startAnchor.x - 50 / scale}
                  y={walkCaptureState.startAnchor.y - 28 / scale}
                  width={100 / scale}
                  align="center"
                  text="📍 START ANCHOR"
                  fontSize={9 / scale}
                  fill="#F472B6"
                  fontStyle="bold"
                  fontFamily="Inter, sans-serif"
                />
                {/* Facing Direction Pointer Arrow */}
                {(() => {
                  const angle = walkCaptureState.facingAngle || 0;
                  const rad = ((angle - 90) * Math.PI) / 180;
                  const len = 38 / scale;
                  const tx = walkCaptureState.startAnchor.x + Math.cos(rad) * len;
                  const ty = walkCaptureState.startAnchor.y + Math.sin(rad) * len;
                  return (
                    <Group>
                      <Line
                        points={[
                          walkCaptureState.startAnchor.x,
                          walkCaptureState.startAnchor.y,
                          tx,
                          ty,
                        ]}
                        stroke="#EC4899"
                        strokeWidth={2.5 / scale}
                        lineCap="round"
                      />
                      <Circle
                        x={tx}
                        y={ty}
                        radius={3.5 / scale}
                        fill="#EC4899"
                        stroke="#FFFFFF"
                        strokeWidth={1 / scale}
                      />
                    </Group>
                  );
                })()}
              </Group>
            )}

            {/* 2. Raw Live Trail Polyline */}
            {walkCaptureState.trailPoints && walkCaptureState.trailPoints.length > 1 && (
              <Group>
                {/* Trail Outer Glow */}
                <Line
                  points={walkCaptureState.trailPoints.flatMap((p) => [p.x, p.y])}
                  stroke="rgba(244, 63, 94, 0.25)"
                  strokeWidth={8 / scale}
                  lineCap="round"
                  lineJoin="round"
                />
                {/* Trail Core Line */}
                <Line
                  points={walkCaptureState.trailPoints.flatMap((p) => [p.x, p.y])}
                  stroke="#F43F5E"
                  strokeWidth={3 / scale}
                  lineCap="round"
                  lineJoin="round"
                  dash={walkCaptureState.phase === 'review' && walkCaptureState.useDriftCorrection ? [5 / scale, 5 / scale] : undefined}
                />
              </Group>
            )}

            {/* 2b. Corrected Trail Polyline (in Review mode) */}
            {walkCaptureState.phase === 'review' &&
              walkCaptureState.useDriftCorrection &&
              walkCaptureState.correctedData?.correctedTrail &&
              walkCaptureState.correctedData.correctedTrail.length > 1 && (
                <Group>
                  <Line
                    points={walkCaptureState.correctedData.correctedTrail.flatMap((p) => [p.x, p.y])}
                    stroke="rgba(16, 185, 129, 0.25)"
                    strokeWidth={9 / scale}
                    lineCap="round"
                    lineJoin="round"
                  />
                  <Line
                    points={walkCaptureState.correctedData.correctedTrail.flatMap((p) => [p.x, p.y])}
                    stroke="#33450D"
                    strokeWidth={3.5 / scale}
                    lineCap="round"
                    lineJoin="round"
                  />
                </Group>
              )}

            {/* 3. Waypoint Pins */}
            {(walkCaptureState.phase === 'review' && walkCaptureState.useDriftCorrection && walkCaptureState.correctedData?.correctedWaypoints
              ? walkCaptureState.correctedData.correctedWaypoints
              : walkCaptureState.waypoints || []
            ).map((wp, idx) => {
              const color =
                wp.type === 'stairs'
                  ? '#A23E1E'
                  : wp.type === 'room_door'
                  ? '#4A5D23'
                  : wp.type === 'entrance'
                  ? '#BA1A1A'
                  : '#33450D';
              const letter =
                wp.type === 'stairs'
                  ? 'S'
                  : wp.type === 'room_door'
                  ? 'D'
                  : wp.type === 'entrance'
                  ? 'E'
                  : 'J';

              return (
                <Group key={`walk-wp-${wp.id || idx}`} x={wp.x} y={wp.y}>
                  <Circle
                    radius={10 / scale}
                    fill={color}
                    stroke="#FFFFFF"
                    strokeWidth={2 / scale}
                    shadowColor="rgba(0,0,0,0.5)"
                    shadowBlur={4 / scale}
                  />
                  <Text
                    x={-6 / scale}
                    y={-5 / scale}
                    width={12 / scale}
                    align="center"
                    text={letter}
                    fontSize={9 / scale}
                    fill="#FFFFFF"
                    fontStyle="bold"
                    fontFamily="Instrument Sans, sans-serif"
                  />
                  <Text
                    x={-30 / scale}
                    y={-22 / scale}
                    width={60 / scale}
                    align="center"
                    text={`#${idx + 1}`}
                    fontSize={8 / scale}
                    fill="#1A1C1B"
                    fontStyle="bold"
                    fontFamily="Fragment Mono, monospace"
                  />
                </Group>
              );
            })}

            {/* 4. Live Walking Position Beacon & Heading Wedge */}
            {walkCaptureState.phase === 'walking' && walkCaptureState.currentPos && (
              <Group x={walkCaptureState.currentPos.x} y={walkCaptureState.currentPos.y}>
                {/* Radar Pulse Halo */}
                <Circle
                  radius={18 / scale}
                  fill="rgba(209, 96, 61, 0.25)"
                  stroke="#D1603D"
                  strokeWidth={1.5 / scale}
                />
                {/* Core Dot */}
                <Circle
                  radius={7 / scale}
                  fill="#D1603D"
                  stroke="#FFFFFF"
                  strokeWidth={2.5 / scale}
                />
                {/* Heading Direction Ray */}
                {(() => {
                  const hAngle = walkCaptureState.currentHeading || 0;
                  const hRad = ((hAngle - 90) * Math.PI) / 180;
                  const dist = 26 / scale;
                  return (
                    <Line
                      points={[0, 0, Math.cos(hRad) * dist, Math.sin(hRad) * dist]}
                      stroke="#A23E1E"
                      strokeWidth={3 / scale}
                      lineCap="round"
                    />
                  );
                })()}
              </Group>
            )}

            {/* 5. Snap Candidate Target Ring in Review Mode */}
            {walkCaptureState.phase === 'review' && walkCaptureState.snappedEndNode && (
              <Group x={walkCaptureState.snappedEndNode.x} y={walkCaptureState.snappedEndNode.y}>
                <Circle
                  radius={16 / scale}
                  stroke="#33450D"
                  strokeWidth={2.5 / scale}
                  dash={[4 / scale, 3 / scale]}
                  fill="rgba(74, 93, 35, 0.2)"
                />
                <Text
                  x={-50 / scale}
                  y={-24 / scale}
                  width={100 / scale}
                  align="center"
                  text="SNAPPED END"
                  fontSize={8.5 / scale}
                  fill="#33450D"
                  fontStyle="bold"
                  fontFamily="Instrument Sans, sans-serif"
                />
              </Group>
            )}
          </Layer>
        )}

        {/* 5. SMART ALIGNMENT GUIDES LAYER */}
        <Layer listening={false}>
          {activeGuides.map((guide, idx) => {
            const stageX = position.x;
            const stageY = position.y;
            const viewW = dimensions.width / scale;
            const viewH = dimensions.height / scale;

            if (guide.orientation === 'v') {
              return (
                <Line
                  key={`guide-v-${idx}`}
                  points={[
                    guide.pos,
                    -stageY / scale,
                    guide.pos,
                    -stageY / scale + viewH,
                  ]}
                  stroke={THEME.guideLine}
                  strokeWidth={1.2 / scale}
                  dash={[4 / scale, 4 / scale]}
                />
              );
            } else {
              return (
                <Line
                  key={`guide-h-${idx}`}
                  points={[
                    -stageX / scale,
                    guide.pos,
                    -stageX / scale + viewW,
                    guide.pos,
                  ]}
                  stroke={THEME.guideLine}
                  strokeWidth={1.2 / scale}
                  dash={[4 / scale, 4 / scale]}
                />
              );
            }
          })}
        </Layer>
      </Stage>

      {/* Floating Bottom Viewport Controls */}
      <div className="floor-zoom absolute bottom-[72px] right-3 sm:right-4 flex items-center gap-1.5 bg-white border border-light-outline-variant rounded-full p-1 shadow-md z-20 select-none">
        <button
          onClick={() => zoomAtPointer(scale / 1.2)}
          className="p-2 text-light-on-surface-variant hover:text-light-on-surface hover:bg-light-surface-container-low rounded-full transition-all cursor-pointer"
          title="Zoom Out (-)"
        >
          <ZoomOut size={15} />
        </button>

        <span className="text-xs font-semibold px-1.5 text-light-on-surface-variant min-w-[46px] text-center font-mono tabular-nums">
          {Math.round(scale * 100)}%
        </span>

        <button
          onClick={() => zoomAtPointer(scale * 1.2)}
          className="p-2 text-light-on-surface-variant hover:text-light-on-surface hover:bg-light-surface-container-low rounded-full transition-all cursor-pointer"
          title="Zoom In (+)"
        >
          <ZoomIn size={15} />
        </button>

        <div className="w-px h-4 bg-light-outline-variant mx-0.5" />

        <button
          onClick={() => {
            setScale(1);
            setPosition({ x: 0, y: 0 });
          }}
          className="p-2 text-light-on-surface-variant hover:text-light-on-surface hover:bg-light-surface-container-low rounded-full transition-all cursor-pointer"
          title="Reset View (100%)"
        >
          <RotateCcw size={14} />
        </button>

        <button
          onClick={handleFitToScreen}
          className="px-2.5 py-1.5 text-light-primary hover:bg-light-on-primary-container rounded-full transition-all cursor-pointer flex items-center gap-1 text-xs font-semibold"
          title="Fit Map to Screen"
        >
          <Maximize2 size={14} />
          <span className="hidden sm:inline">Fit</span>
        </button>
      </div>

      {/* Helper Bar (Desktop only, lifted cleanly above bottom CAD dock) */}
      <div className="floor-shortcuts hidden lg:flex absolute bottom-[72px] left-4 bg-white text-light-on-surface-variant text-xs px-3.5 py-1.5 rounded-full border border-light-outline-variant pointer-events-none z-10 items-center gap-2.5 shadow-sm">
        <span>
          <strong className="text-light-on-surface">Space+Drag</strong> to Pan
        </span>
        <span>·</span>
        <span>
          <strong className="text-light-on-surface">Click element</strong> to Select
        </span>
        <span>·</span>
        <span>
          <strong className="text-light-on-surface">Del</strong> to Remove
        </span>
      </div>
    </div>
  );
}
