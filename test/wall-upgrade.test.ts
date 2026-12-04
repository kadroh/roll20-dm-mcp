import { describe, it, expect, vi } from 'vitest';
import { upgradeWalls, planWallUpgrade } from '../scripts/wall-upgrade.mjs';
import { compileWalls, wallsFor } from '../scripts/map-visibility.mjs';
import { publishMap, TEST_CAMPAIGN, compiledWallStyle } from '../scripts/map-publisher.mjs';
import { Roll20Emulator } from './roll20-emulator.js';

const map = () => ({ version: 1, name: 'Mill', feetPerCell: 5, rows: ['.......', '.#####.', '.#fff#.', '.##+##.', '.......'],
  entry: { x: 0, y: 4 }, spawns: [{ id: 'hero', side: 'player', x: 0, y: 4 }], landmarks: [] });

// A page published before centerline walls: outline walls, no wallStyle in the record.
function legacyScene() {
  const emu = new Roll20Emulator(); emu.load(); const pageId = emu.createPage('Mill');
  const created = emu.relay<any[]>({ action: 'createWalls', pageId, walls: compileWalls(map(), 'outline') });
  const publication: any = { verified: true, pageId, fingerprint: 'f', wallIds: created.map(w => w.id) };
  const saves: any[] = [];
  const relay = vi.fn(async (command: any) => emu.relay(command));
  return { emu, pageId, publication, relay, saves,
    args: { map: map(), publication, relay, save: async (p: any) => { saves.push(structuredClone(p)); }, campaignId: async () => TEST_CAMPAIGN } };
}

describe('in-place wall upgrade', () => {
  it('replaces outline walls with centerline walls and records the new style', async () => {
    const { emu, pageId, publication, args } = legacyScene();
    const oldIds = [...publication.wallIds];
    const result = await upgradeWalls(args);
    expect(result.status).toBe('upgraded');
    expect(publication.wallStyle).toBe('centerline');
    expect(publication.fingerprintWallStyle).toBe('outline');
    expect(publication.pending).toBeUndefined();
    expect(publication.wallUpgrade).toBeUndefined();
    const live = emu.relay<any[]>({ action: 'getWalls', pageId, includePoints: true });
    expect(live.map(w => w.id).sort()).toEqual([...publication.wallIds].sort());
    expect(live.some(w => oldIds.includes(w.id))).toBe(false);
    expect(publication.wallIds).toHaveLength(compileWalls(map()).length);
    // The movement and combat checks now verify against the centerline walls.
    expect(wallsFor(map(), publication)).toEqual(compileWalls(map()));
  });
  it('creates the new walls before removing any old ones', async () => {
    const { relay, args } = legacyScene();
    await upgradeWalls(args);
    const actions = relay.mock.calls.map(([c]) => c.action);
    expect(actions.indexOf('createWalls')).toBeLessThan(actions.indexOf('removeObject'));
  });
  it('journals each write before sending it', async () => {
    const { saves, args } = legacyScene();
    await upgradeWalls(args);
    expect(saves[0].pending).toMatch(/create/);
    expect(saves[0].wallUpgrade.oldWallIds).toHaveLength(compileWalls(map(), 'outline').length);
    expect(saves[0].wallUpgrade.newWallIds).toBeUndefined(); // saved BEFORE the create call returned
    expect(saves.some(s => /remove/.test(s.pending ?? ''))).toBe(true);
  });
  it('dry run checks the live page but writes nothing', async () => {
    const { relay, saves, args } = legacyScene();
    const result = await upgradeWalls({ ...args, dryRun: true });
    expect(result).toMatchObject({ status: 'dry-run', from: 'outline', to: 'centerline' });
    expect(relay.mock.calls.every(([c]) => c.action === 'getWalls')).toBe(true);
    expect(saves).toHaveLength(0);
  });
  it('does nothing for a scene already on centerline walls', async () => {
    const { relay, args } = legacyScene();
    await upgradeWalls(args); relay.mockClear();
    expect((await upgradeWalls(args)).status).toBe('already-current');
    expect(relay).not.toHaveBeenCalled();
  });
  it('refuses when the live walls differ from the record', async () => {
    const { emu, pageId, args } = legacyScene();
    emu.relay({ action: 'removeObject', objectType: 'pathv2', objectId: args.publication.wallIds[0] });
    await expect(upgradeWalls(args)).rejects.toThrow();
    expect(args.publication.pending).toBeUndefined();
    expect(emu.relay<any[]>({ action: 'getWalls', pageId })).toHaveLength(args.publication.wallIds.length - 1);
  });
  it('refuses after an interrupted write instead of retrying it', async () => {
    const { relay, args } = legacyScene();
    args.publication.pending = 'wall upgrade: create centerline walls';
    await expect(upgradeWalls(args)).rejects.toThrow(/Uncertain/);
    expect(relay).not.toHaveBeenCalled();
  });
  it('resumes from a recorded creation and finishes the removal', async () => {
    const { emu, pageId, args } = legacyScene();
    const oldIds = [...args.publication.wallIds];
    const created = emu.relay<any[]>({ action: 'createWalls', pageId, walls: compileWalls(map()) });
    args.publication.wallUpgrade = { from: 'outline', oldWallIds: oldIds, newWallIds: created.map(w => w.id) };
    expect((await upgradeWalls(args)).status).toBe('upgraded');
    expect(emu.relay<any[]>({ action: 'getWalls', pageId }).map(w => w.id).sort()).toEqual(created.map(w => w.id).sort());
  });
  it('is restricted to the test campaign', async () => {
    const { relay, args } = legacyScene();
    await expect(upgradeWalls({ ...args, campaignId: async () => '999' })).rejects.toThrow(/AI DM Test 1/);
    expect(relay).not.toHaveBeenCalled();
  });
  it('reports the plan', () => {
    expect(planWallUpgrade(map(), { wallIds: [1, 2] })).toMatchObject({ from: 'outline', to: 'centerline', oldCount: 2, needed: true });
    expect(planWallUpgrade(map(), { wallStyle: 'centerline', wallIds: [] }).needed).toBe(false);
  });
});

