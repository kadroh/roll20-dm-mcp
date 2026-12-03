// Replace a published scene's legacy outline lighting walls with centerline walls, in place.
// Same discipline as the publisher: every write is journalled before it is sent, an uncertain write
// stops the next run until someone inspects it, and success is only reported after a readback.
// Order: create the new walls and verify them, THEN remove the old ones, so the page is never left
// without walls. The publication keeps its fingerprint and page name (see fingerprintWallStyle).
import { compileWalls, verifyWalls, publicationWallStyle, wallsFor, WALL_STYLE } from './map-visibility.mjs';
import { TEST_CAMPAIGN } from './map-publisher.mjs';

export function planWallUpgrade(map, publication) {
  const from = publicationWallStyle(publication);
  return { from, to: WALL_STYLE, oldCount: publication.wallIds?.length ?? 0, newCount: compileWalls(map, WALL_STYLE).length,
    needed: from !== WALL_STYLE || Boolean(publication.wallUpgrade) };
}

export async function upgradeWalls({ map, publication, save, relay, campaignId, dryRun = false }) {
  if (await campaignId() !== TEST_CAMPAIGN) throw new Error('Wall upgrade is restricted to AI DM Test 1');
  if (!publication.verified || !publication.pageId || !Array.isArray(publication.wallIds)) throw new Error('Publication is not verified; publish it before upgrading walls');
  if (publication.pending) throw new Error(`Uncertain previous ${publication.pending}; inspect the page and publication before retrying`);
  const plan = planWallUpgrade(map, publication);
  if (!plan.needed) return { status: 'already-current', ...plan };
  const pageId = publication.pageId;
  const readWalls = () => relay({ action: 'getWalls', pageId, includePoints: true });
  const target = compileWalls(map, WALL_STYLE);

  if (!publication.wallUpgrade) {
    // The page must still hold exactly the walls this publication says it has.
    const live = await readWalls();
    verifyWalls(live, publication.wallIds, wallsFor(map, publication));
    if (dryRun) return { status: 'dry-run', ...plan };
    publication.wallUpgrade = { from: plan.from, oldWallIds: [...publication.wallIds] };
    publication.pending = 'wall upgrade: create centerline walls';
    await save(publication);
    const created = target.length ? await relay({ action: 'createWalls', pageId, walls: target, barrierType: 'wall' }) : [];
    if (!Array.isArray(created) || created.length !== target.length || created.some(w => typeof w?.id !== 'string' || !w.id)) throw new Error('Wall creation returned unexpected IDs; inspect the page');
    publication.wallUpgrade.newWallIds = created.map(w => w.id);
    delete publication.pending;
    await save(publication);
  } else if (dryRun) {
    return { status: 'dry-run-resume', ...plan };
  }

  const { from, oldWallIds, newWallIds } = publication.wallUpgrade;
  if (!Array.isArray(newWallIds)) throw new Error('Wall upgrade record has no new wall IDs; inspect the page');
  verifyWalls(await readWalls(), newWallIds, target);

  publication.pending = 'wall upgrade: remove outline walls';
  await save(publication);
  const before = new Set((await readWalls()).map(w => w.id));
  for (const objectId of oldWallIds) if (before.has(objectId)) await relay({ action: 'removeObject', objectType: 'pathv2', objectId });
  const after = await readWalls();
  if (after.some(w => oldWallIds.includes(w.id))) throw new Error('Some outline walls are still on the page; inspect it before retrying');
  verifyWalls(after, newWallIds, target);

  publication.wallIds = newWallIds;
  publication.wallStyle = WALL_STYLE;
  publication.fingerprintWallStyle ??= from;
  delete publication.wallUpgrade;
  delete publication.pending;
  await save(publication);
  return { status: 'upgraded', ...plan };
}
