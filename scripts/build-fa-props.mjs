// Build the prop mapping for Forgotten Adventures' free "Core Mapmaking Pack" (the PNG parts),
// unzipped under assets/local/fa-core. Writes assets/prop-presets/fa-core.json (file names only, no
// art: safe to commit) and, with --install, assets/local/props.json for map-art.mjs to use.
//   node scripts/build-fa-props.mjs [--install]
// Each rule picks files from one pack folder by name, spread across variants and colours, and tags
// them: biomes (art only used on those maps; untagged art serves every biome without its own), walls
// (preferred on maps with those walls) and tone (the wood tone, so one adventure's furniture matches).
// Each entry also records box, where in the image the drawing actually is (left, top, width, height
// as fractions): pack art leaves uneven margins, and map-art.mjs fits the drawing, not the file.
import { readdirSync, statSync, writeFileSync, existsSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { PROP_DIR, PROP_KINDS } from './map-art.mjs';

const PACK = 'fa-core';
const PRESET = fileURLToPath(new URL('../assets/prop-presets/fa-core.json', import.meta.url));
const TONE = /_(Ashen|Dark|Light|Red|Walnut)_/;
// Plants and stones have colours, not wood tones ("Tree_Red" is an autumn tree).
const NO_TONE = new Set(['tree', 'bush', 'rock', 'decor-outdoor', 'decor-indoor']);

// [kind, folder (path ending), file name pattern, how many, biomes?, walls?]
export const RULES = [
  ['table', 'Furniture/Tables/Rectangle_Tables', /^Table_Rectangle_Wood_.*_(2x1|3x1|3x2|4x2)\.png$/, 16],
  ['table', 'Furniture/Tables/Square_Tables', /^Table_Square_Wood_.*_(1x1|2x2)\.png$/, 6],
  ['chair', 'Furniture/Seating/Chairs', /^Chair_Wood_.*_1x1\.png$/, 10],
  ['table-dressing', '!Arranged_Clutter/Table_Arrangements', /^Table_Arrangement_A\d+_(1x1|2x1|2x2|3x1|3x2|4x2)\.png$/, 30],
  ['bed', 'Beds/Single_Beds', /^Single_Bed_.*_1x2\.png$/, 12],
  ['bed', 'Beds/Double_Beds', /^Double_Bed_.*_2x2\.png$/, 6],
  ['counter', 'Tables/Bars_and_Counters', /^Bar_Wood_.*_(3x1|5x1)\.png$/, 12],
  ['shelf', 'Furniture/Shelves', /^Shelf_Wood_.*_2x1\.png$/, 10],
  ['shelf', 'Furniture/Cupboards_and_Wardrobes', /^Cupboard_Wood_.*_2x1\.png$/, 6],
  ['shelf-dressing', '!Arranged_Clutter/Shelf_Arrangements', /_(2x1|3x1)\.png$/, 16],
  ['hearth', 'Lightsources/Campfires_and_Firepits', /_Lit_.*_1x1\.png$/, 8],
  ['altar', 'Furniture/Altars', /^Altar_.*_2x1\.png$/, 10],
  ['well', 'Water_Structures/Wells', /^Well_Stone_.*_2x2\.png$/, 6],
  ['pillar', 'Building/Pillars/Stone', /^Pillar_Brick_.*_1x1\.png$/, 4, null, ['stone', 'brick', 'cave']],
  ['pillar', 'Building/Pillars/Wood', /^Pillar_Wood_.*_1x1\.png$/, 6, null, ['wood']],
  ['pillar', 'Building/Pillars/Marble', /^Pillar_Topdown_Marble_.*_1x1\.png$/, 4, null, ['marble']],
  ['cart', 'Carts_and_Wagons/Filled', /^Cart_.*_2x3\.png$/, 8],
  ['cart', 'Vehicles/Carts_and_Wagons', /^Cart_Wood_.*_2x3\.png$/, 4],
  ['tent', 'Shelters/Tents', /^Tent_(Canvas|Cloth)_[^M].*_(1x2|2x2|2x3|3x3)\.png$/, 10],
  ['gravestone', 'Burial_and_Graves/Tombstones', /^Tombstone_Stone_(?!.*(Base|Broken)).*_1x1\.png$/, 10],
  ['crate', 'Boxes_and_Crates/Crates', /^Crate_Wood_.*_1x1\.png$/, 8],
  ['barrel', 'Decor/Storage/Barrels', /^Barrel_Wood_(Ashen|Dark|Light|Red|Walnut)_[A-D]_1x1\.png$/, 8],
  ['barricade', 'Combat/Barricades', /^Barricade_Spike_.*_2x2\.png$/, 6],
  // Machinery by sort, chosen per machine from its landmark or the map's name (map-art-objects.mjs).
  ['machinery-millstone', 'Farming/Grain_Milling', /^Grain_Mill_Stone_.*_Wood_.*_(2x2|2x3)\.png$/, 10],
  ['machinery-anvil', 'Smithing_Tools/Benchtop_Tools', /^Anvil_Metal_.*_1x1\.png$/, 6],
  ['smithy-tools', 'Smithing/Troughs', /^Trough_Metal_.*_Water_.*_A1_1x1\.png$/, 4],
  ['smithy-tools', 'Smithing_Tools/Benchtop_Tools', /^(Grindstone|Whetstone)_Wood_[A-Za-z]+_[AB]_1x1\.png$/, 6],
  ['machinery-bellows', 'Smithing/Bellows', /^Bellows_(Large_)?Wood_[A-Za-z]+_([AB]_)?(1x1|3x2)\.png$/, 8],
  ['machinery-loom', 'Tailoring/Looms', /^Loom_Wood_.*_2x2\.png$/, 8],
  ['machinery-loom', 'Tailoring/Spinning_Wheels', /^Spinning_Wheel_Wood_.*_1x2\.png$/, 3],
  ['machinery-press', 'Farming/Wine_Making', /^Wine_Press_.*\.png$/, 6],
  ['machinery-press', 'Workplace_Equipment/Book_Making', /^Printing_Press_Wood_[A-Za-z]+_A_3x3\.png$/, 4],
  ['machinery-winch', 'Mining/Winches', /^Winch_(Metal_.*_B1_2x2|Rope_Wood_[A-Za-z]+_[A-Z]_4x[34])\.png$/, 6],
  // Tools on workbenches (tables in a workshop).
  ['tool-dressing', 'Smithing_Tools/Hammers', /^Blacksmith_Hammer_Wood_[A-Za-z]+_A\d_1x1\.png$/, 5],
  ['tool-dressing', 'Smithing_Tools/Tongs_and_Clamps', /^(Tongs|Clamp)_.*_1x1\.png$/, 5],
  ['tool-dressing', 'Woodworking_Tools/Chisels', /_1x1\.png$/, 4],
  ['tool-dressing', 'Woodworking_Tools/Hammers', /_1x1\.png$/, 3],
  // Trees: green serves every biome without its own kind of tree.
  ['tree', 'Woodlands/!Wilderness/Flora/Trees', /^Tree_Green_/, 10],
  ['tree', 'Woodlands/!Wilderness/Flora/Trees', /^Tree_(Red|Yellow|Multicolor1)_/, 12, ['autumn']],
  ['tree', 'Flora/Trees/Bare_Trees', /^Bare_Tree_(Ashen|Dark|Light)_/, 10, ['winter', 'swamp', 'dungeon', 'volcanic']],
  ['tree', 'Mountain/!Wilderness/Flora/Trees', /^Fir_Tree_/, 3, ['mountain', 'winter']],
  ['tree', 'Flora/Trees/Palm_Trees', /^Palm_Tree_/, 10, ['desert', 'jungle']],
  ['tree', 'Mushrooms/Large', /^Underdark_Mushroom_/, 10, ['cave']],
  ['bush', 'Woodlands/!Wilderness/Flora/Bushes', /^Bush_Green_.*_(1x1|2x2)\.png$/, 8],
  ['bush', 'Woodlands/!Wilderness/Flora/Bushes', /^Bush_(Red|Yellow|Multicolor1)_.*_(1x1|2x2)\.png$/, 8, ['autumn']],
  ['rock', 'Rocks/Boulders', /^Boulder_Stone_Earthy_.*_(1x2|2x2)\.png$/, 6],
  ['rock', 'Woodlands/!Wilderness/Decor/Rocks', /^Rock_Stone_Mossy_.*_(1x1|2x2)\.png$/, 6, ['temperate', 'forest', 'swamp', 'jungle']],
  ['rock', 'Rocks/Boulders', /^Boulder_Stone_Slate_.*_(1x2|2x2)\.png$/, 6, ['mountain', 'winter', 'dungeon']],
  ['rock', 'Rocks/Boulders', /^Boulder_Stone_Volcanic_(A|B|C|D)\d.*_(1x2|2x2)\.png$/, 6, ['volcanic', 'cave']],
  // Flowers only where flowers grow; elsewhere the drawn clutter (in the biome's colours) is used.
  ['decor-outdoor', 'Woodlands/!Wilderness/Flora/Flowers', /^Flower_(White|Yellow|Purple|Red)_.*_1x1\.png$/, 8, ['temperate', 'forest', 'town', 'jungle']],
  ['decor-outdoor', 'Woodlands/!Wilderness/Flora/Grass', /^Grass_Patch_.*_1x1\.png$/, 6, ['temperate', 'forest', 'town', 'autumn', 'mountain', 'swamp', 'jungle']],
  ['decor-indoor', 'Rubble/Rubble_Pieces/Wood', /_1x1\.png$/, 6],
];

function walk(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) { if (!/Webp/i.test(name)) out.push(...walk(path)); } else if (/\.png$/i.test(name)) out.push(path);
  }
  return out;
}

