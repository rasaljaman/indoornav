/**
 * Graph Validation Engine
 * Checks for:
 * 1. Unconnected / unreachable rooms (rooms without doors or nodes connected to the corridor graph)
 * 2. Disconnected graph components (subgraphs of corridor nodes/edges with no path to each other)
 * 3. Isolated nodes (corridor nodes with degree 0)
 */

/**
 * Point-in-polygon check using ray casting
 */
function isPointInPolygon(px, py, pts) {
  if (!pts || pts.length < 6) return false;
  let inside = false;
  const n = pts.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = pts[i * 2];
    const yi = pts[i * 2 + 1];
    const xj = pts[j * 2];
    const yj = pts[j * 2 + 1];

    const intersect =
      yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/**
 * Minimum distance from point to line segment
 */
function distToSegment(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - x1, py - y1);
  let t = ((px - x1) * dx + (py - y1) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

export const QR_COVERAGE_CONFIG = {
  maxCorridorWithoutAnchorMeters: 40,
  maxKeyNodeAnchorDistanceMeters: 10,
};

function formatNodeLabel(node) {
  if (!node) return 'Point';
  if (node.label?.trim()) return node.label.trim();
  if (node.name?.trim()) return node.name.trim();
  if (node.type === 'lift' || node.type === 'elevator') return 'Lift';
  if (node.type === 'stairs' || node.type === 'stair') return 'Stairs';
  return `Node ${String(node.id).slice(0, 4)}`;
}

/**
 * Validates the indoor navigation graph
 * @param {Object} mapState { rooms, nodes, edges, walls, doors, qrPoints, pixelsPerMeter }
 * @returns {Object} { isValid, warnings, unconnectedRooms, isolatedNodes, componentCount, qrWarningEdgeIds, qrWarningNodeIds }
 */
export function validateGraph({
  rooms = [],
  nodes = [],
  edges = [],
  walls = [],
  doors = [],
  qrPoints = [],
  floorConnectors = null,
  pixelsPerMeter = 1,
  hasMeasuredScale = true,
}) {
  const warnings = [];
  const ppm = pixelsPerMeter > 1 ? pixelsPerMeter : 1;
  const reachDistanceThreshold = Math.max(35, ppm * 1.2); // ~1.2m or 35px

  // 1. Build adjacency list of corridor nodes with edges
  const adjList = new Map();
  nodes.forEach((n) => adjList.set(n.id, []));
  edges.forEach((e) => {
    if (adjList.has(e.from_node) && adjList.has(e.to_node)) {
      adjList.get(e.from_node).push(e.to_node);
      adjList.get(e.to_node).push(e.from_node);
    }
  });

  // Calculate degree of each node
  const nodeDegrees = new Map();
  nodes.forEach((n) => {
    nodeDegrees.set(n.id, (adjList.get(n.id) || []).length);
  });

  // Find connected components using Breadth-First Search (BFS)
  const visited = new Set();
  const components = [];

  nodes.forEach((node) => {
    if (!visited.has(node.id)) {
      const comp = [];
      const queue = [node.id];
      visited.add(node.id);

      while (queue.length > 0) {
        const curr = queue.shift();
        comp.push(curr);
        const neighbors = adjList.get(curr) || [];
        for (const neighbor of neighbors) {
          if (!visited.has(neighbor)) {
            visited.add(neighbor);
            queue.push(neighbor);
          }
        }
      }
      components.push(comp);
    }
  });

  // Flag isolated nodes (degree 0)
  const isolatedNodes = nodes.filter((n) => (nodeDegrees.get(n.id) || 0) === 0);
  if (isolatedNodes.length > 0) {
    warnings.push({
      id: 'isolated-nodes',
      type: 'warning',
      category: 'node',
      title: `${isolatedNodes.length} Isolated Node${isolatedNodes.length > 1 ? 's' : ''}`,
      message: `${isolatedNodes.length} node${isolatedNodes.length > 1 ? 's are' : ' is'} not connected to any path edges.`,
      elementIds: isolatedNodes.map((n) => n.id),
    });
  }

  // Flag disconnected network components (ignoring single isolated nodes)
  const networkComponents = components.filter((comp) => comp.length > 1);
  if (networkComponents.length > 1) {
    warnings.push({
      id: 'split-graph',
      type: 'error',
      category: 'graph',
      title: 'Disconnected Path Networks',
      message: `The corridor graph is split into ${networkComponents.length} disconnected subnetworks with no path between them.`,
      componentCount: networkComponents.length,
    });
  }

  // 2. Validate Room Connectivity
  // Compute coordinates for each placed door
  const doorPositions = doors.map((d) => {
    const wall = walls.find((w) => w.id === d.wall_id);
    if (!wall) return null;
    const dx = wall.x2 - wall.x1;
    const dy = wall.y2 - wall.y1;
    // 4. Unmeasured floor scale & unpaired vertical/entry connectors
  if (!hasMeasuredScale) {
    warnings.push({
      id: 'unmeasured-scale',
      type: 'warning',
      category: 'scale',
      title: 'Floor scale not set',
      message: 'Run Set scale so walking distances and QR coverage thresholds reflect real metres.',
    });
  }

  if (Array.isArray(floorConnectors)) {
    const linkedConnectorNodes = new Set();
    floorConnectors.forEach((fc) => {
      if (fc.node_a) linkedConnectorNodes.add(fc.node_a);
      if (fc.node_b) linkedConnectorNodes.add(fc.node_b);
    });
    nodes.forEach((node) => {
      const isVertical =
        node.type === 'stairs' || node.type === 'stair' || node.type === 'lift' || node.type === 'elevator';
      if (isVertical && !linkedConnectorNodes.has(node.id)) {
        const label = formatNodeLabel(node);
        warnings.push({
          id: `unpaired-connector-${node.id}`,
          type: 'warning',
          category: 'connector',
          elementId: node.id,
          elementType: 'node',
          nodeIds: [node.id],
          title: `Unpaired ${label}`,
          message: `${label} is not linked to another floor via a floor connector.`,
        });
      }
      if (node.type === 'entrance' && (nodeDegrees.get(node.id) || 0) === 0) {
        const label = formatNodeLabel(node);
        warnings.push({
          id: `disconnected-entry-${node.id}`,
          type: 'warning',
          category: 'connector',
          elementId: node.id,
          elementType: 'node',
          nodeIds: [node.id],
          title: `Disconnected ${label}`,
          message: `${label} has no corridor edge connecting it inside the building.`,
        });
      }
    });
  }

  return {
      doorId: d.id,
      wallId: wall.id,
      x: wall.x1 + (d.position_along_wall || 0.5) * dx,
      y: wall.y1 + (d.position_along_wall || 0.5) * dy,
    };
  }).filter(Boolean);

  const unconnectedRooms = [];

  rooms.forEach((room) => {
    if (!room.shape_data || room.shape_data.length < 6) return;

    // Check if room has any connected door or corridor node
    let isConnected = false;

    // A. Check if any door is along the room perimeter or nearby
    for (const dp of doorPositions) {
      // Is door close to any segment of this room's polygon?
      for (let i = 0; i < room.shape_data.length; i += 2) {
        const x1 = room.shape_data[i];
        const y1 = room.shape_data[i + 1];
        const nextIdx = (i + 2) % room.shape_data.length;
        const x2 = room.shape_data[nextIdx];
        const y2 = room.shape_data[nextIdx + 1];

        const dist = distToSegment(dp.x, dp.y, x1, y1, x2, y2);
        if (dist <= reachDistanceThreshold) {
          // Door is on/near this room! Now check if there is a connected node near this door
          const hasLinkedNode = nodes.some((n) => {
            if ((nodeDegrees.get(n.id) || 0) === 0) return false; // node must have edges
            return Math.hypot(n.x - dp.x, n.y - dp.y) <= reachDistanceThreshold * 1.5;
          });
          if (hasLinkedNode) {
            isConnected = true;
            break;
          }
        }
      }
      if (isConnected) break;
    }

    // B. Check if any connected node is inside or adjacent to the room
    if (!isConnected) {
      for (const node of nodes) {
        if ((nodeDegrees.get(node.id) || 0) === 0) continue; // must have edges to be reachable
        // Is node inside room?
        if (isPointInPolygon(node.x, node.y, room.shape_data)) {
          isConnected = true;
          break;
        }
        // Is node adjacent to room boundary?
        for (let i = 0; i < room.shape_data.length; i += 2) {
          const x1 = room.shape_data[i];
          const y1 = room.shape_data[i + 1];
          const nextIdx = (i + 2) % room.shape_data.length;
          const x2 = room.shape_data[nextIdx];
          const y2 = room.shape_data[nextIdx + 1];

          if (distToSegment(node.x, node.y, x1, y1, x2, y2) <= reachDistanceThreshold) {
            isConnected = true;
            break;
          }
        }
        if (isConnected) break;
      }
    }

    if (!isConnected) {
      unconnectedRooms.push(room);
    }
  });

  if (unconnectedRooms.length > 0) {
    unconnectedRooms.forEach((r) => {
      warnings.push({
        id: `unconnected-room-${r.id}`,
        type: 'warning',
        category: 'room',
        elementId: r.id,
        elementType: 'room',
        title: `Unreachable: ${r.name || 'Room'}`,
        message: `Room "${r.name || 'Unnamed'}" has no door or connected corridor node linking it to the navigation graph.`,
      });
    });
  }

  // 3. Read-only QR anchor coverage checks (corridors > 40m without anchor, key nodes > 10m from anchor)
  const qrWarningEdgeIds = [];
  const qrWarningNodeIds = [];
  const nodesMap = new Map(nodes.map((n) => [n.id, n]));
  const qrNodeIds = new Set(qrPoints.map((q) => q.node_id).filter((id) => nodesMap.has(id)));
  nodes.forEach((n) => {
    if (n.has_qr) qrNodeIds.add(n.id);
  });

  if (edges.length > 0 && nodes.length > 0) {
    const weightedAdj = new Map(nodes.map((n) => [n.id, []]));
    edges.forEach((e) => {
      const a = nodesMap.get(e.from_node);
      const b = nodesMap.get(e.to_node);
      if (!a || !b) return;
      const lenM = Math.hypot(b.x - a.x, b.y - a.y) / ppm;
      weightedAdj.get(a.id).push({ to: b.id, edgeId: e.id, lenM });
      weightedAdj.get(b.id).push({ to: a.id, edgeId: e.id, lenM });
    });

    // 3a. Corridor paths longer than 40 m with no QR anchor
    const visitedEdges = new Set();
    const isTerminal = (id) => qrNodeIds.has(id) || (nodeDegrees.get(id) || 0) !== 2;

    const traceChain = (startId, firstStep) => {
      const pathNodeIds = [startId];
      const pathEdgeIds = [firstStep.edgeId];
      visitedEdges.add(firstStep.edgeId);
      let totalMeters = firstStep.lenM;
      let prevId = startId;
      let currId = firstStep.to;

      while (currId) {
        pathNodeIds.push(currId);
        if (isTerminal(currId) || currId === startId) break;
        const nextStep = (weightedAdj.get(currId) || []).find(
          (step) => step.to !== prevId && !visitedEdges.has(step.edgeId),
        );
        if (!nextStep) break;
        visitedEdges.add(nextStep.edgeId);
        pathEdgeIds.push(nextStep.edgeId);
        totalMeters += nextStep.lenM;
        prevId = currId;
        currId = nextStep.to;
      }

      if (totalMeters > QR_COVERAGE_CONFIG.maxCorridorWithoutAnchorMeters) {
        const startLabel = formatNodeLabel(nodesMap.get(pathNodeIds[0]));
        const endLabel = formatNodeLabel(nodesMap.get(pathNodeIds[pathNodeIds.length - 1]));
        const rounded = Math.round(totalMeters);
        qrWarningEdgeIds.push(...pathEdgeIds);
        warnings.push({
          id: `qr-corridor-${pathEdgeIds[0]}`,
          type: 'warning',
          category: 'qr-coverage',
          elementId: pathNodeIds[0],
          elementType: 'node',
          edgeIds: pathEdgeIds,
          nodeIds: pathNodeIds,
          title: `Long corridor without QR (${rounded} m)`,
          message: `Corridor ${startLabel}→${endLabel} is ${rounded} m without an anchor.`,
        });
      }
    };

    nodes.forEach((n) => {
      if (!isTerminal(n.id)) return;
      for (const step of weightedAdj.get(n.id) || []) {
        if (!visitedEdges.has(step.edgeId)) traceChain(n.id, step);
      }
    });
    // Handle closed degree-2 loops with no terminal/QR nodes
    nodes.forEach((n) => {
      for (const step of weightedAdj.get(n.id) || []) {
        if (!visitedEdges.has(step.edgeId)) traceChain(n.id, step);
      }
    });

    // 3b. Junction (degree >= 3), stair, or lift nodes with no QR anchor within 10 m
    const distFromQr = new Map();
    const queue = [];
    qrNodeIds.forEach((id) => {
      distFromQr.set(id, 0);
      queue.push({ id, dist: 0 });
    });
    while (queue.length > 0) {
      queue.sort((a, b) => a.dist - b.dist);
      const { id, dist } = queue.shift();
      if (dist > (distFromQr.get(id) ?? Infinity)) continue;
      for (const step of weightedAdj.get(id) || []) {
        const nextDist = dist + step.lenM;
        if (nextDist < (distFromQr.get(step.to) ?? Infinity)) {
          distFromQr.set(step.to, nextDist);
          queue.push({ id: step.to, dist: nextDist });
        }
      }
    }

    nodes.forEach((node) => {
      const deg = nodeDegrees.get(node.id) || 0;
      const isVertical =
        node.type === 'stairs' || node.type === 'stair' || node.type === 'lift' || node.type === 'elevator';
      const isKeyNode = deg >= 3 || isVertical;
      if (!isKeyNode) return;

      const nearest = distFromQr.get(node.id) ?? Infinity;
      if (nearest > QR_COVERAGE_CONFIG.maxKeyNodeAnchorDistanceMeters) {
        const label = formatNodeLabel(node);
        qrWarningNodeIds.push(node.id);
        warnings.push({
          id: `qr-node-${node.id}`,
          type: 'warning',
          category: 'qr-coverage',
          elementId: node.id,
          elementType: 'node',
          nodeIds: [node.id],
          title: `Missing QR near ${label}`,
          message: Number.isFinite(nearest)
            ? `${label} has no QR anchor within 10 m (nearest is ${Math.round(nearest)} m).`
            : `${label} has no QR anchor within 10 m.`,
        });
      }
    });
  }

  // 4. Unmeasured floor scale & unpaired vertical/entry connectors
  if (!hasMeasuredScale) {
    warnings.push({
      id: 'unmeasured-scale',
      type: 'warning',
      category: 'scale',
      title: 'Floor scale not set',
      message: 'Run Set scale so walking distances and QR coverage thresholds reflect real metres.',
    });
  }

  if (Array.isArray(floorConnectors)) {
    const linkedConnectorNodes = new Set();
    floorConnectors.forEach((fc) => {
      if (fc.node_a) linkedConnectorNodes.add(fc.node_a);
      if (fc.node_b) linkedConnectorNodes.add(fc.node_b);
    });
    nodes.forEach((node) => {
      const isVertical =
        node.type === 'stairs' || node.type === 'stair' || node.type === 'lift' || node.type === 'elevator';
      if (isVertical && !linkedConnectorNodes.has(node.id)) {
        const label = formatNodeLabel(node);
        warnings.push({
          id: `unpaired-connector-${node.id}`,
          type: 'warning',
          category: 'connector',
          elementId: node.id,
          elementType: 'node',
          nodeIds: [node.id],
          title: `Unpaired ${label}`,
          message: `${label} is not linked to another floor via a floor connector.`,
        });
      }
      if (node.type === 'entrance' && (nodeDegrees.get(node.id) || 0) === 0) {
        const label = formatNodeLabel(node);
        warnings.push({
          id: `disconnected-entry-${node.id}`,
          type: 'warning',
          category: 'connector',
          elementId: node.id,
          elementType: 'node',
          nodeIds: [node.id],
          title: `Disconnected ${label}`,
          message: `${label} has no corridor edge connecting it inside the building.`,
        });
      }
    });
  }

  return {
    isValid: warnings.length === 0,
    warnings,
    unconnectedRooms,
    isolatedNodes,
    componentCount: networkComponents.length,
    qrWarningEdgeIds: [...new Set(qrWarningEdgeIds)],
    qrWarningNodeIds: [...new Set(qrWarningNodeIds)],
  };
}
