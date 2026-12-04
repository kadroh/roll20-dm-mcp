// Agent DM (prototype): Claude resolves a player's action itself, calling the roll20-dm MCP tools,
// instead of answering into a fixed reply form for the hand-written rules engine to execute.
// Runs on `claude -p` (your Claude subscription), which drives the tool loop itself.
//
// Guardrails:
//   - Only the tools in AGENT_TOOLS are pre-approved; --permission-mode dontAsk denies every other
//     call, and the destructive ones are also explicitly disallowed (belt and braces).
//   - No built-in tools (files, shell, web), no settings/hooks/CLAUDE.md, no other MCP servers.
//   - The MCP bearer token goes in a temp config file that is deleted after the run, never in argv.
//   - No automatic retry: a failure stops the turn and is reported.
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync, rmSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { claudeExecutable, subscriptionEnv, claudeCliModel, claudeEffort, redact } from './dm-claude.mjs';
import { loadAdventure, adventureSection } from './adventure.mjs';

const TIMEOUT_MS = 240_000;
const repoRoot = fileURLToPath(new URL('../', import.meta.url));
const MAX_OUTPUT_CHARS = 400_000;
export const SERVER = 'roll20-dm';
export const LOCAL_SERVER = 'roll20-dm-agent'; // scripts/agent-tools-server.ts: grid + guarded NPC movement
export const LOCAL_TOOLS = Object.freeze(['get_scene_grid', 'move_npc', 'reveal_token',
  'start_initiative', 'record_initiative', 'begin_combat', 'end_turn', 'end_combat',
  'get_npc_stats', 'record_npc_stats', 'get_sheet_resources', 'update_sheet_resource', 'take_rest']);

// Read the board, roll dice, and apply results. Nothing here can wipe turn order, delete objects,
// move tokens, switch campaigns or advance the turn.
export const AGENT_TOOLS = Object.freeze([
  'active_campaign', 'list_tokens', 'get_token', 'get_token_markers', 'get_turn_order', 'find_tokens_in_range',
  'get_character', 'get_sheet_summary', 'get_sheet_item', // plain attribute reads miss 2024-sheet values
  'list_zones', 'get_recent_chat', 'get_token_value',
  'roll_dice', 'update_token_hp', 'update_hp_many', 'set_token_marker', 'kill_token', 'set_pc_dying',
  'roll_initiative', 'break_concentration',
]);
export const DENIED_TOOLS = Object.freeze([
  'advance_turn', 'clear_turn_order', 'batch_exec', 'remove_object', 'set_turn_hook', 'set_initiatives',
  'switch_campaign', 'register_campaign', 'remove_campaign', 'set_token_props', 'update_turn_order',
  'delete_character_ability', 'delete_character_attributes', 'delete_repeating_row', 'send_narration', 'whisper_player',
]);
const qualified = (name, server = SERVER) => `mcp__${server}__${name}`;
export const allowedToolNames = () => [...AGENT_TOOLS.map(n => qualified(n)), ...LOCAL_TOOLS.map(n => qualified(n, LOCAL_SERVER))];

export const agentSchema = Object.freeze({
  type: 'object', additionalProperties: false, required: ['narration', 'gmLog', 'awaitingRoll', 'transition', 'reactionWindow'],
  properties: {
    // Same shape as the classic reply's transition, so group voting and map preparation are unchanged.
    transition: {
      anyOf: [{ type: 'null' }, {
        type: 'object', additionalProperties: false, required: ['kind', 'destination', 'reason'],
        properties: {
          kind: { type: 'string', enum: ['travel', 'scene_change', 'rest', 'time_skip', 'group_commitment'] },
          destination: { type: 'string', minLength: 1, maxLength: 100 },
          reason: { type: 'string', minLength: 1, maxLength: 200 },
        },
      }],
    },
    narration: { type: 'string', description: 'Player-facing narration, no numbers' },
    gmLog: { type: 'array', items: { type: 'string' }, description: 'Operator log: what was done, with numbers' },
    awaitingRoll: {
      anyOf: [{ type: 'null' }, {
        type: 'object', additionalProperties: false, required: ['player', 'roll', 'reason'],
        properties: { player: { type: 'string' }, roll: { type: 'string' }, reason: { type: 'string' } },
      }],
    },
    // NPC turns only: stop the turn where players may react; the loop asks them and resumes the turn.
    reactionWindow: {
      anyOf: [{ type: 'null' }, {
        type: 'object', additionalProperties: false, required: ['players', 'trigger', 'resumeNote'],
        properties: {
          players: { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: 6, description: 'Character names of the players who may react' },
          trigger: { type: 'string', description: 'What they react to, e.g. "the bandit leaves Kekha\'s reach"' },
          resumeNote: { type: 'string', description: 'GM-only: the rest of this turn as planned, with numbers (path, attack...)' },
        },
      }],
    },
  },
});

