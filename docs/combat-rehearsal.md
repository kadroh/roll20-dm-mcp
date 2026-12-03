# Adaptable combat rehearsal

The live rehearsal is deliberately two controlled heroes and one Practice Bandit. It is separate from the narrative DM, uses actual Roll20 dice, and restores starting HP, token positions and tracker on completion. The completed session on 2026-11-25 has setup `restored`, combat `complete`, and no pending operation. No new encounter was started during offline expansion.

## Boundaries

- `combat-sheet-rolls.mjs`: character-bound, weapon-row-bound Beacon adapters. Evaluated dice are normalized independently of weapon names. Unknown layouts return specific reasons.
- `combat-controller.mjs`: deterministic initiative, turn/phase ownership, hits, critical status, damage, knockout stop and event deduplication. Sheet damage is already evaluated; it is never doubled again.
- `combat-event-policy.mjs`: chat/message/roll identity deduplication and pre-turn timestamp rejection.
- `combat-board-policy.mjs`: melee reach, blocked corners, orthogonal movement budget, restart reconciliation.
- `combat-live.ts`: serialized live I/O, journal-before-write, HP readback, shared DM lock, tracker, prompts, restore. Ambiguous HP writes retain the pending intent for inspection, never automatic replay.

## Implemented formats and evidence

Captured live: Kekha's ordinary Greataxe attack (+5) and damage (1d12+3), with public Beacon metadata and evaluated dice. Sanitized fixtures retain roll structure but omit avatars and signatures. Tests cover weapon renaming without special cases.

Offline fixtures additionally cover:

- Standard damage dice, multiple dice in a group and multiple damage groups with additive integer modifiers.
- Explicitly marked critical damage: evaluated totals are applied once. A maximum damage die does not imply a critical.
- Advantage/disadvantage represented by one evaluated d20 group, two dice, explicit dropped-die selection and a matching displayed total. Other Beacon layouts need captured fixtures before support.
- Wrong character, wrong weapon, private rolls, mismatched totals, unsupported arithmetic, duplicates, queued early rolls, wrong turns, knockout and changed live state.

Mixed damage currently sums against the practice target, which has no resistance/immunity rules. It is not a general resistance or damage-type engine. Multi-total displays, additional effects, spell actions and alternate layouts fail closed rather than guessing.

## Restart and timing

`pause` in the terminal or Ctrl+C requests a checkpoint pause after the current serialized operation. `stop` restores and ends. A player-turn resume compares the saved campaign page, all combatant HP and ordered tracker against live state before prompting. Unresolved intents or proposed HP outcomes block resume.

The earlier `resume-combat-player.ts` was a one-time operator migration after a verified stopped process; it skips diagnostic chat and removes a stale lock. It is not an unattended recovery mechanism and must not be used against an active controller.

Rolls predating the named turn are rejected even if processed after another player's turn ends. Reposted sheet roll IDs cannot apply damage again. Story and combat share one running lock. The rehearsal makes no AI calls.

## Remaining live validation and rules

The newer advantage, critical and mixed-damage adapters are offline-tested, not yet verified against fresh live cards. Capture unsupported cards, add sanitized fixtures, extend the adapter, and retain strict character/weapon/phase binding. Do not claim universal sheet support.

Still outside this bounded rehearsal: ranged distance and cover, reach weapons, reactions/opportunity attacks, spells/saves/AoE, concentration, conditions, temporary HP, resistance/immunity/vulnerability, damage-type allocation, Cleave and other masteries, extra attacks, death saves and general encounter rosters. A capability-aware rules layer is needed before those actions should be automated.

Latest validation: 45 targeted tests passed; live TypeScript entry bundled as ESM successfully. No Mod redeploy is required for these controller changes.
