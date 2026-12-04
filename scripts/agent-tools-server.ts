// roll20-dm-agent: the agent DM's own MCP tools, for things that need this repo's published map data
// (which the roll20-dm server does not have). Stdio; the agent runner starts it per turn.
//   get_scene_grid — the published grid of the active page and the visible tokens on it, in cells.
//   move_npc       — move a non-player token along cardinal cells, with the same wall, terrain and
//                    occupancy checks as the classic NPC move (dm-movement.mjs checkPath).
// stdout is the MCP channel: every log goes to stderr.
// claude starts this from its own temp folder; the registry, data/ and .env are resolved from the
// working directory, so move to the repo root BEFORE loading anything that reads them.
import { readdirSync, readFileSync, writeFileSync, mkdirSync, existsSync, renameSync } from 'node:fs';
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
const { terrain, tileLegend } = await import('./map-builder.mjs');
// @ts-ignore
const combatRules = await import('./agent-combat.mjs');
// @ts-ignore Local module.
const npcStats = await import('./npc-stats.mjs');
// @ts-ignore Local module.
const sheetRules = await import('./sheet-resources.mjs');
const { rtGetTokenValues, rtSetTokenValue } = await import('../src/bridge/token-values.js');
const { getPcSheetHp } = await import('../src/registry/campaigns.js');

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
  + '"legend" names each tile in this map and its rules; "blocked" lists the tiles nothing can walk through. Use it to plan move_npc paths. '
  + '"hidden" lists NPC tokens on the GM layer: they exist but the players cannot see them. Never mention them until revealed.',
  {},
  async () => {
    try {
      const { map, publication, tokens, characters } = await readState();
      const visible = Object.entries(tokens).filter(([, t]) => t?.layer === 'objects' && Number.isFinite(t.left) && Number.isFinite(t.top));
      return text({ scene: map.name, width: map.rows[0].length, height: map.rows.length, rows: map.rows,
        blocked: Object.entries(terrain).filter(([, v]: any) => !v.walkable).map(([k]) => k),
        legend: tileLegend(map.rows),
        tokens: visible.map(([id, t]) => ({ id, name: String(t.name ?? '').slice(0, 100), x: (t.left - 35) / 70, y: (t.top - 35) / 70,
          kind: t.controlledby || (t.represents && characters[t.represents]?.controlledby) ? 'player' : 'npc' })),
        hidden: Object.entries(tokens).filter(([, t]) => t?.layer === 'gmlayer' && combatRules.tokenKind(t, characters) === 'npc' && Number.isFinite(t.left))
          .map(([id, t]) => ({ id, name: String(t.name ?? '').slice(0, 100), x: (t.left - 35) / 70, y: (t.top - 35) / 70 })),
        combat: loadCombat(), pageId: publication.pageId });
    } catch (error) { return fail((error as Error).message); }
  });

