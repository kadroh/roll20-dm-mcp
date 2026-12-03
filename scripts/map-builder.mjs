// Offline map compiler. Coordinates are zero-based grid cells, never pixels.
export const terrain = {
  '.': { name: 'grass', color: '#65734c', walkable: true },
  ',': { name: 'road', color: '#ad9872', walkable: true },
  'r': { name: 'rubble', color: '#918575', walkable: true, movementCost: 10 },
  'h': { name: 'low barricade', color: '#966943', walkable: false, cover: 2 },
  'H': { name: 'arrow slit', color: '#665b52', walkable: false, cover: 5 },
  '~': { name: 'water', color: '#416e85', walkable: false },
  '=': { name: 'bridge', color: '#a88759', walkable: true },
  '#': { name: 'wall', color: '#424346', walkable: false },
  'f': { name: 'floor', color: '#b5a185', walkable: true },
  '+': { name: 'open doorway', color: '#d3b97e', walkable: true },
  'O': { name: 'solid obstacle', color: '#705a43', walkable: false },
};
const key = (x, y) => `${x},${y}`;
const escape = value => String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[char]));

export function validateMap(map) {
  if (!map || map.version !== 1 || typeof map.name !== 'string' || !map.name.trim() || map.name.length > 100) throw new Error('Invalid map name or version');
  if (!Array.isArray(map.rows) || map.rows.length < 5 || map.rows.length > 60) throw new Error('Map must have 5–60 rows');
  const width = map.rows[0]?.length;
  if (!Number.isInteger(width) || width < 5 || width > 60 || map.rows.some(row => typeof row !== 'string' || row.length !== width || [...row].some(tile => !terrain[tile]))) throw new Error('Invalid terrain or uneven rows (width must be 5–60)');
  if (map.feetPerCell !== 5) throw new Error('This prototype uses five-foot cells');
  if (!Array.isArray(map.spawns) || !map.spawns.length || map.spawns.length > 30 || !Array.isArray(map.landmarks) || map.landmarks.length > 30) throw new Error('Invalid spawn or landmark list');
  const inside = point => Number.isInteger(point.x) && Number.isInteger(point.y) && point.x >= 0 && point.y >= 0 && point.x < width && point.y < map.rows.length;
  const walkable = point => inside(point) && terrain[map.rows[point.y][point.x]].walkable;
  if (!walkable(map.entry ?? {})) throw new Error('Entry must be on walkable terrain');
  const ids = new Set();
  const occupied = new Set();
  for (const spawn of map.spawns) {
    if (!spawn || typeof spawn.id !== 'string' || !/^[a-z0-9-]{1,40}$/.test(spawn.id) || ids.has(spawn.id)) throw new Error('Invalid or duplicate spawn ID');
    if (!['player', 'enemy', 'npc'].includes(spawn.side) || !walkable(spawn)) throw new Error('Spawn must have a side and walkable position');
    if (occupied.has(key(spawn.x, spawn.y))) throw new Error('Overlapping spawns');
    ids.add(spawn.id); occupied.add(key(spawn.x, spawn.y));
  }
  for (const landmark of map.landmarks) {
    if (!landmark || typeof landmark.label !== 'string' || !landmark.label.trim() || landmark.label.length > 80 || !walkable(landmark)) throw new Error('Landmarks must name walkable interaction cells');
  }
  const reached = new Set([key(map.entry.x, map.entry.y)]);
  const queue = [map.entry];
  for (let index = 0; index < queue.length; index++) {
    const { x, y } = queue[index];
    for (const next of [{ x: x + 1, y }, { x: x - 1, y }, { x, y: y + 1 }, { x, y: y - 1 }]) {
      const cell = key(next.x, next.y);
      if (walkable(next) && !reached.has(cell)) { reached.add(cell); queue.push(next); }
    }
  }
  for (const point of [...map.spawns, ...map.landmarks]) {
    if (!reached.has(key(point.x, point.y))) throw new Error(`Unreachable location: ${point.id ?? point.label}`);
  }
  let walkableCells = 0;
  for (const row of map.rows) for (const tile of row) if (terrain[tile].walkable) walkableCells++;
  return { width, height: map.rows.length, reachableCells: reached.size, walkableCells,
    warnings: reached.size < walkableCells ? ['Some walkable cells are disconnected from the entrance.'] : [] };
}

export function renderMap(map, { gm = false, cell = 70 } = {}) {
  const { width, height } = validateMap(map);
  if (!Number.isInteger(cell) || cell < 16 || cell > 100) throw new Error('Invalid cell size');
  const parts = [`<svg xmlns="http://www.w3.org/2000/svg" width="${width * cell}" height="${height * cell}" viewBox="0 0 ${width * cell} ${height * cell}">`];
  map.rows.forEach((row, y) => [...row].forEach((tile, x) => {
    const left = x * cell, top = y * cell;
    parts.push(`<rect x="${left}" y="${top}" width="${cell}" height="${cell}" fill="${terrain[tile].color}" stroke="#24272a" stroke-opacity=".25"/>`);
    if (tile === '~') parts.push(`<path d="M${left + 10} ${top + cell / 2} q12 -8 24 0 t24 0" fill="none" stroke="#83a7b7" stroke-opacity=".5"/>`);
    if (tile === '#' || tile === '=') parts.push(`<path d="M${left} ${top + cell / 2}h${cell}" stroke="#272a2b" stroke-opacity=".4"/>`);
    if (tile === 'O') parts.push(`<rect x="${left + 7}" y="${top + 7}" width="${cell - 14}" height="${cell - 14}" rx="5" fill="#806648" stroke="#42382a" stroke-width="3"/>`);
  }));
  if (gm) parts.push(...gmMarkers(map, cell));
  parts.push('</svg>');
  return parts.join('\n');
}

// Numbered landmarks and spawn points for GM-only previews (never on the players' image).
export function gmMarkers(map, cell = 70) {
  const out = [];
  const mark = (point, label, color) => {
    const x = (point.x + .5) * cell, y = (point.y + .5) * cell;
    out.push(`<circle cx="${x}" cy="${y}" r="${cell * .32}" fill="${color}" stroke="white" stroke-width="2"/><text x="${x}" y="${y + 5}" text-anchor="middle" fill="white" font-family="sans-serif" font-size="16">${escape(label)}</text>`);
  };
  map.landmarks.forEach((point, index) => mark(point, index + 1, '#353d49'));
  map.spawns.forEach((point, index) => mark(point, `${point.side[0].toUpperCase()}${index + 1}`, point.side === 'enemy' ? '#9e4444' : '#286c62'));
  return out;
}

export function placementPlan(map) {
  const report = validateMap(map);
  return { previewOnly: true, name: map.name, widthSquares: report.width, heightSquares: report.height,
    scaleNumber: 5, scaleUnits: 'ft', cellPixels: 70,
    tokens: map.spawns.map(point => ({ id: point.id, side: point.side, ...(point.assetId ? { assetId: point.assetId } : {}), ...(point.opponentProfile ? { opponentProfile: point.opponentProfile } : {}), left: (point.x + .5) * 70, top: (point.y + .5) * 70, width: 70, height: 70 })),
    notes: ['No Roll20 page or character IDs are assigned.', 'No upload, token creation, lighting walls or player-page switch has occurred.'] };
}
