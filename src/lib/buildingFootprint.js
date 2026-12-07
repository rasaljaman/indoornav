/**
 * Helpers for mapping a building's site-level footprint (in metres) to
 * floor-editor canvas coordinates (in pixels) and resizing perimeter walls.
 */

export const DEFAULT_FLOOR_PPM = 40;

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
