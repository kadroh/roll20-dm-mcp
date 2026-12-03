// Chooses the DM's language-model backend. DM_BACKEND selects it:
//   claude-cli (default) — `claude -p` on your Claude subscription; cheapest for testing.
//   claude-api           — Anthropic Messages API (ANTHROPIC_API_KEY or `ant auth login`).
//   codex                — the original ChatGPT-subscription Codex runner.
// Every backend takes the same { instructions, context, schema, onChild } and resolves to the structured reply.
import { runCodexDm, dmModel as codexModel } from './dm-codex.mjs';
import { runClaudeCliDm, runClaudeApiDm, claudeCliModel, claudeApiModel, claudeEffort } from './dm-claude.mjs';

const backends = {
  'claude-cli': { run: runClaudeCliDm, label: () => `Claude CLI on your subscription (${claudeCliModel()}, ${claudeEffort()} effort)` },
  'claude-api': { run: runClaudeApiDm, label: () => `Claude API (${claudeApiModel()}, ${claudeEffort()} effort)` },
  codex: { run: runCodexDm, label: () => `Codex on your ChatGPT subscription (${codexModel}, medium reasoning)` },
};

export function dmBackend(env = process.env) {
  const name = (env.DM_BACKEND || 'claude-cli').trim().toLowerCase();
  if (!backends[name]) throw new Error(`Unknown DM_BACKEND "${name}". Use one of: ${Object.keys(backends).join(', ')}.`);
  return name;
}

export const dmModelLabel = (env = process.env) => backends[dmBackend(env)].label();
export const runDm = options => backends[dmBackend()].run(options);
