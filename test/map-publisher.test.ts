import { describe, it, expect, vi } from 'vitest';
import { publishMap, TEST_CAMPAIGN } from '../scripts/map-publisher.mjs';

function setup() {
  const pages: any[] = [];
  const journal: any = {};
  const adapter = {
    campaignId: vi.fn(async () => TEST_CAMPAIGN),
    checkVisibilitySupport: vi.fn(async () => {}),
    configureFog: vi.fn(async () => {}),
    createWalls: vi.fn(async () => []),
    verifyVisibility: vi.fn(async () => {}),
    uploadMarker: vi.fn(async () => 'https://files.d20.io/images/456/abc/original.png'),
    verifyMarker: vi.fn(async () => {}),
    listPages: vi.fn(async () => pages),
    checkUpload: vi.fn(async () => {}),
    upload: vi.fn(async () => 'https://files.d20.io/images/123/abc/original.png'),
    createPage: vi.fn(async (page: any) => { pages.push({ id: 'page-1', name: page.name }); return 'page-1'; }),
    configure: vi.fn(async () => {}),
    place: vi.fn(async () => ({ id: 'graphic-1' })),
    verify: vi.fn(async () => {}),
  };
  const map = { version: 1, name: 'Test', feetPerCell: 5, rows: Array(5).fill('.....'),
    entry: { x: 0, y: 0 }, spawns: [{ id: 'hero', side: 'player', x: 1, y: 1 }], landmarks: [] };
  const save = vi.fn(async () => {});
  return { map, image: Buffer.from('fixture bytes'), journal, save, adapter };
}
describe('controlled map publication', () => {
  it('requires the updated visibility bridge before writing anything', async () => {
    const args = setup(); args.adapter.checkVisibilitySupport.mockRejectedValue(new Error('old relay'));
    await expect(publishMap(args)).rejects.toThrow('old relay');
    expect(args.adapter.upload).not.toHaveBeenCalled();
  });
  it('places encounter markers only on the GM layer', async () => {
    const args = setup(); await publishMap(args);
    const marker = args.adapter.place.mock.calls[1][0];
    expect(marker.layer).toBe('gmlayer');
    expect(marker).not.toHaveProperty('controlledby');
    expect(args.adapter.verifyVisibility).toHaveBeenCalled();
  });
  it('stops before staging tokens when fog verification fails', async () => {
    const args = setup(); args.adapter.verifyVisibility.mockRejectedValue(new Error('fog mismatch'));
    await expect(publishMap(args)).rejects.toThrow('fog mismatch');
    expect(args.adapter.uploadMarker).not.toHaveBeenCalled();
    expect(args.journal.verified).toBeFalsy();
  });
  it('publishes once, then only verifies on repeated runs', async () => {
    const args = setup();
    await publishMap(args); await publishMap(args);
    expect(args.adapter.upload).toHaveBeenCalledTimes(1);
    expect(args.adapter.createPage).toHaveBeenCalledTimes(1);
    expect(args.adapter.place).toHaveBeenCalledTimes(2);
    expect(args.adapter.verify).toHaveBeenCalledTimes(2);
    expect(args.journal.verified).toBe(true);
  });
  it('refuses a different campaign before any writes', async () => {
    const args = setup(); args.adapter.campaignId.mockResolvedValue('other');
    await expect(publishMap(args)).rejects.toThrow('restricted');
    expect(args.adapter.upload).not.toHaveBeenCalled();
  });
  it('does not create a page without upload credentials', async () => {
    const args = setup(); args.adapter.checkUpload.mockRejectedValue(new Error('missing credentials'));
    await expect(publishMap(args)).rejects.toThrow('missing credentials');
    expect(args.adapter.createPage).not.toHaveBeenCalled();
  });
  it('records an uncertain placement and refuses to retry it', async () => {
    const args = setup(); args.adapter.place.mockRejectedValue(new Error('timeout'));
    await expect(publishMap(args)).rejects.toThrow('timeout');
    expect(args.journal.pending).toBe('background placement');
    await expect(publishMap(args)).rejects.toThrow('Uncertain');
    expect(args.adapter.place).toHaveBeenCalledTimes(1);
  });
  it('refuses changed input instead of overwriting a previous map', async () => {
    const args = setup(); await publishMap(args); args.map.name = 'Changed';
    await expect(publishMap(args)).rejects.toThrow('does not match');
    expect(args.adapter.createPage).toHaveBeenCalledTimes(1);
  });
  it('stops when the campaign changes between steps', async () => {
    const args = setup(); args.adapter.campaignId.mockResolvedValueOnce(TEST_CAMPAIGN).mockResolvedValue('other');
    await expect(publishMap(args)).rejects.toThrow('Campaign changed');
    expect(args.adapter.upload).not.toHaveBeenCalled();
  });
  it('never reports verified when readback fails and retries reads only', async () => {
    const args = setup(); args.adapter.verify.mockRejectedValueOnce(new Error('readback failed'));
    await expect(publishMap(args)).rejects.toThrow('readback failed');
    expect(args.journal.verified).toBeFalsy();
    await publishMap(args);
    expect(args.adapter.place).toHaveBeenCalledTimes(2);
    expect(args.journal.verified).toBe(true);
  });
  it('persists pending state before attempting a write', async () => {
    const args = setup();
    args.save.mockImplementation(async () => { if (args.journal.pending) throw new Error('disk failure'); });
    await expect(publishMap(args)).rejects.toThrow('disk failure');
    expect(args.adapter.upload).not.toHaveBeenCalled();
  });
});

