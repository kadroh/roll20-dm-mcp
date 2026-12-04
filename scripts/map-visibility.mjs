import { validateMap, renderMap, terrain } from './map-builder.mjs';
export const fogSettings = Object.freeze({ dynamic_lighting_enabled: true, daylight_mode_enabled: false, explorer_mode: 'off', lightrestrictmove: true, lightupdatedrop: true });
// How lighting walls sit on `#` tiles. A publication records the style it was built with, because
// the live walls are later re-verified against compileWalls(map, style) before NPC moves and combat.
//   centerline (current): walls run through the middle of wall tiles, so a viewer sees the half of
//     the wall art facing them (the outside of a building from the street, the inside from the room).
//     Lines end at the middle of a corner tile (an L), so the outer three quarters of the corner show.
//   centerline-crossed (legacy, 2026-12-03 only): as centerline, but every line spans its whole tile, so
//     corners got a + that hid the corner tile's outer quarter.
//   outline (legacy, before 2026-12-03): walls trace every face of every wall tile. That boxes each
//     tile in, so the wall art itself is never visible from anywhere.
export const WALL_STYLE = 'centerline';
export const WALL_STYLES = Object.freeze(['centerline', 'centerline-crossed', 'outline']);
// Publications without a recorded style predate centerline walls and were built as outlines.
export const publicationWallStyle = publication => publication?.wallStyle ?? 'outline';
export const wallsFor = (map, publication) => compileWalls(map, publicationWallStyle(publication));

export function compileWalls(map, style = WALL_STYLE) {
  if (!WALL_STYLES.includes(style)) throw new Error(`Unknown wall style "${style}"`);
  const { width, height } = validateMap(map), groups = new Map();
  // Opaque tiles (walls, pillars) become lighting walls.
  const solid = (x, y) => Boolean(terrain[map.rows[y]?.[x]]?.opaque);
  // Units are half-cells (35 px), so tile centres and tile edges share one integer grid.
  const edge = (axis, fixed, start, end) => {
    const key = `${axis}:${fixed}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push([start, end]);
  };
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    if (!solid(x, y)) continue;
    const L = solid(x - 1, y), R = solid(x + 1, y), U = solid(x, y - 1), D = solid(x, y + 1);
    if (style === 'outline' || (!L && !R && !U && !D)) {
      // Legacy outline, and a lone pillar in either style: trace the faces that touch open ground.
      if (!U) edge('h', 2 * y, 2 * x, 2 * x + 2);
      if (!D) edge('h', 2 * y + 2, 2 * x, 2 * x + 2);
      if (!L) edge('v', 2 * x, 2 * y, 2 * y + 2);
      if (!R) edge('v', 2 * x + 2, 2 * y, 2 * y + 2);
      continue;
    }
    const spansH = (cx, cy) => solid(cx - 1, cy) && solid(cx + 1, cy);
    const spansV = (cx, cy) => solid(cx, cy - 1) && solid(cx, cy + 1);
    // In a band two or more tiles thick, the cross-band rungs between the parallel lines are skipped
    // where both sides continue the band; ends and junctions keep theirs.
    const bandRungV = L && R && (!U || spansH(x, y - 1)) && (!D || spansH(x, y + 1));
    const bandRungH = U && D && (!L || spansV(x - 1, y)) && (!R || spansV(x + 1, y));
    // A doorway beside a wall tile also gets a line, so the opening stays exactly one tile wide even
    // where the wall itself runs the other way (e.g. a door at the foot of a vertical wall).
    const door = (cx, cy) => map.rows[cy]?.[cx] === '+';
    if (style === 'centerline-crossed') {
      if ((L || R || door(x - 1, y) || door(x + 1, y)) && !bandRungH) edge('h', 2 * y + 1, 2 * x, 2 * x + 2);
      if ((U || D || door(x, y - 1) || door(x, y + 1)) && !bandRungV) edge('v', 2 * x + 1, 2 * y, 2 * y + 2);
      continue;
    }
    // Each half-line runs from the tile centre toward a wall neighbour or a doorway. A straight run that
    // ends against open ground also extends to the tile edge, sealing the wall art at the run's end.
    // A corner (one horizontal and one vertical neighbour) gets neither extension: its two half-lines
    // meet at the centre as an L, so the corner tile's outer side stays visible from outside.
    const straightH = !U && !D, straightV = !L && !R;
    const left = L || door(x - 1, y) || (R && straightH), right = R || door(x + 1, y) || (L && straightH);
    const up = U || door(x, y - 1) || (D && straightV), down = D || door(x, y + 1) || (U && straightV);
    if (!bandRungH) {
      if (left) edge('h', 2 * y + 1, 2 * x, 2 * x + 1);
      if (right) edge('h', 2 * y + 1, 2 * x + 1, 2 * x + 2);
    }
    if (!bandRungV) {
      if (up) edge('v', 2 * x + 1, 2 * y, 2 * y + 1);
      if (down) edge('v', 2 * x + 1, 2 * y + 1, 2 * y + 2);
    }
  }
  const walls = [];
  for (const [key, intervals] of groups) {
    const [axis, rawFixed] = key.split(':'), fixed = Number(rawFixed) * 35;
    intervals.sort((a, b) => a[0] - b[0]);
    const merged = [];
    for (const interval of intervals) {
      const last = merged.at(-1);
      if (last && interval[0] <= last[1]) last[1] = Math.max(last[1], interval[1]);
      else merged.push([...interval]);
    }
    for (const [start, end] of merged) walls.push(axis === 'h'
      ? { x1: start * 35, y1: fixed, x2: end * 35, y2: fixed }
      : { x1: fixed, y1: start * 35, x2: fixed, y2: end * 35 });
  }
  if (walls.length > 400) throw new Error('Layout has too many lighting walls; simplify it');
  return walls;
}
export function renderWallPreview(map) {
  const lines = compileWalls(map).map(w => `<line x1="${w.x1}" y1="${w.y1}" x2="${w.x2}" y2="${w.y2}" stroke="#00c9ff" stroke-width="4"/>`).join('');
  return renderMap(map, { gm: true }).replace('</svg>', `${lines}</svg>`);
}
export function verifyFog(actual) {
  if (!actual || Object.entries(fogSettings).some(([key, value]) => actual[key] !== value)) throw new Error('Lighting settings did not verify');
}
export function verifyWalls(actual, ids, expected) {
  if (ids.length !== expected.length || new Set(ids).size !== ids.length) throw new Error('Wall ID count mismatch');
  ids.forEach((id, i) => {
    const wall = actual.find(item => item.id === id), points = wall?.points, target = expected[i];
    if (wall?.barrierType !== 'wall' || !Array.isArray(points) || points.length !== 2 || points[0][0] !== target.x1 || points[0][1] !== target.y1 || points[1][0] !== target.x2 || points[1][1] !== target.y2) throw new Error('Wall geometry did not verify');
  });
}
