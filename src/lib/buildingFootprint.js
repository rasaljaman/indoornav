/**
 * Helpers for mapping a building's site-level footprint (in metres) to
 * floor-editor canvas coordinates (in pixels) and resizing perimeter walls.
 */

export const DEFAULT_FLOOR_PPM = 40;
export const DEFAULT_PREVIEW_LABEL_CATEGORIES = ['entrance', 'exit', 'reception', 'lift', 'stairs'];

export function floorPointToSite(point, origin, ppm) {
  return [origin.x + point[0] / ppm, origin.y + point[1] / ppm];
}

export function buildGroundFloorPreview(buildingId, footprintPoints = [], bundle) {
  if (!buildingId || !footprintPoints?.length || !bundle?.floors?.length) return null;
  const bFloors = bundle.floors.filter((f) => f.building_id === buildingId);
  if (!bFloors.length) return null;
  const floor =
    bFloors.find((f) => f.level === 0) ||
    [...bFloors].sort((a, b) => Math.abs(a.level) - Math.abs(b.level) || b.level - a.level)[0];
  if (!floor) return null;

  const bounds = getFootprintBounds(footprintPoints);
  if (!bounds) return null;
  const origin = { x: bounds.minX, y: bounds.minY };
  const ppm = floor.real_width_m > 0 ? (floor.map_width || 1920) / floor.real_width_m : DEFAULT_FLOOR_PPM;

  const rooms = (bundle.rooms || [])
    .filter((r) => r.floor_id === floor.id && r.shape_data?.length >= 6)
    .map((r) => {
      const pts = [];
      let sx = 0, sy = 0;
      const count = r.shape_data.length / 2;
      for (let i = 0; i < r.shape_data.length; i += 2) {
        const sp = floorPointToSite([r.shape_data[i], r.shape_data[i + 1]], origin, ppm);
        pts.push(sp);
        sx += sp[0];
        sy += sp[1];
      }
      return {
        id: r.id,
        name: r.name,
        category: r.category,
        color: r.color,
        points: pts,
        center: [sx / count, sy / count],
      };
    });

  const walls = (bundle.walls || [])
    .filter((w) => w.floor_id === floor.id)
    .map((w) => {
      const [x1, y1] = floorPointToSite([w.x1, w.y1], origin, ppm);
      const [x2, y2] = floorPointToSite([w.x2, w.y2], origin, ppm);
      return {
        id: w.id,
        x1,
        y1,
        x2,
        y2,
        thickness: Math.max(0.15, (w.thickness || 12) / ppm),
      };
    });

  const floorNodes = (bundle.nodes || []).filter((n) => n.floor_id === floor.id);
  const floorNodeById = new Map(floorNodes.map((n) => [n.id, n]));

  const nodes = floorNodes
    .filter((n) => ['entrance', 'lift', 'elevator', 'stairs'].includes(n.type))
    .map((n) => {
      const [x, y] = floorPointToSite([n.x, n.y], origin, ppm);
      const category = n.type === 'elevator' ? 'lift' : n.type;
      const fallback = { entrance: 'Entrance', lift: 'Lift', stairs: 'Stairs' }[category];
      return {
        id: n.id,
        x,
        y,
        category,
        label: n.label || fallback,
      };
    });

  const edges = (bundle.edges || [])
    .map((e) => {
      const a = floorNodeById.get(e.from_node);
      const b = floorNodeById.get(e.to_node);
      if (!a || !b) return null;
      const [x1, y1] = floorPointToSite([a.x, a.y], origin, ppm);
      const [x2, y2] = floorPointToSite([b.x, b.y], origin, ppm);
      return { id: e.id, x1, y1, x2, y2 };
    })
    .filter(Boolean);

  return { floor, rooms, walls, nodes, edges };
}

export function projectGroundFloorRouteToSite(route, compoundId, bundle) {
  if (!route?.floorSegments?.length || !compoundId || !bundle?.features?.length) return [];
  const outdoorId = `grounds/${compoundId}`;
  const buildingFeatures = bundle.features.filter(
    (f) => f.compound_id === compoundId && f.kind === 'building' && f.building_id && f.points?.length,
  );
  const projectedSegments = [];
  for (let i = 0; i < route.floorSegments.length; i++) {
    const seg = route.floorSegments[i];
    if (!seg?.floorId || seg.floorId.startsWith('grounds/') || !seg.nodes?.length) continue;
    const floor = (bundle.floors || []).find((fl) => fl.id === seg.floorId);
    if (!floor || floor.level !== 0) continue;
    const bFeat = buildingFeatures.find((f) => f.building_id === floor.building_id);
    if (!bFeat) continue;
    const bounds = getFootprintBounds(bFeat.points);
    if (!bounds) continue;
    const origin = { x: bounds.minX, y: bounds.minY };
    const ppm = floor.real_width_m > 0 ? (floor.map_width || 1920) / floor.real_width_m : DEFAULT_FLOOR_PPM;
    const pts = seg.nodes.map((n) => floorPointToSite([n.x, n.y], origin, ppm));
    if (!pts.length) continue;

    // Determine exact topological bridge to adjacent outdoor segment (never guess by Euclidean distance)
    const prevSeg = route.floorSegments[i - 1];
    const nextSeg = route.floorSegments[i + 1];
    const bridges = [];
    if (prevSeg?.floorId === outdoorId && prevSeg.nodes?.length) {
      const outEnd = prevSeg.nodes[prevSeg.nodes.length - 1];
      bridges.push([[outEnd.x, outEnd.y], pts[0]]);
    }
    if (nextSeg?.floorId === outdoorId && nextSeg.nodes?.length) {
      const outStart = nextSeg.nodes[0];
      bridges.push([pts[pts.length - 1], [outStart.x, outStart.y]]);
    }
    projectedSegments.push({ pts, bridges });
  }
  return projectedSegments;
}

