import { describe, it, expect } from 'vitest';
import { publicScene } from '../scripts/dm-scene.mjs';

const map = { name: 'Inn', spawns: [{ id: 'hero', side: 'player' }, { id: 'woman', side: 'npc' }], landmarks: [] };
const publication = { verified: true, pageId: 'page', stagedTokens: { hero: 'h', woman: 'w' } };
describe('public live scene', () => {
  it('uses current positions and excludes secrets and unrelated graphics', () => {
    const result = publicScene(map, publication, { playerpageid: 'page' }, {
      h: { layer: 'objects', left: 105, top: 175, name: 'Hero', gmnotes: 'secret' },
      w: { layer: 'gmlayer', left: 35, top: 35 },
      other: { layer: 'objects', left: 35, top: 35, name: 'Hidden identity' },
    });
    expect(result.actors).toEqual([{ actor: 'hero', name: 'Hero', side: 'player', x: 1, y: 2 }]);
    expect(JSON.stringify(result)).not.toContain('secret');
    expect(JSON.stringify(result)).not.toContain('Hidden identity');
  });
  it('refuses a changed player page or unfinished publication', () => {
    expect(() => publicScene(map, publication, { playerpageid: 'other' }, {})).toThrow();
    expect(() => publicScene(map, { ...publication, pending: 'write' }, { playerpageid: 'page' }, {})).toThrow();
  });
  it('refuses invalid geometry rather than inventing positions', () => {
    expect(() => publicScene(map, publication, { playerpageid: 'page' }, { h: { layer: 'objects', left: NaN, top: 0 } })).toThrow();
  });
});
