import { describe, it, expect } from 'vitest';
import { compactContext, codexArgs, dmModel } from '../scripts/dm-codex.mjs';

describe('Codex DM', () => {
  it('limits recent history without mutating saved progress or dropping durable records', () => {
    const history = Array.from({ length: 40 }, (_, n) => ({ role: 'player', content: String(n), internal: 'omit' }));
    const context = { publicHistory: history, campaignMemory: { records: ['Tobin'] }, incomingPlayerMessage: { content: 'wait' }, groupReadiness: { confirmed: true }, mapProtocol: 'duplicate' };
    const result = compactContext(context);
    expect(result.publicHistory).toHaveLength(12);
    expect(history).toHaveLength(40);
    expect(result.campaignMemory).toEqual(context.campaignMemory);
    expect(result.groupReadiness).toEqual(context.groupReadiness);
    expect(result.incomingPlayerMessage).toEqual(context.incomingPlayerMessage);
    expect(result.mapProtocol).toBeUndefined();
    expect(result.publicHistory[0].internal).toBeUndefined();
  });
  it('pins the selected model, ChatGPT auth and medium reasoning, and disables connected tools', () => {
    const args = codexArgs('schema.json', 'prompt.txt', 'runner', ['roll20', 'runpod']);
    expect(args).toContain(dmModel);
    expect(args).toContain('model_reasoning_effort="medium"');
    expect(args).toContain('forced_login_method="chatgpt"');
    expect(args).toContain('mcp_servers.runpod.enabled=false');
    expect(args).toContain('features.shell_tool=false');
    expect(args).toContain('read-only');
    expect(args).toContain('--ephemeral');
  });
});
