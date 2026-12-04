import { describe, it, expect } from 'vitest';
import { terrain, TILES, blocksSight, tileLegend, validateStyle, validateMap, STYLE_OPTIONS } from '../scripts/map-builder.mjs';
import { layoutSchema, mapDesignProtocol } from '../scripts/map-layout-schema.mjs';
import { compileWalls } from '../scripts/map-visibility.mjs';
import { coverBonus, stepCost } from '../scripts/story-terrain.mjs';
import { clearShot } from '../scripts/enemy-turn.mjs';

const base = (rows: string[], style?: object) => ({ version: 1, name: 'Tiles', feetPerCell: 5, rows, entry: { x: 0, y: 0 },
  spawns: [{ id: 'hero', side: 'player', x: 0, y: 0 }], landmarks: [], ...(style ? { style } : {}) });

describe('tile table', () => {
  it('describes every tile completely, and the layout schema accepts exactly these tiles', () => {
    const pattern = new RegExp(layoutSchema.properties.rows.items.pattern);
    for (const [tile, t] of Object.entries(terrain) as [string, any][]) {
      expect(tile).toHaveLength(1);
      expect(t.name && t.hint && t.color && ['ground', 'structure', 'object'].includes(t.group)).toBeTruthy();
      expect(pattern.test(tile)).toBe(true);
      expect(mapDesignProtocol).toContain(t.hint);
    }
    expect(pattern.test('X')).toBe(false);
    expect(new Set(TILES).size).toBe(TILES.length);
  });

  it('derives sight, cover and movement from the table', () => {
    for (const tile of ['#', 'P', 'O', 'T', 'L', 'Y', 'E']) expect(blocksSight(tile)).toBe(true);
    for (const tile of ['.', 't', 'b', 'h', 'k', 'w', '~']) expect(blocksSight(tile)).toBe(false);
    expect(stepCost(['.m.'], { x: 1, y: 0 })).toBe(10);
    expect(stepCost(['.c.'], { x: 1, y: 0 })).toBe(5);
    const board = { rows: ['.....', '..b..', '.....'] };
    expect(coverBonus(board, { x: 0, y: 1 }, { x: 4, y: 1 })).toBe(2);
    expect(clearShot(['..T..'], { x: 0, y: 0 }, { x: 4, y: 0 })).toBe(false);
    expect(clearShot(['..t..'], { x: 0, y: 0 }, { x: 4, y: 0 })).toBe(true);
  });

  it('makes lighting walls from opaque tiles only, pillars included', () => {
    const rows = ['.....', '..P..', '.....', '.TtB.', '.....'];
    const walls = compileWalls(base(rows));
    expect(walls).toHaveLength(4);
    expect(compileWalls(base(['.....', '.....', '.TtkR', '.....', '.....']))).toHaveLength(0);
  });

  it('names the tiles a map uses, with their rules, for the agent', () => {
    expect(tileLegend(['.b', 'm#'])).toEqual({
      '.': 'open ground', m: 'mud, difficult', '#': 'wall, blocks movement, blocks sight', b: 'bush, difficult, half cover',
    });
  });

  it('validates the optional style', () => {
    expect(() => validateStyle(undefined)).not.toThrow();
    expect(() => validateStyle({ biome: 'winter', walls: 'wood', floor: 'stone', wealth: 'poor', time: 'night', seed: 'Lost Mine' })).not.toThrow();
    expect(() => validateStyle({ biome: 'moon' })).toThrow('biome');
    expect(() => validateStyle({ colour: 'red' })).toThrow('Unknown');
    expect(() => validateMap(base(['.....', '.....', '.....', '.....', '.....'], { biome: 'desert' }))).not.toThrow();
    expect(() => validateMap(base(['.....', '.....', '.....', '.....', '.....'], { biome: 'moon' }))).toThrow();
    for (const [field, values] of Object.entries(STYLE_OPTIONS)) expect(layoutSchema.properties.style.properties[field].enum).toEqual(values);
  });
});