// The preset's props object from a list of pack-relative file paths ('fa-core/.../Name_2x1.png').
export function buildProps(files) {
  const byFolder = new Map();
  for (const file of files) {
    const at = file.lastIndexOf('/');
    const folder = file.slice(0, at);
    if (!byFolder.has(folder)) byFolder.set(folder, []);
    byFolder.get(folder).push(file.slice(at + 1));
  }
  const props = {};
  for (const [kind, folderEnd, pattern, max, biomes, walls] of RULES) {
    if (!PROP_KINDS.includes(kind)) throw new Error(`Unknown prop kind ${kind}`);
    const folders = [...byFolder.keys()].filter(f => f.endsWith('/' + folderEnd)).sort();
    const names = folders.flatMap(f => byFolder.get(f).filter(n => pattern.test(n)).sort().map(n => `${f}/${n}`));
    const count = Math.min(max, names.length);
    // Spread the picks across the sorted names, so variants and colours are all represented.
    const step = names.length / Math.max(1, count);
    for (let i = 0; i < count; i++) {
      const file = names[Math.floor(i * step)], name = file.split('/').pop();
      const size = /_(\d+)x(\d+)\.png$/i.exec(name);
      const tone = NO_TONE.has(kind) ? null : TONE.exec(name);
      (props[kind] ??= []).push({ file, size: size ? [Number(size[1]), Number(size[2])] : [1, 1],
        ...(biomes ? { biomes } : {}), ...(walls ? { walls } : {}), ...(tone ? { tone: tone[1] } : {}) });
    }
  }
  return props;
}

