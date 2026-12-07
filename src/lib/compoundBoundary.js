const distance = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);
const cross = (a, b, c) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);

function intersect(a, b, c, d) {
  const overlap = (i, j, k, l) => Math.max(Math.min(i,j), Math.min(k,l)) <= Math.min(Math.max(i,j), Math.max(k,l));
  return overlap(a.x,b.x,c.x,d.x) && overlap(a.y,b.y,c.y,d.y) &&
    cross(a,b,c) * cross(a,b,d) <= 0 && cross(c,d,a) * cross(c,d,b) <= 0;
}

// The user closes the loop at the physical start. Distribute its measured
// offset by walked distance, keeping only the corners the user marked.
export function measureBoundary(corners, end) {
  if (corners.length < 3 || !end || end.metres <= corners.at(-1).metres)
    throw Error('Mark at least three corners and walk the final side back to the start.');
  if (Math.hypot(end.x, end.y) > Math.max(2, end.metres * 0.15))
    throw Error('The loop ends too far from corner 1. Return to the start or restart the walk.');
  const vertices = corners.map(p => ({
    x: p.x - end.x * p.metres / end.metres,
    y: p.y - end.y * p.metres / end.metres,
  }));
  const sides = vertices.map((a,i) => distance(a, vertices[(i+1) % vertices.length]));
  let twiceArea = 0;
  for (const [i,a] of vertices.entries()) {
    const b = vertices[(i+1) % vertices.length];
    twiceArea += a.x * b.y - b.x * a.y;
    for (let j=i+2; j<vertices.length; j++) {
      if (i===0 && j===vertices.length-1) continue;
      if (intersect(a,b,vertices[j],vertices[(j+1)%vertices.length]))
        throw Error('Two sides cross. Walk the corners in order around the outside.');
    }
  }
  if (Math.abs(twiceArea) < 0.5 || Math.min(...sides) < 0.25)
    throw Error('The corners do not enclose a clear area. Check that the phone detects turns.');
  const xs = vertices.map(p=>p.x), ys = vertices.map(p=>p.y);
  const left = Math.min(...xs), top = Math.min(...ys);
  const width = Math.max(...xs)-left, depth = Math.max(...ys)-top;
  if (Math.max(width,depth)>20000) throw Error('The site exceeds the 20,000 m map limit.');
  return { points: vertices.map(p=>[p.x-left,p.y-top]), width, depth, sides,
    perimeter: sides.reduce((a,b)=>a+b,0), area: Math.abs(twiceArea)/2 };
}

/**
 * Convert traced image-pixel corners + calibrated pixels-per-metre into a normalized
 * site boundary polygon in metres (matching `measureBoundary` output).
 */
export function computeTracedBoundary(pixelCorners, pixelsPerMeter) {
  if (!Array.isArray(pixelCorners) || pixelCorners.length < 3) {
    throw Error('Mark at least three corners around the site boundary.');
  }
  if (!(pixelsPerMeter > 0)) {
    throw Error('Calibrate the scale using two points and a real-world distance in metres.');
  }
  const vertices = pixelCorners.map((p) => ({
    x: p.x / pixelsPerMeter,
    y: p.y / pixelsPerMeter,
  }));
  const sides = vertices.map((a, i) => distance(a, vertices[(i + 1) % vertices.length]));
  let twiceArea = 0;
  for (const [i, a] of vertices.entries()) {
    const b = vertices[(i + 1) % vertices.length];
    twiceArea += a.x * b.y - b.x * a.y;
    for (let j = i + 2; j < vertices.length; j++) {
      if (i === 0 && j === vertices.length - 1) continue;
      if (intersect(a, b, vertices[j], vertices[(j + 1) % vertices.length])) {
        throw Error('Two sides cross. Trace the corners in order around the outside.');
      }
    }
  }
  if (Math.abs(twiceArea) < 0.5 || Math.min(...sides) < 0.25) {
    throw Error('The traced corners do not enclose a clear area.');
  }
  const xs = vertices.map((p) => p.x);
  const ys = vertices.map((p) => p.y);
  const left = Math.min(...xs);
  const top = Math.min(...ys);
  const width = Math.max(...xs) - left;
  const depth = Math.max(...ys) - top;
  if (Math.max(width, depth) > 20000) {
    throw Error('The site exceeds the 20,000 m map limit.');
  }
  return {
    points: vertices.map((p) => [
      Math.round((p.x - left) * 10) / 10,
      Math.round((p.y - top) * 10) / 10,
    ]),
    width,
    depth,
    sides,
    perimeter: sides.reduce((a, b) => a + b, 0),
    area: Math.abs(twiceArea) / 2,
  };
}

/**
 * Uniformly scale and center an existing boundary polygon so it fits
 * `targetWidth × targetHeight` metres without distorting its shape.
 */
export function fitBoundaryToSite(boundary = [], targetWidth, targetHeight) {
  if (!Array.isArray(boundary) || boundary.length < 3) return boundary;
  if (!(targetWidth > 0) || !(targetHeight > 0)) return boundary;
  const xs = boundary.map((p) => p[0]);
  const ys = boundary.map((p) => p[1]);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  const bw = Math.max(...xs) - minX;
  const bh = Math.max(...ys) - minY;
  if (!(bw > 0) || !(bh > 0)) return boundary;
  const scale = Math.min(targetWidth / bw, targetHeight / bh);
  const offsetX = (targetWidth - bw * scale) / 2;
  const offsetY = (targetHeight - bh * scale) / 2;
  return boundary.map(([x, y]) => [
    Math.round(((x - minX) * scale + offsetX) * 10) / 10,
    Math.round(((y - minY) * scale + offsetY) * 10) / 10,
  ]);
}
