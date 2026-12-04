import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { validateMap, placementPlan, repairLayout } from './map-builder.mjs';
import { renderPlayerMap } from './map-art.mjs';
import { layoutSchema } from './map-layout-schema.mjs';
import { compileWalls, fogSettings, renderWallPreview } from './map-visibility.mjs';

export const mapRequestSchema = { anyOf: [{ type: 'null' }, {
  type: 'object', additionalProperties: false,
  properties: {
    template: { type: 'string', enum: ['mill', 'road', 'tavern'] },
    partySize: { type: 'integer', minimum: 1, maximum: 6 },
    enemyCount: { type: 'integer', minimum: 0, maximum: 6 },
  }, required: ['template', 'partySize', 'enemyCount'],
}, { type: 'object', additionalProperties: false, properties: { layout: layoutSchema }, required: ['layout'] }] };

export function buildRequestedMap(request) {
  if (request?.layout) {
    if (Object.keys(request).length !== 1) throw new Error('Invalid layout request');
    const map = structuredClone(request.layout);
    // Small slips in an AI-drawn layout (a label on an unreachable square) are repaired, not fatal.
    repairLayout(map);
    const size = validateMap(map);
    if (size.width > 40 || size.height > 40 || map.spawns.length > 12 || map.landmarks.length > 20) throw new Error('AI layout exceeds limits');
    return map;
  }
  if (!request || !['mill', 'road', 'tavern'].includes(request.template) ||
    !Number.isInteger(request.partySize) || request.partySize < 1 || request.partySize > 6 ||
    !Number.isInteger(request.enemyCount) || request.enemyCount < 0 || request.enemyCount > 6 ||
    Object.keys(request).some(key => !['template', 'partySize', 'enemyCount'].includes(key))) throw new Error('Invalid map request');
  const rows = Array.from({ length: 18 }, () => Array(24).fill('.'));
  let name, landmarks, style;
  const put = (tile, cells) => { for (const [x, y] of cells) rows[y][x] = tile; };
  if (request.template === 'road') {
    name = 'Road encounter';
    style = { biome: 'forest' };
    for (const y of [8, 9, 10]) for (let x = 0; x < 24; x++) rows[y][x] = ',';
    put('T', [[8, 6], [9, 5], [18, 7], [21, 3], [1, 2], [3, 14], [22, 15]]);
    put('b', [[9, 6], [10, 6], [17, 7], [20, 12], [5, 4]]);
    put('R', [[13, 12], [14, 12]]);
    put('g', [[4, 3], [5, 3], [6, 3], [4, 2], [15, 15], [16, 15], [16, 14], [10, 15], [11, 15]]);
    landmarks = [{ label: 'Road approach', x: 5, y: 9 }, { label: 'Roadside cover', x: 8, y: 7 }];
  } else {
    const mill = request.template === 'mill';
    name = mill ? 'Greywater Mill proposal' : 'Tavern encounter';
    style = mill ? { biome: 'temperate', walls: 'wood' } : { biome: 'town', walls: 'stone' };
    for (const y of [9, 10]) for (let x = 0; x < 12; x++) rows[y][x] = ',';
    if (mill) for (let y = 0; y < 18; y++) for (const x of [7, 8]) rows[y][x] = [9, 10].includes(y) ? '=' : '~';
    for (let y = 3; y <= 14; y++) for (let x = 12; x <= 21; x++) rows[y][x] = y === 3 || y === 14 || x === 12 || x === 21 ? '#' : 'f';
    rows[9][12] = '+'; rows[10][12] = '+';
    if (mill) {
      put('M', [[16, 7], [17, 7], [16, 8], [17, 8]]);
      put('x', [[19, 12], [20, 13]]); put('k', [[20, 12], [13, 13]]);
      put('P', [[15, 10], [18, 10]]);
      put('b', [[2, 3], [10, 15]]); put('T', [[4, 15], [10, 2]]);
    } else {
      put('t', [[15, 6], [16, 6], [15, 12], [16, 12]]);
      put('C', [[19, 8], [20, 8], [19, 9]]);
      put('F', [[20, 5]]); put('k', [[13, 13], [20, 13]]); put('L', [[17, 13], [18, 13]]);
      put('u', [[14, 9], [15, 9], [16, 9], [14, 10], [15, 10], [16, 10]]);
      put(',', [[11, 9], [11, 10]]); put('c', [[0, 8], [1, 8], [0, 11], [1, 11]]);
    }
    landmarks = [{ label: 'Entrance', x: 12, y: 9 }, { label: mill ? 'Grinding machinery' : 'Tables', x: 15, y: 7 }];
  }
  const spawns = [];
  for (let i = 0; i < request.partySize; i++) spawns.push({ id: `player-${i + 1}`, side: 'player', x: 2 + Math.floor(i / 3), y: 8 + i % 3 });
  for (let i = 0; i < request.enemyCount; i++) spawns.push({ id: `enemy-${i + 1}`, side: 'enemy', opponentProfile:i%2?'archer':'guard', x: 18 + Math.floor(i / 3), y: 4 + i % 3 });
  const map = { version: 1, name, feetPerCell: 5, style, rows: rows.map(row => row.join('')), entry: { x: 1, y: 9 }, spawns, landmarks };
  validateMap(map);
  return map;
}

// The look of an adventure: a seed for the map art's wood tone, cloth colours, trees and colour cast,
// so every map of one adventure shares a feel and each adventure has its own. The map's own style
// seed wins.
export function applyLook(map, look) {
  if (typeof look !== 'string' || !look.trim() || map.style?.seed) return map;
  return { ...map, style: { ...(map.style ?? {}), seed: look.trim().slice(0, 100) } };
}

export async function saveMapRequest(request, eventKey, outputRoot, recentLayouts = [], { look } = {}) {
  if (request === null || request === undefined) return null;
  if (typeof eventKey !== 'string' || !eventKey) throw new Error('Missing map event ID');
  const map = applyLook(buildRequestedMap(request), look);
  validateMap(map);
  if (recentLayouts.some(old => JSON.stringify(old.rows) === JSON.stringify(map.rows))) throw new Error('Layout repeats a recent map; request a different design');
  const id = createHash('sha256').update(eventKey).update(JSON.stringify(request)).digest('hex').slice(0, 16);
  const folder = join(outputRoot, id);
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, 'map-source.json'), JSON.stringify(map, null, 2));
  writeFileSync(join(folder, 'placement-plan.json'), JSON.stringify(placementPlan(map), null, 2));
  writeFileSync(join(folder, 'visibility-plan.json'), JSON.stringify({ walls: compileWalls(map), fogSettings, playerViewTestRequired: true }, null, 2));
  for (const [name, gm] of [['player-map', false], ['gm-preview', true]]) {
    const svg = await renderPlayerMap(map, { gm });
    writeFileSync(join(folder, `${name}.svg`), svg);
    await sharp(Buffer.from(svg)).png().toFile(join(folder, `${name}.png`));
  }
  await sharp(Buffer.from(renderWallPreview(map))).png().toFile(join(folder, 'wall-review.png'));
  writeFileSync(join(folder, 'README.txt'), `LOCAL MAP PROPOSAL ONLY\n${map.name}\n\nNo Roll20 objects were created. Spawn markers are proposed positions, not actual characters.\nNumbered locations:\n${map.landmarks.map((point, i) => `${i + 1}. ${point.label}`).join('\n')}\n\nSource: ${request.layout ? 'AI structured layout' : 'fallback template'}. Lighting and token vision still require live verification.\n`);
  return { id, folder, template: request.template ?? 'custom', rows: map.rows };
}