// Where the drawing sits in an image: trim the transparent margin and note what is left.
export async function contentBox(path) {
  const { width, height } = await sharp(path).metadata();
  const { info } = await sharp(path).trim().toBuffer({ resolveWithObject: true });
  const round = n => Math.round(n * 100) / 100;
  return [round(-(info.trimOffsetLeft ?? 0) / width), round(-(info.trimOffsetTop ?? 0) / height), round(info.width / width), round(info.height / height)];
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const root = join(PROP_DIR, PACK);
  if (!existsSync(root)) { console.error(`No pack at ${root}: unzip the Core Mapmaking Pack there first.`); process.exit(1); }
  const files = walk(root).map(f => relative(PROP_DIR, f).split('\\').join('/'));
  const props = buildProps(files);
  for (const list of Object.values(props)) for (const entry of list) entry.box = await contentBox(join(PROP_DIR, entry.file));
  for (const [kind, list] of Object.entries(props)) console.log(kind.padEnd(15), String(list.length).padStart(3), list[0].file.split('/').pop());
  const json = JSON.stringify({ about: "Prop mapping for Forgotten Adventures' free Core Mapmaking Pack (PNG parts), unzipped to assets/local/fa-core. Built by scripts/build-fa-props.mjs; copy to assets/local/props.json or run it with --install.", props }, null, 2) + '\n';
  writeFileSync(PRESET, json);
  if (process.argv.includes('--install')) writeFileSync(join(PROP_DIR, 'props.json'), json);
}
