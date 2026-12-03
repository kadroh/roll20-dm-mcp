import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { AGENT_TOOLS, DENIED_TOOLS, LOCAL_TOOLS, agentCliArgs, agentMcpConfig, parseAgentResult, agentSchema } from '../scripts/dm-agent.mjs';

// Every tool name registered by the combat server's source.
const registered = new Set(readdirSync('src/tools').filter(f => f.endsWith('.ts'))
  .flatMap(f => [...readFileSync(`src/tools/${f}`, 'utf8').matchAll(/(?:registerTool|server\.tool)\(\s*"([a-z_]+)"/g)].map(m => m[1])));

describe('agent DM guardrails', () => {
  const args = agentCliArgs({ systemPromptPath: 'p.txt', mcpConfigPath: 'm.json' });
  const listAfter = (flag: string) => { const i = args.indexOf(flag) + 1; const out = []; for (let j = i; j < args.length && !args[j].startsWith('--'); j++) out.push(args[j]); return out; };

  it('allows only real agent-server tools', () => {
    const local = new Set([...readFileSync('scripts/agent-tools-server.ts', 'utf8').matchAll(/server\.tool\('([a-z_]+)'/g)].map(m => m[1]));
    expect([...local].sort()).toEqual([...LOCAL_TOOLS].sort());
  });
  it('allows only real server tools', () => {
    expect(registered.size).toBeGreaterThan(50);
    for (const name of AGENT_TOOLS) expect(registered, name).toContain(name);
  });
  it('never pre-approves a destructive tool, and explicitly denies them', () => {
    for (const name of ['advance_turn', 'clear_turn_order', 'batch_exec', 'remove_object', 'switch_campaign', 'set_token_props', 'update_turn_order'])
      expect(AGENT_TOOLS).not.toContain(name);
    expect(DENIED_TOOLS.filter(name => AGENT_TOOLS.includes(name))).toEqual([]);
    expect(listAfter('--disallowedTools')).toContain('mcp__roll20-dm__clear_turn_order');
  });
  it('denies anything not pre-approved, with no built-in tools and no other MCP servers or settings', () => {
    expect(args[args.indexOf('--permission-mode') + 1]).toBe('dontAsk');
    expect(args[args.indexOf('--tools') + 1]).toBe('');
    expect(args).toContain('--strict-mcp-config');
    expect(args[args.indexOf('--setting-sources') + 1]).toBe('');
    expect(listAfter('--allowedTools')).toEqual([...AGENT_TOOLS.map(n => `mcp__roll20-dm__${n}`), ...LOCAL_TOOLS.map(n => `mcp__roll20-dm-agent__${n}`)]);
  });
  it('keeps the MCP token out of the command line', () => {
    const config = agentMcpConfig({ ROLL20_MCP_TOKEN: 'secret-token' });
    expect(JSON.stringify(config)).toContain('secret-token');
    expect(args.join(' ')).not.toContain('secret-token');
    expect(() => agentMcpConfig({})).toThrow(/ROLL20_MCP_TOKEN/);
    const local = (config.mcpServers as any)['roll20-dm-agent'];
    expect(local.args.at(-1)).toMatch(/agent-tools-server.ts$/);
    expect(existsSync(new URL(local.args[1]))).toBe(true); // tsx loader by absolute URL, since claude may start it elsewhere
    expect(JSON.stringify(local)).not.toContain('secret-token');
  });
  it('parses a reply and rejects a malformed one', () => {
    const ok = JSON.stringify({ subtype: 'success', num_turns: 5, structured_output: { narration: 'You swing.', gmLog: ['hit'], awaitingRoll: null } });
    expect(parseAgentResult(ok).reply.narration).toBe('You swing.');
    expect(parseAgentResult(ok).usage.turns).toBe(5);
    expect(() => parseAgentResult(JSON.stringify({ subtype: 'error_max_turns', is_error: true }))).toThrow();
    expect(() => parseAgentResult(JSON.stringify({ subtype: 'success', structured_output: { gmLog: [] } }))).toThrow(/narration/);
    expect(agentSchema.required).toEqual(['narration', 'gmLog', 'awaitingRoll', 'transition', 'reactionWindow']);
  });
});
