import { createHash } from 'node:crypto';
import { placementPlan } from './map-builder.mjs';
import { profileStatBlock } from './npc-stats.mjs';
import { compileWalls, fogSettings, WALL_STYLE, WALL_STYLES, publicationWallStyle } from './map-visibility.mjs';
import { validateImportedWalls } from './adventure-map-import.mjs';

export const TEST_CAMPAIGN = '22248465';

// Which wall style pre-compiled walls were drawn in, or null for walls that match none (an imported
// adventure map). A scene bundle's walls come compiled (visibility-plan.json), and the page switch and
// NPC movement re-derive the walls from publication.wallStyle: without it they assume the legacy
// outline, count different walls and refuse the page (seen live on the first new-adventure opening).
export function compiledWallStyle(map, walls) {
  const key = JSON.stringify(walls);
  return WALL_STYLES.find(style => { try { return JSON.stringify(compileWalls(map, style)) === key; } catch { return false; } }) ?? null;
}

// Injected adapter keeps the publish sequence testable without a live campaign.
// Every write is journalled BEFORE sending. An uncertain write requires inspection.
export async function publishMap({ map, image, journal, save, adapter, importedWalls, assetHashes = {} }) {
  const plan = placementPlan(map);
  // A publication started before centerline walls resumes with the outline geometry it was fingerprinted with.
  // One upgraded in place (scripts/upgrade-scene-walls.ts) keeps its original fingerprint and page name, so
  // fingerprintWallStyle says which walls the fingerprint was computed from; the live walls follow wallStyle.
  const wallStyle = journal.fingerprint ? publicationWallStyle(journal) : WALL_STYLE;
  const fingerprintStyle = journal.fingerprintWallStyle ?? wallStyle;
  const walls = importedWalls === undefined ? compileWalls(map, wallStyle) : validateImportedWalls(importedWalls, plan.widthSquares, plan.heightSquares);
  const fingerprintWalls = importedWalls === undefined ? compileWalls(map, fingerprintStyle) : walls;
  for (const token of plan.tokens) if (token.assetId && !assetHashes[token.assetId]) throw new Error('Missing token artwork');
  const fingerprint = createHash('sha256').update(JSON.stringify({ map, walls: fingerprintWalls, assetHashes })).update(image).digest('hex');
  if (await adapter.campaignId() !== TEST_CAMPAIGN) throw new Error('Publisher is restricted to AI DM Test 1');
  await adapter.checkVisibilitySupport();
  if (journal.fingerprint && (journal.fingerprint !== fingerprint || journal.campaignId !== TEST_CAMPAIGN)) throw new Error('Saved publication does not match this map and campaign');
  if (journal.pending) throw new Error(`Uncertain previous ${journal.pending}; inspect the saved publication before retrying`);
  const pageName = `AI Map - ${map.name} - ${fingerprint.slice(0, 8)}`;
  const pages = await adapter.listPages();
  if (!journal.pageId && pages.some(page => page.name.toLowerCase() === pageName.toLowerCase())) throw new Error('Page name already exists without a matching publication record');
  if (journal.pageId && !pages.some(page => page.id === journal.pageId && page.name === pageName)) throw new Error('Saved page is missing or renamed');
  if (!journal.imageUrl) await adapter.checkUpload();
  journal.fingerprint = fingerprint; journal.campaignId = TEST_CAMPAIGN;
  if (importedWalls === undefined) journal.wallStyle = wallStyle;
  else { const style = compiledWallStyle(map, walls); if (style) journal.wallStyle = style; }
  journal.pageName = pageName;
  journal.verified = false;
  await save(journal);
  async function write(stage, operation, record) {
    if (await adapter.campaignId() !== TEST_CAMPAIGN) throw new Error('Campaign changed during publication');
    journal.pending = stage; await save(journal);
    const result = await operation();
    record(result); delete journal.pending; await save(journal);
  }
  if (!journal.imageUrl) await write('art upload', () => adapter.upload(image), value => {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.hostname !== 'files.d20.io' || !url.pathname.startsWith('/images/')) throw new Error('Unexpected art-library URL');
    journal.imageUrl = value;
  });
  if (!journal.pageId) await write('page creation', () => adapter.createPage({ name: pageName, widthSquares: plan.widthSquares, heightSquares: plan.heightSquares }), value => {
    if (typeof value !== 'string' || !value) throw new Error('Page creation returned no ID');
    journal.pageId = value;
  });
  if (!journal.configured) await write('page configuration', () => adapter.configure(journal.pageId, plan), () => { journal.configured = true; });
  if (!journal.fogConfigured) await write('lighting configuration', () => adapter.configureFog(journal.pageId, fogSettings), () => { journal.fogConfigured = true; });
  if (!journal.wallIds) await write('lighting walls', () => adapter.createWalls(journal.pageId, walls), value => {
    if (!Array.isArray(value) || value.length !== walls.length || value.some(item => typeof item.id !== 'string' || !item.id)) throw new Error('Missing wall IDs');
    journal.wallIds = value.map(item => item.id);
  });
  const graphic = { pageId: journal.pageId, imgsrc: journal.imageUrl, name: `AI map ${fingerprint.slice(0, 8)}`,
    layer: 'map', width: plan.widthSquares * 70, height: plan.heightSquares * 70,
    left: plan.widthSquares * 35, top: plan.heightSquares * 35 };
  if (!journal.graphicId) await write('background placement', () => adapter.place(graphic), value => {
    if (typeof value?.id !== 'string' || !value.id) throw new Error('Background placement returned no ID');
    journal.graphicId = value.id;
  });
  await adapter.verify(journal, graphic, plan);
  await adapter.verifyVisibility(journal, walls);
  // Generic staging markers only; never move or relink existing player characters.
  if (plan.tokens.length && !journal.markerUrl) await write('staging marker upload', () => adapter.uploadMarker(), value => {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.hostname !== 'files.d20.io' || !url.pathname.startsWith('/images/')) throw new Error('Unexpected marker URL');
    journal.markerUrl = value;
  });
  journal.stagedTokens ??= {};
  journal.assetUrls ??= {};
  for (const token of plan.tokens) {
    if (token.assetId && !journal.assetUrls[token.assetId]) await write(`asset upload ${token.assetId}`, () => adapter.uploadAsset(token.assetId), value => {
      const url = new URL(value);
      if (url.protocol !== 'https:' || url.hostname !== 'files.d20.io' || !url.pathname.startsWith('/images/')) throw new Error('Unexpected asset URL');
      journal.assetUrls[token.assetId] = value;
    });
    const marker = { pageId: journal.pageId, imgsrc: token.assetId ? journal.assetUrls[token.assetId] : journal.markerUrl, name: token.id, layer: 'gmlayer', left: token.left, top: token.top, width: token.width, height: token.height };
    if (!journal.stagedTokens[token.id]) await write(`staging ${token.id}`, () => adapter.place(marker), value => {
      if (!value?.id) throw new Error('Missing marker ID');
      journal.stagedTokens[token.id] = value.id;
    });
    await adapter.verifyMarker(journal.stagedTokens[token.id], marker);
    // An enemy with a known profile gets its stat block, so the agent DM reads real numbers (get_npc_stats).
    const stats = token.side === 'enemy' && token.opponentProfile ? profileStatBlock(token.opponentProfile) : null;
    journal.statsWritten ??= {};
    if (stats && adapter.writeStats && !journal.statsWritten[token.id]) await write(`stats ${token.id}`, () => adapter.writeStats(journal.pageId, journal.stagedTokens[token.id], stats), () => {
      journal.statsWritten[token.id] = stats.name;
    });
  }
  journal.verified = true; await save(journal);
  return { pageId: journal.pageId, pageName, verified: true, stagedOnly: true, playerViewTestRequired: true };
}
