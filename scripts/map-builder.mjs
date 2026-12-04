// Offline map compiler. Coordinates are zero-based grid cells, never pixels.
//
// The tile table is the one place a tile's rules live; movement, cover, line of sight, lighting
// walls, the map protocol the DM model reads and the agent's grid legend are all derived from it.
//   walkable      a token may stand here
//   movementCost  feet per square (default 5; 10 is difficult terrain)
//   cover         AC bonus to a target behind it (2 half, 5 three-quarters)
//   opaque        blocks light and sight: becomes a dynamic-lighting wall
//   blocksShot    a solid object tall enough to block a ranged line (not a lighting wall)
//   group         ground | structure | object, for the protocol text and the art
//   hint          what the DM model is told it means
// '.' is the open ground of the map's biome (grass, sand, snow, cave floor...): see map.style.
export const terrain = {
  // Ground
  '.': { name: 'open ground', group: 'ground', color: '#65734c', walkable: true, hint: "the biome's natural ground" },
  ',': { name: 'road', group: 'ground', color: '#ad9872', walkable: true, hint: 'dirt path or road' },
  'c': { name: 'cobblestones', group: 'ground', color: '#8a8a84', walkable: true, hint: 'paved street or courtyard' },
  's': { name: 'sand', group: 'ground', color: '#cdb788', walkable: true, hint: 'sand or beach' },
  'g': { name: 'undergrowth', group: 'ground', color: '#4e6a35', walkable: true, movementCost: 10, hint: 'tall grass, brambles (difficult)' },
  'm': { name: 'mud', group: 'ground', color: '#5d4a33', walkable: true, movementCost: 10, hint: 'mud or bog (difficult)' },
  'n': { name: 'snowdrift', group: 'ground', color: '#e4ecf2', walkable: true, movementCost: 10, hint: 'deep snow (difficult)' },
  'i': { name: 'ice', group: 'ground', color: '#bcd8e6', walkable: true, hint: 'frozen ground or pond' },
  'w': { name: 'shallow water', group: 'ground', color: '#6f9cae', walkable: true, movementCost: 10, hint: 'wadeable water (difficult)' },
  'r': { name: 'rubble', group: 'ground', color: '#918575', walkable: true, movementCost: 10, hint: 'broken stone (difficult)' },
  '~': { name: 'water', group: 'ground', color: '#416e85', walkable: false, hint: 'deep water (impassable)' },
  'l': { name: 'lava', group: 'ground', color: '#c4501d', walkable: false, hint: 'lava (impassable)' },
  'p': { name: 'chasm', group: 'ground', color: '#141414', walkable: false, hint: 'pit or chasm (impassable)' },
  // Built
  'f': { name: 'floor', group: 'structure', color: '#b5a185', walkable: true, hint: 'indoor floor (wood unless style.floor says otherwise)' },
  'a': { name: 'stone floor', group: 'structure', color: '#9c9a92', walkable: true, hint: 'flagstone floor' },
  'u': { name: 'rug', group: 'structure', color: '#8c3b33', walkable: true, hint: 'rug or carpet on a floor' },
  'S': { name: 'stairs', group: 'structure', color: '#a3927a', walkable: true, hint: 'stairs or steps' },
  '=': { name: 'bridge', group: 'structure', color: '#a88759', walkable: true, hint: 'bridge or boardwalk' },
  '+': { name: 'open doorway', group: 'structure', color: '#d3b97e', walkable: true, hint: 'doorway in a wall' },
  '#': { name: 'wall', group: 'structure', color: '#424346', walkable: false, opaque: true, hint: 'wall (blocks sight)' },
  'P': { name: 'pillar', group: 'structure', color: '#6d6b66', walkable: false, opaque: true, hint: 'pillar or column (blocks sight)' },
  'H': { name: 'arrow slit', group: 'structure', color: '#665b52', walkable: false, cover: 5, hint: 'wall with arrow slit (three-quarters cover)' },
  'h': { name: 'low barricade', group: 'structure', color: '#966943', walkable: false, cover: 2, hint: 'low barricade or fence (half cover)' },
  // Objects: block movement; tall ones block shots, low ones give half cover.
  'O': { name: 'solid obstacle', group: 'object', color: '#705a43', walkable: false, blocksShot: true, hint: 'generic solid obstacle' },
  'T': { name: 'tree', group: 'object', color: '#2f5a24', walkable: false, blocksShot: true, hint: 'tree' },
  'b': { name: 'bush', group: 'object', color: '#4d7a33', walkable: true, movementCost: 10, cover: 2, hint: 'bush or hedge (difficult, half cover)' },
  'R': { name: 'boulder', group: 'object', color: '#7d7b74', walkable: false, cover: 2, hint: 'boulder' },
  't': { name: 'table', group: 'object', color: '#8a5a2b', walkable: false, cover: 2, hint: 'table (runs of t make one long table)' },
  'B': { name: 'bed', group: 'object', color: '#a88f6a', walkable: false, cover: 2, hint: 'bed (two cells long)' },
  'k': { name: 'barrel', group: 'object', color: '#7a4f28', walkable: false, cover: 2, hint: 'barrel' },
  'x': { name: 'crate', group: 'object', color: '#a0703a', walkable: false, cover: 2, hint: 'crate or chest' },
  'C': { name: 'counter', group: 'object', color: '#5f3d20', walkable: false, cover: 2, hint: 'bar or shop counter' },
  'L': { name: 'shelf', group: 'object', color: '#4b3420', walkable: false, blocksShot: true, hint: 'bookcase, shelf or wardrobe (against a wall)' },
  'F': { name: 'hearth', group: 'object', color: '#b0532a', walkable: false, cover: 2, hint: 'hearth, fire pit or forge (gives light)' },
  'A': { name: 'altar', group: 'object', color: '#c9c3b4', walkable: false, cover: 2, hint: 'altar or shrine' },
  'W': { name: 'well', group: 'object', color: '#6f7a80', walkable: false, cover: 2, hint: 'well or fountain' },
  'Y': { name: 'statue', group: 'object', color: '#a8a49a', walkable: false, blocksShot: true, hint: 'statue' },
  'K': { name: 'cart', group: 'object', color: '#7b5a35', walkable: false, cover: 2, hint: 'cart or wagon (two cells long)' },
  'E': { name: 'tent', group: 'object', color: '#b9a57c', walkable: false, blocksShot: true, hint: 'tent' },
  'V': { name: 'stall', group: 'object', color: '#a5462f', walkable: false, cover: 2, hint: 'market stall' },
  'G': { name: 'gravestone', group: 'object', color: '#8b8d8f', walkable: false, cover: 2, hint: 'gravestone' },
  'M': { name: 'machinery', group: 'object', color: '#5c5650', walkable: false, blocksShot: true, hint: 'machinery: a mill, anvil, bellows, loom, press or winch; a landmark beside it naming the machine picks which (else the map name)' },
};
export const TILES = Object.keys(terrain).join('');
// What each tile used in these rows means at the table, e.g. { b: 'bush: difficult, half cover' }.
export function tileLegend(rows) {
  const used = new Set(rows.join(''));
  return Object.fromEntries(Object.entries(terrain).filter(([tile]) => used.has(tile)).map(([tile, t]) => [tile, [t.name,
    !t.walkable && 'blocks movement', t.movementCost > 5 && 'difficult', t.cover === 2 && 'half cover', t.cover === 5 && 'three-quarters cover',
    t.opaque && 'blocks sight', t.blocksShot && 'blocks shots'].filter(Boolean).join(', ')]));
}
// Ranged lines stop at walls, pillars and tall objects.
export const blocksSight = tile => Boolean(terrain[tile]?.opaque || terrain[tile]?.blocksShot);