server.tool('move_npc',
  `Move one NPC token along a path of cells, one cardinal step (N/S/E/W) at a time, up to ${AGENT_MAX_CELLS} cells. `
  + 'The path excludes the starting cell and ends where the NPC stops. Refused if it crosses a wall, furniture or water, enters an '
  + "occupied cell, or targets a player's token. Stay within the creature's speed (30 ft = 6 cells). On refusal, nothing moved.",
  {
    token: z.string().min(1).max(100).describe('Token id, or its exact name if unique'),
    path: z.array(z.object({ x: z.number().int().min(0).max(59), y: z.number().int().min(0).max(59) }).strict()).min(1).max(AGENT_MAX_CELLS),
    reactionsSettled: z.boolean().optional().describe('true only when the players this path provokes already answered '
      + 'their opportunity attack this turn (via reactionWindow), or the creature took the Disengage action'),
  },
  async ({ token, path, reactionsSettled }) => {
    mkdirSync(JOURNALS, { recursive: true });
    const uncertain = readdirSync(JOURNALS).filter(f => f.endsWith('.json')).find(f => JSON.parse(readFileSync(join(JOURNALS, f), 'utf8')).status === 'pending');
    if (uncertain) return fail(`A previous move (${uncertain}) never confirmed. No more moves until the operator inspects it.`);
    let plan: any;
    try { plan = planAgentMove({ token, path }, await readState()); }
    catch (error) { return fail(`Move refused, nothing moved: ${(error as Error).message}`); }
    if (plan.provokes.length && !reactionsSettled) {
      const names = plan.provokes.map((p: any) => p.name).join(', ');
      return fail(`Move refused, nothing moved: this path leaves the reach of ${names}, which provokes opportunity attacks. `
        + `Take a path that stays in reach or never leaves it; or stop the turn here with reactionWindow (players: ${names}) `
        + 'and move with reactionsSettled: true when the turn resumes; or, if the creature took the Disengage action, move with reactionsSettled: true.');
    }
    const journalPath = join(JOURNALS, `${new Date().toISOString().replace(/[:.]/g, '-')}-${randomUUID().slice(0, 8)}.json`);
    const journal = { request: { token, path, reactionsSettled: Boolean(reactionsSettled) }, plan, status: 'pending', createdAt: new Date().toISOString() };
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
      const result = { moved: plan.actor, to: { x: (after.left - 35) / 70, y: (after.top - 35) / 70 }, cells: path.length, ...(plan.provokes.length ? { leftReachOf: plan.provokes.map((p: any) => p.name) } : {}) };
      writeFileSync(journalPath, JSON.stringify({ ...journal, status: 'verified', result }, null, 2));
      return text(result);
    } catch (error) {
      // Leave the journal pending: the write may have landed. Further moves stop until someone looks.
      return fail(`Move outcome uncertain (${(error as Error).message}). Do not describe the move; the operator must check the board.`);
    }
  });

// ---- Hidden NPCs ----------------------------------------------------------------------------
server.tool('reveal_token',
  'Bring a hidden NPC (from get_scene_grid "hidden") onto the board where it already stands, when the story makes it seen: '
  + 'an ambush springs, a door opens, someone steps out. It cannot create creatures or reveal anything but NPC tokens.',
  { token: z.string().min(1).max(100).describe('Token id, or exact name if unique, of a hidden NPC') },
  async ({ token }) => {
    try {
      const { tokens, characters, publication } = await readState();
      const matches = Object.entries(tokens).filter(([id, t]) => t?.layer === 'gmlayer' && (id === token || String(t.name ?? '').trim().toLowerCase() === token.trim().toLowerCase()));
      if (matches.length !== 1) return fail(matches.length ? 'Several hidden tokens have that name; use its id' : 'No hidden token with that name or id');
      const [tokenId, t] = matches[0];
      if (combatRules.tokenKind(t, characters) !== 'npc') return fail('Only NPC tokens can be revealed');
      await relayCommand({ action: 'setTokenProps', tokenId, props: { layer: 'objects' } });
      const after = await rtGet<any>(`graphics/page/${publication.pageId}/${tokenId}`);
      if (after?.layer !== 'objects') return fail('Reveal not confirmed; do not describe it');
      return text({ revealed: String(t.name ?? tokenId), id: tokenId, x: (t.left - 35) / 70, y: (t.top - 35) / 70 });
    } catch (error) { return fail((error as Error).message); }
  });

// ---- Combat turn flow ------------------------------------------------------------------------
function loadCombat() {
  return existsSync(combatRules.COMBAT_FILE) ? JSON.parse(readFileSync(combatRules.COMBAT_FILE, 'utf8')) : combatRules.idleCombat();
}
function saveCombat(state: any) {
  mkdirSync('data/dm-poc', { recursive: true });
  writeFileSync(combatRules.COMBAT_FILE + '.tmp', JSON.stringify(state, null, 2));
  renameSync(combatRules.COMBAT_FILE + '.tmp', combatRules.COMBAT_FILE);
}
const turnOrder = () => relayCommand<any[]>({ action: 'getTurnOrder' });

server.tool('start_initiative',
  'Mark that a fight is starting, BEFORE rolling NPC initiative with roll_initiative and asking players for theirs. '
  + 'Refuses if a fight is already running.',
  {},
  async () => {
    const state = loadCombat();
    if (state.phase === 'active' || state.phase === 'initiative') return fail(`A fight is already ${state.phase === 'active' ? 'running' : 'starting'}`);
    if (state.phase === 'uncertain') return fail('The last turn change was uncertain; the operator must check the turn order first');
    saveCombat({ ...combatRules.idleCombat(), phase: 'initiative', startedAt: new Date().toISOString() });
    return text({ phase: 'initiative', next: 'roll_initiative for the NPCs (npcOnly true, clearFirst false), ask players to roll, record_initiative each, then begin_combat' });
  });