describe('an upgraded publication re-run through the publisher', () => {
  it('still matches its original fingerprint and verifies the centerline walls', async () => {
    const pages: any[] = []; const journal: any = {};
    const emu = new Roll20Emulator(); emu.load();
    const adapter: any = {
      campaignId: async () => TEST_CAMPAIGN, checkVisibilitySupport: async () => {}, configureFog: async () => {},
      createWalls: async (pageId: string, walls: any[]) => emu.relay({ action: 'createWalls', pageId, walls }),
      verifyVisibility: vi.fn(async () => {}), uploadMarker: async () => 'https://files.d20.io/images/4/m/original.png', verifyMarker: async () => {},
      listPages: async () => pages, checkUpload: async () => {}, upload: async () => 'https://files.d20.io/images/1/a/original.png',
      createPage: async (page: any) => { const id = emu.createPage(page.name); pages.push({ id, name: page.name }); return id; },
      configure: async () => {}, place: async () => ({ id: 'g1' }), verify: async () => {},
    };
    const m = map(); const image = Buffer.from('art');
    // Publish as a legacy (outline) page: simulate a journal from before wallStyle existed.
    journal.wallStyle = undefined;
    await publishMap({ map: m, image, journal, save: async () => {}, adapter, importedWalls: undefined });
    journal.wallStyle = undefined; journal.fingerprintWallStyle = undefined;
    // That page was built with centerline walls by the new publisher; rebuild it as outline for the test.
    const live = emu.relay<any[]>({ action: 'getWalls', pageId: journal.pageId });
    for (const w of live) emu.relay({ action: 'removeObject', objectType: 'pathv2', objectId: w.id });
    journal.wallIds = emu.relay<any[]>({ action: 'createWalls', pageId: journal.pageId, walls: compileWalls(m, 'outline') }).map(w => w.id);
    const { createHash } = await import('node:crypto');
    journal.fingerprint = createHash('sha256').update(JSON.stringify({ map: m, walls: compileWalls(m, 'outline'), assetHashes: {} })).update(image).digest('hex');
    journal.pageName = `AI Map - ${m.name} - ${journal.fingerprint.slice(0, 8)}`;
    pages[0].name = journal.pageName;

    await upgradeWalls({ map: m, publication: journal, save: async () => {}, relay: async (c: any) => emu.relay(c), campaignId: async () => TEST_CAMPAIGN });
    adapter.verifyVisibility.mockClear();
    await expect(publishMap({ map: m, image, journal, save: async () => {}, adapter, importedWalls: undefined })).resolves.toBeDefined();
    expect(adapter.verifyVisibility.mock.calls[0][1]).toEqual(compileWalls(m));
  });
});

// Live, the first new-adventure opening (2026-12-04): a scene bundle arrives with its walls compiled
// (visibility-plan.json, centerline), the publisher recorded no wallStyle for them, and the page switch
// re-derived outline walls, counted a different number and refused the page.
describe('a scene bundle published with compiled walls', () => {
  const publishWith = async (importedWalls: any[]) => {
    const pages: any[] = []; const journal: any = {};
    const emu = new Roll20Emulator(); emu.load();
    const adapter: any = {
      campaignId: async () => TEST_CAMPAIGN, checkVisibilitySupport: async () => {}, configureFog: async () => {},
      createWalls: async (pageId: string, walls: any[]) => emu.relay({ action: 'createWalls', pageId, walls }),
      verifyVisibility: async () => {}, uploadMarker: async () => 'https://files.d20.io/images/4/m/original.png', verifyMarker: async () => {},
      listPages: async () => pages, checkUpload: async () => {}, upload: async () => 'https://files.d20.io/images/1/a/original.png',
      createPage: async (page: any) => { const id = emu.createPage(page.name); pages.push({ id, name: page.name }); return id; },
      configure: async () => {}, place: async () => ({ id: 'g1' }), verify: async () => {},
    };
    await publishMap({ map: map(), image: Buffer.from('art'), journal, save: async () => {}, adapter, importedWalls });
    return journal;
  };

  it('records the style the walls were compiled in, so the page switch re-derives the same walls', async () => {
    const m = map();
    const journal = await publishWith(compileWalls(m));
    expect(journal.wallStyle).toBe('centerline');
    expect(wallsFor(m, journal)).toEqual(compileWalls(m));
    expect(compiledWallStyle(m, compileWalls(m, 'outline'))).toBe('outline');
  });

  it('records no style for walls that match none (an imported adventure map)', async () => {
    const journal = await publishWith([{ x1: 0, y1: 0, x2: 70, y2: 0 }]);
    expect(journal.wallStyle).toBeUndefined();
  });
});
