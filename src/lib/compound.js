import { findClosestNodeToRoom, findMultiFloorPath } from './pathfinding.js';
import { projectPointToSegment } from './positioning.js';

const catalog = [
  ['building', 'Building', 'area', '#FFFFFF'],
  ['road', 'Road', 'line', '#DADAD7'],
  ['footpath', 'Footpath', 'line', '#D6D8C6'],
  ['crossing', 'Pedestrian crossing', 'line', '#76786B'],
  ['parking', 'Parking', 'area', '#EEEEEB'],
  ['accessible_parking', 'Accessible parking', 'area', '#E2FAAF'],
  ['park', 'Park', 'area', '#E2E4D4'],
  ['garden', 'Garden', 'area', '#D5DFC3'],
  ['plaza', 'Plaza', 'area', '#F4F4F1'],
  ['sports', 'Sports field', 'area', '#D8E3CB'],
  ['water', 'Pond or lake', 'area', '#DCE7E4'],
  ['tree', 'Tree', 'point', '#4A5D23'],
  ['gate', 'Gate', 'point', '#A23E1E'],
  ['entrance', 'Building entrance', 'point', '#33450D'],
  ['bus_stop', 'Bus stop', 'point', '#52652A'],
  ['bike_rack', 'Bicycle parking', 'point', '#4A5D23'],
  ['dropoff', 'Drop-off', 'point', '#A23E1E'],
  ['bench', 'Bench', 'point', '#76786B'],
  ['toilet', 'Public toilet', 'point', '#45483C'],
  ['drinking_water', 'Drinking water', 'point', '#2E6F40'],
  ['assembly', 'Assembly point', 'point', '#2E6F40'],
  ['information', 'Information desk', 'point', '#5A3059'],
];
export const featureTypes = Object.fromEntries(
  catalog.map(([key, label, shape, color]) => [key, { label, shape, color }]),
);
export const isWalkway = (kind) => kind === 'footpath' || kind === 'crossing';
export const groundFloor = (floors) =>
  floors.find((f) => f.level === 0) ||
  [...floors].sort((a, b) => Math.abs(a.level) - Math.abs(b.level) || b.level - a.level)[0];
export const outsideId = (compound, [x, y]) => compound + '/' + x + '/' + y;
export const outdoorLayer = (id) => 'grounds/' + id;

function distanceToPolygon(point, polygon) {
  if (!point || !polygon || polygon.length < 3) return Infinity;
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xi, yi] = polygon[i];
    const [xj, yj] = polygon[j];
    const intersect =
      yi > point[1] !== yj > point[1] &&
      point[0] < ((xj - xi) * (point[1] - yi)) / (yj - yi || 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  if (inside) return 0;
  let min = Infinity;
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i];
    const b = polygon[(i + 1) % polygon.length];
    const d = projectPointToSegment(point[0], point[1], a[0], a[1], b[0], b[1]).dist;
    if (d < min) min = d;
  }
  return min;
}

export function closestVertex(point, points, radius = Infinity) {
  let closest = null;
  for (const p of points) {
    const distance = Math.hypot(p[0] - point[0], p[1] - point[1]);
    if (distance <= radius) {
      closest = p;
      radius = distance;
    }
  }
  return closest;
}

export function snapToWalkway(point, walkways, radius) {
  const vertex = closestVertex(
    point,
    walkways.flatMap((f) => f.points),
    radius,
  );
  if (vertex) return vertex;
  let nearest = null;
  for (const f of walkways) {
    for (let i = 1; i < f.points.length; i++) {
      const p = projectPointToSegment(...point, ...f.points[i - 1], ...f.points[i]);
      if (p.dist <= radius) {
        nearest = [p.x, p.y].map((n) => Math.round(n * 1000) / 1000);
        radius = p.dist;
      }
    }
  }
  return nearest;
}

