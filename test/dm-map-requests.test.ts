import { describe, it, expect } from 'vitest';
import { buildRequestedMap, saveMapRequest, applyLook } from '../scripts/dm-map-requests.mjs';
import { validateMap, renderMap, repairLayout } from '../scripts/map-builder.mjs';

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

// Live, the first new-adventure opening (2026-12-04): the DM put its "Waterwheel" landmark where no
// one could walk to, and the whole map was refused.
describe('repairing small slips in an AI-drawn layout', () => {
  // A river (~) cuts off the east bank; the entry is on the west bank (x 0-2 reachable).
  const layout = () => ({ version: 1, name: 'Alder Mill', feetPerCell: 5,
    rows: Array(5).fill('...~~~...'), entry: { x: 0, y: 0 },
    spawns: [{ id: 'hero', side: 'player', x: 1, y: 1 }, { id: 'hesta', side: 'npc', x: 6, y: 2 }],
    landmarks: [{ label: 'Waterwheel', x: 4, y: 1 }, { label: 'Far shed', x: 8, y: 3 }, { label: 'Well', x: 0, y: 3 }] });

  it('moves an unreachable landmark or spawn to the nearest reachable square, and drops a far landmark', () => {
    const map: any = layout();
    const changes = repairLayout(map);
    expect(map.landmarks).toEqual([{ label: 'Waterwheel', x: 2, y: 1 }, { label: 'Well', x: 0, y: 3 }]);
    expect(map.spawns[1]).toMatchObject({ id: 'hesta', x: 2, y: 2 });
    expect(changes).toEqual(expect.arrayContaining([expect.stringMatching(/moved landmark Waterwheel/), expect.stringMatching(/dropped landmark Far shed/), expect.stringMatching(/moved spawn hesta/)]));
    expect(() => validateMap(map)).not.toThrow();
  });

  it('makes buildRequestedMap accept the layout instead of refusing it', () => {
    expect(() => validateMap(layout())).toThrow(/Unreachable location|walkable/);
    const map = buildRequestedMap({ layout: layout() });
    expect(map.landmarks.map((l: any) => l.label)).toEqual(['Waterwheel', 'Well']);
  });

  it('leaves a valid layout untouched', () => {
    const map: any = { ...layout(), spawns: [{ id: 'hero', side: 'player', x: 1, y: 1 }], landmarks: [{ label: 'Well', x: 0, y: 3 }] };
    const before = JSON.stringify(map);
    expect(repairLayout(map)).toEqual([]);
    expect(JSON.stringify(map)).toBe(before);
  });

  it('does not stack two spawns on one square', () => {
    const map: any = layout();
    map.spawns.push({ id: 'sabe', side: 'enemy', x: 6, y: 1 });
    repairLayout(map);
    const cells = map.spawns.map((s: any) => `${s.x},${s.y}`);
    expect(new Set(cells).size).toBe(cells.length);
  });
});