server.tool('record_initiative',
  "Put a PLAYER's own initiative roll into the turn order (the total they rolled; never roll it for them). "
  + 'NPC initiative comes from roll_initiative. Works while the fight is starting, and for a player joining mid-fight.',
  { token: z.string().min(1).describe('The player token id'), total: z.number().int().describe('The total the player rolled') },
  async ({ token, total }) => {
    try {
      const state = loadCombat();
      if (state.phase !== 'initiative' && state.phase !== 'active') return fail('No fight is starting; call start_initiative first');
      const { tokens, characters, publication } = await readState();
      const entry = combatRules.initiativeEntry({ tokenId: token, token: tokens[token], characters, total, pageId: publication.pageId });
      // Mid-fight, keepTurn splices the entry in without rewinding whose turn it is.
      await relayCommand({ action: 'mergeTurnOrder', entries: [entry], keepTurn: state.phase === 'active' });
      return text({ recorded: String(tokens[token].name), initiative: total });
    } catch (error) { return fail((error as Error).message); }
  });

server.tool('begin_combat',
  'Start round 1 once every visible player has initiative (record_initiative) and the NPCs have theirs (roll_initiative). '
  + 'Sorts the order, highest first, and returns whose turn it is.',
  {},
  async () => {
    try {
      const state = loadCombat();
      if (state.phase !== 'initiative') return fail(state.phase === 'active' ? 'Combat is already running' : 'Call start_initiative first');
      const { tokens, characters } = await readState();
      combatRules.checkBegin(await turnOrder(), tokens, characters);
      await relayCommand({ action: 'mergeTurnOrder', entries: [] }); // sorts highest first
      const order = await turnOrder();
      const steps = combatRules.inPlay(order[0], tokens) ? 0 : combatRules.rotationsToNext(order, tokens);
      for (let i = 0; i < steps; i++) await relayCommand({ action: 'advanceTurn' });
      const live = await turnOrder();
      const current = combatRules.describe(live[0], tokens, characters);
      saveCombat({ ...state, phase: 'active', round: 1, current, firstId: combatRules.roundLeader(live, tokens) });
      return text({ round: 1, current, order: live.filter((e: any) => combatRules.inPlay(e, tokens)).map((e: any) => ({ ...combatRules.describe(e, tokens, characters), initiative: Number(e.pr) })) });
    } catch (error) { return fail((error as Error).message); }
  });

server.tool('end_turn',
  "End the current creature's turn and pass to the next one still in the fight. Pass expectedCurrent = the token id whose turn is "
  + 'ending; it refuses if that is not whose turn it is, so a turn can never be skipped twice.',
  { expectedCurrent: z.string().min(1) },
  async ({ expectedCurrent }) => {
    const state = loadCombat();
    if (state.phase !== 'active') return fail('No combat is running');
    let rotated = false;
    try {
      const { tokens, characters } = await readState();
      const order = await turnOrder();
      if (String(order[0]?.id) !== expectedCurrent) return fail(`It is not that creature's turn; the current turn is ${order[0] ? combatRules.describe(order[0], tokens, characters).name : 'nobody'}`);
      const steps = combatRules.rotationsToNext(order, tokens);
      rotated = true;
      for (let i = 0; i < steps; i++) await relayCommand({ action: 'advanceTurn' });
      const live = await turnOrder();
      const current = combatRules.describe(live[0], tokens, characters);
      let { round, firstId } = state;
      if (!combatRules.inPlay({ id: firstId }, tokens)) firstId = combatRules.roundLeader(live, tokens);
      const newRound = current.id === firstId;
      if (newRound) round += 1;
      saveCombat({ ...state, round, firstId, current });
      return text({ round, current, newRound });
    } catch (error) {
      // A rotation may have partly landed: stop the loop's automatic NPC turns until someone looks.
      if (rotated) saveCombat({ ...state, phase: 'uncertain', error: (error as Error).message });
      return fail(`Turn change ${rotated ? 'uncertain' : 'refused'} (${(error as Error).message})${rotated ? '; the operator must check the turn order' : ''}`);
    }
  });

