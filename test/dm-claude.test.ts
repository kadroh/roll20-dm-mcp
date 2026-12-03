import { describe, it, expect } from 'vitest';
import { claudeCliArgs, claudeExecutable, subscriptionEnv, parseCliResult, redact } from '../scripts/dm-claude.mjs';
import { dmBackend, dmModelLabel } from '../scripts/dm-model.mjs';

const schema = { type: 'object', additionalProperties: false, properties: { narration: { type: 'string' } }, required: ['narration'] };

describe('DM backend selection', () => {
  it('defaults to the Claude subscription CLI and accepts the API and Codex backends', () => {
    expect(dmBackend({})).toBe('claude-cli');
    expect(dmBackend({ DM_BACKEND: 'Claude-API ' })).toBe('claude-api');
    expect(dmBackend({ DM_BACKEND: 'codex' })).toBe('codex');
    expect(dmModelLabel({ DM_BACKEND: 'codex' })).toMatch(/Codex/);
  });
  it('rejects an unknown backend instead of silently falling back', () => {
    expect(() => dmBackend({ DM_BACKEND: 'gpt' })).toThrow(/Unknown DM_BACKEND/);
  });
});

describe('Claude CLI DM', () => {
  it('runs headless with no tools, MCP servers, settings or saved sessions, and enforces the reply schema', () => {
    const args = claudeCliArgs(schema, 'prompt.txt', 'opus', 'medium');
    expect(args[0]).toBe('-p');
    expect(args).not.toContain('--bare'); // --bare ignores subscription OAuth and demands an API key
    expect(args[args.indexOf('--tools') + 1]).toBe('');
    expect(args[args.indexOf('--setting-sources') + 1]).toBe('');
    expect(args).toContain('--strict-mcp-config');
    expect(args).toContain('--no-session-persistence');
    expect(args).toContain('--disable-slash-commands');
    expect(args[args.indexOf('--system-prompt-file') + 1]).toBe('prompt.txt');
    expect(args[args.indexOf('--model') + 1]).toBe('opus');
    expect(args[args.indexOf('--effort') + 1]).toBe('medium');
    expect(JSON.parse(args[args.indexOf('--json-schema') + 1])).toEqual(schema);
  });
  it('strips API credentials so the subscription is billed, but keeps a subscription OAuth token', () => {
    const env = subscriptionEnv({ ANTHROPIC_API_KEY: 'k', ANTHROPIC_BASE_URL: 'u', ROLL20_HTTP_TOKEN: 't', CLAUDE_CODE_OAUTH_TOKEN: 'o', PATH: 'p' });
    expect(env).toEqual({ CLAUDE_CODE_OAUTH_TOKEN: 'o', PATH: 'p' });
  });
  it('prefers an explicit executable and falls back to PATH off Windows', () => {
    expect(claudeExecutable({ DM_CLAUDE_EXE: 'C:/x/claude.exe' }, 'win32')).toBe('C:/x/claude.exe');
    expect(claudeExecutable({}, 'linux')).toBe('claude');
  });
  it('reads structured_output and usage from the CLI result', () => {
    const stdout = JSON.stringify({ type: 'result', subtype: 'success', is_error: false, structured_output: { narration: 'Hi' }, result: '{"narration":"Hi"}',
      usage: { input_tokens: 2, output_tokens: 9 }, modelUsage: { 'claude-opus-5-5': {} }, duration_ms: 1200 });
    const { structured, usage } = parseCliResult(stdout + '\n');
    expect(structured).toEqual({ narration: 'Hi' });
    expect(usage).toMatchObject({ model: 'claude-opus-5-5', output_tokens: 9, durationMs: 1200 });
  });
  it('treats a CLI error result as a failure, not a reply', () => {
    expect(() => parseCliResult(JSON.stringify({ subtype: 'error_max_turns', is_error: true }))).toThrow(/error_max_turns/);
  });
  it('redacts credentials from diagnostics', () => {
    expect(redact('Bearer abc sk-ant-api03-xyz https://x.y/z')).toBe('[redacted] [redacted] [url]');
  });
});