export function agentMcpConfig(env = process.env) {
  const token = env.ROLL20_MCP_TOKEN;
  if (!token) throw new Error('ROLL20_MCP_TOKEN is not set; start the server once with npm run serve');
  const port = env.ROLL20_MCP_PORT || '39200';
  return { mcpServers: {
    [SERVER]: { type: 'http', url: `http://127.0.0.1:${port}/mcp`, headers: { Authorization: `Bearer ${token}` } },
    // Started by claude with its (credential-stripped) env; it reads .env from the repo itself.
    [LOCAL_SERVER]: { type: 'stdio', command: process.execPath, args: ['--import', pathToFileURL(resolve(repoRoot, 'node_modules/tsx/dist/loader.mjs')).href, resolve(repoRoot, 'scripts/agent-tools-server.ts')], // tsx by full URL: cwd may not be the repo
      cwd: repoRoot, env: { DOTENV_CONFIG_QUIET: 'true' } },
  } };
}

export function agentCliArgs({ systemPromptPath, mcpConfigPath, model = claudeCliModel(), effort = claudeEffort() }) {
  return ['-p', '--model', model, '--effort', effort,
    '--system-prompt-file', systemPromptPath,
    '--tools', '',                                  // no built-in tools (files, shell, web)
    '--mcp-config', mcpConfigPath, '--strict-mcp-config',
    '--allowedTools', ...allowedToolNames(),
    '--disallowedTools', ...DENIED_TOOLS.map(n => qualified(n)),
    '--permission-mode', 'dontAsk',                 // anything not pre-approved is denied, never prompted
    '--setting-sources', '', '--disable-slash-commands', '--no-session-persistence',
    '--output-format', 'json', '--json-schema', JSON.stringify(agentSchema)];
}

export function parseAgentResult(stdout) {
  const result = JSON.parse(stdout.trim().split(/\r?\n/).at(-1));
  if (result.is_error || result.subtype !== 'success') throw new Error(`Claude CLI reported ${result.subtype ?? 'an error'}`);
  const reply = result.structured_output ?? JSON.parse(result.result);
  if (typeof reply?.narration !== 'string' || !Array.isArray(reply.gmLog)) throw new Error('Agent reply is missing narration or gmLog');
  return { reply, usage: { model: Object.keys(result.modelUsage ?? {})[0] ?? null, turns: result.num_turns, durationMs: result.duration_ms, ...result.usage } };
}

export const agentInstructions = () => readFileSync(resolve('skills/dm-agent.md'), 'utf8') + adventureSection(loadAdventure());

// turn: { player, character, message, roll?, recent? } — or { operator: 'Run the NPC turn for X' }.
export function runAgentTurn(turn, { onChild = () => {} } = {}) {
  const cwd = join(tmpdir(), 'roll20-dm-agent-runner');
  mkdirSync(cwd, { recursive: true });
  const logDir = resolve('data/dm-poc/agent-runner');
  mkdirSync(logDir, { recursive: true });
  const systemPromptPath = join(cwd, 'instructions.txt');
  const mcpConfigPath = join(cwd, `mcp-${randomUUID()}.json`);
  writeFileSync(systemPromptPath, agentInstructions());
  writeFileSync(mcpConfigPath, JSON.stringify(agentMcpConfig()));
  const cleanup = () => rmSync(mcpConfigPath, { force: true });
  return new Promise((resolveTurn, reject) => {
    let child;
    try {
      child = spawn(claudeExecutable(), agentCliArgs({ systemPromptPath, mcpConfigPath }), { cwd, env: subscriptionEnv(), windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    } catch (error) { cleanup(); reject(error); return; }
    onChild(child);
    let output = '', diagnostic = '', settled = false;
    const fail = text => { if (!settled) { settled = true; clearTimeout(timer); cleanup(); child.kill(); onChild(null); reject(new Error(text)); } };
    const timer = setTimeout(() => fail('Agent turn timed out; stopped without retrying. Check the board: some tool calls may have landed.'), TIMEOUT_MS);
    child.stdout.on('data', chunk => { output += chunk; if (output.length > MAX_OUTPUT_CHARS) fail('Agent output exceeded its size limit'); });
    child.stderr.on('data', chunk => { diagnostic = (diagnostic + chunk).slice(-12000); });
    child.stdin.on('error', () => fail('Agent input closed'));
    child.once('error', () => fail('Could not launch the Claude CLI. Set DM_CLAUDE_EXE to its path.'));
    child.once('close', code => {
      clearTimeout(timer); cleanup(); onChild(null);
      if (settled) return;
      if (code !== 0) {
        writeFileSync(join(logDir, 'last-error.txt'), redact(diagnostic + '\n' + output).slice(-4000));
        return fail('Agent run failed; inspect data/dm-poc/agent-runner/last-error.txt. No automatic retry.');
      }
      try {
        const { reply, usage } = parseAgentResult(output);
        writeFileSync(join(logDir, 'last-usage.json'), JSON.stringify({ backend: 'claude-cli-agent', ...usage }));
        settled = true; resolveTurn({ ...reply, usage });
      } catch (error) {
        writeFileSync(join(logDir, 'last-error.txt'), redact(`${error.message}\n${output}`).slice(-4000));
        fail('Agent did not return a valid reply');
      }
    });
    child.stdin.end(JSON.stringify(turn));
  });
}