describe('lighting wall style', () => {
  const building = (args: any) => {
    args.map.rows = ['.....', '.....', '.###.', '.#f#.', '.###.'];
    args.adapter.createWalls.mockImplementation(async (_page: string, walls: any[]) => walls.map((_w: any, i: number) => ({ id: `w${i}` })));
    return args;
  };
  it('records centerline walls on a new publication', async () => {
    const args = building(setup()); await publishMap(args);
    expect(args.journal.wallStyle).toBe('centerline');
    const sent = args.adapter.createWalls.mock.calls[0][1];
    expect(sent.every((w: any) => [w.x1, w.y1, w.x2, w.y2].some(v => v % 70 === 35))).toBe(true);
  });
  it('resumes an older publication with the outline walls it was fingerprinted with', async () => {
    const first = building(setup()); first.journal.wallStyle = undefined;
    const { compileWalls } = await import('../scripts/map-visibility.mjs');
    const { createHash } = await import('node:crypto');
    const walls = compileWalls(first.map, 'outline');
    first.journal.fingerprint = createHash('sha256').update(JSON.stringify({ map: first.map, walls, assetHashes: {} })).update(first.image).digest('hex');
    first.journal.campaignId = TEST_CAMPAIGN;
    await publishMap(first);
    expect(first.journal.wallStyle).toBe('outline');
    expect(first.adapter.createWalls.mock.calls[0][1]).toEqual(walls);
  });
});

describe('enemy stat blocks at publication', () => {
  it('writes each profiled enemy its stat block once, and leaves players alone', async () => {
    const args: any = setup();
    args.map.spawns.push({ id: 'enemy-1', side: 'enemy', opponentProfile: 'guard', x: 3, y: 3 });
    let n = 0; args.adapter.place = vi.fn(async () => ({ id: `graphic-${++n}` }));
    args.adapter.writeStats = vi.fn(async () => {});
    await publishMap(args); await publishMap(args);
    expect(args.adapter.writeStats).toHaveBeenCalledTimes(1);
    const [pageId, tokenId, stats] = args.adapter.writeStats.mock.calls[0];
    expect(pageId).toBe('page-1');
    expect(tokenId).toBe(args.journal.stagedTokens['enemy-1']);
    expect(stats).toMatchObject({ name: 'Guard', hp: 16, ac: 15, attacks: [{ bonus: 4, damage: '1d8+2' }] });
    expect(args.journal.statsWritten).toEqual({ 'enemy-1': 'Guard' });
  });
  it('leaves the stats step pending when the write fails, so a rerun repeats it', async () => {
    const args: any = setup();
    args.map.spawns.push({ id: 'enemy-1', side: 'enemy', opponentProfile: 'archer', x: 3, y: 3 });
    args.adapter.writeStats = vi.fn(async () => { throw new Error('Enemy stats did not verify'); });
    await expect(publishMap(args)).rejects.toThrow('did not verify');
    expect(args.journal.pending).toBe('stats enemy-1');
    expect(args.journal.verified).toBeFalsy();
  });
});
