import { describe, it, expect } from 'vitest';
import { buildRequestedMap, saveMapRequest, applyLook } from '../scripts/dm-map-requests.mjs';
import { validateMap, renderMap } from '../scripts/map-builder.mjs';

describe('DM map proposals', () => {
  it('accepts a non-template layout and rejects exact repeats', async () => {
    const layout = { version: 1, name: 'Unique courtyard', feetPerCell: 5, rows: ['.......', '.OO....', '.......', '....OO.', '.......'], entry: { x: 0, y: 0 }, spawns: [{ id: 'hero', side: 'player', x: 1, y: 2 }], landmarks: [] };
    expect(buildRequestedMap({ layout })).toEqual(layout);
    await expect(saveMapRequest({ layout }, 'event', 'unused', [{ rows: layout.rows }])).rejects.toThrow('repeats');
    layout.rows[2] = '.#';
    expect(() => buildRequestedMap({ layout })).toThrow();
  });
  it.each(['mill', 'road', 'tavern'])('validates all supported party/enemy counts for %s', template => {
    for (let partySize = 1; partySize <= 6; partySize++) {
      for (let enemyCount = 0; enemyCount <= 6; enemyCount++) {
        const map = buildRequestedMap({ template, partySize, enemyCount });
        expect(map.spawns).toHaveLength(partySize + enemyCount);
        expect(validateMap(map).warnings).toEqual([]);
      }
    }
  });
  it('rejects unsupported counts, templates, and arbitrary extra commands', () => {
    for (const request of [{ template: 'road', partySize: 0, enemyCount: 2 },
      { template: 'road', partySize: 2, enemyCount: 7 },
      { template: '../secret', partySize: 2, enemyCount: 0 },
      { template: 'road', partySize: 2, enemyCount: 0, publish: true }]) {
      expect(() => buildRequestedMap(request)).toThrow('Invalid map request');
    }
  });
  it('keeps enemy markers off player art', () => {
    const map = buildRequestedMap({ template: 'mill', partySize: 2, enemyCount: 3 });
    expect(renderMap(map)).not.toContain('<circle');
    expect(renderMap(map, { gm: true })).toContain('E3');
  });
  it('gives every map the adventure\'s look unless the map sets its own', () => {
    const map = buildRequestedMap({ template: 'road', partySize: 2, enemyCount: 1 });
    expect(applyLook(map, 'Lost Mine').style).toEqual({ biome: 'forest', seed: 'Lost Mine' });
    expect(applyLook({ ...map, style: { seed: 'Own' } }, 'Lost Mine').style.seed).toBe('Own');
    expect(applyLook(map, '')).toBe(map);
    expect(applyLook(map, 'x'.repeat(300)).style.seed).toHaveLength(100);
    expect(() => validateMap(applyLook(map, 'Lost Mine'))).not.toThrow();
  });
  it('furnishes the fallback templates with real objects and a style', () => {
    const tavern = buildRequestedMap({ template: 'tavern', partySize: 2, enemyCount: 2 });
    expect(tavern.style.biome).toBe('town');
    for (const tile of ['t', 'C', 'F', 'k', 'u']) expect(tavern.rows.join('')).toContain(tile);
    expect(tavern.rows.join('')).not.toContain('O');
    const road = buildRequestedMap({ template: 'road', partySize: 2, enemyCount: 2 });
    for (const tile of ['T', 'b', 'R', 'g']) expect(road.rows.join('')).toContain(tile);
    // The mill's grinding machinery is machinery, not a generic block that renders as a table.
    const mill = buildRequestedMap({ template: 'mill', partySize: 2, enemyCount: 2 });
    expect(mill.rows.join('').match(/M/g)).toHaveLength(4);
    expect(mill.rows.join('')).not.toContain('O');
  });
  it('does nothing for a normal narration response', async () => {
    expect(await saveMapRequest(null, 'event', 'unused')).toBeNull();
  });
});
