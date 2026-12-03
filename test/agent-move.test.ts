import { describe, it, expect } from 'vitest';
import { planAgentMove, AGENT_MAX_CELLS } from '../scripts/dm-movement.mjs';
import { compileWalls } from '../scripts/map-visibility.mjs';

// A room with a table (O) in the middle and a door (+) at the bottom; the bandit stands at (1,1).
function fixture() {
  const map = { version: 1, name: 'Inn', feetPerCell: 5, rows: ['#####', '#fff#', '#fOf#', '#fff#', '##+##', '.....'], entry: { x: 2, y: 5 },
    spawns: [{ id: 'hero', side: 'player', x: 3, y: 3 }], landmarks: [] };
  const walls = compileWalls(map).map((w, i) => ({ id: String(i), barrierType: 'wall', points: [[w.x1, w.y1], [w.x2, w.y2]] }));
  const publication = { verified: true, pageId: 'p', wallStyle: 'centerline', wallIds: walls.map(w => w.id), stagedTokens: {} };
  const tokens: any = {
    b: { name: 'Practice Bandit', layer: 'objects', left: 105, top: 105, width: 70, height: 70, represents: '' },
    h: { name: 'Test Hero', layer: 'objects', left: 245, top: 245, width: 70, height: 70, represents: 'c1' },
    g: { name: 'Hidden Ogre', layer: 'gmlayer', left: 175, top: 105, width: 70, height: 70 },
  };
  return { map, publication, tokens, walls, campaign: { playerpageid: 'p', turnorder: '[{"id":"b"}]' } as any, characters: { c1: { controlledby: 'player1' } } };
}
const cells = (...xy: number[][]) => xy.map(([x, y]) => ({ x, y }));

describe('move_npc planning (agent DM)', () => {
  it('moves an NPC by name along a clear path, in combat too', () => {
    const plan = planAgentMove({ token: 'practice bandit', path: cells([2, 1], [3, 1]) }, fixture());
    expect(plan).toMatchObject({ tokenId: 'b', after: { left: 245, top: 105 }, lastmove: '105,105,175,105' });
  });
  it('moves by token id', () => {
    expect(planAgentMove({ token: 'b', path: cells([1, 2]) }, fixture()).after).toEqual({ left: 105, top: 175 });
  });
  it('refuses walls, furniture, skipped cells and diagonal steps', () => {
    const s = fixture();
    expect(() => planAgentMove({ token: 'b', path: cells([1, 0]) }, s)).toThrow(/blocked terrain/);           // wall
    expect(() => planAgentMove({ token: 'b', path: cells([1, 2], [2, 2]) }, s)).toThrow(/blocked terrain/);  // table
    expect(() => planAgentMove({ token: 'b', path: cells([3, 1]) }, s)).toThrow(/skips cells/);
    expect(() => planAgentMove({ token: 'b', path: cells([2, 2]) }, s)).toThrow(/skips cells/);              // diagonal
  });
  it('refuses to end on or pass through an occupied cell', () => {
    const s = fixture(); s.tokens.b.left = 245; // bandit at (3,1); hero at (3,3)
    expect(() => planAgentMove({ token: 'b', path: cells([3, 2], [3, 3]) }, s)).toThrow(/occupied/);
  });
  it("refuses a player's token, whether it is controlled directly or through its sheet", () => {
    const s = fixture();
    expect(() => planAgentMove({ token: 'Test Hero', path: cells([3, 2]) }, s)).toThrow(/players move their own/);
    s.tokens.b.controlledby = 'player2';
    expect(() => planAgentMove({ token: 'b', path: cells([2, 1]) }, s)).toThrow(/players move their own/);
  });
  it('cannot see or move hidden tokens', () => {
    expect(() => planAgentMove({ token: 'Hidden Ogre', path: cells([3, 1]) }, fixture())).toThrow(/No visible token/);
  });
  it('refuses when the page walls differ from the published map', () => {
    const s = fixture(); s.walls[0].points[0][0] += 1;
    expect(() => planAgentMove({ token: 'b', path: cells([2, 1]) }, s)).toThrow(/did not verify/);
    const t = fixture(); t.walls.pop();
    expect(() => planAgentMove({ token: 'b', path: cells([2, 1]) }, t)).toThrow(/Walls changed/);
  });
  it('refuses another page, an unverified scene, ambiguous names and over-long paths', () => {
    const s = fixture(); s.campaign.playerpageid = 'other';
    expect(() => planAgentMove({ token: 'b', path: cells([2, 1]) }, s)).toThrow(/published scene/);
    const t = fixture(); t.tokens.x = { ...t.tokens.b, left: 245, top: 175 };
    expect(() => planAgentMove({ token: 'Practice Bandit', path: cells([2, 1]) }, t)).toThrow(/Several tokens/);
    const long = Array.from({ length: AGENT_MAX_CELLS + 1 }, () => ({ x: 2, y: 1 }));
    expect(() => planAgentMove({ token: 'b', path: long }, fixture())).toThrow(/path of 1-12/);
  });
  it('refuses locked or large tokens and tokens off the grid', () => {
    const s = fixture(); s.tokens.b.lockMovement = true;
    expect(() => planAgentMove({ token: 'b', path: cells([2, 1]) }, s)).toThrow(/locked or larger/);
    const t = fixture(); t.tokens.b.left = 110;
    expect(() => planAgentMove({ token: 'b', path: cells([2, 1]) }, t)).toThrow(/not centred/);
  });
});

import { provokedBy } from '../scripts/dm-movement.mjs';
describe('opportunity attacks', () => {
  const at = (x: number, y: number, extra: any = {}) => ({ layer: 'objects', left: x * 70 + 35, top: y * 70 + 35, ...extra });
  const tokens: any = { npc: at(5, 5), hero: at(6, 6, { controlledby: 'p1', name: 'Hero' }), ally: at(4, 5, { represents: 'c2', name: 'Ally' }),
    corpse: at(5, 6, { controlledby: 'p3', name: 'Corpse', statusmarkers: 'dead' }) };
  const characters = { c2: { controlledby: 'p2' } };
  const run = (cells: any[]) => provokedBy({ tokens, characters, tokenId: 'npc', start: { x: 5, y: 5 }, cells }).map((p: any) => p.name);
  it('names each player whose reach the move leaves, once', () => {
    expect(run([{ x: 5, y: 4 }, { x: 5, y: 3 }])).toEqual(['Hero', 'Ally']);
  });
  it('allows moving within reach, including diagonally around a player', () => {
    expect(run([{ x: 6, y: 5 }])).toEqual(['Ally']); // still next to Hero, but left Ally
    expect(run([{ x: 5, y: 4 }].slice(0, 0))).toEqual([]);
  });
  it('ignores dead players and NPCs', () => {
    expect(run([{ x: 5, y: 4 }, { x: 5, y: 3 }])).not.toContain('Corpse');
  });
});
