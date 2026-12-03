# Condition lifecycle

`scripts/condition-state.mjs` stores serializable condition effects on each actor. Apply effects with a source, duration in target turns, expiry at the target's start or end boundary, and optional repeat-save metadata. Reapplying the same condition from the same source replaces its state; a repeated event key is ignored. Different sources remain separate. Conditions can be removed by source or by name.

`story-turns.mjs` resolves expiry and repeat saves as initiative advances. Save modifiers must come from trusted sheet data or an explicit encounter profile; this lifecycle module does not guess them. Turn state is written into the encounter so a saved fight can resume without recalculating prior boundaries.

This module tracks condition status and timing. It does not yet implement every condition's effects on movement, attacks, senses, spellcasting, or action availability. Those rules need condition-specific integration and coverage before a condition is treated as fully automated. Existing `prone` and `grappled` behavior still uses its current combat fields.
