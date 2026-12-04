// Textured battlemap art for the players' map image. The map grid stays the only source of truth:
// walls, fog and movement come from map.rows (map-visibility.mjs, dm-movement.mjs), and this module
// only paints it. Textures come from assets/textures/manifest.json (CC0, committed). With no textures
// available, renderPlayerMap falls back to the flat renderMap.
//
// The map's style (map-art-style.mjs) decides the biome's ground, the materials of walls and floors,
// the trees and clutter, and a per-adventure look. Layers, bottom to top:
//   natural ground with uneven, blended edges ('.' and its patches, paths, sand, mud, snow, water...)
//   -> built surfaces with crisp edges (floors, rugs, stairs, bridges, doorways)
//   -> depth (shading along walls, drop shadows) -> walls, roofs, barricades
//   -> objects (pack art where a pack covers the kind, drawn shapes where not) -> clutter
//   -> light from hearths and lava, time of day, tints, vignette.
// Every object cell is painted with the ground of its neighbours, so a table on flagstones stands on
// flagstones and a tree in undergrowth stands in undergrowth.
//
// Soft and uneven shapes are computed here as small greyscale rasters (RASTER px per cell, value
// noise, blurred with sharp) and scaled up by the SVG renderer: SVG noise filters took ~30 s a map.
// Everything is seeded from the map, so the same map always renders the same image.
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { renderMap, validateMap, gmMarkers, terrain } from './map-builder.mjs';
import { resolveStyle, seededRandom } from './map-art-style.mjs';
import { DRAW, DRAW_SURFACE, JOINED, ROUND, drawChair, MACHINE_VARIANTS, machineVariant } from './map-art-objects.mjs';

export const TEXTURE_DIR = fileURLToPath(new URL('../assets/textures/', import.meta.url));
// Texture key -> how many squares one tile of it covers.
const TEXTURE_SCALE = {
  grass: 3, grassPatch: 3.5, dirt: 3, rubble: 2.5, floor: 4, boards: 2.5, stone: 2.5, boulder: 1.5,
  sand: 3.5, sandDark: 3.5, snow: 4, snowGrass: 3.5, dryGrass: 3, forestFloor: 3, leaves: 2.5, moss: 3,
  cobble: 2.5, flagstone: 3, tiles: 2.5, marble: 3, caveFloor: 3, lava: 3, darkwood: 3, brick: 2.5,
};
export const TEXTURE_KEYS = Object.keys(TEXTURE_SCALE);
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
// assets/local/props.json maps kinds to files, paths relative to assets/local, with the size in
// squares the art is drawn for and optional preferences:
//   { "props": { "table": [{ "file": "fa-core/Table_A_2x1.png", "size": [2, 1], "tone": "Dark" }],
//                "tree": [{ "file": "fa-core/Tree_Red_A1.png", "biomes": ["autumn"] }], "barrel": ["fa-core/Barrel_A.png"] } }
//   biomes  only used on maps of these biomes (unless no other art for the kind exists)
//   tone    preferred when it is the adventure's wood tone (Ashen, Dark, Light, Red, Walnut)
// scripts/build-fa-props.mjs writes this file for the Forgotten Adventures pack. Any kind left out
// is drawn by the fallback shapes. Decor kinds must be flat ground clutter (flowers, tufts, scraps):
// they land on walkable squares, so they must never look like they block.
export const PROP_DIR = fileURLToPath(new URL('../assets/local/', import.meta.url));
// Tile -> prop kind.
export const KIND_OF = {
  T: 'tree', b: 'bush', R: 'rock', t: 'table', B: 'bed', k: 'barrel', x: 'crate', C: 'counter', L: 'shelf', F: 'hearth',
  A: 'altar', W: 'well', Y: 'statue', P: 'pillar', K: 'cart', E: 'tent', V: 'stall', G: 'gravestone', M: 'machinery', h: 'barricade', u: 'rug',
};
// chair: seats set beside tables (art facing south, backrest at the top). table-dressing and
// shelf-dressing: things laid on tables and shelves. machinery-<variant>: machines of one sort
// (millstone, anvil, bellows, loom, press, winch); "machinery" art, if any, serves a variant without
// its own. smithy-tools: troughs and grindstones set round an anvil. tool-dressing: tools laid on
// workbenches (tables in a workshop).
export const PROP_KINDS = [...new Set(Object.values(KIND_OF)), 'chair', 'table-dressing', 'shelf-dressing', 'decor-outdoor', 'decor-indoor',
  ...MACHINE_VARIANTS.map(variant => `machinery-${variant}`), 'smithy-tools', 'tool-dressing'];
// A map whose name says it is a place of work: its tables are workbenches.
const WORKSHOP_NAME = /forge|smith|workshop|foundry|mill|carpent|weav|loom|tanner|press|factory|cooper|wright|works\b/i;
const PROP_FILE = /\.(png|webp)$/i;

// { kind: [{ href, size: [w, h], box: [left, top, width, height], biomes?, walls?, tone? }] } for the
// kinds with usable files, or null when there is no pack. box is where the drawing sits in the image
// (fractions; the whole image when not given).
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
      const size = Array.isArray(entry.size) && entry.size.length === 2 && entry.size.every(n => Number.isFinite(n) && n > 0 && n <= 12) ? entry.size : [1, 1];
      const box = Array.isArray(entry.box) && entry.box.length === 4 && entry.box.every(n => Number.isFinite(n) && n >= 0 && n <= 1)
        && entry.box[2] > 0.02 && entry.box[3] > 0.02 && entry.box[0] + entry.box[2] <= 1.001 && entry.box[1] + entry.box[3] <= 1.001 ? entry.box : [0, 0, 1, 1];
      const tags = name => Array.isArray(entry[name]) ? entry[name].filter(b => typeof b === 'string') : [];
      const type = /\.webp$/i.test(path) ? 'image/webp' : 'image/png';
      usable.push({ href: `data:${type};base64,${readFileSync(path).toString('base64')}`, size, box,
        ...(tags('biomes').length ? { biomes: tags('biomes') } : {}), ...(tags('walls').length ? { walls: tags('walls') } : {}),
        ...(typeof entry.tone === 'string' ? { tone: entry.tone } : {}) });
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

// Built floor tiles (crisp edges) and the walls that bound rooms.
const INDOOR = new Set(['f', 'a', 'u', 'S', '+']);
const WALL = new Set(['#', 'H']);
// Natural ground tiles painted with uneven edges, in paint order, and how far their edges wander.
const NATURAL = [['s', 0.42], [',', 0.3], ['c', 0.15], ['m', 0.4], ['r', 0.42], ['g', 0.38], ['n', 0.42], ['i', 0.3], ['w', 0.4], ['~', 0.42], ['l', 0.4], ['p', 0.3]];
const NATURAL_TILES = new Set(['.', ...NATURAL.map(([t]) => t)]);
// Lit things, and how far their glow reaches in squares.
const LIGHTS = { F: 2.6, l: 1.4, A: 0.8 };

