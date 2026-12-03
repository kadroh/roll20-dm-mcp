# Spell attack roll module

## Implemented engine boundary

`scripts/story-spell-attacks.mjs` resolves a normalized, already-verified single-target spell attack. It checks d20 totals and advantage/disadvantage selection, natural 1/20, target AC and cover, grid range, wall blocking, typed damage, defenses and temporary HP. A critical hit requires a matching critical damage result; a miss needs no damage card. Leveled spells return a proposed single slot decrement; a cantrip can omit a slot. Invalid inputs and out-of-range or blocked targets do not change HP or return a resource spend.

This module is intentionally not wired to story chat yet. The Roll20 2024 sheet's real spell attack/damage card structure has not been captured in this project. The weapon card adapter only accepts `repeating_attack`; treating a spell card as that action would be unsafe and would misread many sheets. Do not invent a player command that asks them to type their modifier or damage.

## To finish from a real public sheet card

Capture sanitized public attack and damage cards for one attack spell, plus a cantrip. Keep the evaluated d20(s), bonus, advantage marker, evaluated damage dice, damage-type breakdown, character ID, spell row/action identity and slot field mapping; remove player IDs, cookies, campaign IDs and unrelated character details. Then add a strict adapter for that observed action shape, attach it to the pending story turn, and verify one slot decrement and one damage application across a restart. Confirm the selected spell, range, target and action/bonus-action cost from the sheet before enabling arbitrary spells.

Current engine tests use synthetic normalized records. They are regression tests for the rules boundary, not evidence that real Roll20 spell cards are parsed or that live resource updates work.
