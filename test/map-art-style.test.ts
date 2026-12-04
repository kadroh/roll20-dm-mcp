import { describe, it, expect } from 'vitest';
import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import sharp from 'sharp';
import { renderMapArt, loadArtTextures, loadPropPack } from '../scripts/map-art.mjs';
import { resolveStyle, BIOMES } from '../scripts/map-art-style.mjs';
import { buildProps, RULES } from '../scripts/build-fa-props.mjs';
import { STYLE_OPTIONS, terrain } from '../scripts/map-builder.mjs';

const textures: any = loadArtTextures();
const biomes: any = BIOMES;
// Entry and spawn on the first open "." of the bottom row, which every map here has.
const base = (rows: string[], style?: object) => {
  const y = rows.length - 1, x = rows[y].indexOf('.');
  return { version: 1, name: 'Style test', feetPerCell: 5, rows, entry: { x, y }, spawns: [{ id: 'hero', side: 'player', x, y }], landmarks: [], ...(style ? { style } : {}) };
};

// Every tile at least once: a room with furniture, and outdoor ground of every kind.
const everyTile = [
  '..........,,,cc',
  '.#######H###...',
  '.#LLf=+fBfuu#..',
  '.#ftt.fCCCfA#.T',
  '.#ftt.faaPfS#b.',
  '.#kxOfFfffYS#.R',
  '.###+########..',
  '.gsmnirr..W.KK.',
  '.ww~~llpp.E.V.G',
  '..h..O..OO..MM.',
];

