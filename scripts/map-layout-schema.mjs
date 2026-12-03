const coordinate = { type: 'integer', minimum: 0, maximum: 39 };
export const layoutSchema = {
  type: 'object', additionalProperties: false,
  properties: {
    version: { type: 'integer', const: 1 }, name: { type: 'string', minLength: 1, maxLength: 100 },
    feetPerCell: { type: 'integer', const: 5 },
    rows: { type: 'array', minItems: 5, maxItems: 40, items: { type: 'string', minLength: 5, maxLength: 40, pattern: '^[.,~=#f+OrhH]+$' } },
    entry: { type: 'object', additionalProperties: false, properties: { x: coordinate, y: coordinate }, required: ['x', 'y'] },
    spawns: { type: 'array', minItems: 1, maxItems: 12, items: { type: 'object', additionalProperties: false,
      properties: { id: { type: 'string', pattern: '^[a-z0-9-]{1,40}$' }, side: { type: 'string', enum: ['player', 'enemy', 'npc'] }, x: coordinate, y: coordinate }, required: ['id', 'side', 'x', 'y'] } },
    landmarks: { type: 'array', maxItems: 20, items: { type: 'object', additionalProperties: false,
      properties: { label: { type: 'string', minLength: 1, maxLength: 80 }, x: coordinate, y: coordinate }, required: ['label', 'x', 'y'] } },
  }, required: ['version', 'name', 'feetPerCell', 'rows', 'entry', 'spawns', 'landmarks'],
};
export const mapDesignProtocol = 'Set mapRequest null for ordinary narration. When a player asks for a battle map, prefer {layout: ...} with a new layout fitting the established scene. Rows must be equal length (5–40 cells), with 5–40 rows, at five feet per cell. Terrain: . grass, comma road, ~ impassable water, = bridge, # opaque structural wall, f floor, r rubble (double movement cost), h low barricade (half cover), H arrow slit (three-quarters cover), + open doorway, O low solid obstacle (not opaque). All entry, spawn and landmark positions use zero-based cells and must be on walkable terrain reachable by cardinal steps from entry. Use unique spawn IDs; do not invent enemy counts or party members when unclear. Vary room geometry, approach routes, crossings and cover; avoid prior map rows in recentMapLayouts. Fixed mill/road/tavern templates remain available only as fallbacks. This creates only a local GM preview: never claim the map was uploaded or players moved.';
