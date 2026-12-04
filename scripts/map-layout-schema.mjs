// The layout the DM model writes, and the protocol text that teaches it. Tiles and style options come
// from map-builder.mjs, so a new tile is taught and accepted the moment it is added there.
import { terrain, TILES, STYLE_OPTIONS } from './map-builder.mjs';

const coordinate = { type: 'integer', minimum: 0, maximum: 39 };
const tileClass = TILES.replace(/[\]\\^-]/g, '\\$&');
export const styleSchema = {
  type: 'object', additionalProperties: false,
  description: 'Look of the map. Pick what fits the scene; omitted fields follow the biome.',
  properties: Object.fromEntries(Object.entries(STYLE_OPTIONS).map(([field, values]) => [field, { type: 'string', enum: values }])),
};
export const layoutSchema = {
  type: 'object', additionalProperties: false,
  properties: {
    version: { type: 'integer', const: 1 }, name: { type: 'string', minLength: 1, maxLength: 100 },
    feetPerCell: { type: 'integer', const: 5 },
    style: styleSchema,
    rows: { type: 'array', minItems: 5, maxItems: 40, items: { type: 'string', minLength: 5, maxLength: 40, pattern: `^[${tileClass}]+$` } },
    entry: { type: 'object', additionalProperties: false, properties: { x: coordinate, y: coordinate }, required: ['x', 'y'] },
    spawns: { type: 'array', minItems: 1, maxItems: 12, items: { type: 'object', additionalProperties: false,
      properties: { id: { type: 'string', pattern: '^[a-z0-9-]{1,40}$' }, side: { type: 'string', enum: ['player', 'enemy', 'npc'] }, x: coordinate, y: coordinate }, required: ['id', 'side', 'x', 'y'] } },
    landmarks: { type: 'array', maxItems: 20, items: { type: 'object', additionalProperties: false,
      properties: { label: { type: 'string', minLength: 1, maxLength: 80 }, x: coordinate, y: coordinate }, required: ['label', 'x', 'y'] } },
  }, required: ['version', 'name', 'feetPerCell', 'rows', 'entry', 'spawns', 'landmarks'],
};

const legend = group => Object.entries(terrain).filter(([, t]) => t.group === group)
  .map(([tile, t]) => `${tile === ',' ? 'comma' : tile} ${t.hint}`).join('; ');
export const tileProtocol = `Terrain tiles. Ground: ${legend('ground')}. Built: ${legend('structure')}. Objects: ${legend('object')}.`;
export const styleProtocol = `Set style to give each place its own look: biome (${STYLE_OPTIONS.biome.join(', ')}; sets what "." looks like and the trees and plants), walls (${STYLE_OPTIONS.walls.join(', ')}), floor (${STYLE_OPTIONS.floor.join(', ')}), wealth (${STYLE_OPTIONS.wealth.join(', ')}; poor places are shabby and cluttered, rich ones furnished and clean) and time (${STYLE_OPTIONS.time.join(', ')}). Furnish places like a real one: a tavern has a counter, tables, a hearth, barrels and crates by the cellar; a bedroom beds and a wardrobe; a forest trees, bushes and undergrowth rather than empty grass; a camp tents, a fire pit and carts. Use difficult ground and cover to make the fight interesting.`;
export const mapDesignProtocol = 'Set mapRequest null for ordinary narration. When a player asks for a battle map, prefer {layout: ...} with a new layout fitting the established scene. Rows must be equal length (5–40 cells), with 5–40 rows, at five feet per cell. '
  + tileProtocol + ' ' + styleProtocol
  + ' All entry, spawn and landmark positions use zero-based cells and must be on walkable terrain reachable by cardinal steps from entry. Use unique spawn IDs; do not invent enemy counts or party members when unclear. Vary room geometry, approach routes, crossings and cover; avoid prior map rows in recentMapLayouts. Fixed mill/road/tavern templates remain available only as fallbacks. This creates only a local GM preview: never claim the map was uploaded or players moved.';