/** @param {any} map @param {{ textures?: Record<string, string> | null, props?: Record<string, any[]> | null, gm?: boolean, cell?: number }} [options] */
export async function renderMapArt(map, { textures, props = null, gm = false, cell = 70 } = {}) {
  const { width, height } = validateMap(map);
  if (!textures || TEXTURE_KEYS.some(key => !textures[key])) throw new Error('Map art needs every texture');
  const style = resolveStyle(map);
  const W = width * cell, H = height * cell, c = cell;
  const seedText = `${map.name}|${map.rows.join('/')}`;
  const rand = seededRandom(seedText);
  const [warpX, warpY, patchNoise, rippleNoise] = Array.from({ length: 4 }, () => Math.floor(rand() * 2 ** 31)).map(valueNoise);
  const tile = (x, y) => map.rows[y]?.[x];
  const key = (x, y) => `${x},${y}`;

  // ---- Rooms: an enclosed area (walls and doorways all round, off the map edge) that has floor in it
  // is indoors throughout, so a "." aisle between tables is floor, not grass. Caves have no floor tiles
  // and keep their natural ground.
  // Each area also notes whether it holds machinery: tables there are workbenches.
  const roomFloor = new Set(), areaOf = new Map(), workshopAreas = new Set();
  {
    const seen = new Set();
    for (let y0 = 0; y0 < height; y0++) for (let x0 = 0; x0 < width; x0++) {
      if (seen.has(key(x0, y0)) || WALL.has(tile(x0, y0)) || tile(x0, y0) === '+') continue;
      const region = [{ x: x0, y: y0 }], area = key(x0, y0);
      seen.add(key(x0, y0));
      let open = false, floored = false;
      for (let i = 0; i < region.length; i++) {
        const { x, y } = region[i];
        areaOf.set(key(x, y), area);
        if (tile(x, y) === 'M') workshopAreas.add(area);
        if (x === 0 || y === 0 || x === width - 1 || y === height - 1) open = true;
        if (INDOOR.has(tile(x, y))) floored = true;
        for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
          const t = tile(nx, ny);
          if (t && !WALL.has(t) && t !== '+' && !seen.has(key(nx, ny))) { seen.add(key(nx, ny)); region.push({ x: nx, y: ny }); }
        }
      }
      if (!open && floored) for (const { x, y } of region) if (tile(x, y) === '.') roomFloor.add(key(x, y));
    }
  }
  // ---- The ground under every cell: objects, barricades and pillars take their neighbours' ground.
  const groundTile = t => terrain[t].group === 'ground' || INDOOR.has(t) || t === '=';
  const eff = map.rows.map((row, y) => [...row].map((t, x) => {
    if (roomFloor.has(key(x, y))) return 'f';
    if (groundTile(t) || WALL.has(t)) return t;
    const count = new Map();
    for (const [dx, dy, weight] of [[1, 0, 2], [-1, 0, 2], [0, 1, 2], [0, -1, 2], [1, 1, 1], [-1, 1, 1], [1, -1, 1], [-1, -1, 1]]) {
      const n = roomFloor.has(key(x + dx, y + dy)) ? 'f' : tile(x + dx, y + dy);
      if (n && groundTile(n) && terrain[n].walkable && n !== '+' && n !== '=') count.set(n, (count.get(n) ?? 0) + weight);
    }
    return [...count.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0]?.[0] ?? '.';
  }));
  const effAt = (x, y) => eff[Math.min(height - 1, Math.max(0, y))][Math.min(width - 1, Math.max(0, x))];
  const indoorAt = (x, y) => INDOOR.has(eff[y]?.[x]);
  const cellsWhere = test => map.rows.flatMap((row, y) => [...row].map((t, x) => ({ x, y, t }))).filter(({ x, y, t }) => test(t, x, y));
  const rects = (list, attrs = 'fill="white"', inset = 0) => list.map(({ x, y }) =>
    `<rect x="${x * c + inset}" y="${y * c + inset}" width="${c - 2 * inset}" height="${c - 2 * inset}" ${attrs}/>`).join('');

  // ---- Defs: textures and gradients are added when first used.
  const defs = [], body = [];
  const patternIds = new Set();
  const tex = (name, rotate = 0) => {
    const id = `t-${name}${rotate ? `-r${rotate}` : ''}`;
    if (!patternIds.has(id)) {
      patternIds.add(id);
      const r = seededRandom(`${seedText}|${id}`), s = Math.round(TEXTURE_SCALE[name] * c), dx = Math.round(r() * s), dy = Math.round(r() * s);
      defs.push(`<pattern id="${id}" patternUnits="userSpaceOnUse" width="${s}" height="${s}" patternTransform="translate(${dx} ${dy})${rotate ? ` rotate(${rotate})` : ''}">`
        + `<image href="${textures[name]}" width="${s}" height="${s}" preserveAspectRatio="none"/></pattern>`);
    }
    return `url(#${id})`;
  };
  const gradIds = new Map();
  const grad = colors => {
    const k = colors.join(',');
    if (!gradIds.has(k)) {
      const id = `g${gradIds.size}`;
      gradIds.set(k, id);
      defs.push(`<radialGradient id="${id}" cx="40%" cy="38%" r="70%"><stop offset="0" stop-color="${colors[0]}"/><stop offset="0.55" stop-color="${colors[1]}"/><stop offset="1" stop-color="${colors[2]}"/></radialGradient>`);
    }
    return `url(#${gradIds.get(k)})`;
  };
  const texFor = name => name === 'boardsV' ? tex('boards', 90) : tex(name);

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
  const maskIds = new Set();
  const addMask = async (id, buf) => {
    const href = `data:image/png;base64,${(await sharp(buf, raw).png().toBuffer()).toString('base64')}`;
    defs.push(`<mask id="m-${id}" maskUnits="userSpaceOnUse" x="0" y="0" width="${W}" height="${H}"><image href="${href}" width="${W}" height="${H}" preserveAspectRatio="none"/></mask>`);
    maskIds.add(id);
  };
  const full = (fill, extra = '') => `<rect width="${W}" height="${H}" fill="${fill}"${extra}/>`;
  const masked = (fill, id, extra = '') => maskIds.has(id) ? `<rect width="${W}" height="${H}" fill="${fill}" mask="url(#m-${id})"${extra}/>` : '';
  // The ground tile under a point after an uneven push: what makes natural edges wobble.
  const warped = (u, v, amp) => effAt(Math.floor(u + (warpX(u * 1.1, v * 1.1) - 0.5) * 2 * amp), Math.floor(v + (warpY(u * 1.1, v * 1.1) - 0.5) * 2 * amp));
  const used = new Set(eff.flat());

  // ---- 1. Natural ground.
  body.push(full(tex(style.ground)));
  if (used.has('.')) {
    await addMask('patch', await blurred(raster((u, v) => effAt(Math.floor(u), Math.floor(v)) === '.' && patchNoise(u * 0.45, v * 0.45) > 1 - style.patchAmount ? 1 : 0), 0.09));
    body.push(masked(tex(style.patch), 'patch', ' opacity="0.55"'));
  }
  const paint = {
    s: () => full(tex('sand')),
    ',': () => full(tex(style.path)),
    c: () => full(tex('cobble')),
    m: () => full(tex('dirt')) + full('#2e2112', ' opacity="0.5"'),
    r: () => full(tex('rubble')),
    g: () => full(tex(style.biome === 'desert' || style.biome === 'winter' ? 'dryGrass' : 'grassPatch')) + full('#16300c', ' opacity="0.35"'),
    n: () => full(tex('snow')),
    i: () => full('#d3e8f1') + full(tex('snow'), ' opacity="0.25"'),
    w: () => full(style.water[0], ' opacity="0.55"'),
    '~': () => `<linearGradient id="deep" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${style.water[0]}"/><stop offset="1" stop-color="${style.water[1]}"/></linearGradient>` + full('url(#deep)'),
    l: () => full(tex('lava')),
    p: () => `<radialGradient id="chasm"><stop offset="0" stop-color="#000"/><stop offset="1" stop-color="#16120e"/></radialGradient>` + full('#050505'),
  };
  for (const [t, amp] of NATURAL) {
    if (!used.has(t)) continue;
    const at = (u, v) => warped(u, v, amp) === t;
    if (t === '~' || t === 'l' || t === 'p') {
      // A bank or rim around deep water, lava and chasms.
      await addMask(`bank-${t}`, await blurred(raster((u, v) => [[0, 0], [0.32, 0], [-0.32, 0], [0, 0.32], [0, -0.32]].some(([du, dv]) => at(u + du, v + dv)) ? 1 : 0), 0.1));
      const rim = t === '~' ? full(tex('dirt')) + full('#2b2216', ' opacity="0.4"') : t === 'l' ? full(tex('caveFloor')) + full('#1a0c06', ' opacity="0.6"') : full(tex('caveFloor')) + full('#000', ' opacity="0.3"');
      body.push(`<g mask="url(#m-bank-${t})">${rim}</g>`);
    }
    await addMask(`n-${t}`, await blurred(raster((u, v) => at(u, v) ? 1 : 0), t === 'c' ? 0.03 : 0.05));
    body.push(`<g mask="url(#m-n-${t})">${paint[t]()}</g>`);
    if (t === '~' || t === 'w') {
      // Light streaks on the surface: thin bands bent by noise.
      await addMask(`rip-${t}`, await blurred(raster((u, v) => at(u, v) ? Math.max(0, Math.sin((v * 1.7 + u * 0.4 + rippleNoise(u * 0.8, v * 0.8) * 4) * Math.PI)) ** 10 : 0), 0.03));
      body.push(masked('#cfe6ef', `rip-${t}`, ` opacity="${t === '~' ? 0.32 : 0.25}"`));
    }
    if (t === 'p') {
      // Depth: the middle of a chasm is darker than its lip.
      await addMask('deep-p', await blurred(raster((u, v) => [[0.4, 0], [-0.4, 0], [0, 0.4], [0, -0.4]].every(([du, dv]) => at(u + du, v + dv)) ? 1 : 0), 0.15));
      body.push(masked('#000', 'deep-p'));
    }
  }
  // Blades in undergrowth, cracks in ice, sheen on mud.
  for (const { x, y } of cellsWhere((_, x, y) => eff[y][x] === 'g')) {
    const blade = ['#2f5a1c', '#4a7a2a', '#6a8a3a', '#3a4a1a'];
    for (let n = 0; n < 16; n++) {
      const bx = (x + rand()) * c, by = (y + rand()) * c, len = c * (0.15 + rand() * 0.2), a = -Math.PI / 2 + (rand() - 0.5) * 1.2;
      body.push(`<path d="M${bx.toFixed(1)} ${by.toFixed(1)}q${(Math.cos(a) * len * 0.3).toFixed(1)} ${(Math.sin(a) * len * 0.6).toFixed(1)} ${(Math.cos(a) * len).toFixed(1)} ${(Math.sin(a) * len).toFixed(1)}" stroke="${blade[Math.floor(rand() * 4)]}" stroke-width="2" fill="none" stroke-linecap="round" opacity="0.85"/>`);
    }
  }
  for (const { x, y } of cellsWhere((_, x, y) => eff[y][x] === 'i')) {
    if (rand() < 0.5) continue;
    const x0 = (x + rand()) * c, y0 = (y + rand()) * c;
    body.push(`<path d="M${x0.toFixed(1)} ${y0.toFixed(1)}l${((rand() - 0.5) * c).toFixed(1)} ${((rand() - 0.5) * c).toFixed(1)}l${((rand() - 0.5) * c * 0.6).toFixed(1)} ${((rand() - 0.5) * c * 0.6).toFixed(1)}" stroke="#ffffff" stroke-width="1.5" fill="none" opacity="0.7"/>`);
  }
  for (const { x, y } of cellsWhere((_, x, y) => eff[y][x] === 'm')) {
    if (rand() < 0.6) continue;
    body.push(`<ellipse cx="${((x + 0.2 + rand() * 0.6) * c).toFixed(1)}" cy="${((y + 0.2 + rand() * 0.6) * c).toFixed(1)}" rx="${(c * 0.18).toFixed(1)}" ry="${(c * 0.08).toFixed(1)}" fill="#d8e0e0" opacity="0.12"/>`);
  }

  // ---- 2. Built surfaces, crisp-edged. Floors (including under furniture), bridges, doorways, rugs, stairs.
  const floorFill = { f: tex(style.floorTexture), a: tex('flagstone'), u: tex(style.floorTexture), S: tex(style.floorTexture), '+': tex(style.floorTexture) };
  const floorGroups = new Map();
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (INDOOR.has(eff[y][x])) {
    const fill = floorFill[eff[y][x]];
    if (!floorGroups.has(fill)) floorGroups.set(fill, []);
    floorGroups.get(fill).push({ x, y });
  }
  // crispEdges: neighbouring cell rects meet without anti-aliased seams.
  for (const [fill, cells] of floorGroups) body.push(`<g fill="${fill}" shape-rendering="crispEdges">${rects(cells, '')}</g>`);
  if (style.wealth === 'poor' && floorGroups.size) body.push(`<g opacity="0.18" shape-rendering="crispEdges">${rects(cellsWhere((_, x, y) => indoorAt(x, y)), 'fill="#2a1a0c"')}</g>`);
  for (const { x, y } of cellsWhere(t => t === '=')) {
    // Travel runs across the water: planks lie across the direction of travel, rails along it.
    const waterH = [tile(x - 1, y), tile(x + 1, y)].filter(t => t === '~' || t === 'w' || t === 'p' || t === 'l').length, waterV = [tile(x, y - 1), tile(x, y + 1)].filter(t => t === '~' || t === 'w' || t === 'p' || t === 'l').length;
    const bridgeH = [tile(x - 1, y), tile(x + 1, y)].filter(t => t === '=').length, bridgeV = [tile(x, y - 1), tile(x, y + 1)].filter(t => t === '=').length;
    const travelEastWest = waterV > waterH || (waterV === waterH && bridgeH >= bridgeV);
    const X = x * c, Y = y * c;
    body.push(`<rect x="${X}" y="${Y}" width="${c}" height="${c}" fill="${travelEastWest ? tex('boards', 90) : tex('boards')}"/><rect x="${X}" y="${Y}" width="${c}" height="${c}" fill="#7a5230" opacity="0.3"/>`);
    // Rails only on the bridge's outer edges, so a two-square-wide bridge has no rail down its middle.
    const rails = travelEastWest
      ? [tile(x, y - 1) !== '=' && `M${X} ${Y + 4}h${c}`, tile(x, y + 1) !== '=' && `M${X} ${Y + c - 4}h${c}`]
      : [tile(x - 1, y) !== '=' && `M${X + 4} ${Y}v${c}`, tile(x + 1, y) !== '=' && `M${X + c - 4} ${Y}v${c}`];
    if (rails.some(Boolean)) body.push(`<path d="${rails.filter(Boolean).join('')}" stroke="#2a1d12" stroke-width="7"/>`);
  }
  for (const { x, y } of cellsWhere(t => t === '+')) {
    // A worn threshold across the doorway, between the wall stubs either side.
    const eastWest = WALL.has(tile(x - 1, y)) || WALL.has(tile(x + 1, y)) || tile(x - 1, y) === '+' || tile(x + 1, y) === '+';
    body.push(eastWest
      ? `<rect x="${x * c}" y="${y * c + c * 0.36}" width="${c}" height="${c * 0.28}" fill="${tex('boards')}" stroke="#2a1d12" stroke-width="2"/>`
      : `<rect x="${x * c + c * 0.36}" y="${y * c}" width="${c * 0.28}" height="${c}" fill="${tex('boards', 90)}" stroke="#2a1d12" stroke-width="2"/>`);
  }

  // ---- Pieces: same-tile cells joined into rectangles (a long table, a bed, a rug) or single cells.
  const piecesOf = letter => {
    const seen = new Set(), out = [];
    const make = (x0, y0, w, h) => ({ x0, y0, w, h, X: x0 * c, Y: y0 * c, W: w * c, H: h * c, cx: (x0 + w / 2) * c, cy: (y0 + h / 2) * c, along: w >= h });
    for (const start of cellsWhere(t => t === letter)) {
      if (seen.has(key(start.x, start.y))) continue;
      if (!JOINED.has(letter)) { seen.add(key(start.x, start.y)); out.push(make(start.x, start.y, 1, 1)); continue; }
      const group = [], stack = [start];
      seen.add(key(start.x, start.y));
      while (stack.length) {
        const p = stack.pop(); group.push(p);
        for (const [nx, ny] of [[p.x + 1, p.y], [p.x - 1, p.y], [p.x, p.y + 1], [p.x, p.y - 1]]) {
          if (tile(nx, ny) === letter && !seen.has(key(nx, ny))) { seen.add(key(nx, ny)); stack.push({ x: nx, y: ny }); }
        }
      }
      const xs = group.map(p => p.x), ys = group.map(p => p.y);
      const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
      if (group.length === (x1 - x0 + 1) * (y1 - y0 + 1)) { out.push(make(x0, y0, x1 - x0 + 1, y1 - y0 + 1)); continue; }
      // Not a rectangle: one piece per run along each row.
      for (let y = y0; y <= y1; y++) {
        let run = null;
        for (let x = x0; x <= x1 + 1; x++) {
          const inGroup = group.some(p => p.x === x && p.y === y);
          if (inGroup && run === null) run = x;
          if (!inGroup && run !== null) { out.push(make(run, y, x - run, 1)); run = null; }
        }
      }
    }
    return out;
  };

  // ---- Props: pack art by kind, with the biome's art and the adventure's wood tone preferred.
  const propRand = seededRandom(`props|${seedText}`);
  // The art for this biome: its own if tagged for it, else the untagged art. A kind whose art is all
  // tagged for other biomes has none here, and the drawn shape is used instead.
  const forBiome = list => {
    const own = list.filter(e => e.biomes?.includes(style.biome));
    return own.length ? own : list.filter(e => !e.biomes);
  };
  const hasProp = kind => forBiome(props?.[kind] ?? []).length > 0;
  const pickProp = (kind, fits = () => true) => {
    const list = forBiome(props?.[kind] ?? []), fitting = list.filter(fits), from = fitting.length ? fitting : list;
    // Art made for these walls first, then the adventure's wood tone, mostly.
    const walled = from.filter(e => e.walls?.includes(style.walls)), base = walled.length ? walled : from.filter(e => !e.walls).length ? from.filter(e => !e.walls) : from;
    const toned = base.filter(e => e.tone === style.woodTone);
    const pool = toned.length && propRand() < 0.75 ? toned : base;
    return pool.length ? pool[Math.floor(propRand() * pool.length)] : null;
  };
  // A prop drawn so that its drawing (not the file, whose margins vary) fills a w x h box centred on
  // (cx, cy), at most fill of it, turned by angle about the centre. w and h are before turning.
  const placeArt = (entry, cx, cy, w, h, angle = 0, fill = 0.94) => {
    const [bl, bt, bw, bh] = entry.box ?? [0, 0, 1, 1];
    const aspect = entry.size[0] / entry.size[1];
    // Image sized so the drawing's own width and height fit the box.
    const scale = Math.min(w * fill / (bw * aspect), h * fill / bh);
    const iw = scale * aspect, ih = scale;
    const x = cx - (bl + bw / 2) * iw, y = cy - (bt + bh / 2) * ih;
    return `<image href="${entry.href}" x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${iw.toFixed(1)}" height="${ih.toFixed(1)}" preserveAspectRatio="none"${angle ? ` transform="rotate(${angle.toFixed(1)} ${cx.toFixed(1)} ${cy.toFixed(1)})"` : ''}/>`;
  };
  const propImage = (entry, cx, cy, w, h, angle = 0) => placeArt(entry, cx, cy, w, h, angle, 1);
  // The drawing's own long/short ratio, and whether it runs east-west.
  const drawn = e => { const [, , bw, bh] = e.box ?? [0, 0, 1, 1], w = bw * e.size[0], h = bh * e.size[1]; return { ratio: Math.max(w, h) / Math.min(w, h), along: w >= h }; };
  // Art laid over a piece: the art whose drawing best matches the piece's shape, repeated along a run
  // that is longer than any one drawing. sizeWeight also favours art drawn for the piece's size (a
  // 2x2 press over a 1x1 one blown up), for kinds whose art comes in very different sizes.
  const fitArt = (kind, p, fill = 0.94, sizeWeight = 0) => {
    const long = Math.max(p.w, p.h), short = Math.min(p.w, p.h), ratio = long / short;
    const artLong = e => { const [, , bw, bh] = e.box ?? [0, 0, 1, 1]; return Math.max(bw * e.size[0], bh * e.size[1]); };
    const score = e => {
      const r = drawn(e).ratio, n = Math.max(1, Math.round(ratio / r));
      return Math.abs(Math.log(ratio / n / r)) + (n - 1) * 0.05 + sizeWeight * Math.abs(Math.log(artLong(e) / (long / n)));
    };
    const list = forBiome(props[kind]), best = Math.min(...list.map(score));
    const entry = pickProp(kind, e => score(e) <= best + 0.12);
    const n = Math.max(1, Math.round(ratio / drawn(entry).ratio)), step = long / n, turn = drawn(entry).along === p.along ? 0 : 90;
    let out = '';
    for (let k = 0; k < n; k++) {
      const sx = p.along ? (p.x0 + step * (k + 0.5)) * c : p.cx, sy = p.along ? p.cy : (p.y0 + step * (k + 0.5)) * c;
      const [w, h] = p.along ? [step * c, short * c] : [short * c, step * c];
      out += turn ? placeArt(entry, sx, sy, h, w, 90, fill) : placeArt(entry, sx, sy, w, h, 0, fill);
    }
    return out;
  };
  // Per-cell kinds: how many squares the drawing spans, and how the art may turn.
  const CELL_ART = { tree: [2, 2.6, 'any'], bush: [1, 1.3, 'any'], rock: [0.75, 0.95, 'any'], barrel: [0.75, 0.8, 'quarter'],
    crate: [0.75, 0.82, 'quarter'], statue: [0.9, 0.9, 'none'], pillar: [0.92, 0.92, 'none'], gravestone: [0.7, 0.8, 'none'],
    'machinery-anvil': [0.85, 0.9, 'quarter'], 'smithy-tools': [0.75, 0.85, 'quarter'] };
  const cellArt = (kind, p) => {
    const [low, high, turn] = CELL_ART[kind] ?? [0.9, 0.9, 'none'], s = c * (low + propRand() * (high - low));
    const angle = turn === 'any' ? propRand() * 360 : turn === 'quarter' ? Math.floor(propRand() * 4) * 90 : 0;
    return placeArt(pickProp(kind), p.cx, p.cy, s, s, angle, 1);
  };
  const wallSide = (p, side) => {
    const cells = side === 'n' ? Array.from({ length: p.w }, (_, i) => [p.x0 + i, p.y0 - 1]) : side === 's' ? Array.from({ length: p.w }, (_, i) => [p.x0 + i, p.y0 + p.h])
      : side === 'w' ? Array.from({ length: p.h }, (_, i) => [p.x0 - 1, p.y0 + i]) : Array.from({ length: p.h }, (_, i) => [p.x0 + p.w, p.y0 + i]);
    return cells.some(([x, y]) => terrain[tile(x, y)]?.opaque || WALL.has(tile(x, y)));
  };
  const drawCtx = indoor => ({ c, tex: (name, rotate = 0) => rotate ? tex(name, rotate) : texFor(name), grad, rand, style, wallSide, indoor });
  // Pack furniture carries its own shadow; trees and drawn shapes keep the drawn one.
  const packDrawn = (t, x, y) => {
    if (t === 'O') return indoorAt(x, y) ? ['table', 'crate', 'barrel'].some(hasProp) : false;
    const kind = KIND_OF[t];
    return Boolean(kind && hasProp(kind) && !['tree', 'bush', 'rock', 'barricade'].includes(kind));
  };

  // ---- 3. Depth: shading on floors along walls, then drop shadows of everything solid.
  const opaqueAt = (x, y) => WALL.has(tile(x, y)) || Boolean(terrain[tile(x, y)]?.opaque);
  const wallBlur = await blurred(raster((u, v) => opaqueAt(Math.floor(u), Math.floor(v)) ? 1 : 0), 0.28);
  const floorRaster = raster((u, v) => indoorAt(Math.floor(u), Math.floor(v)) ? 1 : 0);
  await addMask('ao', Buffer.from(wallBlur.map((value, i) => Math.round(value * floorRaster[i] / 255))));
  body.push(masked('#000', 'ao', ' opacity="0.6"'));
  const solid = (u, v) => {
    const x = Math.floor(u), y = Math.floor(v), t = tile(x, y), fx = u - x, fy = v - y;
    if (!t) return 0;
    if (WALL.has(t) || (terrain[t].opaque && style.walls !== 'cave')) return t === 'P' ? (Math.hypot(fx - 0.5, fy - 0.5) < 0.42 ? 1 : 0) : 1;
    if (t === 'h') return !hasProp('barricade') && fx > 0.1 && fx < 0.9 && fy > 0.1 && fy < 0.9 ? 1 : 0;
    if (terrain[t].group !== 'object' || packDrawn(t, x, y)) return 0;
    if (ROUND.has(t) || (t === 'O' && !indoorAt(x, y))) return Math.hypot(fx - 0.5, fy - 0.5) < (t === 'T' ? 0.55 : 0.4) ? 1 : 0;
    return fx > 0.12 && fx < 0.88 && fy > 0.12 && fy < 0.88 ? 1 : 0;
  };
  await addMask('shadow', await blurred(raster((u, v) => solid(u - 0.12, v - 0.16)), 0.08));
  body.push(masked('#000', 'shadow', ' opacity="0.5"'));

  // ---- 4. Walls. Cave walls are uneven rock; the rest are crisp, with a roof on solid blocks.
  const walls = cellsWhere(t => WALL.has(t));
  if (style.walls === 'cave') {
    await addMask('cave', await blurred(raster((u, v) => WALL.has(map.rows[Math.floor(v + (warpY(u, v) - 0.5) * 0.5)]?.[Math.floor(u + (warpX(u, v) - 0.5) * 0.5)] ?? '') ? 1 : 0), 0.05));
    await addMask('cave-core', await blurred(raster((u, v) => [[0.35, 0], [-0.35, 0], [0, 0.35], [0, -0.35]].every(([du, dv]) => WALL.has(tile(Math.floor(u + du), Math.floor(v + dv)) ?? '')) ? 1 : 0), 0.2));
    body.push(`<g mask="url(#m-cave)">${full('#121110')}${full(tex('caveFloor'), ' opacity="0.65"')}${full('#000', ' opacity="0.25"')}</g>`, masked('#050505', 'cave-core', ' opacity="0.65"'));
  } else {
    const wallFill = style.walls === 'wood' ? tex('boards', 90) : tex(style.wallTexture);
    body.push(`<g>${rects(walls, 'fill="#1c1d1f" stroke="#1c1d1f" stroke-width="5"')}</g>`);
    body.push(`<g>${rects(walls, `fill="${wallFill}"`)}</g>`);
    body.push(`<g opacity="${style.walls === 'wood' ? 0.3 : 0.15}">${rects(walls, `fill="${style.walls === 'wood' ? '#3a2412' : '#000'}"`)}</g>`);
    // A solid block of wall (a building the players can't enter) gets a roof: every wall cell whose
    // eight neighbours are walls too. The roof has a ridge along its long side, one slope lit.
    const roofCells = walls.filter(({ x, y }) => [-1, 0, 1].every(dy => [-1, 0, 1].every(dx => WALL.has(tile(x + dx, y + dy)))));
    const roofSeen = new Set();
    const roofTone = style.biome === 'winter' ? '#dfe8ee' : style.biome === 'desert' ? '#a8744a' : '#4a2f1c';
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
      const X = x0 * c, Y = y0 * c, w = (x1 - x0 + 1) * c, h = (y1 - y0 + 1) * c, ridgeEastWest = w >= h;
      body.push(`<clipPath id="${clipId}">${rects(group)}</clipPath><g clip-path="url(#${clipId})">`
        + `<rect x="${X}" y="${Y}" width="${w}" height="${h}" fill="${ridgeEastWest ? tex('boards') : tex('boards', 90)}"/>`
        + `<rect x="${X}" y="${Y}" width="${w}" height="${h}" fill="${roofTone}" opacity="${style.biome === 'winter' ? 0.75 : 0.45}"/>`
        + (ridgeEastWest
          ? `<rect x="${X}" y="${Y}" width="${w}" height="${h / 2}" fill="#fff" opacity="0.07"/><rect x="${X}" y="${Y + h / 2}" width="${w}" height="${h / 2}" fill="#000" opacity="0.25"/>`
            + `<path d="M${X} ${Y + h / 2}h${w}" stroke="#1c140c" stroke-width="5"/>`
          : `<rect x="${X}" y="${Y}" width="${w / 2}" height="${h}" fill="#fff" opacity="0.07"/><rect x="${X + w / 2}" y="${Y}" width="${w / 2}" height="${h}" fill="#000" opacity="0.25"/>`
            + `<path d="M${X + w / 2} ${Y}v${h}" stroke="#1c140c" stroke-width="5"/>`)
        + `<rect x="${X}" y="${Y}" width="${w}" height="${h}" fill="none" stroke="#1c140c" stroke-width="3"/></g>`);
    }
  }
  for (const { x, y } of cellsWhere(t => t === 'H')) {
    const runsEastWest = WALL.has(tile(x - 1, y)) || WALL.has(tile(x + 1, y));
    body.push(runsEastWest
      ? `<rect x="${x * c + c * 0.44}" y="${y * c + c * 0.1}" width="${c * 0.12}" height="${c * 0.8}" fill="#0d0d0e"/>`
      : `<rect x="${x * c + c * 0.1}" y="${y * c + c * 0.44}" width="${c * 0.8}" height="${c * 0.12}" fill="#0d0d0e"/>`);
  }
  // One pillar design for the whole map: a hall's columns match.
  const pillarEntry = map.rows.some(row => row.includes('P')) && hasProp('pillar') ? pickProp('pillar') : null;
  for (const { x, y } of cellsWhere(t => t === 'P')) {
    const p = { x0: x, y0: y, w: 1, h: 1, X: x * c, Y: y * c, W: c, H: c, cx: (x + 0.5) * c, cy: (y + 0.5) * c, along: true };
    body.push(pillarEntry ? placeArt(pillarEntry, p.cx, p.cy, c * 0.92, c * 0.92, 0, 1) : DRAW.P(p, drawCtx(indoorAt(x, y))));
  }
  for (const { x, y } of cellsWhere(t => t === 'h')) {
    if (hasProp('barricade')) {
      // One piece per square, drawn wide enough that neighbours join into one fence, turned to follow its line.
      const runsEastWest = tile(x - 1, y) === 'h' || tile(x + 1, y) === 'h' || !(tile(x, y - 1) === 'h' || tile(x, y + 1) === 'h');
      body.push(propImage(pickProp('barricade'), (x + 0.5) * c, (y + 0.5) * c, c * 1.15, c * 1.15, (runsEastWest ? 0 : 90) + (propRand() < 0.5 ? 0 : 180)));
      continue;
    }
    const i = c * 0.1;
    body.push(`<rect x="${x * c + i}" y="${y * c + i}" width="${c - 2 * i}" height="${c - 2 * i}" rx="4" fill="${tex('boards')}" stroke="#20160d" stroke-width="3"/>`
      + `<rect x="${x * c + i}" y="${y * c + i}" width="${c - 2 * i}" height="${c - 2 * i}" rx="4" fill="#6b4626" opacity="0.3"/>`);
  }

  // ---- 5. Surfaces drawn as pieces: rugs and stairs.
  for (const letter of ['u', 'S']) for (const p of piecesOf(letter)) {
    if (letter === 'u' && hasProp('rug')) body.push(fitArt('rug', p));
    else body.push(DRAW_SURFACE[letter](p, drawCtx(true)));
  }
  if (used.has('u')) defs.push('<linearGradient id="rug-sheen" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff"/><stop offset="1" stop-color="#000"/></linearGradient>');
  if (used.has('S')) defs.push('<linearGradient id="stairs-shade-h" x1="0" x2="1"><stop offset="0" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="0.45"/></linearGradient>',
    '<linearGradient id="stairs-shade-v" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="0.45"/></linearGradient>');

  // ---- 6. Objects. Tables are collected first so chairs can be set round them, under the tables' edges.
  const objects = [], tables = [];
  const piece = (x, y, w = 1, h = 1) => ({ x0: x, y0: y, w, h, X: x * c, Y: y * c, W: w * c, H: h * c, cx: (x + w / 2) * c, cy: (y + h / 2) * c, along: w >= h });
  const againstWall = p => ['n', 's', 'e', 'w'].some(side => wallSide(p, side));
  // A bed with its head against a wall where there is one (the art has its head at the top).
  const bedArt = p => {
    const long = Math.max(p.w, p.h), short = Math.min(p.w, p.h);
    const ratio = long / short, best = Math.min(...forBiome(props.bed).map(e => Math.abs(Math.log(drawn(e).ratio / ratio))));
    const entry = pickProp('bed', e => Math.abs(Math.log(drawn(e).ratio / ratio)) <= best + 0.1);
    const headFirst = p.along ? wallSide(p, 'w') || !wallSide(p, 'e') : wallSide(p, 'n') || !wallSide(p, 's');
    const angle = p.along ? (headFirst ? 270 : 90) : (headFirst ? 0 : 180);
    return placeArt(entry, p.cx, p.cy, short * c, long * c, angle, 0.96);
  };
  // A workshop is a map named for a trade, or an area with machinery in it: its tables are
  // workbenches, with tools on them and no chairs round them.
  const workshopAt = p => WORKSHOP_NAME.test(map.name) || workshopAreas.has(areaOf.get(key(p.x0, p.y0)));
  const tableArt = p => {
    let out = hasProp('table') ? fitArt('table', p) : DRAW.t(p, drawCtx(true));
    if (workshopAt(p)) {
      if (!hasProp('tool-dressing')) return out;
      // A tool or two per square, at least one on the bench.
      for (let i = 0; i < p.w * p.h; i++) {
        if (i > 0 && propRand() >= 0.5) continue;
        const x = p.x0 + (i % p.w), y = p.y0 + Math.floor(i / p.w);
        out += placeArt(pickProp('tool-dressing'), (x + 0.3 + propRand() * 0.4) * c, (y + 0.3 + propRand() * 0.4) * c, c * 0.5, c * 0.5, propRand() * 360, 1);
      }
      return out;
    }
    if (hasProp('table') && hasProp('table-dressing') && propRand() < 0.75) out += fitArt('table-dressing', p, 0.8);
    return out;
  };
  const addTable = p => { if (!workshopAt(p)) tables.push(p); objects.push(tableArt(p)); };
  // Which machine a piece of machinery is: named by the nearest landmark within 3 squares that names
  // one, else by the map's name, else a smith's anvil beside a hearth, else a mill.
  const machineFor = p => {
    const gap = l => Math.max(0, p.x0 - l.x, l.x - (p.x0 + p.w - 1)) + Math.max(0, p.y0 - l.y, l.y - (p.y0 + p.h - 1));
    const near = map.landmarks.filter(l => gap(l) <= 3).sort((a, b) => gap(a) - gap(b));
    for (const l of near) { const variant = machineVariant(l.label); if (variant) return variant; }
    const named = machineVariant(map.name);
    if (named) return named;
    const area = areaOf.get(key(p.x0, p.y0));
    return cellsWhere(t => t === 'F').some(({ x, y }) => areaOf.get(key(x, y)) === area) ? 'anvil' : 'millstone';
  };
  const machineryArt = (p, indoor) => {
    const variant = machineFor(p), kind = `machinery-${variant}`;
    // A smith's station is laid out a square at a time: the anvil, then troughs and grindstones.
    if (variant === 'anvil' && hasProp(kind)) {
      let out = '';
      for (let i = 0; i < p.w * p.h; i++) {
        const cell = piece(p.x0 + (i % p.w), p.y0 + Math.floor(i / p.w)), other = i > 0 && hasProp('smithy-tools');
        out += cellArt(other ? 'smithy-tools' : kind, cell);
      }
      return out;
    }
    if (hasProp(kind)) return fitArt(kind, p, 0.94, 0.5);
    if (hasProp('machinery')) return fitArt('machinery', p, 0.94, 0.5);
    return DRAW.M(p, { ...drawCtx(indoor), variant });
  };
  const objectLetters = Object.keys(terrain).filter(t => terrain[t].group === 'object');
  for (const letter of objectLetters) {
    if (letter === 'O') continue;
    for (const p of piecesOf(letter)) {
      const kind = KIND_OF[letter], indoor = indoorAt(p.x0, p.y0);
      if (letter === 't') { addTable(p); continue; }
      if (letter === 'M') { objects.push(machineryArt(p, indoor)); continue; }
      if (letter === 'B' && hasProp('bed')) { objects.push(bedArt(p)); continue; }
      // Campfire art for an open fire; a hearth against a wall is drawn as a fireplace.
      if (letter === 'F' && againstWall(p)) { objects.push(DRAW.F(p, drawCtx(indoor))); continue; }
      if (kind && hasProp(kind)) {
        objects.push(JOINED.has(letter) ? fitArt(kind, p) : cellArt(kind, p));
        if (letter === 'L' && hasProp('shelf-dressing')) objects.push(fitArt('shelf-dressing', p, 0.8));
        continue;
      }
      objects.push(DRAW[letter](p, drawCtx(indoor)));
    }
  }
  // The generic obstacle: indoors a rectangular run is a table and anything else a crate or barrel;
  // outdoors a tree, bush or rock from the pack, or a drawn boulder.
  const seenO = new Set();
  for (const start of cellsWhere(t => t === 'O')) {
    if (seenO.has(key(start.x, start.y))) continue;
    const indoor = indoorAt(start.x, start.y);
    const group = [start];
    seenO.add(key(start.x, start.y));
    for (let i = 0; i < group.length; i++) for (const [nx, ny] of [[group[i].x + 1, group[i].y], [group[i].x - 1, group[i].y], [group[i].x, group[i].y + 1], [group[i].x, group[i].y - 1]]) {
      if (tile(nx, ny) === 'O' && indoorAt(nx, ny) === indoor && !seenO.has(key(nx, ny))) { seenO.add(key(nx, ny)); group.push({ x: nx, y: ny }); }
    }
    const xs = group.map(p => p.x), ys = group.map(p => p.y);
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    if (indoor && group.length > 1 && group.length === (x1 - x0 + 1) * (y1 - y0 + 1)) {
      addTable(piece(x0, y0, x1 - x0 + 1, y1 - y0 + 1));
      continue;
    }
    for (const { x, y } of group) {
      const p = piece(x, y);
      const kinds = (indoor ? ['crate', 'barrel'] : ['tree', 'bush', 'rock']).filter(hasProp);
      objects.push(kinds.length ? cellArt(kinds[Math.floor(propRand() * kinds.length)], p) : indoor ? DRAW.x(p, drawCtx(true)) : DRAW.R(p, drawCtx(false)));
    }
  }
  // Chairs on free floor beside tables, facing them, pulled in a little. They are only decoration:
  // the squares stay open floor.
  const seated = new Set();
  const freeFloor = (x, y) => (['f', 'a', 'u'].includes(tile(x, y)) || roomFloor.has(key(x, y))) && !seated.has(key(x, y));
  const chairChance = { poor: 0.4, common: 0.6, rich: 0.8 }[style.wealth];
  for (const p of tables) {
    const spots = [];
    for (let i = 0; i < p.w; i++) spots.push([p.x0 + i, p.y0 - 1, 0], [p.x0 + i, p.y0 + p.h, 180]);
    for (let i = 0; i < p.h; i++) spots.push([p.x0 - 1, p.y0 + i, 270], [p.x0 + p.w, p.y0 + i, 90]);
    for (const [x, y, angle] of spots) {
      if (!freeFloor(x, y) || propRand() >= chairChance) continue;
      seated.add(key(x, y));
      // Facing the table: pulled toward it from the square's centre.
      const pull = c * 0.18, dx = angle === 270 ? pull : angle === 90 ? -pull : 0, dy = angle === 0 ? pull : angle === 180 ? -pull : 0;
      const cx = (x + 0.5) * c + dx, cy = (y + 0.5) * c + dy;
      body.push(hasProp('chair') ? placeArt(pickProp('chair'), cx, cy, c * 0.62, c * 0.62, angle, 1) : drawChair(cx, cy, angle, c, style));
    }
  }
  body.push(...objects);

  // ---- 7. Ground clutter: pack decor where there is some, small drawn touches by biome otherwise.
  // Walkable open squares only, small and flat.
  const DECOR_COLORS = { meadow: ['#f2e35b', '#e86ab0', '#ffffff', '#b07ad8'], town: ['#f2e35b', '#ffffff'], jungle: ['#ff5a3a', '#ffd23a', '#e83aa0'],
    autumn: ['#d8742a', '#b8401a', '#e0b030', '#8a3a14'], forest: ['#6a4a2a', '#8a6a3a', '#4a6a2a'], winter: ['#ffffff', '#e8f2f8'],
    desert: ['#a08a6a', '#7a6a50', '#c8b08a'], mountain: ['#8a8680', '#6a6660'], cave: ['#6a6660', '#4a4844', '#7ad0c0'],
    dungeon: ['#6a6660', '#d8d0c0'], swamp: ['#6a7a3a', '#4a5a2a', '#8a9a4a'], volcanic: ['#3a3430', '#ff7a2a'] };
  const openOutdoor = (x, y) => tile(x, y) === eff[y][x] && ['.', 'g', 's', 'n'].includes(eff[y][x]);
  const openIndoor = (x, y) => tile(x, y) === 'f' || tile(x, y) === 'a';
  for (const [kind, test, chance] of [['decor-outdoor', openOutdoor, 0.08], ['decor-indoor', openIndoor, style.wealth === 'poor' ? 0.08 : style.wealth === 'rich' ? 0.015 : 0.04]]) {
    for (const { x, y } of cellsWhere((_, x, y) => test(x, y))) {
      if (propRand() >= chance) continue;
      if (hasProp(kind)) {
        // Small: the drawing spans a quarter to half a square, whatever the file's size.
        const s = c * (0.28 + propRand() * 0.25);
        body.push(placeArt(pickProp(kind), (x + 0.3 + propRand() * 0.4) * c, (y + 0.3 + propRand() * 0.4) * c, s, s, propRand() * 360, 1));
      } else if (kind === 'decor-outdoor') {
        const colors = DECOR_COLORS[style.decor] ?? DECOR_COLORS.meadow;
        for (let n = 0; n < 5; n++) body.push(`<circle cx="${((x + 0.25 + propRand() * 0.5) * c).toFixed(1)}" cy="${((y + 0.25 + propRand() * 0.5) * c).toFixed(1)}" r="${(c * (0.03 + propRand() * 0.03)).toFixed(1)}" fill="${colors[Math.floor(propRand() * colors.length)]}" opacity="0.9"/>`);
      } else {
        const x0 = (x + 0.2 + propRand() * 0.6) * c, y0 = (y + 0.2 + propRand() * 0.6) * c;
        body.push(`<path d="M${x0.toFixed(1)} ${y0.toFixed(1)}l${(c * 0.2).toFixed(1)} ${(c * 0.05).toFixed(1)}" stroke="#3a2614" stroke-width="3" opacity="0.6" transform="rotate(${(propRand() * 360).toFixed(0)} ${x0.toFixed(1)} ${y0.toFixed(1)})"/>`);
      }
    }
  }

  // ---- 8. Light and atmosphere: time of day, glows, the biome's tint and the adventure's cast, vignette.
  if (style.time === 'dusk') body.push(full('#ff8a4a', ' opacity="0.1"'), full('#2a1a4a', ' opacity="0.14"'));
  if (style.time === 'night') body.push(full('#0a1430', ' opacity="0.42"'));
  const glowStrength = { day: 0.18, dusk: 0.32, night: 0.5 }[style.time];
  const lit = cellsWhere(t => LIGHTS[t]);
  if (lit.length) {
    defs.push('<radialGradient id="glow"><stop offset="0" stop-color="#ffb347" stop-opacity="1"/><stop offset="0.5" stop-color="#ff8a2a" stop-opacity="0.35"/><stop offset="1" stop-color="#ff6a1a" stop-opacity="0"/></radialGradient>');
    for (const { x, y, t } of lit) {
      // Lava glows from every few cells; a hearth from each.
      if (t === 'l' && (x + y) % 2) continue;
      body.push(`<circle cx="${(x + 0.5) * c}" cy="${(y + 0.5) * c}" r="${(LIGHTS[t] * c).toFixed(1)}" fill="url(#glow)" opacity="${glowStrength}"/>`);
    }
  }
  if (style.tint) body.push(full(style.tint[0], ` opacity="${style.tint[1]}"`));
  if (style.cast[0]) body.push(full(style.cast[0], ` opacity="${style.cast[1]}"`));
  defs.push(`<radialGradient id="vignette" cx="50%" cy="50%" r="75%"><stop offset="60%" stop-color="#000" stop-opacity="0"/><stop offset="100%" stop-color="#000" stop-opacity="${style.time === 'night' ? 0.5 : 0.32}"/></radialGradient>`);
  body.push(full('url(#vignette)'));
  if (gm) body.push(...gmMarkers(map, cell));

  return [`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">`, '<defs>', ...defs, '</defs>', ...body.filter(Boolean), '</svg>'].join('\n');
}

// Exported for tests: the tiles painted with uneven natural edges.
export const NATURAL_GROUND = [...NATURAL_TILES];
