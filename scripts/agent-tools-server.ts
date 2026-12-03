// roll20-dm-agent: the agent DM's own MCP tools, for things that need this repo's published map data
// (which the roll20-dm server does not have). Stdio; the agent runner starts it per turn.
//   get_scene_grid — the published grid of the active page and the visible tokens on it, in cells.
//   move_npc       — move a non-player token along cardinal cells, with the same wall, terrain and
//                    occupancy checks as the classic NPC move (dm-movement.mjs checkPath).
// stdout is the MCP channel: every log goes to stderr.
// claude starts this from its own temp folder; the registry, data/ and .env are resolved from the
// working directory, so move to the repo root BEFORE loading anything that reads them.
import { readdirSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
console.log = (...args: unknown[]) => console.error(...args);
process.chdir(fileURLToPath(new URL('../', import.meta.url)));
(await import('dotenv')).config({ quiet: true });
const { McpServer } = await import('@modelcontextprotocol/sdk/server/mcp.js');
const { StdioServerTransport } = await import('@modelcontextprotocol/sdk/server/stdio.js');
const { z } = await import('zod');
const { rtGet } = await import('../src/bridge/roll20-rt.js');
const { relayCommand } = await import('../src/bridge/roll20.js');
const { resolveCharControl } = await import('../src/bridge/rt-helpers.js');
const { getActiveCampaign } = await import('../src/registry/campaigns.js');
// @ts-ignore Local modules, exercised by Vitest.
const { planAgentMove, AGENT_MAX_CELLS } = await import('./dm-movement.mjs');
// @ts-ignore
const { loadActiveScene } = await import('./active-scene.mjs');
// @ts-ignore
const { TEST_CAMPAIGN } = await import('./map-publisher.mjs');
// @ts-ignore
const { terrain } = await import('./map-builder.mjs');

const JOURNALS = 'data/dm-poc/agent-moves';
const text = (value: unknown) => ({ content: [{ type: 'text' as const, text: typeof value === 'string' ? value : JSON.stringify(value, null, 1) }] });
const fail = (message: string) => ({ ...text(message), isError: true });

async function readState() {
  if (getActiveCampaign().roll20CampaignId !== TEST_CAMPAIGN) throw new Error('The agent tools are restricted to the test campaign');
  const { map, publication } = loadActiveScene();
  const campaign = await rtGet<any>('campaign');
  if (campaign?.playerpageid !== publication.pageId) throw new Error('The players are not on the published scene page, so there is no verified grid');
  const tokens = (await rtGet<Record<string, any>>(`graphics/page/${publication.pageId}`)) ?? {};
  const owners = await resolveCharControl(Object.values(tokens), id => rtGet(`characters/${id}/controlledby`));
  const characters = Object.fromEntries([...owners].map(([id, controlledby]) => [id, { controlledby }]));
  const walls = await relayCommand<any[]>({ action: 'getWalls', pageId: publication.pageId, includePoints: true });
  return { map, publication, campaign, tokens, walls, characters };
}

const server = new McpServer({ name: 'roll20-dm-agent', version: '0.1.0' });

server.tool('get_scene_grid',
  'The active scene as a grid of 5-foot cells (x east, y south, zero-based) and the visible tokens on it. '
  + 'Legend: # wall, O furniture, ~ water (these block movement), + door, anything else walkable. Use it to plan move_npc paths.',
  {},
  async () => {
    try {
      const { map, publication, tokens, characters } = await readState();
      const visible = Object.entries(tokens).filter(([, t]) => t?.layer === 'objects' && Number.isFinite(t.left) && Number.isFinite(t.top));
      return text({ scene: map.name, width: map.rows[0].length, height: map.rows.length, rows: map.rows,
        blocked: Object.entries(terrain).filter(([, v]: any) => !v.walkable).map(([k]) => k),
        tokens: visible.map(([id, t]) => ({ id, name: String(t.name ?? '').slice(0, 100), x: (t.left - 35) / 70, y: (t.top - 35) / 70,
          kind: t.controlledby || (t.represents && characters[t.represents]?.controlledby) ? 'player' : 'npc' })),
        pageId: publication.pageId });
    } catch (error) { return fail((error as Error).message); }
  });

server.tool('move_npc',
  `Move one NPC token along a path of cells, one cardinal step (N/S/E/W) at a time, up to ${AGENT_MAX_CELLS} cells. `
  + 'The path excludes the starting cell and ends where the NPC stops. Refused if it crosses a wall, furniture or water, enters an '
  + "occupied cell, or targets a player's token. Stay within the creature's speed (30 ft = 6 cells). On refusal, nothing moved.",
  {
    token: z.string().min(1).max(100).describe('Token id, or its exact name if unique'),
    path: z.array(z.object({ x: z.number().int().min(0).max(59), y: z.number().int().min(0).max(59) }).strict()).min(1).max(AGENT_MAX_CELLS),
  },
  async ({ token, path }) => {
    mkdirSync(JOURNALS, { recursive: true });
    const uncertain = readdirSync(JOURNALS).filter(f => f.endsWith('.json')).find(f => JSON.parse(readFileSync(join(JOURNALS, f), 'utf8')).status === 'pending');
    if (uncertain) return fail(`A previous move (${uncertain}) never confirmed. No more moves until the operator inspects it.`);
    let plan: any;
    try { plan = planAgentMove({ token, path }, await readState()); }
    catch (error) { return fail(`Move refused, nothing moved: ${(error as Error).message}`); }
    const journalPath = join(JOURNALS, `${new Date().toISOString().replace(/[:.]/g, '-')}-${randomUUID().slice(0, 8)}.json`);
    const journal = { request: { token, path }, plan, status: 'pending', createdAt: new Date().toISOString() };
    writeFileSync(journalPath, JSON.stringify(journal, null, 2), { flag: 'wx' });
    try {
      // Recheck right before the write: the token must still be where the plan started.
      const live = await rtGet<any>(`graphics/page/${plan.pageId}/${plan.tokenId}`);
      if (live?.left !== plan.before.left || live?.top !== plan.before.top || live?.controlledby || live?.layer !== 'objects') {
        writeFileSync(journalPath, JSON.stringify({ ...journal, status: 'abandoned', reason: 'token changed before write' }, null, 2));
        return fail('Move refused, nothing moved: the token changed while planning');
      }
      await relayCommand({ action: 'setTokenProps', tokenId: plan.tokenId, props: { ...plan.after, lastmove: plan.lastmove } });
      const after = await rtGet<any>(`graphics/page/${plan.pageId}/${plan.tokenId}`);
      if (after?.left !== plan.after.left || after?.top !== plan.after.top) throw new Error('readback mismatch');
      const result = { moved: plan.actor, to: { x: (after.left - 35) / 70, y: (after.top - 35) / 70 }, cells: path.length };
      writeFileSync(journalPath, JSON.stringify({ ...journal, status: 'verified', result }, null, 2));
      return text(result);
    } catch (error) {
      // Leave the journal pending: the write may have landed. Further moves stop until someone looks.
      return fail(`Move outcome uncertain (${(error as Error).message}). Do not describe the move; the operator must check the board.`);
    }
  });

await server.connect(new StdioServerTransport());
