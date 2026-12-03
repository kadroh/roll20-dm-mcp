import { describe, it, expect } from 'vitest';
import { mkdtempSync, mkdirSync, readFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import sharp from 'sharp';
import { importAdventureMap, validateImportedWalls, confinedAsset } from '../scripts/adventure-map-import.mjs';

async function setup() {
  const base = resolve('.tmp-test-data'); mkdirSync(base, { recursive: true });
  const root = mkdtempSync(join(base, 'adventure-'));
  await sharp({ create: { width: 350, height: 350, channels: 3, background: '#665544' } }).png().toFile(join(root, 'art.png'));
  return { root, output: join(root, 'out'), manifest: { version: 1, id: 'sample', wallUnits: 'pixels-at-70px-per-cell', wallsReviewed: true,
    image: 'art.png', map: { version: 1, name: 'Imported room', feetPerCell: 5, rows: Array(5).fill('.....'), entry: { x: 0, y: 0 },
      spawns: [{ id: 'enemy', side: 'enemy', x: 2, y: 2, assetId: 'guard' }], landmarks: [] },
    walls: [{ x1: 0, y1: 0, x2: 350, y2: 0 }], assets: [{ id: 'guard', kind: 'token', file: 'art.png' }] } };
}
describe('premade adventure assets', () => {
  it('imports art, explicit walls, and assigned token images without network access', async () => {
    const { root, output, manifest } = await setup();
    expect(await importAdventureMap(manifest, root, output)).toMatchObject({ wallCount: 1, assetCount: 1 });
    expect(JSON.parse(readFileSync(join(output, 'placement-plan.json'), 'utf8')).tokens[0].assetId).toBe('guard');
    expect((await sharp(join(output, 'wall-review.png')).metadata()).width).toBe(350);
  });
  it('refuses unreviewed walls and missing assigned assets', async () => {
    const { root, output, manifest } = await setup();
    await expect(importAdventureMap({ ...manifest, wallsReviewed: false }, root, output)).rejects.toThrow('reviewed');
    await expect(importAdventureMap({ ...manifest, assets: [] }, root, output)).rejects.toThrow('missing asset');
  });
  it('rejects out-of-bounds and zero-length walls', () => {
    expect(() => validateImportedWalls([{ x1: 0, y1: 0, x2: 351, y2: 0 }], 5, 5)).toThrow();
    expect(() => validateImportedWalls([{ x1: 0, y1: 0, x2: 0, y2: 0 }], 5, 5)).toThrow();
  });
  it('confines reads to the selected asset directory', async () => {
    const { root } = await setup();
    expect(() => confinedAsset(root, '../../package.json')).toThrow('escapes');
  });
});
