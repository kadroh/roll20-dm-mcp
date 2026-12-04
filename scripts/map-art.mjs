// Textured battlemap art for the players' map image. The map grid stays the only source of truth:
// walls, fog and movement come from map.rows (map-visibility.mjs, dm-movement.mjs), and this module
// only paints it. Textures come from assets/textures/manifest.json (CC0, committed). With no textures
// available, renderPlayerMap falls back to the flat renderMap.
//
// Layers, bottom to top: natural ground with uneven, blended edges (grass, mossy patches, dirt,
// rubble, water with a muddy bank) -> built surfaces with crisp edges (floors, doorways, bridges) ->
// shading inside rooms and drop shadows -> walls, barricades, furniture and boulders -> vignette.
//
// Soft and uneven shapes are computed here as small greyscale rasters (RASTER px per cell, value
// noise, blurred with sharp) and scaled up by the SVG renderer: SVG noise filters took ~30 s a map.
// Everything is seeded from the map, so the same map always renders the same image.
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { renderMap, validateMap, gmMarkers } from './map-builder.mjs';

export const TEXTURE_DIR = fileURLToPath(new URL('../assets/textures/', import.meta.url));
export const TEXTURE_KEYS = ['grass', 'grassPatch', 'dirt', 'rubble', 'floor', 'boards', 'stone', 'boulder'];
const RASTER = 16;

// { key: data URI } for every texture in the manifest, or null when any is missing.
/** @returns {Record<string, string> | null} */
export function loadArtTextures(dir = TEXTURE_DIR) {
  const manifestPath = join(dir, 'manifest.json');
  if (!existsSync(manifestPath)) return null;
  const { textures = {} } = JSON.parse(readFileSync(manifestPath, 'utf8'));
  const out = {};
  for (const key of TEXTURE_KEYS) {
    const entry = textures[key];
    if (!entry?.file || /[\\/]/.test(entry.file) || !existsSync(join(dir, entry.file))) return null;
    const type = /\.png$/i.test(entry.file) ? 'image/png' : 'image/jpeg';
    out[key] = `data:${type};base64,${readFileSync(join(dir, entry.file)).toString('base64')}`;
  }
  return out;
}

// Optional prop pack: top-down PNGs (with transparency) that a table supplies itself, e.g. Forgotten
// Adventures' free core pack, unzipped under assets/local/ (gitignored: such packs may not be shared).
// assets/local/props.json maps each kind below to files, paths relative to assets/local, with the
// size in squares the art is drawn for:
//   { "props": { "table": [{ "file": "fa-core/Table_Long_A.png", "size": [2, 1] }], "barrel": ["fa-core/Barrel_A.png"] } }
// Any kind left out is drawn by the fallback shapes. Decor kinds must be flat ground clutter (flowers,
// tufts, scraps, stains): they land on walkable squares, so they must never look like they block.
export const PROP_DIR = fileURLToPath(new URL('../assets/local/', import.meta.url));
export const PROP_KINDS = ['table', 'crate', 'barrel', 'barricade', 'tree', 'bush', 'rock', 'decor-outdoor', 'decor-indoor'];
const PROP_FILE = /\.(png|webp)$/i;

// { kind: [{ href, size: [w, h] }] } for the kinds with usable files, or null when there is no pack.
export function loadPropPack(dir = PROP_DIR) {
  const manifestPath = join(dir, 'props.json');
  if (!existsSync(manifestPath)) return null;
  const { props = {} } = JSON.parse(readFileSync(manifestPath, 'utf8'));
  const root = resolve(dir), out = {};
  for (const kind of PROP_KINDS) {
    const entries = (Array.isArray(props[kind]) ? props[kind] : []).map(entry => typeof entry === 'string' ? { file: entry } : entry);
    const usable = [];
    for (const entry of entries) {
      const path = typeof entry?.file === 'string' ? resolve(root, entry.file) : '';
      // Only image files inside the pack folder; a bad entry is skipped, not fatal.
      if (!path || !path.startsWith(root + sep) || !PROP_FILE.test(path) || !existsSync(path)) continue;
      const size = Array.isArray(entry.size) && entry.size.length === 2 && entry.size.every(n => Number.isFinite(n) && n > 0 && n <= 6) ? entry.size : [1, 1];
      const type = /\.webp$/i.test(path) ? 'image/webp' : 'image/png';
      usable.push({ href: `data:${type};base64,${readFileSync(path).toString('base64')}`, size });
    }
    if (usable.length) out[kind] = usable;
  }
  return Object.keys(out).length ? out : null;
}