// Optional look of a map. Every field is optional; the renderer fills the rest from the biome.
export const STYLE_OPTIONS = Object.freeze({
  biome: ['temperate', 'forest', 'autumn', 'winter', 'desert', 'swamp', 'jungle', 'mountain', 'cave', 'dungeon', 'town', 'volcanic'],
  walls: ['stone', 'brick', 'wood', 'cave', 'marble'],
  floor: ['wood', 'darkwood', 'stone', 'tile', 'marble', 'dirt'],
  wealth: ['poor', 'common', 'rich'],
  time: ['day', 'dusk', 'night'],
});
export function validateStyle(style) {
  if (style === undefined) return;
  if (!style || typeof style !== 'object' || Array.isArray(style)) throw new Error('Map style must be an object');
  for (const [field, value] of Object.entries(style)) {
    if (field === 'seed') { if (typeof value !== 'string' || value.length > 100) throw new Error('Map style seed must be a short string'); continue; }
    if (!STYLE_OPTIONS[field]) throw new Error(`Unknown map style field "${field}"`);
    if (!STYLE_OPTIONS[field].includes(value)) throw new Error(`Map style ${field} must be one of: ${STYLE_OPTIONS[field].join(', ')}`);
  }
}
const key = (x, y) => `${x},${y}`;
const escape = value => String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[char]));

