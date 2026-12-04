import { describe, it, expect } from 'vitest';
import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import sharp from 'sharp';
import { renderMapArt, loadArtTextures, loadPropPack } from '../scripts/map-art.mjs';
import { resolveStyle, BIOMES } from '../scripts/map-art-style.mjs';
import { buildProps, RULES } from '../scripts/build-fa-props.mjs';
import { STYLE_OPTIONS, terrain } from '../scripts/map-builder.mjs';
import { machineVariant, MACHINE_VARIANTS } from '../scripts/map-art-objects.mjs';

const textures: any = loadArtTextures();
const biomes: any = BIOMES;
// Entry and spawn on the first open "." of the bottom row, which every map here has.
const base = (rows: string[], style?: object) => {
  const y = rows.length - 1, x = rows[y].indexOf('.');
  return { version: 1, name: 'Style test', feetPerCell: 5, rows, entry: { x, y }, spawns: [{ id: 'hero', side: 'player', x, y }], landmarks: [], ...(style ? { style } : {}) };
};

// A pack of plain test images, one file per name.
const makePack = async (props: object) => {
  const dir = mkdtempSync(join(tmpdir(), 'map-style-'));
  mkdirSync(join(dir, 'pack'));
  const png = await sharp({ create: { width: 40, height: 40, channels: 4, background: { r: 200, g: 0, b: 0, alpha: 1 } } }).png().toBuffer();
  for (const name of ['palm', 'oak', 'crate', 'chair', 'table', 'pillarA', 'pillarB', 'hammer', 'press']) writeFileSync(join(dir, 'pack', `${name}.png`), Buffer.concat([png, Buffer.from(name)]));
  writeFileSync(join(dir, 'props.json'), JSON.stringify({ props }));
  return loadPropPack(dir) as any;
};
const href = (props: any, kind: string) => props[kind][0].href;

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

describe('machinery and workshops', () => {
  // Each drawn machine has a colour no other one uses.
  const MARK: Record<string, string> = { millstone: 'stroke="#2a2a2a" stroke-width="2" opacity="0.55"', anvil: 'fill="#35596b"', bellows: 'fill="#6b4a2e"', loom: 'stroke="#ddd3bb"', press: 'fill="#4a2a3a"', winch: 'stroke="#b49a6a"' };
  const hall = (labels: [string, number, number][], name = 'Hall') => ({
    ...base(['#########', '#aaaaaaa#', '#aMMaaaa#', '#aMMaaaa#', '#aaaaaaa#', '####+####', '.........']),
    name, landmarks: labels.map(([label, x, y]) => ({ label, x, y })),
  });

  it('reads which machine a label or name means', () => {
    expect(['Grinding machinery', 'Trip-hammer', 'Bellows works', 'Weaving loom', 'Cider press', 'Rope winch'].map(machineVariant))
      .toEqual(['millstone', 'anvil', 'bellows', 'loom', 'press', 'winch']);
    expect(machineVariant('Dining hall')).toBeNull();
    expect(Object.keys(MARK).sort()).toEqual([...MACHINE_VARIANTS].sort());
  });

  it('draws the machine its nearest landmark names, else the map name, else a mill', async () => {
    const labels: Record<string, string> = { millstone: 'Grain mill', anvil: 'Anvil', bellows: 'Bellows', loom: 'Loom', press: 'Wine press', winch: 'Winch' };
    for (const variant of MACHINE_VARIANTS) {
      const svg = await renderMapArt(hall([[labels[variant], 4, 3]]), { textures });
      for (const [other, mark] of Object.entries(MARK)) expect(svg.includes(mark), `${variant} draws ${other}?`).toBe(other === variant);
    }
    // A landmark too far away is not about this machine; the map's name decides.
    expect(await renderMapArt(hall([['Loom', 7, 4]], 'Old Smithy'), { textures })).toContain(MARK.anvil);
    expect(await renderMapArt(hall([]), { textures })).toContain(MARK.millstone);
  }, 30000);

  it('uses pack art for the machine named', async () => {
    const props = await makePack({ 'machinery-press': [{ file: 'pack/press.png', size: [2, 2] }], 'machinery-millstone': [{ file: 'pack/oak.png', size: [2, 2] }] });
    const svg = await renderMapArt(hall([['Wine press', 4, 3]]), { textures, props });
    expect(svg).toContain(href(props, 'machinery-press'));
    expect(svg).not.toContain(href(props, 'machinery-millstone'));
  });

  it('makes tables in a room with machinery workbenches: tools on them, no chairs', async () => {
    const props = await makePack({ chair: ['pack/chair.png'], table: [{ file: 'pack/table.png', size: [2, 1] }], 'tool-dressing': ['pack/hammer.png'] });
    const room = ['########', '#ffffff#', '#fttfff#', '#ffffff#', '#fMMfff#', '###+####', '........'];
    const plain = room.map(row => row.replace(/M/g, 'f'));
    const shop = await renderMapArt(base(room, { wealth: 'rich' }), { textures, props });
    expect(shop).not.toContain(href(props, 'chair'));
    expect(shop).toContain(href(props, 'tool-dressing'));
    const named = await renderMapArt({ ...base(plain, { wealth: 'rich' }), name: 'Carpenter workshop' }, { textures, props });
    expect(named).not.toContain(href(props, 'chair'));
    const inn = await renderMapArt(base(plain, { wealth: 'rich' }), { textures, props });
    expect(inn).toContain(href(props, 'chair'));
    expect(inn).not.toContain(href(props, 'tool-dressing'));
  });

  it('uses one pillar design for every pillar on a map', async () => {
    const props = await makePack({ pillar: ['pack/pillarA.png', 'pack/pillarB.png'] });
    const svg = await renderMapArt(base(['#########', '#aPaPaPa#', '#aaaaaaa#', '#aPaPaPa#', '####+####', '.........']), { textures, props });
    const used = props.pillar.filter((e: any) => svg.includes(e.href));
    expect(used).toHaveLength(1);
    expect(svg.split(used[0].href).length - 1).toBe(6);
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
