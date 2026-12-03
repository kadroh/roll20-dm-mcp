import { describe, it, expect, vi } from 'vitest';
import { planNpcMove, executeNpcMove } from '../scripts/dm-movement.mjs';
import { compileWalls } from '../scripts/map-visibility.mjs';

function fixture() {
  const map = { version: 1, name: 'Inn', feetPerCell: 5, rows: ['#####','#fff#','#fOf#','#fff#','##+##'], entry: { x: 2, y: 4 },
    spawns: [{ id: 'npc', side: 'npc', x: 1, y: 1 }, { id: 'hero', side: 'player', x: 3, y: 3 }], landmarks: [] };
  const walls = compileWalls(map).map((w, i) => ({ id: String(i), barrierType: 'wall', points: [[w.x1, w.y1], [w.x2, w.y2]] }));
  const publication = { verified: true, pageId: 'p', wallStyle: 'centerline', wallIds: walls.map(w => w.id), stagedTokens: { npc: 'n', hero: 'h' } };
  const tokens: any = { n: { layer: 'objects', left: 105, top: 105, width: 70, height: 70 }, h: { layer: 'objects', left: 245, top: 245, width: 70, height: 70 } };
  const scene = { available: true, pageId: 'p', actors: [{ actor: 'npc', x: 1, y: 1 }, { actor: 'hero', x: 3, y: 3 }] };
  return { state: { map, publication, tokens, walls, campaign: { playerpageid: 'p' } as any }, scene, request: { actor: 'npc', path: [{ x: 2, y: 1 }] } };
}

describe('NPC path validation', () => {
  it('permits a cardinal clear path with verified wall geometry', () => {
    const f = fixture(); expect(planNpcMove(f.request, f.scene, f.state).after).toEqual({ left: 175, top: 105 });
  });
  it.each(['controlledby', 'represents', 'lockMovement'])('rejects protected NPC field %s', key => {
    const f = fixture(); f.state.tokens.n[key] = 'player';
    expect(() => planNpcMove(f.request, f.scene, f.state)).toThrow();
  });
  it('rejects player tokens, stale positions, wrong pages, and combat', () => {
    const f = fixture();
    expect(() => planNpcMove({ ...f.request, actor: 'hero' }, f.scene, f.state)).toThrow();
    f.state.tokens.n.left += 70; expect(() => planNpcMove(f.request, f.scene, f.state)).toThrow(); f.state.tokens.n.left -= 70;
    f.state.campaign.playerpageid = 'other'; expect(() => planNpcMove(f.request, f.scene, f.state)).toThrow();
    f.state.campaign.playerpageid = 'p'; f.state.campaign.initiativepage = true;
    expect(() => planNpcMove(f.request, f.scene, f.state)).toThrow();
  });
  it.each([
    [{ x: 0, y: 1 }], [{ x: 2, y: 2 }], [{ x: 3, y: 1 }],
    [{ x: 2, y: 1 }, { x: 2, y: 2 }],
    [{ x: 2, y: 1 }, { x: 3, y: 1 }, { x: 3, y: 2 }, { x: 3, y: 3 }],
  ])('rejects blocked terrain, diagonals, skipped cells and occupied paths: %j', (...cells) => {
    const f = fixture(); expect(() => planNpcMove({ actor: 'npc', path: cells }, f.scene, f.state)).toThrow();
  });
  it('rejects changed walls, excessive movement, and enlarged tokens', () => {
    const f = fixture(); f.state.walls[0].points[0][0]++;
    expect(() => planNpcMove(f.request, f.scene, f.state)).toThrow();
    const g = fixture(); expect(() => planNpcMove({ actor: 'npc', path: Array(7).fill({ x: 2, y: 1 }) }, g.scene, g.state)).toThrow();
    g.state.tokens.n.width = 140; expect(() => planNpcMove(g.request, g.scene, g.state)).toThrow();
  });
});

describe('movement delivery', () => {
  it('writes only after the durable claim and verifies before reporting success', async () => {
    const f = fixture(), steps: string[] = [];
    const result = await executeNpcMove({ request: f.request, expectedScene: f.scene, readState: async () => f.state,
      claim: async () => { steps.push('claim'); }, write: async () => { steps.push('write'); },
      verify: async () => { steps.push('verify'); return { layer: 'objects', left: 175, top: 105 }; },
      finish: async () => { steps.push('finish'); } });
    expect(steps).toEqual(['claim', 'write', 'verify', 'finish']); expect(result.verified).toBe(true);
  });
  it('never repeats a claimed event or reports a mismatched write as successful', async () => {
    const f = fixture(), write = vi.fn(), finish = vi.fn();
    const base = { request: f.request, expectedScene: f.scene, readState: async () => f.state, write, finish,
      verify: async () => ({ layer: 'objects', left: 105, top: 105 }) };
    await expect(executeNpcMove({ ...base, claim: async () => { throw new Error('exists'); } })).rejects.toThrow();
    expect(write).not.toHaveBeenCalled();
    await expect(executeNpcMove({ ...base, claim: async () => {} })).rejects.toThrow('uncertain');
    expect(write).toHaveBeenCalledTimes(1); expect(finish).not.toHaveBeenCalled();
  });
});
