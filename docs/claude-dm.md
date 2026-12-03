# Claude DM backends

Updated 2026-12-03. The text DM (`scripts/dm-loop.mjs`) calls the model through `scripts/dm-model.mjs`. `DM_BACKEND` selects the backend:

| `DM_BACKEND` | Transport | Billing | Use |
|---|---|---|---|
| `claude-cli` (default) | `claude -p` (headless Claude Code) | Your Claude subscription | Testing |
| `claude-api` | Anthropic Messages API, structured outputs | API account (`ANTHROPIC_API_KEY` or `ant auth login`) | Production target |
| `codex` | Desktop Codex executable (`scripts/dm-codex.mjs`) | ChatGPT subscription | Previous behaviour |

All three receive the same instructions, the same compacted context (the last 12 public chat entries plus durable records, from `compactContext`) and the same `replySchema`. The controllers downstream still validate every reply. No backend retries automatically or falls back to another model. Failures pause the loop, and **pause** cancels an in-flight call.

## Claude CLI (subscription)

The CLI runs with no built-in tools, no MCP servers, no settings sources (so no user hooks or permissions), no slash commands and no saved session. It runs from a temp directory outside the repo, so the project `CLAUDE.md` is never sent. The reply is constrained by `--json-schema`.

`ANTHROPIC_*` variables and other tokens and secrets are removed from the child environment. This keeps calls on the subscription and stops an exported API key from moving billing to your API account. `CLAUDE_CODE_OAUTH_TOKEN` is kept because it is a subscription credential. `--bare` is deliberately not used: it accepts only API keys.

The Windows npm `claude` is a `.cmd` shim, so the runner launches `%APPDATA%\npm\node_modules\@anthropic-ai\claude-code\bin\claude.exe` directly. Set `DM_CLAUDE_EXE` if Claude Code is installed elsewhere.

Each call writes `data/dm-poc/claude-runner/last-usage.json`. Its `costUSD`-style figures are list-price estimates; subscription calls are not billed per token. Sanitized failures go to `last-error.txt` in the same folder.

## Claude API

This backend uses `beta.messages.parse` with `jsonSchemaOutputFormat(replySchema)`. The SDK removes schema keywords the API doesn't support (`maxLength`, `minimum`, `maximum`) before sending and checks them on the parsed reply; `composeCheck` checks them again. The instructions are sent as a cached system block, with the per-turn game state in the user message. SDK retries are off and the timeout is 90 seconds. A refusal or `max_tokens` stop reason pauses the loop. Usage, including cache reads, is written to `data/dm-poc/claude-api-runner/last-usage.json`.

Server-side refusal fallback is on (`fallbacks: "default"`, beta `server-side-fallback-2026-07-01`). If the model declines a turn, the API re-runs it on a fallback model inside the same call, and `fallbackUsed` in `last-usage.json` records that. Only a refusal from the whole chain pauses the loop. The SDK is 1.x, which sends API version `2026-10-21`.

## Model and effort

`DM_CLAUDE_MODEL` sets the model. The CLI takes an alias (`opus`, `sonnet`, `haiku`); the API takes an id. Both default to Opus 5.5. `DM_EFFORT` defaults to `medium`, matching the earlier Codex setting. To use less of your subscription allowance during long test sessions, try `DM_CLAUDE_MODEL=sonnet`.

## Validation

`node scripts/test-codex-dm.mjs` and `node scripts/test-codex-dm.mjs --saved-travel` each make one call through the selected backend and post nothing. On 2026-12-03 both passed on `claude-cli` with Opus 5.5 at medium effort. The model returned a structured travel proposal and made no board changes, including in the saved-travel case where the smaller Codex model (Luna) had failed. A single call took about 4 s, with roughly 3.4k input tokens. Offline coverage is in `test/dm-claude.test.ts`.

## Agent DM (DM_MODE=agent)

Set `DM_MODE=agent` and start the loop as usual. Claude is then the DM: `scripts/dm-agent.mjs` runs
`claude -p` with the roll20-dm tools and resolves each player message itself (reads the board, rolls
through Roll20, applies HP and conditions, moves NPCs). Rules: `skills/dm-agent.md`. Without the
setting the loop is unchanged (classic reply form plus the typed-command combat engine).

In agent mode:
- The typed-command combat engine never starts. Party readiness, rate limits, pause/resume, the
  in-flight journal and group-agreed scene changes (which prepare the next map) work as before.
- When the agent needs a player's roll it says so; that player's next roll (a `/roll` or a 2024-sheet
  roll card, which the loop now reads and summarises) is sent back with the original action.
- A turn interrupted after the agent started is never replayed automatically (phase `agent-acting`).

Guardrails: the agent may only use the tools in `AGENT_TOOLS` (reads, dice, HP, conditions, NPC
initiative) plus its own `roll20-dm-agent` server; everything else is denied (`--permission-mode
dontAsk`), and destructive tools are also denied by name. The MCP token is passed in a temp config
file that is deleted after each turn.

### NPC movement (roll20-dm-agent server)

`scripts/agent-tools-server.ts` gives the agent `get_scene_grid` (the published grid and visible
tokens, in cells) and `move_npc`. A move runs the same path checks as the classic NPC move
(`checkPath` in `dm-movement.mjs`): the page's lighting walls must match the published map, every step
is one cardinal cell onto walkable terrain, and no step enters an occupied cell. It also refuses
players' tokens (directly or through their sheet), hidden tokens, locked or large tokens, and paths
over 12 cells. Each move is journalled in `data/dm-poc/agent-moves` before the write and read back
after; an unconfirmed move blocks further moves until someone inspects it. It works only on the
active published scene of the test campaign.

### Player stats come from the sheet

The test campaign keeps player HP on the 2024 sheet (`set_pc_hp_source sheet`, field `hp`). On that
sheet `hp_current` has no usable maximum, so `hp` is the field to use. Read player stats with
`get_sheet_item` (`hp`, `ac`, `speed`, `initiative_bonus`, `pb`, `<ability>_mod`, ...): plain attribute
reads come back empty, and the agent rules forbid deriving a stat.

### Running one turn by hand

`npx tsx scripts/agent-turn.ts --as "<character>" [--roll "<results>"] [--post] "<action>"`, or
`--operator "Run the NPC turn for <name>"`. Without `--post` the narration is only printed; the tool
calls land on the board either way.