export function projectFloorPointToSite(floorId, point, compoundId, bundle) {
  if (!floorId || floorId.startsWith('grounds/') || !point || !compoundId || !bundle?.features?.length) {
    return null;
  }
  const floor = (bundle.floors || []).find((fl) => fl.id === floorId);
  if (!floor || floor.level !== 0) return null;
  const bFeat = bundle.features.find(
    (f) => f.compound_id === compoundId && f.kind === 'building' && f.building_id === floor.building_id && f.points?.length,
  );
  if (!bFeat) return null;
  const bounds = getFootprintBounds(bFeat.points);
  if (!bounds) return null;
  const origin = { x: bounds.minX, y: bounds.minY };
  const ppm = floor.real_width_m > 0 ? (floor.map_width || 1920) / floor.real_width_m : DEFAULT_FLOOR_PPM;
  const [x, y] = floorPointToSite([point.x, point.y], origin, ppm);
  return { x, y };
}

export function getFootprintBounds(points = []) {
  if (!points.length) return null;
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  return {
    minX,
    minY,
    maxX,
    maxY,
    width: maxX - minX,
    height: maxY - minY,
  };
}

export function sitePointToFloor(point, origin, ppm) {
  return [(point[0] - origin.x) * ppm, (point[1] - origin.y) * ppm];
}

export function footprintToPerimeterWalls(points = [], origin, ppm, createId) {
  if (points.length < 3) return [];
  const walls = [];
  for (let i = 0; i < points.length; i++) {
    const [x1, y1] = sitePointToFloor(points[i], origin, ppm);
    const [x2, y2] = sitePointToFloor(points[(i + 1) % points.length], origin, ppm);
    if (Math.hypot(x2 - x1, y2 - y1) < 1) continue;
    walls.push({
      id: createId(),
      x1: Math.round(x1 * 10) / 10,
      y1: Math.round(y1 * 10) / 10,
      x2: Math.round(x2 * 10) / 10,
      y2: Math.round(y2 * 10) / 10,
      thickness: 12,
    });
  }
  return walls;
}

/**
 * Resize a wall to `targetMeters` along its existing direction.
 * `anchor` can be `'start'` (keeps x1,y1 fixed) or `'center'` (expands both ends equally).
 */
export function resizeWallToMeters(wall, targetMeters, ppm, anchor = 'start') {
  if (!wall || !(targetMeters > 0) || !(ppm > 0)) return wall;
  const dx = wall.x2 - wall.x1;
  const dy = wall.y2 - wall.y1;
  const currentPx = Math.hypot(dx, dy);
  if (currentPx < 1e-6) return wall;

  const targetPx = targetMeters * ppm;
  const ux = dx / currentPx;
  const uy = dy / currentPx;

  if (anchor === 'center') {
    const cx = (wall.x1 + wall.x2) / 2;
    const cy = (wall.y1 + wall.y2) / 2;
    const half = targetPx / 2;
    return {
      ...wall,
      x1: Math.round((cx - ux * half) * 10) / 10,
      y1: Math.round((cy - uy * half) * 10) / 10,
      x2: Math.round((cx + ux * half) * 10) / 10,
      y2: Math.round((cy + uy * half) * 10) / 10,
    };
  }

  return {
    ...wall,
    x2: Math.round((wall.x1 + ux * targetPx) * 10) / 10,
    y2: Math.round((wall.y1 + uy * targetPx) * 10) / 10,
  };
}

export function findFloorBelow(levels = [], currentFloor) {
  if (!currentFloor) return null;
  const lower = levels
    .filter((f) => f.id !== currentFloor.id && Number(f.level) < Number(currentFloor.level))
    .sort((a, b) => Number(b.level) - Number(a.level));
  return lower[0] || null;
}

const SHAFT_ROOM_CATEGORIES = new Set(['stairs', 'lift']);
const SHAFT_NODE_TYPES = new Set(['stairs', 'lift', 'elevator']);

