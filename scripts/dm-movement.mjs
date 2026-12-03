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
  const path = checkPath({ map, publication, tokens, walls, tokenId, start: { x: expected.x, y: expected.y }, cells: request.path });
  return { tokenId, pageId: publication.pageId, actor: request.actor,
    before: { left: token.left, top: token.top }, after: path.at(-1),
    lastmove: [{ left: token.left, top: token.top }, ...path.slice(0, -1)].flatMap(p => [p.left, p.top]).join(',') };
}

// The checks every NPC move shares: the page's lighting walls are exactly the published ones (so the
// map grid is the truth about what blocks movement), each step is one cardinal cell onto walkable
// terrain, and no step enters a cell another object-layer token occupies. Returns the pixel waypoints.
export function checkPath({ map, publication, tokens, walls, tokenId, start, cells }) {
  if (walls.length !== publication.wallIds.length) throw new Error('Walls changed');
  verifyWalls(walls, publication.wallIds, wallsFor(map, publication));
  let previous = start;
  const path = [];
  for (const cell of cells) {
    if (!cell || Object.keys(cell).sort().join(',') !== 'x,y' || !Number.isInteger(cell.x) || !Number.isInteger(cell.y) || Math.abs(cell.x - previous.x) + Math.abs(cell.y - previous.y) !== 1 || !terrain[map.rows[cell.y]?.[cell.x]]?.walkable) throw new Error('Path crosses blocked terrain or skips cells');
    const left = cell.x * 70 + 35, top = cell.y * 70 + 35;
    for (const [id, other] of Object.entries(tokens)) {
      if (id === tokenId || other.layer !== 'objects') continue;
      if (![other.left, other.top, other.width, other.height].every(Number.isFinite)) throw new Error('Cannot verify occupancy');
      if (Math.abs(other.left - left) < (other.width + 70) / 2 && Math.abs(other.top - top) < (other.height + 70) / 2) throw new Error('Path occupied');
    }
    path.push({ left, top }); previous = cell;
  }
  return path;
}

// The agent DM's move (move_npc): any non-player token on the active published page, in or out of
// combat, by token id or exact name, along 1–12 cardinal cells. Same path checks as planNpcMove.
export const AGENT_MAX_CELLS = 12;
export function planAgentMove(request, state) {
  const { map, publication, campaign, tokens, walls, characters = {} } = state;
  if (!request || typeof request.token !== 'string' || !Array.isArray(request.path) || request.path.length < 1 || request.path.length > AGENT_MAX_CELLS) throw new Error(`Give a token and a path of 1-${AGENT_MAX_CELLS} cells`);
  if (!publication.verified || publication.pending || campaign.playerpageid !== publication.pageId) throw new Error('The active player page is not a verified published scene');
  const visible = Object.entries(tokens).filter(([, t]) => t?.layer === 'objects');
  const matches = visible.filter(([id, t]) => id === request.token || String(t.name ?? '').trim().toLowerCase() === request.token.trim().toLowerCase());
  if (matches.length !== 1) throw new Error(matches.length ? 'Several tokens have that name; use its token id' : 'No visible token with that name or id');
  const [tokenId, token] = matches[0];
  if (token.controlledby || (token.represents && characters[token.represents]?.controlledby)) throw new Error('Only NPCs can be moved; players move their own tokens');
  if (token.lockMovement || token.width !== 70 || token.height !== 70) throw new Error('This token is locked or larger than one square, which moves are not supported for yet');
  const start = { x: (token.left - 35) / 70, y: (token.top - 35) / 70 };
  if (!Number.isInteger(start.x) || !Number.isInteger(start.y)) throw new Error('The token is not centred on a square');
  const path = checkPath({ map, publication, tokens, walls, tokenId, start, cells: request.path });
  return { tokenId, pageId: publication.pageId, actor: String(token.name ?? tokenId).slice(0, 100), represents: token.represents || '',
    before: { left: token.left, top: token.top }, after: path.at(-1),
    lastmove: [{ left: token.left, top: token.top }, ...path.slice(0, -1)].flatMap(p => [p.left, p.top]).join(','),
    provokes: provokedBy({ tokens, characters, tokenId, start, cells: request.path }) };
}

// Player tokens whose 5-foot reach (the 8 squares around them) a move leaves: each could make an
// opportunity attack. Dead-marked tokens can't. Reach weapons and Disengage are the agent's to judge.
export function provokedBy({ tokens, characters = {}, tokenId, start, cells }) {
  const players = Object.entries(tokens).filter(([id, t]) => id !== tokenId && t?.layer === 'objects'
    && (t.controlledby || (t.represents && characters[t.represents]?.controlledby))
    && !String(t.statusmarkers ?? '').toLowerCase().includes('dead')
    && Number.isFinite(t.left) && Number.isFinite(t.top))
    .map(([id, t]) => ({ id, name: String(t.name ?? id).slice(0, 100), x: (t.left - 35) / 70, y: (t.top - 35) / 70 }));
  const inReach = (cell, p) => Math.max(Math.abs(cell.x - p.x), Math.abs(cell.y - p.y)) <= 1;
  const found = new Map();
  let from = start;
  for (const to of cells) {
    for (const p of players) if (inReach(from, p) && !inReach(to, p) && !found.has(p.id)) found.set(p.id, { id: p.id, name: p.name });
    from = to;
  }
  return [...found.values()];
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