describe('map style', () => {
  it('resolves a style from the biome, with explicit fields winning', () => {
    const winter = resolveStyle(base(['.....'], { biome: 'winter' }));
    expect([winter.ground, winter.walls, winter.treeShape]).toEqual(['snow', 'wood', 'bare']);
    const custom = resolveStyle(base(['.....'], { biome: 'winter', walls: 'marble', floor: 'tile', time: 'night' }));
    expect([custom.walls, custom.wallTexture, custom.floorTexture, custom.time]).toEqual(['marble', 'marble', 'tiles', 'night']);
    expect(resolveStyle(base(['.....'])).biome).toBe('temperate');
    expect(resolveStyle(base(['.....'], { wealth: 'rich' })).floor).toBe('darkwood');
    for (const biome of STYLE_OPTIONS.biome) expect(biomes[biome]).toBeTruthy();
  });

  it('gives each adventure its own look: one seed always the same, different seeds differ', () => {
    const look = (seed: string) => { const s = resolveStyle(base(['.....'], { seed })); return JSON.stringify([s.woodTone, s.accent, s.cast, s.treeColors]); };
    expect(look('Lost Mine of Phandelver')).toBe(look('Lost Mine of Phandelver'));
    const looks = new Set(['Lost Mine', 'Curse of Strahd', 'Rime', 'Tomb', 'Witchlight', 'Storm King', 'Dragon Heist', 'Avernus'].map(look));
    expect(looks.size).toBeGreaterThan(5);
    // The look ignores the map: two maps of one adventure match.
    const a = resolveStyle({ ...base(['.....'], { seed: 'X' }), name: 'Inn' }), b = resolveStyle({ ...base(['.....'], { seed: 'X' }), name: 'Road' });
    expect(a.woodTone + a.accent).toBe(b.woodTone + b.accent);
  });

  it('draws every tile in every biome without a pack, the same each time', async () => {
    expect(new Set(everyTile.join(''))).toEqual(new Set(Object.keys(terrain)));
    for (const biome of ['temperate', 'winter', 'cave', 'desert']) {
      const map = base(everyTile, { biome, time: biome === 'cave' ? 'night' : 'day' });
      const svg = await renderMapArt(map, { textures });
      expect(await renderMapArt(map, { textures })).toBe(svg);
      expect(svg).toContain(`url(#t-${biomes[biome].ground})`);
      // No broken numbers or missing values in any attribute (base64 image data aside).
      expect(svg).not.toMatch(/ (?!href=)[\w-]+="[^"]*(NaN|undefined|Infinity)/);
      expect(svg).not.toMatch(/url\(#undefined\)/);
    }
  }, 30000);

  it('paints "." inside a floored room as floor, but leaves a cave\'s ground natural', async () => {
    const room = ['#######', '#ff.ff#', '#ff.ff#', '###+###', '.......'];
    const svg = await renderMapArt(base(room), { textures });
    const floor = /<g fill="url\(#t-floor\)" shape-rendering="crispEdges">(.*?)<\/g>/.exec(svg)?.[1] ?? '';
    expect(floor).toContain('<rect x="210" y="70" ');
    expect(floor).not.toContain('y="280"');
    const cave = await renderMapArt(base(['#######', '#.....#', '#.....#', '#######', '.......'], { biome: 'cave' }), { textures });
    expect(cave).not.toContain('<g fill="url(#t-flagstone)" shape-rendering="crispEdges">');
  });
});

describe('prop placement', () => {
  const makePack = async (props: object) => {
    const dir = mkdtempSync(join(tmpdir(), 'map-style-'));
    mkdirSync(join(dir, 'pack'));
    const png = await sharp({ create: { width: 40, height: 40, channels: 4, background: { r: 200, g: 0, b: 0, alpha: 1 } } }).png().toBuffer();
    for (const name of ['palm', 'oak', 'crate', 'chair', 'table']) writeFileSync(join(dir, 'pack', `${name}.png`), Buffer.concat([png, Buffer.from(name)]));
    writeFileSync(join(dir, 'props.json'), JSON.stringify({ props }));
    return loadPropPack(dir) as any;
  };
  const href = (props: any, kind: string) => props[kind][0].href;

  it('uses art tagged for a biome only there, and the drawn shape where a kind has no art for the biome', async () => {
    const props = await makePack({ tree: [{ file: 'pack/palm.png', biomes: ['desert'] }] });
    const rows = ['.....', '..T..', '.....', '.....', '.....'];
    expect(await renderMapArt(base(rows, { biome: 'desert' }), { textures, props })).toContain(href(props, 'tree'));
    const temperate = await renderMapArt(base(rows), { textures, props });
    expect(temperate).not.toContain(href(props, 'tree'));
    expect(temperate).toContain('<circle');
  });

  it('fits the drawing inside the art, not the file, to the square', async () => {
    const props = await makePack({ crate: [{ file: 'pack/crate.png', box: [0.25, 0.25, 0.5, 0.5] }] });
    const svg = await renderMapArt(base(['#####', '#fff#', '#fxf#', '#fff#', '##+##', '.....']), { textures, props });
    const image = new RegExp(`<image href="${href(props, 'crate').replace(/[+/]/g, '\\$&')}" x="[\\d.-]+" y="[\\d.-]+" width="([\\d.]+)"`).exec(svg);
    // The drawing is half the file, so the file is drawn about twice the crate's 0.75-0.82 squares.
    expect(Number(image?.[1])).toBeGreaterThan(100);
    expect(Number(image?.[1])).toBeLessThan(118);
  });

  it('sets chairs on free floor round tables, facing them, and none outdoors', async () => {
    const props = await makePack({ chair: ['pack/chair.png'], table: [{ file: 'pack/table.png', size: [2, 1] }] });
    const room = ['########', '#ffffff#', '#fttfff#', '#ffffff#', '###+####', '........'];
    const svg = await renderMapArt(base(room, { wealth: 'rich' }), { textures, props });
    const chairs = svg.split(href(props, 'chair')).length - 1;
    expect(chairs).toBeGreaterThan(0);
    expect(chairs).toBeLessThanOrEqual(6);
    expect(svg).toMatch(/rotate\((0|90|180|270)\.0 /);
    const drawn = await renderMapArt(base(room, { wealth: 'rich' }), { textures });
    expect(drawn).toMatch(/<g transform="rotate\((0|90|180|270) /);
  });
});

describe('Forgotten Adventures mapping', () => {
  it('picks files per rule, reads footprints and tags biome, walls and wood tone', () => {
    const root = 'fa-core/Part/FA_Assets';
    const files = [
      `${root}/!Core_Settlements/Furniture/Tables/Rectangle_Tables/Table_Rectangle_Wood_Dark_A_2x1.png`,
      `${root}/!Core_Settlements/Furniture/Tables/Rectangle_Tables/Table_Rectangle_Wood_Dark_A_9x9.png`,
      `${root}/Woodlands/!Wilderness/Flora/Trees/Tree_Red_A1_6x6.png`,
      `${root}/Woodlands/!Wilderness/Flora/Trees/Tree_Green_A1_6x6.png`,
      `${root}/!Core_Settlements/Structures/Building/Pillars/Wood/Pillar_Wood_Light_A1_1x1.png`,
      `${root}/!Core_Settlements/Burial_and_Graves/Tombstones/Tombstone_Stone_Earthy_Broken_C_1x1.png`,
    ];
    const props: any = buildProps(files);
    expect(props.table).toEqual([{ file: files[0], size: [2, 1], tone: 'Dark' }]);
    expect(props.tree).toEqual([{ file: files[3], size: [6, 6] }, { file: files[2], size: [6, 6], biomes: ['autumn'] }]);
    expect(props.pillar).toEqual([{ file: files[4], size: [1, 1], walls: ['wood'], tone: 'Light' }]);
    expect(props.gravestone).toBeUndefined();
    for (const [, , pattern] of RULES) expect(pattern).toBeInstanceOf(RegExp);
  });
});
