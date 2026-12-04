// Draft assets/local/props.json from a prop pack's file names, for map-art.mjs to use.
//   node scripts/draft-props.mjs [packFolderUnderAssetsLocal]      e.g. node scripts/draft-props.mjs fa-core
// Picks files by keywords in their names and reads a footprint like "2x1" from the name when there is
// one. It's a starting point: open the result, delete anything that looks wrong, and re-render.
// Writes nothing if props.json already exists, unless --force is given.
import { existsSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PROP_DIR, PROP_KINDS } from './map-art.mjs';

// Each kind: names that must match, and names that rule a file out (e.g. a "tree stump" is not a tree).
export const KEYWORDS = {
  table: [/\btables?\b|_table|table_/i, /chair|arrangement|cloth_only|leg|broken|round_small/i],
  'table-set': [/table_arrangement.*filled|tables?_with_chairs/i, /broken/i],
  bed: [/\bbed\b|_bed|bed_|bunk/i, /bedroll|flower|broken/i],
  counter: [/counter|bar_top/i, /broken/i],
  shelf: [/shel(f|ves)|bookcase/i, /broken/i],
  hearth: [/fireplace|hearth|campfire|fire_pit/i, /broken/i],
  altar: [/altar/i, /broken/i],
  well: [/\bwell\b|_well|well_/i, /broken/i],
  statue: [/statue/i, /broken|base_only/i],
  pillar: [/pillar|column/i, /broken|rubble/i],
  cart: [/\bcart\b|_cart|cart_|wagon/i, /broken|wheel/i],
  tent: [/\btent\b|_tent|tent_/i, /broken|pole/i],
  stall: [/stall|market_stand/i, /broken/i],
  gravestone: [/gravestone|tombstone|headstone/i, /broken/i],
  rug: [/\brugs?\b|_rug|rug_|carpet/i, /rolled/i],
  crate: [/crate/i, /broken|open|lid|plank/i],
  barrel: [/barrel/i, /broken|open|lid|stave|rack/i],
  tree: [/\b(tree|oak|pine|birch|maple|willow)\b|_tree|tree_/i, /stump|log|dead|branch|root|shadow_only/i],
  barricade: [/barricade|palisade|sandbag/i, /broken|destroyed/i],
  bush: [/\b(bush|shrub|hedge)(es)?\b|_bush|bush_|shrub/i, /dead|pot|planter/i],
  rock: [/\b(rock|boulder)s?\b|_rock|rock_|boulder/i, /wall|floor|path|pebble|texture/i],
  'decor-outdoor': [/flower|grass_tuft|tuft|fern|clover|leaves|pebble/i, /pot|vase|wall/i],
  'decor-indoor': [/stain|scrap|straw|debris|paper|crumb|puddle/i, /wall|pile_large/i],
};
const MAX_PER_KIND = 12;

export function walk(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...walk(path));
    else if (/\.(png|webp)$/i.test(name)) out.push(path);
  }
  return out;
}

// The props.json object for these files (paths relative to root).
export function draftProps(files, root) {
  const props = {};
  for (const kind of PROP_KINDS) {
    if (!KEYWORDS[kind]) continue;
    const [want, avoid] = KEYWORDS[kind];
    const picks = files.filter(f => { const n = relative(root, f); return want.test(n) && !avoid.test(n); }).sort().slice(0, MAX_PER_KIND);
    if (!picks.length) continue;
    props[kind] = picks.map(f => {
      const file = relative(root, f).split('\\').join('/');
      const m = /(?:^|[^0-9])([1-6])x([1-6])(?:[^0-9]|$)/i.exec(file.split('/').pop());
      return m ? { file, size: [Number(m[1]), Number(m[2])] } : { file };
    });
  }
  return props;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2), force = args.includes('--force');
  const folder = resolve(PROP_DIR, args.find(a => a !== '--force') ?? '.');
  const target = join(PROP_DIR, 'props.json');
  if (!existsSync(folder)) { console.error(`No such folder: ${folder}`); process.exit(2); }
  if (existsSync(target) && !force) { console.error(`${target} exists; pass --force to replace it.`); process.exit(2); }
  const props = draftProps(walk(folder), PROP_DIR);
  writeFileSync(target, JSON.stringify({ props }, null, 2));
  for (const kind of PROP_KINDS) console.log(`${kind.padEnd(14)} ${props[kind]?.length ?? 0}`);
  console.log(`Wrote ${target}`);
}