let cached, cachedProps;
// The players' (or GM preview) image as SVG: textured when the textures are present, flat otherwise;
// props from the local pack where one is installed, drawn shapes where not.
export async function renderPlayerMap(map, { gm = false, cell = 70 } = {}) {
  if (cached === undefined) cached = loadArtTextures();
  if (cachedProps === undefined) cachedProps = loadPropPack();
  return cached ? renderMapArt(map, { textures: cached, props: cachedProps, gm, cell }) : renderMap(map, { gm, cell });
}

function seededRandom(text) {
  let h = 2166136261;
  for (const ch of text) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return () => {
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Smooth value noise in 0..1, two octaves.
function valueNoise(seed) {
  const hash = (x, y) => {
    let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ seed;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };
  const smooth = t => t * t * (3 - 2 * t);
  const octave = (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y), xf = smooth(x - xi), yf = smooth(y - yi);
    const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1);
    return a + (b - a) * xf + (c - a) * yf + (a - b - c + d) * xf * yf;
  };
  return (x, y) => octave(x, y) * 0.65 + octave(x * 2.3 + 17.1, y * 2.3 + 5.7) * 0.35;
}

const INDOOR = new Set(['f', '+']);
const WALL = new Set(['#', 'H']);

/** @param {any} map @param {{ textures?: Record<string, string> | null, props?: Record<string, { href: string, size: number[] }[]> | null, gm?: boolean, cell?: number }} [options] */
export async function renderMapArt(map, { textures, props = null, gm = false, cell = 70 } = {}) {
  const { width, height } = validateMap(map);
  if (!textures || TEXTURE_KEYS.some(key => !textures[key])) throw new Error('Map art needs every texture');
  const W = width * cell, H = height * cell, c = cell;
  const rand = seededRandom(`${map.name}|${map.rows.join('/')}`);
  const seeds = Array.from({ length: 4 }, () => Math.floor(rand() * 2 ** 31));
  const [warpX, warpY, patchNoise, rippleNoise] = seeds.map(valueNoise);
  const tile = (x, y) => map.rows[y]?.[x];
  const clampedTile = (u, v) => tile(Math.min(width - 1, Math.max(0, Math.floor(u))), Math.min(height - 1, Math.max(0, Math.floor(v))));
  const cellsWhere = test => map.rows.flatMap((row, y) => [...row].map((t, x) => ({ x, y, t }))).filter(({ x, y, t }) => test(t, x, y));
  const rects = (list, attrs = 'fill="white"', inset = 0) => list.map(({ x, y }) =>
    `<rect x="${x * c + inset}" y="${y * c + inset}" width="${c - 2 * inset}" height="${c - 2 * inset}" ${attrs}/>`).join('');
  const neighbours4 = (x, y) => [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]].map(([nx, ny]) => tile(nx, ny));
  const indoorObstacle = (x, y) => neighbours4(x, y).some(t => INDOOR.has(t));
  // Props have their own random stream, so adding or removing a pack never changes the ground.
  const propRand = seededRandom(`props|${map.name}|${map.rows.join('/')}`);
  const hasProp = kind => Boolean(props?.[kind]?.length);
  const pickProp = (kind, fits = () => true) => {
    const list = props?.[kind] ?? [], fitting = list.filter(fits), from = fitting.length ? fitting : list;
    return from.length ? from[Math.floor(propRand() * from.length)] : null;
  };
  // Pack furniture carries its own shadow; outdoor art (trees in particular) keeps the drawn one.
  const propDrawn = (x, y) => indoorObstacle(x, y) && ['table', 'crate', 'barrel'].some(hasProp);
  // Outdoor obstacles: weights per kind, and the size drawn in squares. Trees spread past their
  // square (canopy over the ground around them); bushes a little; rocks stay inside it.
  const OUTDOOR = { tree: [0.45, 1.6, 2.1], bush: [0.3, 1.15, 1.4], rock: [0.25, 0.9, 1.05] };
  // A prop image centred on (cx, cy), w x h pixels before rotation.
  const propImage = (entry, cx, cy, w, h, angle = 0) =>
    `<image href="${entry.href}" x="${(cx - w / 2).toFixed(1)}" y="${(cy - h / 2).toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" preserveAspectRatio="xMidYMid meet"${angle ? ` transform="rotate(${angle.toFixed(1)} ${cx.toFixed(1)} ${cy.toFixed(1)})"` : ''}/>`;
  // The tile under a point after an uneven push: what makes natural edges wobble.
  const warped = (u, v, amp = 0.42, freq = 1.1) => clampedTile(u + (warpX(u * freq, v * freq) - 0.5) * 2 * amp, v + (warpY(u * freq, v * freq) - 0.5) * 2 * amp);

  // ---- Rasters: greyscale masks at RASTER px per cell, blurred, embedded as small PNGs.
  const gw = width * RASTER, gh = height * RASTER;
  const raster = fn => {
    const buf = Buffer.alloc(gw * gh);
    for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) buf[y * gw + x] = Math.round(255 * Math.min(1, Math.max(0, fn((x + 0.5) / RASTER, (y + 0.5) / RASTER))));
    return buf;
  };
  const raw = { raw: { width: gw, height: gh, channels: 1 } };
  // sharp's blur widens greyscale to 3 channels; keep one, and check, or the mask is garbage.
  const blurred = async (buf, cellsSigma) => {
    const { data, info } = await sharp(buf, raw).blur(Math.max(0.3, cellsSigma * RASTER)).extractChannel(0).raw().toBuffer({ resolveWithObject: true });
    if (info.channels !== 1 || data.length !== gw * gh) throw new Error('Map art mask has the wrong shape');
    return data;
  };
  const png = async buf => `data:image/png;base64,${(await sharp(buf, raw).png().toBuffer()).toString('base64')}`;
  const has = test => map.rows.some(row => [...row].some(test));
  const masks = {};
  if (has(t => t === '.')) masks.patch = await png(await blurred(raster((u, v) => clampedTile(u, v) === '.' && patchNoise(u * 0.45, v * 0.45) > 0.56 ? 1 : 0), 0.09));
  if (has(t => t === ',')) masks.dirt = await png(await blurred(raster((u, v) => warped(u, v, 0.3) === ',' ? 1 : 0), 0.07));
  if (has(t => t === 'r')) masks.rubble = await png(await blurred(raster((u, v) => warped(u, v) === 'r' ? 1 : 0), 0.07));
  if (has(t => t === '~')) {
    const water = (u, v) => warped(u, v) === '~';
    masks.bank = await png(await blurred(raster((u, v) => [[0, 0], [0.32, 0], [-0.32, 0], [0, 0.32], [0, -0.32]].some(([du, dv]) => water(u + du, v + dv)) ? 1 : 0), 0.1));
    masks.water = await png(await blurred(raster((u, v) => water(u, v) ? 1 : 0), 0.04));
    // Light streaks on the surface: thin bands bent by noise.
    masks.ripples = await png(await blurred(raster((u, v) => water(u, v) ? Math.max(0, Math.sin((v * 1.7 + u * 0.4 + rippleNoise(u * 0.8, v * 0.8) * 4) * Math.PI)) ** 10 : 0), 0.03));
  }
  // Drop shadows of everything solid, cast down-right.
  const solid = (u, v) => {
    const x = Math.floor(u), y = Math.floor(v), t = tile(x, y), fx = u - x, fy = v - y;
    if (WALL.has(t)) return 1;
    if (t === 'h') return !hasProp('barricade') && fx > 0.1 && fx < 0.9 && fy > 0.1 && fy < 0.9 ? 1 : 0;
    if (t === 'O') return !propDrawn(x, y) && Math.hypot(fx - 0.5, fy - 0.5) < 0.4 ? 1 : 0;
    return 0;
  };
  masks.shadow = await png(await blurred(raster((u, v) => solid(u - 0.12, v - 0.16)), 0.08));
  // Darkening on floors along walls (ambient occlusion), only on floors.
  const isFloor = (u, v) => { const x = Math.floor(u), y = Math.floor(v), t = tile(x, y); return INDOOR.has(t) || (t === 'O' && indoorObstacle(x, y)); };
  const wallBlur = await blurred(raster((u, v) => WALL.has(clampedTile(u, v)) ? 1 : 0), 0.28);
  const floorRaster = raster((u, v) => isFloor(u, v) ? 1 : 0);
  masks.ao = await png(Buffer.from(wallBlur.map((value, i) => Math.round(value * floorRaster[i] / 255))));

  // ---- SVG
  const out = [`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">`, '<defs>'];
  const pattern = (id, key, cells, rotate = 0) => {
    const s = Math.round(cells * c), dx = Math.round(rand() * s), dy = Math.round(rand() * s);
    out.push(`<pattern id="${id}" patternUnits="userSpaceOnUse" width="${s}" height="${s}" patternTransform="translate(${dx} ${dy})${rotate ? ` rotate(${rotate})` : ''}">`
      + `<image href="${textures[key]}" width="${s}" height="${s}" preserveAspectRatio="none"/></pattern>`);
  };
  pattern('t-grass', 'grass', 3); pattern('t-patch', 'grassPatch', 3.5); pattern('t-dirt', 'dirt', 3);
  pattern('t-rubble', 'rubble', 2.5); pattern('t-floor', 'floor', 4); pattern('t-boards-h', 'boards', 2.5);
  pattern('t-boards-v', 'boards', 2.5, 90); pattern('t-stone', 'stone', 2.5); pattern('t-boulder', 'boulder', 1.5);
  for (const [id, href] of Object.entries(masks)) {
    out.push(`<mask id="m-${id}" maskUnits="userSpaceOnUse" x="0" y="0" width="${W}" height="${H}"><image href="${href}" width="${W}" height="${H}" preserveAspectRatio="none"/></mask>`);
  }
  const floorCells = cellsWhere((t, x, y) => INDOOR.has(t) || (t === 'O' && indoorObstacle(x, y)));
  out.push(`<mask id="m-floor" maskUnits="userSpaceOnUse" x="0" y="0" width="${W}" height="${H}">${rects(floorCells)}</mask>`);
  out.push(`<radialGradient id="vignette" cx="50%" cy="50%" r="75%"><stop offset="60%" stop-color="#000" stop-opacity="0"/><stop offset="100%" stop-color="#000" stop-opacity="0.32"/></radialGradient>`);
  out.push(`<linearGradient id="deep" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2d586b"/><stop offset="1" stop-color="#1e4152"/></linearGradient>`);
  out.push('</defs>');
  const layer = (fill, maskId, extra = '') => masks[maskId] ? `<rect width="${W}" height="${H}" fill="${fill}" mask="url(#m-${maskId})"${extra}/>` : '';

  // 1. Natural ground.
  out.push(`<rect width="${W}" height="${H}" fill="url(#t-grass)"/>`);
  out.push(layer('url(#t-patch)', 'patch', ' opacity="0.45"'));
  out.push(layer('url(#t-dirt)', 'dirt'));
  out.push(layer('url(#t-rubble)', 'rubble'));
  if (masks.water) {
    out.push(`<g mask="url(#m-bank)"><rect width="${W}" height="${H}" fill="url(#t-dirt)"/><rect width="${W}" height="${H}" fill="#2b2216" opacity="0.4"/></g>`);
    out.push(layer('url(#deep)', 'water'));
    out.push(layer('#cfe6ef', 'ripples', ' opacity="0.32"'));
  }

  // 2. Built surfaces, crisp-edged.
  out.push(`<rect width="${W}" height="${H}" fill="url(#t-floor)" mask="url(#m-floor)"/>`);
  for (const { x, y } of cellsWhere(t => t === '=')) {
    // Travel runs across the water: planks lie across the direction of travel, rails along it.
    const waterH = [tile(x - 1, y), tile(x + 1, y)].filter(t => t === '~').length, waterV = [tile(x, y - 1), tile(x, y + 1)].filter(t => t === '~').length;
    const bridgeH = [tile(x - 1, y), tile(x + 1, y)].filter(t => t === '=').length, bridgeV = [tile(x, y - 1), tile(x, y + 1)].filter(t => t === '=').length;
    const travelEastWest = waterV > waterH || (waterV === waterH && bridgeH >= bridgeV);
    const X = x * c, Y = y * c;
    out.push(`<rect x="${X}" y="${Y}" width="${c}" height="${c}" fill="url(#t-boards-${travelEastWest ? 'v' : 'h'})"/><rect x="${X}" y="${Y}" width="${c}" height="${c}" fill="#7a5230" opacity="0.3"/>`);
    // Rails only on the bridge's outer edges, so a two-square-wide bridge has no rail down its middle.
    const rails = travelEastWest
      ? [tile(x, y - 1) !== '=' && `M${X} ${Y + 4}h${c}`, tile(x, y + 1) !== '=' && `M${X} ${Y + c - 4}h${c}`]
      : [tile(x - 1, y) !== '=' && `M${X + 4} ${Y}v${c}`, tile(x + 1, y) !== '=' && `M${X + c - 4} ${Y}v${c}`];
    if (rails.some(Boolean)) out.push(`<path d="${rails.filter(Boolean).join('')}" stroke="#2a1d12" stroke-width="7"/>`);
  }
  for (const { x, y } of cellsWhere(t => t === '+')) {
    // A worn threshold across the doorway, between the wall stubs either side.
    const eastWest = WALL.has(tile(x - 1, y)) || WALL.has(tile(x + 1, y)) || tile(x - 1, y) === '+' || tile(x + 1, y) === '+';
    out.push(eastWest
      ? `<rect x="${x * c}" y="${y * c + c * 0.36}" width="${c}" height="${c * 0.28}" fill="url(#t-boards-h)" stroke="#2a1d12" stroke-width="2"/>`
      : `<rect x="${x * c + c * 0.36}" y="${y * c}" width="${c * 0.28}" height="${c}" fill="url(#t-boards-v)" stroke="#2a1d12" stroke-width="2"/>`);
  }

  // Ground clutter from the pack, if it has any: a few grass squares outdoors, fewer floor squares
  // inside. Walkable squares only, small and flat, under the shading so it sits in the ground.
  // Drawn at the art's own footprint (pack art leaves room around a small item), capped at 1.5 squares.
  for (const [kind, test, chance] of [['decor-outdoor', t => t === '.', 0.08], ['decor-indoor', t => t === 'f', 0.04]]) {
    if (!hasProp(kind)) continue;
    for (const { x, y } of cellsWhere(test)) {
      if (propRand() >= chance) continue;
      const entry = pickProp(kind), scale = 0.85 + propRand() * 0.25;
      const [w, h] = entry.size.map(n => Math.min(1.5, n) * c * scale);
      out.push(propImage(entry, (x + 0.3 + propRand() * 0.4) * c, (y + 0.3 + propRand() * 0.4) * c, w, h, propRand() * 360));
    }
  }

  // 3. Depth.
  out.push(`<rect width="${W}" height="${H}" fill="#000" mask="url(#m-ao)" opacity="0.6"/>`);
  out.push(`<rect width="${W}" height="${H}" fill="#000" mask="url(#m-shadow)" opacity="0.5"/>`);

  // 4. Solid things. Walls: a dark rim around the whole run (first pass), stone on top (second).
  const walls = cellsWhere(t => WALL.has(t));
  out.push(`<g>${rects(walls, 'fill="#1c1d1f" stroke="#1c1d1f" stroke-width="5"')}</g>`);
  out.push(`<g>${rects(walls, 'fill="url(#t-stone)"')}</g>`);
  out.push(`<g opacity="0.15">${rects(walls, 'fill="#000"')}</g>`);
  // A solid block of wall (a building the players can't enter) gets a roof: every wall cell whose
  // eight neighbours are walls too. The roof has a ridge along its long side, one slope lit.
  const roofCells = walls.filter(({ x, y }) => [-1, 0, 1].every(dy => [-1, 0, 1].every(dx => WALL.has(tile(x + dx, y + dy)))));
  const key = (x, y) => `${x},${y}`;
  const roofSeen = new Set();
  for (const start of roofCells) {
    if (roofSeen.has(key(start.x, start.y))) continue;
    const group = [], stack = [start];
    roofSeen.add(key(start.x, start.y));
    while (stack.length) {
      const p = stack.pop(); group.push(p);
      for (const q of roofCells) if (!roofSeen.has(key(q.x, q.y)) && Math.abs(q.x - p.x) + Math.abs(q.y - p.y) === 1) { roofSeen.add(key(q.x, q.y)); stack.push(q); }
    }
    const xs = group.map(p => p.x), ys = group.map(p => p.y);
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    // An L-shaped or notched block still gets one ridged roof, cut to the block's own cells.
    const clipId = `roof-${x0}-${y0}`;
    out.push(`<clipPath id="${clipId}">${rects(group)}</clipPath><g clip-path="url(#${clipId})">`);
    const X = x0 * c, Y = y0 * c, w = (x1 - x0 + 1) * c, h = (y1 - y0 + 1) * c, ridgeEastWest = w >= h;
    out.push(`<rect x="${X}" y="${Y}" width="${w}" height="${h}" fill="url(#t-boards-${ridgeEastWest ? 'h' : 'v'})"/>`
      + `<rect x="${X}" y="${Y}" width="${w}" height="${h}" fill="#4a2f1c" opacity="0.45"/>`
      + (ridgeEastWest
        ? `<rect x="${X}" y="${Y}" width="${w}" height="${h / 2}" fill="#fff" opacity="0.07"/><rect x="${X}" y="${Y + h / 2}" width="${w}" height="${h / 2}" fill="#000" opacity="0.25"/>`
          + `<path d="M${X} ${Y + h / 2}h${w}" stroke="#1c140c" stroke-width="5"/>`
        : `<rect x="${X}" y="${Y}" width="${w / 2}" height="${h}" fill="#fff" opacity="0.07"/><rect x="${X + w / 2}" y="${Y}" width="${w / 2}" height="${h}" fill="#000" opacity="0.25"/>`
          + `<path d="M${X + w / 2} ${Y}v${h}" stroke="#1c140c" stroke-width="5"/>`)
      + `<rect x="${X}" y="${Y}" width="${w}" height="${h}" fill="none" stroke="#1c140c" stroke-width="3"/>` + '</g>');
  }
  for (const { x, y } of cellsWhere(t => t === 'H')) {
    const runsEastWest = WALL.has(tile(x - 1, y)) || WALL.has(tile(x + 1, y));
    out.push(runsEastWest
      ? `<rect x="${x * c + c * 0.44}" y="${y * c + c * 0.1}" width="${c * 0.12}" height="${c * 0.8}" fill="#0d0d0e"/>`
      : `<rect x="${x * c + c * 0.1}" y="${y * c + c * 0.44}" width="${c * 0.8}" height="${c * 0.12}" fill="#0d0d0e"/>`);
  }
  for (const { x, y } of cellsWhere(t => t === 'h')) {
    if (hasProp('barricade')) {
      // One piece per square, drawn wide enough that neighbours join into one fence, turned to follow its line.
      const runsEastWest = tile(x - 1, y) === 'h' || tile(x + 1, y) === 'h' || !(tile(x, y - 1) === 'h' || tile(x, y + 1) === 'h');
      out.push(propImage(pickProp('barricade'), (x + 0.5) * c, (y + 0.5) * c, c * 1.6, c * 1.6, (runsEastWest ? 0 : 90) + (propRand() < 0.5 ? 0 : 180)));
      continue;
    }
    const i = c * 0.1;
    out.push(`<rect x="${x * c + i}" y="${y * c + i}" width="${c - 2 * i}" height="${c - 2 * i}" rx="4" fill="url(#t-boards-h)" stroke="#20160d" stroke-width="3"/>`
      + `<rect x="${x * c + i}" y="${y * c + i}" width="${c - 2 * i}" height="${c - 2 * i}" rx="4" fill="#6b4626" opacity="0.3"/>`);
  }
  // Indoor obstacles: a run that fills its bounding box is one table; anything else, crates.
  const seen = new Set();
  for (const start of cellsWhere((t, x, y) => t === 'O' && indoorObstacle(x, y))) {
    if (seen.has(key(start.x, start.y))) continue;
    const group = [], stack = [start];
    seen.add(key(start.x, start.y));
    while (stack.length) {
      const p = stack.pop(); group.push(p);
      for (const [nx, ny] of [[p.x + 1, p.y], [p.x - 1, p.y], [p.x, p.y + 1], [p.x, p.y - 1]]) {
        if (tile(nx, ny) === 'O' && !seen.has(key(nx, ny))) { seen.add(key(nx, ny)); stack.push({ x: nx, y: ny }); }
      }
    }
    const xs = group.map(p => p.x), ys = group.map(p => p.y);
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const pieces = group.length > 1 && group.length === (x1 - x0 + 1) * (y1 - y0 + 1) ? [{ x0, y0, x1, y1, table: true }] : group.map(p => ({ x0: p.x, y0: p.y, x1: p.x, y1: p.y, table: false }));
    for (const piece of pieces) {
      const pw = piece.x1 - piece.x0 + 1, ph = piece.y1 - piece.y0 + 1;
      const cx = (piece.x0 + pw / 2) * c, cy = (piece.y0 + ph / 2) * c;
      if (piece.table && hasProp('table')) {
        // Prefer art made for this footprint, either way round; turn it to match the run.
        const long = Math.max(pw, ph), short = Math.min(pw, ph), along = pw >= ph;
        // Art made for this footprint, else art as wide as the run (to repeat along it), else any.
        const exactFit = e => Math.max(...e.size) === long && Math.min(...e.size) === short;
        const entry = pickProp('table', props.table.some(exactFit) ? exactFit : e => Math.min(...e.size) === short);
        // No art this long: repeat the art along the run, each copy its own length (the last one squeezed).
        const exact = Math.max(...entry.size) === long && Math.min(...entry.size) === short;
        const step = exact ? long : Math.min(long, Math.max(1, Math.round(Math.max(...entry.size) * short / Math.min(...entry.size))));
        const artAlong = entry.size[0] >= entry.size[1];
        for (let at = 0; at < long; at += step) {
          const n = Math.min(step, long - at);
          const sx = along ? (piece.x0 + at + n / 2) * c : cx, sy = along ? cy : (piece.y0 + at + n / 2) * c;
          const [w, h] = along ? [n * c, short * c] : [short * c, n * c];
          out.push(artAlong === along ? propImage(entry, sx, sy, w, h) : propImage(entry, sx, sy, h, w, 90));
        }
        continue;
      }
      if (!piece.table && (hasProp('crate') || hasProp('barrel'))) {
        const kind = hasProp('crate') && hasProp('barrel') ? (propRand() < 0.5 ? 'crate' : 'barrel') : hasProp('crate') ? 'crate' : 'barrel';
        out.push(propImage(pickProp(kind), cx, cy, c * 0.9, c * 0.9, Math.floor(propRand() * 4) * 90));
        continue;
      }
      const i = c * (piece.table ? 0.14 : 0.12), X = piece.x0 * c + i, Y = piece.y0 * c + i;
      const w = (piece.x1 - piece.x0 + 1) * c - 2 * i, h = (piece.y1 - piece.y0 + 1) * c - 2 * i;
      out.push(`<rect x="${X}" y="${Y}" width="${w}" height="${h}" rx="${piece.table ? 8 : 4}" fill="url(#t-floor)" stroke="#1e140b" stroke-width="3"/>`
        + `<rect x="${X}" y="${Y}" width="${w}" height="${h}" rx="${piece.table ? 8 : 4}" fill="#8a5a2b" opacity="0.35"/>`
        + `<path d="M${X + 6} ${Y + 4}h${w - 12}" stroke="#fff" stroke-opacity="0.2" stroke-width="2"/>`
        + (piece.table ? '' : `<path d="M${X + 4} ${Y + 4}L${X + w - 4} ${Y + h - 4}M${X + w - 4} ${Y + 4}L${X + 4} ${Y + h - 4}" stroke="#3a2614" stroke-width="4" opacity="0.8"/>`
          + `<rect x="${X + 3}" y="${Y + 3}" width="${w - 6}" height="${h - 6}" rx="3" fill="none" stroke="#3a2614" stroke-width="3" opacity="0.8"/>`));
    }
  }
  for (const { x, y } of cellsWhere((t, x, y) => t === 'O' && !indoorObstacle(x, y))) {
    const kinds = Object.keys(OUTDOOR).filter(hasProp);
    if (kinds.length) {
      const total = kinds.reduce((sum, k) => sum + OUTDOOR[k][0], 0);
      let roll = propRand() * total, kind = kinds[kinds.length - 1];
      for (const k of kinds) { if ((roll -= OUTDOOR[k][0]) < 0) { kind = k; break; } }
      const [, low, high] = OUTDOOR[kind], scale = low + propRand() * (high - low);
      out.push(propImage(pickProp(kind), (x + 0.5) * c, (y + 0.5) * c, c * scale, c * scale, propRand() * 360));
      continue;
    }
    // A boulder: an irregular, seeded outline.
    const points = Array.from({ length: 10 }, (_, k) => {
      const angle = (k / 10) * Math.PI * 2, r = c * (0.33 + rand() * 0.12);
      return `${((x + 0.5) * c + Math.cos(angle) * r).toFixed(1)},${((y + 0.5) * c + Math.sin(angle) * r).toFixed(1)}`;
    });
    out.push(`<polygon points="${points.join(' ')}" fill="url(#t-boulder)" stroke="#1d1f1a" stroke-width="3" stroke-linejoin="round"/>`
      + `<polygon points="${points.join(' ')}" fill="#000" opacity="0.12"/>`);
  }

  out.push(`<rect width="${W}" height="${H}" fill="url(#vignette)"/>`);
  if (gm) out.push(...gmMarkers(map, cell));
  out.push('</svg>');
  return out.join('\n');
}
