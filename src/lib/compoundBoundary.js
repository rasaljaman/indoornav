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
  if (Math.max(width,depth)>20000) throw Error('The compound exceeds the 20,000 m map limit.');
  return { points: vertices.map(p=>[p.x-left,p.y-top]), width, depth, sides,
    perimeter: sides.reduce((a,b)=>a+b,0), area: Math.abs(twiceArea)/2 };
}
