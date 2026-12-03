// Run one agent-DM turn by hand against the live table (prototype).
//   npx tsx scripts/agent-turn.ts --as "Test Hero" "I attack the Practice Bandit with my longsword"
//   npx tsx scripts/agent-turn.ts --as "Test Hero" --roll "attack 17, damage 6" "I attack the bandit"
//   npx tsx scripts/agent-turn.ts --operator "Run the NPC turn for Practice Bandit"
// Add --post to send the narration to Roll20 chat; without it the narration is only printed.
// The agent's tool calls (dice, HP, markers) land on the board either way.
import 'dotenv/config';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
// @ts-ignore Local module, exercised by Vitest.
import { runAgentTurn, agentMcpConfig, SERVER } from './dm-agent.mjs';
// @ts-ignore Local module.
import { safeNarration } from './dm-loop-policy.mjs';

const args = process.argv.slice(2);
const take = (flag: string) => { const i = args.indexOf(flag); if (i < 0) return undefined; const [v] = args.splice(i, 2).slice(1); return v; };
const post = args.includes('--post'); if (post) args.splice(args.indexOf('--post'), 1);
const player = take('--as'), roll = take('--roll'), operator = take('--operator');
const message = args.join(' ').trim();
if (!operator && (!player || !message)) {
  console.error('Usage: agent-turn.ts --as "<character>" [--roll "<results>"] [--post] "<action>"  |  --operator "<instruction>" [--post]');
  process.exit(2);
}

const turn = operator ? { operator } : { player, character: player, message, ...(roll ? { roll } : {}) };
console.log('Turn:', JSON.stringify(turn));
const started = Date.now();
try {
  const result = await runAgentTurn(turn);
  console.log(`\nNarration (${((Date.now() - started) / 1000).toFixed(0)} s, ${result.usage.turns ?? '?'} model turns):\n${result.narration}`);
  console.log('\nGM log:'); for (const line of result.gmLog) console.log(' -', line);
  if (result.awaitingRoll) console.log('\nAwaiting roll:', JSON.stringify(result.awaitingRoll));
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
