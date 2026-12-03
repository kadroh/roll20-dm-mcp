# Player readiness gate

The deterministic `player-readiness.mjs` assessor separates structural readiness from a player's own view/control/sheet confirmation. The TS adapter reads live campaign/page/token/character and sheet data. `player-readiness-client.mjs` serializes helper processes, preventing confirmation-file races when multiple players acknowledge together. No AI inference or model call is involved.

DM gates run at connection, resume, before processing queued actions, after map activation, and after party changes. A new participant pauses ordinary story work until the GM confirms the roster. Combat prepare/start also require readiness. A successful gate refreshes the DM's active character bindings so a replacement character does not retain stale sheet lookup IDs.

Public `player ready` is bound to the actual sender player ID, never the displayed character name. A receipt fingerprints character, token, ownership, page, vision and lighting configuration. Map changes, token replacements and relevant lighting changes invalidate it; normal movement and HP changes do not. Confirmation means the player attests they can see, control and edit; API readback cannot prove browser rendering.

Only a missing `has_bright_light_vision` property may be initialized to true, on an otherwise valid exclusively controlled token with no blindness marker. Explicit false is not overridden. No darkvision, emitted light, fog, daylight, HP or ownership is granted. Readback verifies each scoped repair. Light-source presence is a preliminary check, not a geometric visibility proof.

Readiness receipts live in `data/dm-poc/player-readiness.json`. Missing, unsupported or ambiguous state fails closed with an explanation. Current limits follow scene transitions: 1–6 players, one standard-size active token each, D&D 2024 sheet. Combat roster limits remain separate.

Validation: pure readiness tests plus existing character setup, transition, group consent and session tests. Live read-only inspection found both current players structurally ready; human confirmations remain outstanding. End-to-end confirmation via the running DM is still to be exercised.
