import { validateMap, renderMap } from './map-builder.mjs';
export const fogSettings = Object.freeze({ dynamic_lighting_enabled: true, daylight_mode_enabled: false, explorer_mode: 'off', lightrestrictmove: true, lightupdatedrop: true });
export function compileWalls(map) {
  const { width, height } = validateMap(map), groups = new Map();
  const solid = (x, y) => map.rows[y]?.[x] === '#';
  const edge = (axis, fixed, start, end) => {
    const key = `${axis}:${fixed}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push([start, end]);
  };
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    if (!solid(x, y)) continue;
    if (!solid(x, y - 1)) edge('h', y, x, x + 1);
    if (!solid(x, y + 1)) edge('h', y + 1, x, x + 1);
    if (!solid(x - 1, y)) edge('v', x, y, y + 1);
    if (!solid(x + 1, y)) edge('v', x + 1, y, y + 1);
  }
  const walls = [];
  for (const [key, intervals] of groups) {
    const [axis, rawFixed] = key.split(':'), fixed = Number(rawFixed) * 70;
    intervals.sort((a, b) => a[0] - b[0]);
    const merged = [];
    for (const interval of intervals) {
      const last = merged.at(-1);
      if (last && interval[0] <= last[1]) last[1] = Math.max(last[1], interval[1]);
      else merged.push([...interval]);
    }
    for (const [start, end] of merged) walls.push(axis === 'h'
      ? { x1: start * 70, y1: fixed, x2: end * 70, y2: fixed }
      : { x1: fixed, y1: start * 70, x2: fixed, y2: end * 70 });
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
