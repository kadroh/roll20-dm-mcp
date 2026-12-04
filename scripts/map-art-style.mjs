// How a map looks: its biome, materials and a per-adventure look. The renderer asks this module
// which texture paints "." or a wall, what colour water is, which tree family grows here, and
// which accent colours this adventure uses, so every adventure has its own consistent feel.
import { STYLE_OPTIONS } from './map-builder.mjs';

// Per biome: open ground and its patches, path, water colours, default walls and floor, the tree
// family, ground clutter and an overall tint. patch is a texture laid in soft blobs over ".".
export const BIOMES = {
  temperate: { ground: 'grass', patch: 'grassPatch', patchAmount: 0.44, path: 'dirt', water: ['#2d586b', '#1e4152'], walls: 'stone', floor: 'wood', trees: 'green', decor: 'meadow' },
  forest: { ground: 'grass', patch: 'forestFloor', patchAmount: 0.6, path: 'dirt', water: ['#2a5260', '#1b3a45'], walls: 'wood', floor: 'wood', trees: 'green', decor: 'forest', tint: ['#0d2a10', 0.12] },
  autumn: { ground: 'dryGrass', patch: 'leaves', patchAmount: 0.55, path: 'dirt', water: ['#35596a', '#22404e'], walls: 'wood', floor: 'wood', trees: 'autumn', decor: 'autumn', tint: ['#c9741c', 0.07] },
  winter: { ground: 'snow', patch: 'snowGrass', patchAmount: 0.4, path: 'snowGrass', water: ['#3b6478', '#284a5a'], walls: 'wood', floor: 'wood', trees: 'bare', decor: 'winter', tint: ['#bcd4ff', 0.08] },
  desert: { ground: 'sand', patch: 'sandDark', patchAmount: 0.45, path: 'sandDark', water: ['#2f7a86', '#1f5a66'], walls: 'brick', floor: 'dirt', trees: 'palm', decor: 'desert', tint: ['#ffb347', 0.06] },
  swamp: { ground: 'moss', patch: 'grass', patchAmount: 0.5, path: 'dirt', water: ['#3f4a2a', '#2a321c'], walls: 'wood', floor: 'wood', trees: 'swamp', decor: 'swamp', tint: ['#3a4a1a', 0.12] },
  jungle: { ground: 'grass', patch: 'moss', patchAmount: 0.6, path: 'dirt', water: ['#2b5a4f', '#1c4038'], walls: 'wood', floor: 'wood', trees: 'jungle', decor: 'jungle', tint: ['#08301a', 0.14] },
  mountain: { ground: 'dryGrass', patch: 'rubble', patchAmount: 0.5, path: 'dirt', water: ['#3a6276', '#284858'], walls: 'stone', floor: 'stone', trees: 'pine', decor: 'mountain' },
  cave: { ground: 'caveFloor', patch: 'dirt', patchAmount: 0.45, path: 'dirt', water: ['#1f3540', '#12232b'], walls: 'cave', floor: 'stone', trees: 'mushroom', decor: 'cave', tint: ['#10141c', 0.18] },
  dungeon: { ground: 'flagstone', patch: 'rubble', patchAmount: 0.3, path: 'dirt', water: ['#24404c', '#152a33'], walls: 'stone', floor: 'stone', trees: 'bare', decor: 'dungeon', tint: ['#14100c', 0.12] },
  town: { ground: 'grass', patch: 'dirt', patchAmount: 0.4, path: 'cobble', water: ['#2d586b', '#1e4152'], walls: 'stone', floor: 'wood', trees: 'green', decor: 'town' },
  volcanic: { ground: 'caveFloor', patch: 'rubble', patchAmount: 0.45, path: 'dirt', water: ['#3a2a22', '#24180f'], walls: 'cave', floor: 'stone', trees: 'bare', decor: 'volcanic', tint: ['#3a0e04', 0.16] },
};

// Textures for wall and floor materials.
export const WALL_TEXTURE = { stone: 'stone', brick: 'brick', wood: 'boards', cave: 'caveFloor', marble: 'marble' };
export const FLOOR_TEXTURE = { wood: 'floor', darkwood: 'darkwood', stone: 'flagstone', tile: 'tiles', marble: 'marble', dirt: 'dirt' };

