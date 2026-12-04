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

### Fights and hidden creatures (roll20-dm-agent server)

The agent runs the turn order itself, through guarded tools; the raw turn-order tools stay denied.
- `start_initiative` marks a fight starting; NPCs roll with `roll_initiative` (npcOnly); each player's own
  roll goes in with `record_initiative` (refused for NPCs, needs a whole-number total).
- `begin_combat` refuses until every visible player has initiative and an NPC is in, then sorts the order.
- `end_turn(expectedCurrent)` refuses unless that token is the current turn, so a turn cannot be skipped
  twice; it skips creatures that left play and counts rounds. A rotation that may have partly landed
  marks the fight `uncertain`, which stops automatic NPC turns.
- `end_combat` refuses while living hostile NPCs remain, unless they fled or surrendered.
- `reveal_token` brings a hidden (GM-layer) NPC onto the board where it stands; `get_scene_grid` lists
  hidden NPCs, which the rules keep out of narration until revealed.

Fight state is kept in `data/dm-poc/agent-combat.json`. In agent mode the loop plays the current NPC's turn
before queued player messages, at most 12 in a row, and pauses if a turn did not pass or was uncertain.
In the DM window, `combat status` shows the state; after fixing the turn order by hand in Roll20,
`combat resume` takes whoever is on top as current. To play an NPC turn by hand:
`npx tsx scripts/agent-turn.ts --npc`.

Live on the test campaign (2026-12-03): ambush (bandit revealed, initiative 18/14/6), bandit moved
15 ft and hit, an out-of-turn action was refused, round 2 began on the bandit, the hero killed it and
the agent ended the fight.

### Reactions during NPC turns

An NPC turn can stop where players may react. The agent returns `reactionWindow` (character names,
the trigger, and a GM-only `resumeNote` with the rest of the turn) and does not end the turn. The
loop appends "Reaction: <names>, answer with your roll or say "no" within N seconds", takes each named
player's first message (roll or text) as their answer, even while paused, and resumes the same NPC
turn with `reactionAnswers` once all answered or the time is up (`DM_REACTION_SECONDS`, default 60).
Other players' messages wait in the queue meanwhile. At most 3 windows per NPC turn, then it pauses.
DM window: `reaction skip` stops waiting; `combat status` shows an open window.

`move_npc` enforces opportunity attacks: a path that leaves a player's 5-foot reach is refused, naming
them, unless `reactionsSettled: true` (they already answered this turn, or the creature Disengaged).
Manual runner: `agent-turn.ts --npc ["note"]` stops at a window and saves it; `--answers '{...}'` resumes.

Live on the test campaign (2026-12-03): a wounded bandit next to Kekha first chose Disengage (no
window, correctly); made to move and shoot instead, its move was refused, it opened a window for
Kekha, and on resume resolved her missed opportunity attack, moved, shot and ended its turn.

### Model-call allowances

Agent mode replaces the shared 6-per-minute limit: NPC turns and reaction resumes have their own
allowance (15 a minute), player messages 12 a minute for the party and 4 per player. Running out
waits a few seconds and carries on instead of pausing the table. Classic mode is unchanged.

### Enemy stat blocks and sheet resources (roll20-dm-agent server)

**Enemies without a sheet** carry a checked stat block on the token, as the named value `stats`
(GM-only notes, direct RTDB, no relay redeploy; `scripts/npc-stats.mjs`):
- The map publisher writes one for every enemy spawn with an `opponentProfile` (journaled as
  `statsWritten`, read back with the HP bar before it counts).
- `get_npc_stats` returns it with the token's HP bar. For a standard creature with no block, the agent
  records the published stats once with `record_npc_stats` (it refuses to replace a block, refuses
  tokens with a sheet, and accepts only dice-only damage and real damage types).

**Player resources** (`scripts/sheet-resources.mjs`): `get_sheet_resources` reads spell slots, hit dice,
temporary HP, inspiration, exhaustion, death saves and class resources; `update_sheet_resource` spends
or regains one (over-spending is refused); `take_rest` applies a 2024 short or long rest, never during a
fight. Every write is read back. On the 2024 sheet a class-resource row (Rage...) refuses
`setSheetItem` in every form; it is written through the computed property `repeating_resource` with
`args: ["$<row>", "current", value]` (verified live 2026-12-03), after re-checking the row's name.
Partial short-rest recoveries (a 2024 Barbarian's one Rage) are left to the agent's rules.

Live on the test campaign (2026-12-03): the agent recorded the SRD Bandit on an ambush, spent Kekha's
Rage on the sheet when she raged, ended the fight on a surrender and long-rested Rage back to 2/2.

### Player stats come from the sheet

The test campaign keeps player HP on the 2024 sheet (`set_pc_hp_source sheet`, field `hp`). On that
sheet `hp_current` has no usable maximum, so `hp` is the field to use. Read player stats with
`get_sheet_item` (`hp`, `ac`, `speed`, `initiative_bonus`, `pb`, `<ability>_mod`, ...): plain attribute
reads come back empty, and the agent rules forbid deriving a stat.

### Running one turn by hand

`npx tsx scripts/agent-turn.ts --as "<character>" [--roll "<results>"] [--post] "<action>"`, or
`--operator "Run the NPC turn for <name>"`. Without `--post` the narration is only printed; the tool
calls land on the board either way.

## Adventures (DM_ADVENTURE)

`DM_ADVENTURE=adventures/<name>.md` gives both DMs a GM-only adventure brief: the agent DM's rules and
the classic reply model (which also designs scene maps) get it appended, with the rule that secrets
stay hidden until the players find them. Without it a new story opens at the village inn as before.
`scripts/adventure.mjs` loads it (12,000 characters at most).

To start a new adventure, stop the DM loop and run `node scripts/new-adventure.mjs` (`--dry-run` to
preview). It moves `data/dm-poc/memory.json` and `agent-combat.json` into `data/dm-poc/archive/<time>/`,
so the next loop starts with no history, a new map look and a fresh group roster. Nothing in Roll20
changes, and character bindings and readiness receipts are kept. It refuses while the loop is running
or a fight is in progress.

`adventures/the-cold-forge.md` is a one-hour test adventure that touches every DM feature once: talk,
a check, group-agreed travel to a newly drawn forge map, a hidden archer, a short fight with movement
and an opportunity attack, a parley, sheet resources, and short and long rests.

**The opening.** In agent mode a new story no longer waits in silence for a player to speak. Once the
party is confirmed and the loop resumes, the DM starts a scene change to the adventure's opening scene,
already agreed (confirming the party for a new adventure is that agreement). It runs through the normal
group-transition path, so a new map is designed, published and activated, and only the party's tokens
move onto it: nothing from an earlier story stays on screen. After the players confirm the new map
(`player ready`, then `resume`), the DM welcomes the characters and asks a setup question or two.
`memory.openingScene` and `memory.opened` keep each step to once per story.

`new-adventure.mjs` keeps the confirmed party (and the list of chat messages already handled) in a
fresh `memory.json`, so a new story needs no `join party` / `party all`; `--new-party` drops it.
