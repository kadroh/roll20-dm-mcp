import { readFileSync, writeFileSync, mkdirSync, realpathSync } from 'node:fs';
import { resolve, relative, isAbsolute, join } from 'node:path';
import sharp from 'sharp';
import { validateMap, placementPlan } from './map-builder.mjs';
import { fogSettings } from './map-visibility.mjs';

export function validateImportedWalls(walls, width, height) {
  if (!Array.isArray(walls) || walls.length > 400) throw new Error('Provide at most 400 explicit wall segments');
  for (const wall of walls) {
    if (!wall || ['x1', 'y1', 'x2', 'y2'].some(key => !Number.isFinite(wall[key]))) throw new Error('Invalid wall coordinates');
    if ([wall.x1, wall.x2].some(x => x < 0 || x > width * 70) || [wall.y1, wall.y2].some(y => y < 0 || y > height * 70) || (wall.x1 === wall.x2 && wall.y1 === wall.y2)) throw new Error('Wall is outside map or has zero length');
  }
  return walls.map(({ x1, y1, x2, y2 }) => ({ x1, y1, x2, y2 }));
}

export function confinedAsset(root, file) {
  if (typeof file !== 'string' || isAbsolute(file)) throw new Error('Asset must be relative to adventure-assets');
  const base = realpathSync(root), path = realpathSync(resolve(base, file)), rel = relative(base, path);
  if (rel === '..' || rel.startsWith('..\\') || rel.startsWith('../') || isAbsolute(rel)) throw new Error('Asset escapes adventure-assets');
  return path;
}

// Explicit passability and walls are supplied alongside art, never inferred from pixels.
export async function importAdventureMap(manifest, assetRoot, output) {
  if (!manifest || manifest.version !== 1 || manifest.wallUnits !== 'pixels-at-70px-per-cell') throw new Error('Invalid adventure manifest or wall units');
  validateMap(manifest.map);
  const width = manifest.map.rows[0].length, height = manifest.map.rows.length;
  const walls = validateImportedWalls(manifest.walls, width, height);
  if (manifest.wallsReviewed !== true) throw new Error('Wall data must be reviewed before importing for publication');
  const assets = manifest.assets ?? [];
  if (!Array.isArray(assets) || assets.length > 30 || new Set(assets.map(a => a.id)).size !== assets.length) throw new Error('Invalid adventure asset list');
  for (const spawn of manifest.map.spawns) if (spawn.assetId !== undefined && !assets.some(asset => asset.id === spawn.assetId)) throw new Error('Spawn references a missing asset');
  const decode = async file => {
    const bytes = readFileSync(confinedAsset(assetRoot, file));
    if (bytes.length > 32 * 1024 * 1024) throw new Error('Image exceeds 32 MB');
    const image = sharp(bytes, { limitInputPixels: 25_000_000 });
    const meta = await image.metadata();
    if (!['png', 'jpeg', 'webp'].includes(meta.format) || (meta.pages ?? 1) !== 1) throw new Error('Use static PNG, JPEG or WebP art');
    return { image, meta };
  };
  const background = await decode(manifest.image);
  if (Math.abs(background.meta.width / background.meta.height - width / height) > 0.005) throw new Error('Image aspect ratio does not match the supplied grid; crop or correct the grid first');
  const prepared = [];
  for (const asset of assets) {
    if (!/^[a-z0-9-]{1,40}$/.test(asset.id) || !['token', 'prop'].includes(asset.kind)) throw new Error('Invalid asset ID or kind');
    const { image } = await decode(asset.file);
    prepared.push({ id: asset.id, kind: asset.kind, bytes: await image.png().toBuffer() });
  }
  const png = await background.image.resize(width * 70, height * 70).png().toBuffer();
  mkdirSync(output, { recursive: true });
  writeFileSync(join(output, 'player-map.png'), png);
  writeFileSync(join(output, 'map-source.json'), JSON.stringify(manifest.map, null, 2));
  writeFileSync(join(output, 'visibility-plan.json'), JSON.stringify({ imported: true, walls, fogSettings, playerViewTestRequired: true }, null, 2));
  writeFileSync(join(output, 'placement-plan.json'), JSON.stringify(placementPlan(manifest.map), null, 2));
  for (const asset of prepared) writeFileSync(join(output, `asset-${asset.id}.png`), asset.bytes);
  writeFileSync(join(output, 'asset-catalog.json'), JSON.stringify(prepared.map(({ id, kind }) => ({ id, kind, file: `asset-${id}.png` })), null, 2));
  const lines = walls.map(w => `<line x1="${w.x1}" y1="${w.y1}" x2="${w.x2}" y2="${w.y2}" stroke="#00c9ff" stroke-width="4"/>`).join('');
  await sharp(png).composite([{ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width * 70}" height="${height * 70}">${lines}</svg>`) }]).png().toFile(join(output, 'wall-review.png'));
  return { width, height, wallCount: walls.length, assetCount: prepared.length };
}