server.tool('end_combat',
  'End the fight and clear the turn order: when no enemy is left able or willing to fight (dead, fled, surrendered). '
  + 'Refuses while living hostile NPCs remain, unless enemiesOutOfFight is true because they fled or surrendered.',
  { reason: z.string().min(3).max(200), enemiesOutOfFight: z.boolean().default(false).describe('true when living enemies fled or surrendered') },
  async ({ reason, enemiesOutOfFight }) => {
    try {
      const state = loadCombat();
      if (state.phase === 'none') return fail('No fight is running');
      const { tokens, characters } = await readState();
      const hostiles = combatRules.livingHostiles(await turnOrder(), tokens, characters);
      if (hostiles.length && !enemiesOutOfFight) return fail(`Still fighting: ${hostiles.join(', ')}. If they fled or surrendered, pass enemiesOutOfFight: true.`);
      await relayCommand({ action: 'setTurnOrder', entries: [] });
      saveCombat({ ...combatRules.idleCombat(), endedAt: new Date().toISOString(), reason });
      return text({ ended: true, reason, livingEnemiesLeft: hostiles });
    } catch (error) { return fail((error as Error).message); }
  });

// ---- NPC stat blocks -------------------------------------------------------------------------
// One token by id or unique exact name, on the visible or GM layer.
function findToken(tokens: Record<string, any>, query: string, layers = ['objects', 'gmlayer']): [string, any] {
  const q = query.trim().toLowerCase();
  const matches = Object.entries(tokens).filter(([id, t]) => layers.includes(t?.layer) && (id === query || String(t.name ?? '').trim().toLowerCase() === q));
  if (matches.length !== 1) throw new Error(matches.length ? 'Several tokens have that name; use its id' : 'No token with that name or id on this scene');
  return matches[0];
}
const barNumber = (value: unknown) => (value === '' || value === null || value === undefined ? null : Number.isFinite(Number(value)) ? Number(value) : null);

server.tool('get_npc_stats',
  'The stat block stored on an NPC token (HP, AC, speed, initiative, saves, attacks), plus its current HP from the token bar. '
  + 'Use these numbers for NPCs with no character sheet. stats is null when none is stored.',
  { token: z.string().min(1).max(100).describe('Token id, or exact name if unique') },
  async ({ token }) => {
    try {
      const { tokens, characters, publication } = await readState();
      const [tokenId, t] = findToken(tokens, token);
      if (combatRules.tokenKind(t, characters) !== 'npc') return fail('That is a player character; read its sheet with get_sheet_item');
      const values = await rtGetTokenValues(tokenId, publication.pageId);
      const stats = values[npcStats.STATS_KEY] ?? null;
      return text({ id: tokenId, token: String(t.name ?? ''), hidden: t.layer === 'gmlayer', hp: { current: barNumber(t.bar1_value), max: barNumber(t.bar1_max) }, stats,
        ...(stats ? {} : { note: 'No stat block stored. For a standard creature, record its SRD stats once with record_npc_stats.' }) });
    } catch (error) { return fail((error as Error).message); }
  });

