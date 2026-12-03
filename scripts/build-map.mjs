import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { resolve, join } from 'node:path';
import sharp from 'sharp';
import { validateMap, renderMap, placementPlan } from './map-builder.mjs';
import { compileWalls, fogSettings, renderWallPreview } from './map-visibility.mjs';

const [input, destination] = process.argv.slice(2);
if (!input || !destination) throw new Error('Usage: node scripts/build-map.mjs <map.json> <output-directory>');
const map = JSON.parse(readFileSync(resolve(input), 'utf8'));
const report = validateMap(map);
const output = resolve(destination);
mkdirSync(output, { recursive: true });
for (const [name, gm] of [['player-map', false], ['gm-preview', true]]) {
  const svg = renderMap(map, { gm });
  writeFileSync(join(output, `${name}.svg`), svg);
  await sharp(Buffer.from(svg)).png().toFile(join(output, `${name}.png`));
}
writeFileSync(join(output, 'placement-plan.json'), JSON.stringify(placementPlan(map), null, 2));
writeFileSync(join(output, 'visibility-plan.json'), JSON.stringify({ walls: compileWalls(map), fogSettings, playerViewTestRequired: true }, null, 2));
await sharp(Buffer.from(renderWallPreview(map))).png().toFile(join(output, 'wall-review.png'));
writeFileSync(join(output, 'validation.json'), JSON.stringify(report, null, 2));
writeFileSync(join(output, 'map-source.json'), JSON.stringify(map, null, 2));
writeFileSync(join(output, 'README.txt'), `${map.name}\n\nOFFLINE PREVIEW ONLY\nplayer-map.png: unlabelled terrain, no encounter markers.\ngm-preview.png: numbered locations and proposed starting positions.\nEach square is five feet; each image cell is 70 pixels.\n\nLocations:\n${map.landmarks.map((item, i) => `${i + 1}. ${item.label}`).join('\n')}\n\nStarting positions:\n${map.spawns.map((item, i) => `${item.side[0].toUpperCase()}${i + 1}: ${item.id}`).join('\n')}\n\nWater and solid obstacles are impassable in this prototype. Doorways are open. Reachability uses cardinal steps and one-cell creatures. This does not implement swimming, jumping, cover rules or dynamic lighting. Encounter placements are proposals, not established story facts.\n\nRebuild using Build-Greywater-Map.cmd in the parent folder.\n`);
console.log(`Built ${report.width} x ${report.height} map. ${report.reachableCells}/${report.walkableCells} walkable cells reachable. ${report.warnings.join(' ')}`);