// Split a pedestrian segment at explicitly placed junctions and access points.
// Two lines crossing on screen can be at different heights, so a crossing
// becomes walkable only if the mapper places a vertex at that intersection.
function addOutdoorGraph(features, nodes, edges) {
  const anchors = new Map();
  const walkwaysByCompound = new Map();
  for (const f of features) {
    if (!isWalkway(f.kind)) continue;
    if (!walkwaysByCompound.has(f.compound_id)) walkwaysByCompound.set(f.compound_id, []);
    walkwaysByCompound.get(f.compound_id).push(f);
  }
  const resolvedAccess = new Map();
  for (const f of features) {
    if (!anchors.has(f.compound_id)) anchors.set(f.compound_id, new Map());
    let accessPt = f.access_point || (featureTypes[f.kind]?.shape === 'point' && f.points[0]);
    if (
      !f.access_point &&
      (f.kind === 'entrance' || f.kind === 'gate') &&
      f.points?.[0]
    ) {
      const snapped = snapToWalkway(f.points[0], walkwaysByCompound.get(f.compound_id) || [], 12);
      if (snapped) accessPt = snapped;
    }
    if (accessPt) resolvedAccess.set(f.id, accessPt);
    const points = isWalkway(f.kind) ? f.points : [accessPt].filter(Boolean);
    for (const p of points) anchors.get(f.compound_id).set(outsideId(f.compound_id, p), p);
  }
  for (const f of features.filter((f) => isWalkway(f.kind))) {
    const anchorPoints = anchors.get(f.compound_id);
    for (let i = 1; i < f.points.length; i++) {
      const [ax, ay] = f.points[i - 1],
        [bx, by] = f.points[i];
      const stops = [];
      for (const [id, [x, y]] of anchorPoints) {
        if (
          x < Math.min(ax, bx) - 0.001 ||
          x > Math.max(ax, bx) + 0.001 ||
          y < Math.min(ay, by) - 0.001 ||
          y > Math.max(ay, by) + 0.001
        )
          continue;
        const p = projectPointToSegment(x, y, ax, ay, bx, by);
        if (p.dist > 0.001) continue;
        nodes.set(id, { id, x, y, floor_id: outdoorLayer(f.compound_id), label: f.name });
        stops.push({ id, t: p.t });
      }
      stops.sort((a, b) => a.t - b.t);
      for (let j = 1; j < stops.length; j++)
        edges.push({
          from_node: stops[j - 1].id,
          to_node: stops[j].id,
          weight: (stops[j].t - stops[j - 1].t) * Math.hypot(bx - ax, by - ay),
        });
    }
  }
  return resolvedAccess;
}

export function makeVenue(bundle) {
  const { compounds = [], features = [], buildings = [], floors = [], rooms = [] } = bundle;
  const levels = [
    ...floors.map((f) => ({
      ...f,
      name: buildings.find((b) => b.id === f.building_id)?.name + ' · ' + f.name,
    })),
    ...compounds.map((c) => ({ id: outdoorLayer(c.id), name: c.name })),
  ];
  const nodes = new Map((bundle.nodes || []).map((n) => [n.id, n]));
  const edges = [...(bundle.edges || [])];
  const connectors = [...(bundle.floorConnectors || [])];
  const places = [];
  const buildingName = (id) => buildings.find((b) => b.id === id)?.name || 'Building';
  const resolvedAccess = addOutdoorGraph(features, nodes, edges);
  for (const f of features) {
    const info = featureTypes[f.kind];
    if (!info) continue;
    const access = resolvedAccess.get(f.id) || f.access_point || (info.shape !== 'area' && f.points[0]);
    let nodeId = access && outsideId(f.compound_id, access);
    if (!nodes.has(nodeId)) nodeId = null;
    if (f.kind === 'entrance' && nodeId && nodes.has(f.entrance_node_id)) {
      connectors.push({ node_a: nodeId, node_b: f.entrance_node_id, type: 'entrance', weight: 1 });
    }
    places.push({
      id: f.id,
      name: f.name,
      category: info.label,
      layer: outdoorLayer(f.compound_id),
      detail: compounds.find((c) => c.id === f.compound_id)?.name,
      nodeId,
      feature: f,
    });
  }
  for (const place of places.filter((p) => featureTypes[p.feature?.kind]?.shape === 'area')) {
    const isBuilding = place.feature.kind === 'building' && place.feature.building_id;
    const matchedEntrances = places.filter((p) => {
      if (p.feature?.kind !== 'entrance' || p.layer !== place.layer || !p.nodeId) return false;
      if (isBuilding) return p.feature.building_id === place.feature.building_id;
      return distanceToPolygon(p.feature.points?.[0], place.feature.points) <= 3;
    });
    if (matchedEntrances.length) {
      const ids = [...new Set(matchedEntrances.map((p) => p.nodeId))];
      if (!place.nodeId) place.nodeId = ids[0];
      place.candidateNodeIds = place.nodeId && !ids.includes(place.nodeId) ? [place.nodeId, ...ids] : ids;
      place.entrancePlaces = matchedEntrances.map((p) => ({
        id: p.id,
        name: p.name,
        nodeId: p.nodeId,
      }));
    }
  }
  for (const room of rooms) {
    const floor = floors.find((f) => f.id === room.floor_id);
    if (!floor) continue;
    const node =
      nodes.get(room.access_node_id) ||
      findClosestNodeToRoom(
        room,
        (bundle.nodes || []).filter((n) => n.floor_id === floor.id),
      );
    places.push({
      id: room.id,
      name: room.name,
      category: room.category,
      detail: buildingName(floor.building_id) + ' · ' + floor.name,
      layer: floor.id,
      nodeId: node?.id,
      room,
    });
  }
  for (const n of bundle.nodes || []) {
    const name =
      n.label || { stairs: 'Staircase', lift: 'Lift', ramp: 'Ramp', entrance: 'Entrance' }[n.type];
    const floor = floors.find((f) => f.id === n.floor_id);
    if (name && floor)
      places.push({
        id: n.id,
        name,
        category: n.type,
        layer: n.floor_id,
        nodeId: n.id,
        detail: buildingName(floor.building_id) + ' · ' + floor.name,
      });
  }
  for (const building of buildings) {
    if (features.some((f) => f.kind === 'building' && f.building_id === building.id)) continue;
    const floor = groundFloor(floors.filter((f) => f.building_id === building.id));
    if (floor)
      places.push({
        id: building.id,
        name: building.name,
        category: 'Building',
        layer: floor.id,
        detail: floor.name,
        nodeId: (bundle.nodes || []).find((n) => n.type === 'entrance' && n.floor_id === floor.id)
          ?.id,
      });
  }
  return { places, nodes: [...nodes.values()], edges, connectors, levels };
}

