import { describe, it, expect } from 'vitest';
import { mkdtempSync, writeFileSync, copyFileSync, readFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import sharp from 'sharp';
import { renderMapArt, renderPlayerMap, loadArtTextures, loadPropPack, TEXTURE_DIR, TEXTURE_KEYS } from '../scripts/map-art.mjs';
import { renderMap } from '../scripts/map-builder.mjs';
import { draftProps } from '../scripts/draft-props.mjs';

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
    expect(player).not.toContain('stroke="white" stroke-width="2"/><text');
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

  it('loads a prop pack, skipping bad entries, and draws its art in place of the fallback shapes', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'map-props-'));
    mkdirSync(join(dir, 'pack'));
    const dot = await sharp({ create: { width: 8, height: 8, channels: 4, background: { r: 200, g: 0, b: 0, alpha: 1 } } }).png().toBuffer();
    for (const name of ['table.png', 'crate.png', 'tree.png', 'flower.png', 'notes.txt']) writeFileSync(join(dir, 'pack', name), dot);
    const fence = await sharp({ create: { width: 8, height: 8, channels: 4, background: { r: 0, g: 0, b: 200, alpha: 1 } } }).png().toBuffer();
    writeFileSync(join(dir, 'pack', 'fence.png'), fence);
    expect(loadPropPack(dir)).toBeNull();
    writeFileSync(join(dir, 'props.json'), JSON.stringify({ props: {
      table: [{ file: 'pack/table.png', size: [2, 1] }], crate: ['pack/crate.png', 'pack/missing.png', '../outside.png', 'pack/notes.txt'],
      tree: [{ file: 'pack/tree.png', size: [99, 1] }], 'decor-outdoor': ['pack/flower.png'], barricade: ['pack/fence.png'], unknown: ['pack/crate.png'],
    } }));
    const props: any = loadPropPack(dir);
    expect(Object.keys(props).sort()).toEqual(['barricade', 'crate', 'decor-outdoor', 'table', 'tree']);
    expect(props.crate).toHaveLength(1);
    expect(props.table[0].size).toEqual([2, 1]);
    expect(props.tree[0].size).toEqual([1, 1]);

    const plain = await renderMapArt(map, { textures });
    const withProps = await renderMapArt(map, { textures, props });
    expect(withProps).toContain(props.crate[0].href);
    expect(withProps).toContain(props.tree[0].href);
    expect(withProps).toContain(props.barricade[0].href);
    expect(plain).not.toContain(props.barricade[0].href);
    expect(withProps).not.toContain('fill="url(#t-boulder)"');
    expect(await renderMapArt(map, { textures, props })).toBe(withProps);
    expect(plain).not.toContain('data:image/png;base64,' + dot.toString('base64'));
    // The ground and walls are untouched by the pack: every texture pattern comes out identical.
    const patterns = (svg: string) => new Set(svg.match(/<pattern [^>]*>/g));
    const plainPatterns = patterns(plain);
    for (const p of patterns(withProps)) expect(plainPatterns.has(p)).toBe(true);
  });

  it('drafts props.json from file names, skipping look-alikes and reading footprints', () => {
    const names = ['Table_Wood_A1_2x1.png', 'Table_Leg_A.png', 'Barrel_A1.png', 'Barrel_Broken_A.png', 'Tree_Oak_A1.png', 'Tree_Stump_A.png', 'Flowers_A.png'];
    const props: any = draftProps(names.map(n => join('root', 'pack', n)), 'root');
    expect(props.table).toEqual([{ file: 'pack/Table_Wood_A1_2x1.png', size: [2, 1] }]);
    expect(props.barrel).toEqual([{ file: 'pack/Barrel_A1.png' }]);
    expect(props.tree).toEqual([{ file: 'pack/Tree_Oak_A1.png' }]);
    expect(props['decor-outdoor']).toEqual([{ file: 'pack/Flowers_A.png' }]);
    expect(props.rock).toBeUndefined();
  });
});
