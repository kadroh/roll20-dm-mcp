import { terrain } from './map-builder.mjs';
import { wallsFor, verifyWalls } from './map-visibility.mjs';

export const movementSchema = { anyOf: [{ type: 'null' }, {
  type: 'object', additionalProperties: false,
  properties: { actor: { type: 'string', maxLength: 40 }, path: {
    type: 'array', minItems: 1, maxItems: 6, items: {
      type: 'object', additionalProperties: false,
      properties: { x: { type: 'integer', minimum: 0, maximum: 59 }, y: { type: 'integer', minimum: 0, maximum: 59 } }, required: ['x', 'y'],
    },
  } }, required: ['actor', 'path'],
} ] };

export const movementProtocol = 'npcMove is null unless an NPC should physically move now. You may request ONE listed NPC move, with a path of 1–6 cardinally adjacent walkable grid cells, excluding its starting cell. Never move a player, cross walls/furniture, overlap another token, or move as part of unresolved combat/check outcomes. Use the liveScene grid (# wall, O furniture, ~ water; other cells walkable). Your narration is held until the controller verifies the move; on failure it is discarded. Never describe token movement without requesting npcMove. If liveScene is unavailable, npcMove must be null. This prototype supports the currently active published test scene outside combat.';

export function planNpcMove(request, expectedScene, state) {
  const { map, publication, campaign, tokens, walls } = state;
  if (!request || Object.keys(request).sort().join(',') !== 'actor,path' || !Array.isArray(request.path) || request.path.length < 1 || request.path.length > 6) throw new Error('Invalid movement request');
  if (!publication.verified || publication.pending || campaign.playerpageid !== publication.pageId || expectedScene?.pageId !== publication.pageId || !expectedScene.available) throw new Error('Scene changed or unavailable');
  if (campaign.initiativepage || (campaign.turnorder && campaign.turnorder !== '[]')) throw new Error('Combat movement is not enabled');
  const spawn = map.spawns.find(s => s.id === request.actor);
  if (spawn?.side !== 'npc') throw new Error('Only published NPCs may move');
  const tokenId = publication.stagedTokens[request.actor], token = tokens[tokenId];
  const expected = expectedScene.actors.find(a => a.actor === request.actor);
  if (!expected || !token || token.layer !== 'objects' || token.controlledby || token.represents || token.lockMovement || token.width !== 70 || token.height !== 70) throw new Error('NPC control or token setup is unsupported');
  if (token.left !== expected.x * 70 + 35 || token.top !== expected.y * 70 + 35 || !Number.isInteger(expected.x) || !Number.isInteger(expected.y)) throw new Error('NPC moved since planning');
  if (walls.length !== publication.wallIds.length) throw new Error('Walls changed');
  verifyWalls(walls, publication.wallIds, wallsFor(map, publication));
  let previous = { x: expected.x, y: expected.y };
  const path = [];
  for (const cell of request.path) {
    if (!cell || Object.keys(cell).sort().join(',') !== 'x,y' || !Number.isInteger(cell.x) || !Number.isInteger(cell.y) || Math.abs(cell.x - previous.x) + Math.abs(cell.y - previous.y) !== 1 || !terrain[map.rows[cell.y]?.[cell.x]]?.walkable) throw new Error('Path crosses blocked terrain or skips cells');
    const left = cell.x * 70 + 35, top = cell.y * 70 + 35;
    for (const [id, other] of Object.entries(tokens)) {
      if (id === tokenId || other.layer !== 'objects') continue;
      if (![other.left, other.top, other.width, other.height].every(Number.isFinite)) throw new Error('Cannot verify occupancy');
      if (Math.abs(other.left - left) < (other.width + 70) / 2 && Math.abs(other.top - top) < (other.height + 70) / 2) throw new Error('Path occupied');
    }
    path.push({ left, top }); previous = cell;
  }
  return { tokenId, pageId: publication.pageId, actor: request.actor,
    before: { left: token.left, top: token.top }, after: path.at(-1),
    lastmove: [{ left: token.left, top: token.top }, ...path.slice(0, -1)].flatMap(p => [p.left, p.top]).join(',') };
}

// Persist intent before sending; an uncertain write must never be automatically retried.
export async function executeNpcMove({ request, expectedScene, readState, claim, write, verify, finish }) {
  const plan = planNpcMove(request, expectedScene, await readState());
  await claim(plan);
  await write(plan);
  const token = await verify(plan);
  if (!token || token.left !== plan.after.left || token.top !== plan.after.top || token.layer !== 'objects') throw new Error('Movement outcome uncertain; inspect journal before retrying');
  const result = { verified: true, actor: plan.actor, x: (token.left - 35) / 70, y: (token.top - 35) / 70 };
  await finish(result);
  return result;
}