export function pinOnNetwork(venue, layer, point, radius) {
  const nodes = new Map(venue.nodes.filter((n) => n.floor_id === layer).map((n) => [n.id, n]));
  let best = null;
  for (const edge of venue.edges) {
    const a = nodes.get(edge.from_node),
      b = nodes.get(edge.to_node);
    if (!a || !b) continue;
    const p = projectPointToSegment(point[0], point[1], a.x, a.y, b.x, b.y);
    if (p.dist > radius || (best && best.dist <= p.dist)) continue;
    if (p.t === 0 || p.t === 1) {
      best = { nodeId: p.t === 0 ? a.id : b.id, layer, dist: p.dist, name: 'Map pin' };
    } else {
      const nodeId = 'pin/' + layer + '/' + a.id + '/' + b.id + '/' + p.t;
      best = {
        nodeId,
        layer,
        dist: p.dist,
        name: 'Map pin',
        pin: { id: nodeId, floor_id: layer, x: p.x, y: p.y, edgeNodes: [a.id, b.id] },
        edge,
        t: p.t,
      };
    }
  }
  return best;
}

export function routeVenue(venue, from, to, options = false) {
  if (!from?.nodeId || !to?.nodeId) return null;
  const avoidStairs = typeof options === 'boolean' ? options : Boolean(options?.avoidStairs);
  const avoidLift = typeof options === 'boolean' ? false : Boolean(options?.avoidLift);
  const nodes = [...venue.nodes],
    edges = [...venue.edges];
  for (const p of [from, to]) {
    if (!p.pin || nodes.some((n) => n.id === p.nodeId)) continue;
    nodes.push(p.pin);
    edges.push(
      { from_node: p.edge.from_node, to_node: p.nodeId, weight: p.edge.weight * p.t },
      { from_node: p.nodeId, to_node: p.edge.to_node, weight: p.edge.weight * (1 - p.t) },
    );
  }
  if (from.pin && to.pin && from.edge === to.edge && from.nodeId !== to.nodeId)
    edges.push({
      from_node: from.nodeId,
      to_node: to.nodeId,
      weight: Math.abs(from.t - to.t) * from.edge.weight,
    });
  const isBlocked = (type) =>
    (avoidStairs && type === 'stairs') ||
    (avoidLift && (type === 'lift' || type === 'elevator'));
  const connectors = venue.connectors.filter((c) => !isBlocked(c.type));
  const walkableNodes = nodes.filter((n) => !isBlocked(n.type));
  const fromIds = from.candidateNodeIds?.length ? from.candidateNodeIds : [from.nodeId];
  const toIds = to.candidateNodeIds?.length ? to.candidateNodeIds : [to.nodeId];

  let route = null;
  let bestCost = Infinity;
  for (const sId of fromIds) {
    for (const eId of toIds) {
      const candidate = findMultiFloorPath({
        startId: sId,
        endId: eId,
        nodes: walkableNodes,
        edges,
        floors: venue.levels,
        floorConnectors: connectors,
        pixelsPerMeter: 1,
      });
      if (!candidate) continue;
      let cost = 0;
      for (const seg of candidate.floorSegments) {
        const level = venue.levels.find((v) => v.id === seg.floorId);
        const metresPerUnit = seg.floorId.startsWith('grounds/')
          ? 1
          : level?.real_width_m > 0
            ? level.real_width_m / level.map_width
            : 1 / 40;
        cost += seg.nodes.reduce(
          (sum, n, i, all) =>
            i ? sum + Math.hypot(n.x - all[i - 1].x, n.y - all[i - 1].y) * metresPerUnit : sum,
          0,
        );
      }
      if (!route || cost < bestCost) {
        bestCost = cost;
        route = candidate;
      }
    }
  }
  if (!route) return null;
  for (const segment of route.floorSegments) {
    const level = venue.levels.find((v) => v.id === segment.floorId);
    const metresPerUnit = segment.floorId.startsWith('grounds/')
      ? 1
      : level?.real_width_m / level?.map_width;
    if (!metresPerUnit) continue;
    segment.metres = Math.round(
      segment.nodes.reduce(
        (sum, n, i, all) =>
          i ? sum + Math.hypot(n.x - all[i - 1].x, n.y - all[i - 1].y) * metresPerUnit : sum,
        0,
      ),
    );
  }
  return route;
}