// An AI-drawn layout often puts a label on a spot no one can walk to (a waterwheel in the river, a
// shelf behind a wall). Rather than reject the whole map, move each unreachable landmark or spawn to
// the nearest reachable free square within REPAIR_REACH squares; a landmark farther off is dropped.
// Spawns that cannot be moved are left for validateMap to refuse. Returns what changed. Mutates map.
export const REPAIR_REACH = 4;
export function repairLayout(map) {
  const changes = [];
  const rows = map?.rows;
  if (!Array.isArray(rows) || !rows.length || !map.entry) return changes;
  const walkable = (x, y) => y >= 0 && y < rows.length && x >= 0 && x < rows[y].length && Boolean(terrain[rows[y][x]]?.walkable);
  if (!walkable(map.entry.x, map.entry.y)) return changes;
  const reached = new Set([key(map.entry.x, map.entry.y)]);
  const queue = [[map.entry.x, map.entry.y]];
  for (let i = 0; i < queue.length; i++) {
    const [x, y] = queue[i];
    for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
      if (walkable(nx, ny) && !reached.has(key(nx, ny))) { reached.add(key(nx, ny)); queue.push([nx, ny]); }
    }
  }
  const cells = queue; // every reachable cell, nearest the entry first
  const nearest = (point, taken) => {
    let best = null, bestDistance = REPAIR_REACH + 1;
    for (const [x, y] of cells) {
      const distance = Math.abs(x - point.x) + Math.abs(y - point.y);
      if (distance < bestDistance && !taken.has(key(x, y))) { best = { x, y }; bestDistance = distance; }
    }
    return best;
  };
  const spawnCells = new Set((map.spawns ?? []).map(s => key(s.x, s.y)));
  for (const spawn of map.spawns ?? []) {
    if (!Number.isInteger(spawn?.x) || !Number.isInteger(spawn?.y) || reached.has(key(spawn.x, spawn.y))) continue;
    const to = nearest(spawn, spawnCells);
    if (!to) continue;
    spawnCells.delete(key(spawn.x, spawn.y)); spawnCells.add(key(to.x, to.y));
    changes.push(`moved spawn ${spawn.id} from ${spawn.x},${spawn.y} to ${to.x},${to.y}`);
    spawn.x = to.x; spawn.y = to.y;
  }
  if (Array.isArray(map.landmarks)) {
    map.landmarks = map.landmarks.filter(landmark => {
      if (!Number.isInteger(landmark?.x) || !Number.isInteger(landmark?.y) || reached.has(key(landmark.x, landmark.y))) return true;
      const to = nearest(landmark, new Set());
      if (!to) { changes.push(`dropped landmark ${landmark.label}: nothing reachable nearby`); return false; }
      changes.push(`moved landmark ${landmark.label} from ${landmark.x},${landmark.y} to ${to.x},${to.y}`);
      landmark.x = to.x; landmark.y = to.y;
      return true;
    });
  }
  return changes;
}

export function validateMap(map) {
  if (!map || map.version !== 1 || typeof map.name !== 'string' || !map.name.trim() || map.name.length > 100) throw new Error('Invalid map name or version');
  if (!Array.isArray(map.rows) || map.rows.length < 5 || map.rows.length > 60) throw new Error('Map must have 5–60 rows');
  const width = map.rows[0]?.length;
  if (!Number.isInteger(width) || width < 5 || width > 60 || map.rows.some(row => typeof row !== 'string' || row.length !== width || [...row].some(tile => !terrain[tile]))) throw new Error('Invalid terrain or uneven rows (width must be 5–60)');
  if (map.feetPerCell !== 5) throw new Error('This prototype uses five-foot cells');
  validateStyle(map.style);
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
    if (terrain[tile].group === 'object') parts.push(`<rect x="${left + 7}" y="${top + 7}" width="${cell - 14}" height="${cell - 14}" rx="5" fill="#806648" stroke="#42382a" stroke-width="3"/>`);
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