// Tree families for the drawn fallback: canopy colours light to dark, and a shape.
export const TREE_FAMILIES = {
  green: { shape: 'round', colors: ['#6f9a3c', '#3f6d27', '#24461a'] },
  autumn: { shape: 'round', colors: ['#e0a03a', '#b8561f', '#6e2c12'], alt: ['#d8c04a', '#a8862a', '#5e4614'] },
  bare: { shape: 'bare', colors: ['#7a6248', '#4e3b29', '#2c2017'] },
  palm: { shape: 'palm', colors: ['#8bb04a', '#567d2c', '#2f4a19'] },
  swamp: { shape: 'droop', colors: ['#7f8a46', '#525d2c', '#30381a'] },
  jungle: { shape: 'round', colors: ['#4f9a3a', '#2a6a28', '#123d16'] },
  pine: { shape: 'pine', colors: ['#4c7a4a', '#2c5332', '#16301d'] },
  mushroom: { shape: 'mushroom', colors: ['#b48ad8', '#6e4a9a', '#3a2458'], alt: ['#6fd0c4', '#2f8a86', '#164a4a'] },
};

// FA furniture comes in these wood tones; an adventure leans on one of them.
export const WOOD_TONES = ['Ashen', 'Dark', 'Light', 'Red', 'Walnut'];
const WOOD_HUES = { Ashen: '#7b6a55', Dark: '#4a3322', Light: '#a07a48', Red: '#7a3a22', Walnut: '#5a3c26' };
// Accent palettes for cloth: rugs, blankets, awnings, banners, tents.
const ACCENTS = [
  ['#8c2f2a', '#d8b45a'], ['#2c4f8c', '#d9c9a3'], ['#2f6a3a', '#c9a64a'], ['#6a2f6e', '#d8c08a'],
  ['#9a5a1e', '#efe2c2'], ['#2a6b6b', '#e8d8b0'], ['#7a1f3d', '#c8c8c8'], ['#3f3f6e', '#e0b860'],
];

export function seededRandom(text) {
  let h = 2166136261;
  for (const ch of String(text)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return () => {
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// The full style for a map: explicit fields win, then the biome's defaults. The look (wood tone,
// accent cloth, tree variant, a faint colour cast) comes from the seed, normally the adventure's
// name, so all maps of one adventure share it and two adventures differ.
export function resolveStyle(map) {
  const given = map.style ?? {};
  const biome = STYLE_OPTIONS.biome.includes(given.biome) ? given.biome : 'temperate';
  const b = BIOMES[biome];
  const wealth = given.wealth ?? 'common';
  const floor = given.floor ?? (b.floor === 'wood' ? ({ poor: 'wood', common: 'wood', rich: 'darkwood' })[wealth] : b.floor);
  const walls = given.walls ?? b.walls;
  const rand = seededRandom(`look|${given.seed ?? map.name}`);
  const woodTone = WOOD_TONES[Math.floor(rand() * WOOD_TONES.length)];
  const accent = ACCENTS[Math.floor(rand() * ACCENTS.length)];
  const family = TREE_FAMILIES[b.trees];
  const treeColors = family.alt && rand() < 0.5 ? family.alt : family.colors;
  // A faint, adventure-specific colour cast over everything, warm or cool.
  const cast = [['#ffcc88', 0.05], ['#88aaff', 0.05], ['#ffe2a8', 0.04], ['#a8ffd0', 0.03], ['#ff9f9f', 0.03], [null, 0]][Math.floor(rand() * 6)];
  return {
    biome, wealth, floor, walls, time: given.time ?? 'day', seed: given.seed ?? map.name,
    ground: b.ground, patch: b.patch, patchAmount: b.patchAmount, path: b.path, water: b.water, tint: b.tint ?? null,
    trees: b.trees, treeShape: family.shape, treeColors, decor: b.decor,
    wallTexture: WALL_TEXTURE[walls], floorTexture: FLOOR_TEXTURE[floor],
    woodTone, woodHue: WOOD_HUES[woodTone], accent, cast,
  };
}
