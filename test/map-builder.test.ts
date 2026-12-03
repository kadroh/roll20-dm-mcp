import { describe, it, expect } from 'vitest';
import { validateMap, renderMap, placementPlan } from '../scripts/map-builder.mjs';

const fixture = () => ({ version: 1, name: 'Mill', feetPerCell: 5,
  rows: ['.....', '.###.', '.#f#.', '.#+#.', '.....'], entry: { x: 0, y: 0 },
  spawns: [{ id: 'hero', side: 'player', x: 0, y: 1 }], landmarks: [{ label: 'Room', x: 2, y: 2 }] });
describe('offline battle-map builder', () => {
  it('finds a route through a doorway and produces centered token coordinates', () => {
    expect(validateMap(fixture()).warnings).toEqual([]);
    expect(placementPlan(fixture()).tokens[0]).toMatchObject({ left: 35, top: 105, width: 70 });
  });
  it('rejects a sealed room', () => {
    const map = fixture(); map.rows[3] = '.###.';
    expect(() => validateMap(map)).toThrow('Unreachable');
  });
  it('rejects terrain errors and uneven rows', () => {
    const map = fixture(); map.rows[0] = '..?..';
    expect(() => validateMap(map)).toThrow('Invalid terrain');
    map.rows[0] = '..'; expect(() => validateMap(map)).toThrow('uneven rows');
  });
  it('rejects blocked and overlapping spawns', () => {
    const map = fixture(); map.spawns[0].x = 1;
    expect(() => validateMap(map)).toThrow('walkable');
    map.spawns[0].x = 0; map.spawns.push({ ...map.spawns[0], id: 'second' });
    expect(() => validateMap(map)).toThrow('Overlapping');
  });
  it('does not connect rooms by diagonal corners', () => {
    const map = fixture(); map.rows = ['.....', '.###.', '.#f#.', '.##..', '.....'];
    expect(() => validateMap(map)).toThrow('Unreachable');
  });
  it('keeps GM markers out of the player background', () => {
    expect(renderMap(fixture())).not.toContain('<circle');
    expect(renderMap(fixture(), { gm: true })).toContain('P1</text>');
    expect(renderMap(fixture())).not.toContain('P1');
  });
  it('does not embed untrusted names or labels as markup', () => {
    const map = fixture(); map.name = '<script>bad</script>'; map.landmarks[0].label = '<script>bad</script>';
    expect(renderMap(map, { gm: true })).not.toContain('<script>');
  });
  it('rejects out-of-bounds locations', () => {
    const map = fixture(); map.spawns[0].x = 5;
    expect(() => validateMap(map)).toThrow('walkable');
  });
});