server.tool('record_npc_stats',
  'Store a stat block on an NPC token that has none, so every later turn uses the same numbers. Only for a standard creature '
  + 'whose published stats you know (say which in source, e.g. "2024 SRD Bandit"). Refuses to replace a stored block. '
  + 'Also sets the token HP bar to the block\'s hp when the bar is empty.',
  {
    token: z.string().min(1).max(100),
    stats: z.object({
      name: z.string(), source: z.string(), hp: z.number().int(), ac: z.number().int(), speed: z.number().int().optional(),
      initiative: z.number().int().optional(), saves: z.record(z.string(), z.number().int()).optional(),
      attacks: z.array(z.object({ name: z.string(), bonus: z.number().int().describe('Attack bonus'),
        damage: z.string().describe('Dice only, e.g. "1d6+1"'), type: z.string().describe('Damage type, e.g. "slashing"'),
        reach: z.number().int().optional(), range: z.number().int().optional(), longRange: z.number().int().optional() })).max(6),
      traits: z.array(z.string()).max(6).optional(),
    }),
  },
  async ({ token, stats }) => {
    try {
      const block = npcStats.normalizeStatBlock(stats);
      const { tokens, characters, publication } = await readState();
      const [tokenId, t] = findToken(tokens, token);
      if (combatRules.tokenKind(t, characters) !== 'npc') return fail('Only NPC tokens take a stat block');
      if (t.represents) return fail('This NPC has a character sheet; read it with get_sheet_item instead');
      if ((await rtGetTokenValues(tokenId, publication.pageId))[npcStats.STATS_KEY]) return fail('This token already has a stat block; use get_npc_stats');
      await rtSetTokenValue(tokenId, npcStats.STATS_KEY, block, publication.pageId);
      const setBar = barNumber(t.bar1_max) === null;
      if (setBar) await relayCommand({ action: 'setTokenProps', tokenId, props: { bar1_value: block.hp, bar1_max: block.hp } });
      const stored = (await rtGetTokenValues(tokenId, publication.pageId))[npcStats.STATS_KEY];
      if (JSON.stringify(stored) !== JSON.stringify(block)) return fail('The stat block did not read back; check the token before retrying');
      return text({ recorded: block.name, id: tokenId, hpBarSet: setBar });
    } catch (error) { return fail((error as Error).message); }
  });

// ---- Character sheet resources -------------------------------------------------------------
// The player character a token stands for: refuses NPCs and tokens with no sheet.
function playerSheet(tokens: Record<string, any>, characters: Record<string, any>, query: string) {
  const [tokenId, t] = findToken(tokens, query, ['objects']);
  if (combatRules.tokenKind(t, characters) !== 'player') throw new Error(`${t.name ?? tokenId} is not a player character`);
  if (!t.represents) throw new Error(`${t.name ?? tokenId}'s token is not linked to a character sheet`);
  return { tokenId, name: String(t.name ?? tokenId), charId: String(t.represents) };
}
async function readSheet(charId: string, names: string[], valtype: 'current' | 'max' = 'current') {
  const r = await relayCommand<any>({ action: 'getSheetItem', charId, names, valtype });
  for (const name of r.failed ?? []) if (names.includes(name)) throw new Error(`Could not read ${name} from the sheet: ${r.reasons?.[name] ?? 'no reason given'}`);
  return r.values as Record<string, unknown>;
}
async function sheetHp(charId: string) {
  const field = getPcSheetHp()?.attribute;
  if (!field) return null;
  const [cur, max] = [(await readSheet(charId, [field]))[field], (await readSheet(charId, [field], 'max'))[field]];
  return { field, current: Number(cur), max: Number(max) };
}
// Writes, then reads every field back. Throws listing what did not land; nothing is retried.
// Class-resource rows refuse setSheetItem (live, 2026-12-03: "$N" form silently ignored, row id
// "doesn't exist"), but the computed property takes [row, field, value]. rowNames (row -> name, from
// the snapshot the plan came from) is checked just before each row write, in case the list reordered.
const ROW_FIELD = /^repeating_resource_\$(\d+)_current$/;
async function writeSheet(charId: string, writes: Record<string, any>, rowNames: Record<number, string> = {}) {
  const names = Object.keys(writes);
  if (!names.length) return;
  const plain = Object.fromEntries(Object.entries(writes).filter(([name]) => !ROW_FIELD.test(name)));
  if (Object.keys(plain).length) await relayCommand<any>({ action: 'setSheetItem', charId, attributes: plain, createAttr: false });
  for (const [name, value] of Object.entries(writes)) {
    const row = name.match(ROW_FIELD)?.[1];
    if (row === undefined) continue;
    const label = `repeating_resource_$${row}_name`, now = (await readSheet(charId, [label]))[label];
    if (now !== rowNames[Number(row)]) throw new Error(`The sheet's resource list changed (row ${row} is now ${JSON.stringify(now)}); stopped before writing it. Read the resources again.`);
    await relayCommand<any>({ action: 'setComputed', charId, property: 'repeating_resource', args: [`$${row}`, 'current', value] });
  }
  const back = await readSheet(charId, names);
  const missed = names.filter(name => Number(back[name]) !== writes[name]);
  if (missed.length) throw new Error(`Not confirmed on the sheet: ${missed.map(n => `${n} is ${JSON.stringify(back[n])}, wanted ${writes[n]}`).join('; ')}. `
    + `The other fields were written. Check the sheet before retrying.`);
}

