import { describe, it, expect } from 'vitest';
import { mkdtempSync, writeFileSync, copyFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import sharp from 'sharp';
import { renderMapArt, renderPlayerMap, loadArtTextures, TEXTURE_DIR, TEXTURE_KEYS } from '../scripts/map-art.mjs';
import { renderMap } from '../scripts/map-builder.mjs';

// Every tile type, so each drawing path runs.
const map = {
  version: 1, name: 'Art test', feetPerCell: 5,
  rows: [
    '.....~~....',
    '.###H#~~.O.',
    '.#fOf#~~...',
    '.#fff#~~...',
    '.##+##=====',
    '..,,,.r~~h.',
    '.....rr~~..',
  ],
  entry: { x: 0, y: 0 },
  spawns: [{ id: 'hero', side: 'player', x: 0, y: 0 }, { id: 'thug', side: 'enemy', x: 3, y: 5 }],
  landmarks: [{ label: 'Table', x: 2, y: 2 }],
};

describe('map art', () => {
  const textures: any = loadArtTextures();

  it('loads every committed texture, each with a CC0 source in the manifest', () => {
    expect(textures).not.toBeNull();
    expect(Object.keys(textures).sort()).toEqual([...TEXTURE_KEYS].sort());
    const manifest = JSON.parse(readFileSync(join(TEXTURE_DIR, 'manifest.json'), 'utf8'));
    for (const key of TEXTURE_KEYS) {
      expect(manifest.textures[key].license).toBe('CC0-1.0');
      expect(manifest.textures[key].source).toMatch(/^https:\/\//);
    }
  });

  it('renders the same image for the same map, and a valid PNG of the right size', async () => {
    const first = await renderMapArt(map, { textures });
    expect(await renderMapArt(map, { textures })).toBe(first);
    const meta = await sharp(await sharp(Buffer.from(first)).png().toBuffer()).metadata();
    expect([meta.width, meta.height]).toEqual([11 * 70, 7 * 70]);
  });

  it('keeps spawn and landmark markers off the players\' image', async () => {
    const player = await renderMapArt(map, { textures });
    expect(player).not.toContain('<circle');
    expect(player).not.toContain('E2</text>');
    const gm = await renderMapArt(map, { textures, gm: true });
    expect(gm).toContain('E2</text>');
    expect(gm).toContain('1</text>');
  });

  it('refuses an invalid map and incomplete textures', async () => {
    await expect(renderMapArt({ ...map, rows: ['xx'] }, { textures })).rejects.toThrow();
    await expect(renderMapArt(map, { textures: { grass: textures.grass } })).rejects.toThrow('every texture');
  });

  it('returns null when a texture or the manifest is missing, so the flat renderer is used', () => {
    const dir = mkdtempSync(join(tmpdir(), 'map-art-'));
    expect(loadArtTextures(dir)).toBeNull();
    const manifest = JSON.parse(readFileSync(join(TEXTURE_DIR, 'manifest.json'), 'utf8'));
    writeFileSync(join(dir, 'manifest.json'), JSON.stringify(manifest));
    for (const key of TEXTURE_KEYS.slice(1)) copyFileSync(join(TEXTURE_DIR, manifest.textures[key].file), join(dir, manifest.textures[key].file));
    expect(loadArtTextures(dir)).toBeNull();
    writeFileSync(join(dir, 'manifest.json'), JSON.stringify({ textures: { ...manifest.textures, grass: { file: '../escape.jpg' } } }));
    expect(loadArtTextures(dir)).toBeNull();
  });

  it('renderPlayerMap uses the art when textures exist', async () => {
    const svg = await renderPlayerMap(map);
    expect(svg).toContain('<pattern id="t-grass"');
    expect(svg).not.toBe(renderMap(map));
  });
});
