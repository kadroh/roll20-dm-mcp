import 'dotenv/config';
import { readFileSync, writeFileSync, mkdirSync, openSync, closeSync, unlinkSync, renameSync, existsSync } from 'node:fs';
import { resolve, join } from 'node:path';
import sharp from 'sharp';
import { dataPath } from '../src/dataDir.js';
import { getActiveCampaign } from '../src/registry/campaigns.js';
import { getRtTokenStatus, rtCreatePage, rtGet } from '../src/bridge/roll20-rt.js';
import { rtGetTokenValues, rtSetTokenValue } from '../src/bridge/token-values.js';
import { relayCommand, uploadArt } from '../src/bridge/roll20.js';
// @ts-ignore Local offline modules are exercised by Vitest.
import { renderMap, validateMap } from './map-builder.mjs';
// @ts-ignore Local offline modules are exercised by Vitest.
import { publishMap, TEST_CAMPAIGN } from './map-publisher.mjs';
// @ts-ignore Local offline module.
import { verifyFog, verifyWalls } from './map-visibility.mjs';
import { relayVersionAtLeast } from '../src/bridge/relay-version.js';
import { createHash } from 'node:crypto';
// @ts-ignore Local offline module.
import { confinedAsset } from './adventure-map-import.mjs';

const importedId = process.argv.includes('--adventure') ? process.argv[process.argv.indexOf('--adventure') + 1] : undefined;
if (process.argv.includes('--adventure') && (!importedId || !/^[a-z0-9-]{1,40}$/.test(importedId))) throw new Error('Invalid adventure map ID');
const bundle = importedId ? resolve('outputs/adventure-maps', importedId) : null;
const folder = dataPath('map-publications', importedId ? `adventure-${importedId}` : 'greywater-mill');
mkdirSync(folder, { recursive: true });
const record = join(folder, 'publication.json');
const lockPath = join(folder, 'publish.lock');
let lock: number | undefined;
const timeout = setTimeout(() => { console.error('Publication timed out. Inspect the saved record before retrying.'); process.exit(1); }, 120_000);
try {
  lock = openSync(lockPath, 'wx');
  const campaign = getActiveCampaign().roll20CampaignId;
  if (campaign !== TEST_CAMPAIGN) throw new Error('wrong-campaign');
  const rt = getRtTokenStatus(campaign);
  const credentialPath = dataPath('roll20-upload-cache.json');
  let uploadReady = false;
  try {
    const credential = JSON.parse(readFileSync(credentialPath, 'utf8'));
    uploadReady = !!credential.cookies && Object.keys(credential.cookies).length > 0 &&
      Number.isFinite(credential.harvestedAt) && Date.now() - credential.harvestedAt < 8 * 60 * 60_000;
  } catch { /* Report readiness only, never credential contents. */ }
  console.log(JSON.stringify({ campaign: 'AI DM Test 1', relayCredentialPresent: rt.present,
    relayCredentialStale: rt.stale, uploadCredentialReady: uploadReady }));
  if (!process.argv.includes('--publish')) {
    console.log('Readiness check only. No network requests or game changes.');
  } else {
    if (!rt.present || rt.campaignMismatch || rt.missingFields.length) throw new Error('relay-credential-unavailable');
    const map = JSON.parse(readFileSync(bundle ? confinedAsset(bundle, 'map-source.json') : resolve('data/map-drafts/greywater-mill.json'), 'utf8'));
    validateMap(map);
    // Always render the player version from validated source; never accept the GM preview as art.
    const image = bundle ? readFileSync(confinedAsset(bundle, 'player-map.png')) : await sharp(Buffer.from(renderMap(map))).png().toBuffer();
    const metadata = await sharp(image, { limitInputPixels: 25_000_000 }).metadata();
    if (metadata.width !== map.rows[0].length * 70 || metadata.height !== map.rows.length * 70) throw new Error('Map image dimensions mismatch');
    const importedWalls = bundle ? JSON.parse(readFileSync(confinedAsset(bundle, 'visibility-plan.json'), 'utf8')).walls : undefined;
    const assetPaths: Record<string, string> = {};
    const assetHashes: Record<string, string> = {};
    for (const spawn of map.spawns) if (spawn.assetId) {
      if (!bundle || !/^[a-z0-9-]{1,40}$/.test(spawn.assetId)) throw new Error('Invalid assigned asset');
      assetPaths[spawn.assetId] = confinedAsset(bundle, `asset-${spawn.assetId}.png`);
      assetHashes[spawn.assetId] = createHash('sha256').update(readFileSync(assetPaths[spawn.assetId]!)).digest('hex');
    }
    const imagePath = join(folder, 'player-map.png');
    writeFileSync(imagePath, image);
    const journal = existsSync(record) ? JSON.parse(readFileSync(record, 'utf8')) : {};
    if ((!journal.imageUrl || !journal.markerUrl) && !uploadReady) throw new Error('upload-credential-unavailable');
    const result = await publishMap({ map, image, journal, importedWalls, assetHashes,
      save: async (value: unknown) => { writeFileSync(record + '.tmp', JSON.stringify(value, null, 2)); renameSync(record + '.tmp', record); },
      adapter: {
        campaignId: async () => getActiveCampaign().roll20CampaignId,
        checkVisibilitySupport: async () => {
          const ping = await relayCommand<any>({ action: 'ping' });
          if (!relayVersionAtLeast(ping.version, '2.12.3')) throw new Error('Updated relay required');
        },
        configureFog: (pageId: string, settings: any) => relayCommand({ action: 'setPageProps', pageId, ...settings }),
        createWalls: (pageId: string, walls: any[]) => walls.length ? relayCommand({ action: 'createWalls', pageId, walls, barrierType: 'wall' }) : Promise.resolve([]),
        verifyVisibility: async (saved: any, walls: any[]) => {
          verifyFog(await relayCommand({ action: 'getPageVisibility', pageId: saved.pageId }));
          verifyWalls(await relayCommand({ action: 'getWalls', pageId: saved.pageId, includePoints: true }), saved.wallIds, walls);
        },
        uploadMarker: async () => {
          const file = join(folder, 'staging-marker.png');
          await sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="140" height="140"><circle cx="70" cy="70" r="60" fill="#667080" stroke="white" stroke-width="6"/></svg>')).png().toFile(file);
          return uploadArt(file);
        },
        verifyMarker: async (id: string, expected: any) => {
          const objects = await relayCommand<any[]>({ action: 'getPaths', pageId: expected.pageId, layer: 'gmlayer', includeGraphics: true });
          const actual = objects.find(item => item.id === id);
          if (!actual || ['left', 'top', 'width', 'height', 'layer'].some(field => actual[field] !== expected[field])) throw new Error('Hidden marker did not verify');
        },
        checkUpload: async () => { if (!uploadReady) throw new Error('upload-credential-unavailable'); },
        listPages: () => relayCommand({ action: 'listPages' }),
        upload: () => uploadArt(imagePath),
        uploadAsset: (id: string) => uploadArt(assetPaths[id]!),
        createPage: rtCreatePage,
        configure: (pageId: string, plan: any) => relayCommand({ action: 'setPageProps', pageId,
          width: plan.widthSquares, height: plan.heightSquares, scale_number: 5, scale_units: 'ft', showgrid: true }),
        place: (graphic: any) => relayCommand({ action: 'createGraphic', ...graphic }),
        // Stat block (token value "stats") and HP bar, both read back before the journal records them.
        writeStats: async (pageId: string, tokenId: string, stats: any) => {
          await rtSetTokenValue(tokenId, 'stats', stats, pageId);
          await relayCommand({ action: 'setTokenProps', tokenId, props: { bar1_value: stats.hp, bar1_max: stats.hp } });
          const stored = (await rtGetTokenValues(tokenId, pageId)).stats;
          const token = await rtGet<any>(`graphics/page/${pageId}/${tokenId}`);
          if (JSON.stringify(stored) !== JSON.stringify(stats) || Number(token?.bar1_max) !== stats.hp) throw new Error('Enemy stats did not verify');
        },
        verify: async (saved: any, graphic: any, plan: any) => {
          const pages = await relayCommand<any[]>({ action: 'listPages' });
          const page = pages.find(item => item.id === saved.pageId);
          if (!page || page.width !== plan.widthSquares || page.height !== plan.heightSquares) throw new Error('Page dimensions did not verify');
          const objects = await relayCommand<any[]>({ action: 'getPaths', pageId: saved.pageId, layer: 'map', includeGraphics: true });
          const actual = objects.find(item => item.id === saved.graphicId);
          if (!actual || ['left', 'top', 'width', 'height', 'layer'].some(field => actual[field] !== graphic[field])) throw new Error('Background placement did not verify');
        },
      },
    });
    console.log(JSON.stringify(result));
    console.log('Map staged with lighting walls and GM-only placeholders. Player vision and lighting must be tested before moving players to this page. Existing tokens and character sheets were not changed.');
  }
} catch {
  // Upstream errors can include request details; keep the terminal output credential-free.
  console.error('Stopped. No automatic retry. Check credential readiness and data/map-publications/greywater-mill/publication.json; an uncertain step requires inspection.');
  process.exitCode = 1;
} finally {
  clearTimeout(timeout);
  if (lock !== undefined) { closeSync(lock); unlinkSync(lockPath); }
}
process.exit(process.exitCode ?? 0);
