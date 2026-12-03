import { describe, it, expect } from 'vitest';
import { buildRequestedMap, saveMapRequest } from '../scripts/dm-map-requests.mjs';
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
  it('does nothing for a normal narration response', async () => {
    expect(await saveMapRequest(null, 'event', 'unused')).toBeNull();
  });
});
