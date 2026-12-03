import { describe, it, expect } from 'vitest';
import { compileWalls, wallsFor, publicationWallStyle, WALL_STYLE, fogSettings, verifyFog, verifyWalls } from '../scripts/map-visibility.mjs';
import { Roll20Emulator } from './roll20-emulator.js';
const map = () => ({ version: 1, name: 'Room', feetPerCell: 5, rows: ['.....', '.###.', '.#f#.', '.#+#.', '.....'], entry: { x: 0, y: 0 }, spawns: [{ id: 'hero', side: 'player', x: 0, y: 0 }], landmarks: [] });
const withRows = (rows: string[]) => ({ ...map(), rows, entry: { x: 0, y: rows.length - 1 }, spawns: [{ id: 'hero', side: 'player', x: 0, y: rows.length - 1 }] });
// Closed building: 5×4 walls around a 3×2 floor, open ground to the south.
const building = () => withRows(['.......', '.#####.', '.#fff#.', '.#fff#.', '.#####.', '.......', '.......']);
const centre = (x: number, y: number): [number, number] => [x * 70 + 35, y * 70 + 35];

type Wall = { x1: number; y1: number; x2: number; y2: number };
// Does the sight line a→b cross (or touch) any wall segment? Walls are axis-aligned.
function blocked(walls: Wall[], [ax, ay]: [number, number], [bx, by]: [number, number]) {
  return walls.some(w => {
    const d = (px: number, py: number, qx: number, qy: number, rx: number, ry: number) => (qx - px) * (ry - py) - (qy - py) * (rx - px);
    const d1 = d(w.x1, w.y1, w.x2, w.y2, ax, ay), d2 = d(w.x1, w.y1, w.x2, w.y2, bx, by);
    const d3 = d(ax, ay, bx, by, w.x1, w.y1), d4 = d(ax, ay, bx, by, w.x2, w.y2);
    return d1 * d2 <= 0 && d3 * d4 <= 0;
  });
}

describe('generated lighting walls (centerline)', () => {
  it('is the default style for new publications', () => {
    expect(WALL_STYLE).toBe('centerline');
    expect(compileWalls(building())).toEqual(compileWalls(building(), 'centerline'));
  });
  it('lets a viewer outside see the outer half of the wall art, but not the room behind it', () => {
    const walls = compileWalls(building()), viewer = centre(3, 6);
    expect(blocked(walls, viewer, [245, 340])).toBe(false); // outer half of the south wall tile (3,4)
    expect(blocked(walls, viewer, [245, 300])).toBe(true);  // inner half of the same tile
    expect(blocked(walls, viewer, centre(3, 3))).toBe(true); // the floor inside
  });
  it('lets a viewer inside see the inner half of the walls', () => {
    const walls = compileWalls(building()), viewer = centre(3, 2);
    expect(blocked(walls, viewer, [245, 300])).toBe(false); // inner half of the south wall
    expect(blocked(walls, viewer, [245, 340])).toBe(true);  // outer half
    expect(blocked(walls, viewer, centre(3, 6))).toBe(true); // outside
  });
  it('seals the corners against a diagonal view into the room', () => {
    const walls = compileWalls(building());
    expect(blocked(walls, centre(0, 0), [180, 170])).toBe(true);
    expect(blocked(walls, centre(6, 5), [300, 230])).toBe(true);
  });
  it('shows the outer side of a corner from outside (an L, not a +)', () => {
    const walls = compileWalls(building());
    expect(blocked(walls, centre(0, 0), [85, 85])).toBe(false);   // outer quarter of the NW corner tile
    expect(blocked(walls, centre(0, 3), [80, 90])).toBe(false);   // its outer quarter, seen from the west
    expect(blocked(walls, centre(3, 0), [90, 80])).toBe(false);   // and from the north
    expect(blocked(walls, centre(0, 0), [130, 130])).toBe(true);  // its inner quarter belongs to the room
    const crossed = compileWalls(building(), 'centerline-crossed');      // the + hid that quarter from both sides
    expect(blocked(crossed, centre(0, 3), [80, 90])).toBe(true);
    expect(blocked(crossed, centre(3, 0), [90, 80])).toBe(true);
  });
  it('keeps a doorway exactly one tile wide, even where the wall beside it runs vertically', () => {
    const walls = compileWalls(map()), viewer = centre(2, 4);
    expect(blocked(walls, viewer, centre(2, 2))).toBe(false);          // straight through the doorway
    expect(walls.some(w => w.y1 === 245 && w.y2 === 245 && w.x1 < 175 && w.x2 > 175)).toBe(false); // no wall across it
    expect(walls).toContainEqual({ x1: 105, y1: 245, x2: 140, y2: 245 }); // flanks sealed up to the door edges
    expect(walls).toContainEqual({ x1: 210, y1: 245, x2: 245, y2: 245 });
  });
  it('outlines a lone pillar so it still blocks sight', () => {
    const walls = compileWalls(withRows(['.....', '.....', '..#..', '.....', '.....']));
    expect(walls).toHaveLength(4);
    expect(blocked(walls, centre(0, 2), centre(4, 2))).toBe(true);
  });
  it('skips the rungs inside a thick wall band but keeps its ends and junctions', () => {
    const walls = compileWalls(withRows(['.........', '.#######.', '.#######.', '....#....', '.........']));
    const vertical = walls.filter(w => w.x1 === w.x2).map(w => w.x1).sort((a, b) => a - b);
    expect(vertical).toEqual([105, 315, 525]); // the two band ends and the junction with the wall below
    expect(walls.filter(w => w.y1 === w.y2).map(w => w.y1).sort((a, b) => a - b)).toEqual([105, 175]);
  });
  it('does not treat water or low furniture as opaque walls', () => {
    const room = map(); room.rows = ['.....', '..~..', '..O..', '.....', '.....'];
    expect(compileWalls(room)).toEqual([]);
  });
});

