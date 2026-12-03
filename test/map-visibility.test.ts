import { describe, it, expect } from 'vitest';
import { compileWalls, fogSettings, verifyFog, verifyWalls } from '../scripts/map-visibility.mjs';
import { Roll20Emulator } from './roll20-emulator.js';
const map = () => ({ version: 1, name: 'Room', feetPerCell: 5, rows: ['.....', '.###.', '.#f#.', '.#+#.', '.....'], entry: { x: 0, y: 0 }, spawns: [{ id: 'hero', side: 'player', x: 0, y: 0 }], landmarks: [] });
describe('generated lighting walls', () => {
  it('leaves the doorway open and joins long edges', () => {
    const walls = compileWalls(map());
    expect(walls).toContainEqual({ x1: 70, y1: 70, x2: 280, y2: 70 });
    expect(walls.some(w => w.y1 === 280 && w.y2 === 280 && w.x1 < 175 && w.x2 > 175)).toBe(false);
    expect(walls.some(w => w.y1 === 210 && w.y2 === 210 && w.x1 < 175 && w.x2 > 175)).toBe(false);
  });
  it('does not treat water or low furniture as opaque walls', () => {
    const room = map(); room.rows = ['.....', '..~..', '..O..', '.....', '.....'];
    expect(compileWalls(room)).toEqual([]);
  });
  it('round-trips exact geometry through the real relay', () => {
    const emu = new Roll20Emulator(); emu.load(); const pageId = emu.createPage('Room');
    const walls = compileWalls(map());
    const created = emu.relay<any[]>({ action: 'createWalls', pageId, walls });
    const actual = emu.relay<any[]>({ action: 'getWalls', pageId, includePoints: true });
    expect(() => verifyWalls(actual, created.map(w => w.id), walls)).not.toThrow();
    actual[0].points[0][0]++;
    expect(() => verifyWalls(actual, created.map(w => w.id), walls)).toThrow();
  });
  it('sets and reads lighting through the real relay', () => {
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
