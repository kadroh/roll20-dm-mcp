// Run one agent-DM turn by hand against the live table.
//   npx tsx scripts/agent-turn.ts --as "Test Hero" "I attack the Practice Bandit with my longsword"
//   npx tsx scripts/agent-turn.ts --as "Test Hero" --roll "attack 17, damage 6" "I attack the bandit"
//   npx tsx scripts/agent-turn.ts --operator "Bandits spring an ambush"
//   npx tsx scripts/agent-turn.ts --npc ["note"]  (play the current NPC's turn as the loop does; an optional operator note steers it)
//   npx tsx scripts/agent-turn.ts --answers '{"Kekha Stormleaper Kalukigane":"(roll) attack 17, damage 9"}'
//       (resume an NPC turn that stopped for reactions, with these answers; {} means nobody reacted)
// Add --post to send the narration to Roll20 chat; without it the narration is only printed.
// The agent's tool calls (dice, HP, markers, moves, turn order) land on the board either way.
import 'dotenv/config';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
// @ts-ignore Local module, exercised by Vitest.
import { runAgentTurn, agentMcpConfig, SERVER } from './dm-agent.mjs';
// @ts-ignore Local module.
import { safeNarration } from './dm-loop-policy.mjs';
// @ts-ignore Local module.
import { readCombatState, npcToPlay, npcTurnFor, npcTurnProblem, openReaction, reactionResumeTurn } from './dm-agent-loop.mjs';
import { existsSync, readFileSync, writeFileSync, unlinkSync } from 'node:fs';
const REACTION_FILE = 'data/dm-poc/agent-reaction-manual.json';

const args = process.argv.slice(2);
const flag = (name: string) => { const i = args.indexOf(name); if (i >= 0) args.splice(i, 1); return i >= 0; };
const take = (name: string) => { const i = args.indexOf(name); if (i < 0) return undefined; return args.splice(i, 2)[1]; };
const post = flag('--post'), npcMode = flag('--npc');
const player = take('--as'), roll = take('--roll'), operator = take('--operator'), answers = take('--answers');
const message = args.join(' ').trim();
const combat = readCombatState();
const pending = answers !== undefined ? (existsSync(REACTION_FILE) ? JSON.parse(readFileSync(REACTION_FILE, 'utf8')) : null) : null;
if (answers !== undefined && !pending) { console.error('No NPC turn is waiting for reactions.'); process.exit(2); }
if (pending) { pending.answers = JSON.parse(answers!); unlinkSync(REACTION_FILE); }
const npc = pending ? pending.npc : npcMode ? npcToPlay(combat) : null;
if (npcMode && !npc) { console.error('It is not an NPC turn:', JSON.stringify(combat)); process.exit(2); }
if (!npc && !operator && (!player || !message)) {
  console.error('Usage: agent-turn.ts --as "<character>" [--roll "<results>"] [--post] "<action>"  |  --operator "<instruction>"  |  --npc');
  process.exit(2);
}

const npcTurn = () => { const turn = npcTurnFor(npc, { combat }); if (message) turn.operator += ` Operator note: ${message}`; return turn; };
const turn = pending ? reactionResumeTurn(pending, { combat }) : npc ? npcTurn() : operator ? { operator, combat } : { player, character: player, message, combat, ...(roll ? { roll } : {}) };
console.log('Turn:', JSON.stringify(turn));
const started = Date.now();
try {
  const result = await runAgentTurn(turn);
  console.log(`\nNarration (${((Date.now() - started) / 1000).toFixed(0)} s, ${result.usage.turns ?? '?'} model turns):\n${result.narration}`);
  console.log('\nGM log:'); for (const line of result.gmLog) console.log(' -', line);
  if (result.awaitingRoll) console.log('\nAwaiting roll:', JSON.stringify(result.awaitingRoll));
  if (result.transition) console.log('\nProposed scene change:', JSON.stringify(result.transition));
  const after = readCombatState();
  console.log('\nCombat now:', JSON.stringify({ phase: after.phase, round: after.round, current: after.current }));
  if (npc && result.reactionWindow) {
    // Every named player counts as at the table here; answers are given with --answers.
    const window = openReaction(npc, result.reactionWindow, result.reactionWindow.players.map((name: string) => ({ characterName: name, playerId: name })), { previous: pending });
    writeFileSync(REACTION_FILE, JSON.stringify(window, null, 2));
    console.log('\nStopped for reactions:', JSON.stringify(result.reactionWindow), '\nResume with --answers');
  } else if (npc) { const problem = npcTurnProblem(npc, after); if (problem) console.log('LOOP WOULD PAUSE:', problem); }
  if (post) {
    const config = agentMcpConfig().mcpServers[SERVER];
    const client = new Client({ name: 'agent-turn', version: '1.0.0' });
    await client.connect(new StreamableHTTPClientTransport(new URL(config.url), { requestInit: { headers: config.headers } }));
    const sent = await client.callTool({ name: 'send_narration', arguments: { text: safeNarration(result.narration), speakAs: 'AI Dungeon Master' } });
    await client.close();
    console.log(sent.isError ? '\nNarration NOT confirmed sent; check chat before retrying.' : '\nNarration sent to Roll20.');
  }
} catch (error) {
  console.error('Stopped:', (error as Error).message);
  process.exitCode = 1;
}