/**
 * Diagnose why a route between `from` and `to` returned null without fabricating connections.
 */
export function diagnoseRouteFailure(venue, from, to, options = {}) {
  if (!venue || !from || !to) {
    return { code: 'incomplete-selection', message: 'Choose both a starting point and a destination.' };
  }
  if (!from.nodeId) {
    const isGateOrOutdoor = from.layer?.startsWith('grounds/');
    return {
      code: 'missing-start-node',
      message: isGateOrOutdoor
        ? `${from.name || 'This starting point'} is not connected to a mapped footpath yet.`
        : `${from.name || 'This starting point'} is not linked to a mapped corridor yet.`,
    };
  }
  if (!to.nodeId) {
    return {
      code: 'missing-end-node',
      message: `${to.name || 'This destination'} has no door or corridor connection mapped yet.`,
    };
  }

  const avoidStairs = Boolean(options?.avoidStairs);
  const avoidLift = Boolean(options?.avoidLift);
  if (avoidStairs || avoidLift) {
    const unrestricted = routeVenue(venue, from, to, { avoidStairs: false, avoidLift: false });
    if (unrestricted) {
      return {
        code: 'blocked-by-preferences',
        message:
          avoidStairs && avoidLift
            ? 'A route exists, but both stairs and lifts are currently avoided.'
            : avoidStairs
              ? 'No step-free lift route is mapped between these floors; uncheck Avoid stairs to see stairs.'
              : 'No stair route is available without the lift; uncheck Avoid lift to see lift routes.',
      };
    }
  }

  const fromOutdoor = from.layer?.startsWith('grounds/');
  const toOutdoor = to.layer?.startsWith('grounds/');
  if (fromOutdoor !== toOutdoor) {
    const indoorPlace = fromOutdoor ? to : from;
    const indoorLevel = venue.levels?.find((l) => l.id === indoorPlace.layer);
    const hasEntranceBridge = (venue.connectors || []).some(
      (c) =>
        c.type === 'entrance' &&
        venue.nodes?.some((n) => (n.id === c.node_a || n.id === c.node_b) && n.floor_id === indoorPlace.layer),
    );
    if (!hasEntranceBridge) {
      return {
        code: 'missing-building-entrance',
        message: `Outdoor paths are not yet linked to an entrance inside ${indoorLevel?.name || 'this building'}.`,
      };
    }
  }

  return {
    code: 'disconnected-graph',
    message: 'No connected walking path links these two mapped areas yet.',
  };
}