describe('legacy outline walls (publications made before 2026-12-03)', () => {
  it('still produces the original face-tracing geometry', () => {
    const walls = compileWalls(map(), 'outline');
    expect(walls).toContainEqual({ x1: 70, y1: 70, x2: 280, y2: 70 });
    expect(walls.some(w => w.y1 === 280 && w.y2 === 280 && w.x1 < 175 && w.x2 > 175)).toBe(false);
    expect(walls.some(w => w.y1 === 210 && w.y2 === 210 && w.x1 < 175 && w.x2 > 175)).toBe(false);
  });
  it('hides the wall art itself, which is the bug centerline walls fix', () => {
    expect(blocked(compileWalls(building(), 'outline'), centre(3, 6), [245, 340])).toBe(true);
  });
  it('is used for a publication that records no wall style', () => {
    expect(publicationWallStyle({})).toBe('outline');
    expect(publicationWallStyle({ wallStyle: 'centerline' })).toBe('centerline');
    expect(wallsFor(building(), { wallIds: [] })).toEqual(compileWalls(building(), 'outline'));
    expect(wallsFor(building(), { wallStyle: 'centerline' })).toEqual(compileWalls(building()));
  });
  it('keeps the crossed-corner geometry that was live for a few hours on 2026-12-03', () => {
    const walls = compileWalls(building(), 'centerline-crossed');
    expect(walls).toContainEqual({ x1: 70, y1: 105, x2: 420, y2: 105 }); // full-tile spans past the corner centres
    expect(publicationWallStyle({ wallStyle: 'centerline-crossed' })).toBe('centerline-crossed');
  });
  it('rejects an unknown style', () => {
    expect(() => compileWalls(map(), 'diagonal')).toThrow(/Unknown wall style/);
  });
});

describe('walls and lighting through the real relay', () => {
  it('round-trips exact geometry', () => {
    const emu = new Roll20Emulator(); emu.load(); const pageId = emu.createPage('Room');
    const walls = compileWalls(map());
    const created = emu.relay<any[]>({ action: 'createWalls', pageId, walls });
    const actual = emu.relay<any[]>({ action: 'getWalls', pageId, includePoints: true });
    expect(() => verifyWalls(actual, created.map(w => w.id), walls)).not.toThrow();
    actual[0].points[0][0]++;
    expect(() => verifyWalls(actual, created.map(w => w.id), walls)).toThrow();
  });
  it('sets and reads lighting', () => {
    const emu = new Roll20Emulator(); emu.load(); const pageId = emu.createPage('Room');
    emu.relay({ action: 'setPageProps', pageId, ...fogSettings });
    expect(() => verifyFog(emu.relay({ action: 'getPageVisibility', pageId }))).not.toThrow();
    expect(() => verifyFog({ ...fogSettings, daylight_mode_enabled: true })).toThrow();
  });
  it('rejects invalid settings before changing a page', () => {
    const emu = new Roll20Emulator(); emu.load(); const pageId = emu.createPage('Room');
    emu.relay({ action: 'setPageProps', pageId, ...fogSettings });
    expect(() => emu.relay({ action: 'setPageProps', pageId, daylight_mode_enabled: 'true', explorer_mode: 'invalid' })).toThrow('Expected boolean');
    expect(() => verifyFog(emu.relay({ action: 'getPageVisibility', pageId }))).not.toThrow();
  });
});