function roomCenterAndBounds(shapeData = []) {
  if (!shapeData || shapeData.length < 6) return null;
  let sx = 0, sy = 0, minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const count = shapeData.length / 2;
  for (let i = 0; i < shapeData.length; i += 2) {
    const x = shapeData[i], y = shapeData[i + 1];
    sx += x; sy += y;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  return { cx: Math.round(sx / count), cy: Math.round(sy / count), minX, minY, maxX, maxY };
}

function findNearbyDoorPoint(bounds, doors = [], walls = []) {
  if (!bounds || !doors.length || !walls.length) return null;
  const wallById = new Map(walls.map((w) => [w.id, w]));
  let best = null;
  let bestDist = 45;
  for (const d of doors) {
    const w = wallById.get(d.wall_id);
    if (!w) continue;
    const t = d.position_along_wall || 0.5;
    const dx = Math.round(w.x1 + t * (w.x2 - w.x1));
    const dy = Math.round(w.y1 + t * (w.y2 - w.y1));
    const clampX = Math.max(bounds.minX, Math.min(bounds.maxX, dx));
    const clampY = Math.max(bounds.minY, Math.min(bounds.maxY, dy));
    const dist = Math.hypot(dx - clampX, dy - clampY);
    if (dist <= bestDist) {
      bestDist = dist;
      best = { x: dx, y: dy };
    }
  }
  return best;
}

/**
 * Ensure every `lift` or `stairs` room has a corresponding `lift`/`stairs` waypoint
 * (placed at its door opening if present, otherwise at the room center) and linked via `access_node_id`.
 */
export function ensureShaftWaypoints(rooms = [], nodes = [], doors = [], walls = [], createId) {
  const nextNodes = [...nodes];
  const addedNodes = [];
  const nextRooms = rooms.map((r) => {
    if (!SHAFT_ROOM_CATEGORIES.has(r.category)) return r;
    const expectedTypes = r.category === 'lift' ? new Set(['lift', 'elevator']) : new Set(['stairs']);
    const existing =
      (r.access_node_id && nextNodes.find((n) => n.id === r.access_node_id && expectedTypes.has(n.type))) ||
      (() => {
        const info = roomCenterAndBounds(r.shape_data);
        if (!info) return null;
        return nextNodes.find(
          (n) =>
            expectedTypes.has(n.type) &&
            n.x >= info.minX - 35 &&
            n.x <= info.maxX + 35 &&
            n.y >= info.minY - 35 &&
            n.y <= info.maxY + 35,
        );
      })();

    if (existing) {
      return r.access_node_id === existing.id ? r : { ...r, access_node_id: existing.id };
    }

    const info = roomCenterAndBounds(r.shape_data);
    if (!info) return r;
    const doorPt = findNearbyDoorPoint(info, doors, walls);
    const pt = doorPt || { x: info.cx, y: info.cy };
    const newNode = {
      id: createId(),
      x: pt.x,
      y: pt.y,
      type: r.category,
      label: r.name || (r.category === 'lift' ? 'Lift' : 'Stairs'),
    };
    nextNodes.push(newNode);
    addedNodes.push(newNode);
    return { ...r, access_node_id: newNode.id };
  });

  return { rooms: nextRooms, nodes: nextNodes, addedNodes };
}

export function seedVerticalShafts(belowFloorData, createId) {
  if (!belowFloorData) return { rooms: [], nodes: [], connectors: [] };
  const belowShaftNodes = (belowFloorData.nodes || []).filter((n) => SHAFT_NODE_TYPES.has(n.type));
  const nodeMap = new Map();
  const connectors = [];
  const seededNodes = [];

  for (const n of belowShaftNodes) {
    const newId = createId();
    const cloned = {
      id: newId,
      x: n.x,
      y: n.y,
      type: n.type,
      label: n.label || null,
    };
    nodeMap.set(n.id, cloned);
    seededNodes.push(cloned);
    connectors.push({
      belowNodeId: n.id,
      newNodeId: newId,
      type: n.type === 'elevator' ? 'lift' : n.type,
    });
  }

  const rawRooms = (belowFloorData.rooms || [])
    .filter((r) => SHAFT_ROOM_CATEGORIES.has(r.category))
    .map((r) => {
      const mappedNode = r.access_node_id ? nodeMap.get(r.access_node_id) : null;
      return {
        id: createId(),
        name: r.name,
        category: r.category,
        shape_data: [...(r.shape_data || [])],
        color: r.color || null,
        access_node_id: mappedNode?.id || null,
      };
    });

  // Also ensure any lift/stairs room from below that lacked a waypoint gets one on the new floor.
  const ensured = ensureShaftWaypoints(
    rawRooms,
    seededNodes,
    belowFloorData.doors || [],
    belowFloorData.walls || [],
    createId,
  );

  return { rooms: ensured.rooms, nodes: ensured.nodes, connectors };
}