server.tool('get_sheet_resources',
  'A player character\'s limited resources from their sheet: spell slots per level (total, expended), hit dice, temporary HP, '
  + 'heroic inspiration, exhaustion, death saves, and class resources such as Rage (current, max, and whether a short or long rest restores it).',
  { token: z.string().min(1).max(100).describe('The player character\'s token id or exact name') },
  async ({ token }) => {
    try {
      const { tokens, characters } = await readState();
      const pc = playerSheet(tokens, characters, token);
      const snapshot = sheetRules.readSnapshot(await readSheet(pc.charId, sheetRules.snapshotFields()));
      return text({ character: pc.name, hp: await sheetHp(pc.charId), ...snapshot });
    } catch (error) { return fail((error as Error).message); }
  });

server.tool('update_sheet_resource',
  'Spend or restore one resource on a player\'s sheet, after the rules say so (a spell cast, Rage started, a hit die spent). '
  + 'resource: "slot:<level>" (e.g. "slot:1"), "hit_dice", "temp_hp", "inspiration", "exhaustion", "death_save_successes", '
  + '"death_save_failures", or a class resource\'s name from get_sheet_resources (e.g. "Rage"). Give exactly one of use (spend), '
  + 'regain (get back, never past the maximum) or set. Spending more than is left is refused. HP itself goes through update_token_hp.',
  {
    token: z.string().min(1).max(100),
    resource: z.string().min(1).max(60),
    use: z.number().int().min(0).max(99).optional(),
    regain: z.number().int().min(0).max(99).optional(),
    set: z.number().int().min(0).max(99).optional(),
  },
  async ({ token, resource, use, regain, set }) => {
    try {
      const { tokens, characters } = await readState();
      const pc = playerSheet(tokens, characters, token);
      const snapshot = sheetRules.readSnapshot(await readSheet(pc.charId, sheetRules.snapshotFields()));
      const plan = sheetRules.planResourceChange(snapshot, resource, { use, regain, set });
      await writeSheet(pc.charId, plan.writes, Object.fromEntries(snapshot.resources.map((r: any) => [r.row, r.name])));
      return text({ character: pc.name, now: plan.summary });
    } catch (error) { return fail((error as Error).message); }
  });

server.tool('take_rest',
  'Apply a short or long rest (2024 rules) to the listed player characters, once the party has actually rested. Short: class '
  + 'resources that recharge on a short rest come back (hit dice are spent separately with update_sheet_resource, healing with '
  + 'update_token_hp). Long: also full HP, temporary HP gone, all spell slots and hit dice back, death saves cleared, exhaustion -1. '
  + 'Refused while a fight is running.',
  {
    kind: z.enum(['short', 'long']),
    tokens: z.array(z.string().min(1).max(100)).min(1).max(8).describe('Token ids or exact names of the resting player characters'),
  },
  async ({ kind, tokens: who }) => {
    try {
      if (loadCombat().phase !== 'none') return fail('No rest during a fight');
      const { tokens, characters } = await readState();
      const pcs = who.map(query => playerSheet(tokens, characters, query));
      const results: any[] = [];
      for (const pc of pcs) {
        try {
          const snapshot = sheetRules.readSnapshot(await readSheet(pc.charId, sheetRules.snapshotFields()));
          const hp = kind === 'long' ? await sheetHp(pc.charId) : null;
          if (kind === 'long' && !hp) throw new Error('This campaign does not keep HP on the sheet; restore HP with update_token_hp');
          const plan = sheetRules.planRest(kind, snapshot, hp);
          await writeSheet(pc.charId, plan.writes, Object.fromEntries(snapshot.resources.map((r: any) => [r.row, r.name])));
          results.push({ character: pc.name, restored: plan.summary });
        } catch (error) { results.push({ character: pc.name, error: (error as Error).message }); }
      }
      const failed = results.some(r => r.error);
      return failed ? { ...text({ kind, results }), isError: true } : text({ kind, results });
    } catch (error) { return fail((error as Error).message); }
  });

await server.connect(new StdioServerTransport());

