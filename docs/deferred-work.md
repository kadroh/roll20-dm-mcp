# Deferred work

## Warm hearth glow — deferred at user request, 2026-11-25

Return to the Drowsy Lantern's fireplace appearance later. No further glow work is needed for the current live test.

The user confirmed that untinted Roll20 light looks clear and works with player vision and wall blocking. Keep the working light color `transparent`; orange and pale-white tints washed out the map and tokens in player view.

When revisiting this, add a localized warm glow near the fireplace in the artwork, preserving floor and token contrast. Continue using Roll20 dynamic lighting for visibility and wall blocking. Validate the result in player view before adopting it for generated maps.

Current tested hearth source: object layer, 70 × 70 pixels, 60 feet of bright light, low light disabled, color `transparent`. Page daylight is off and vision updates continuously. Do not return to the earlier one-pixel hidden light setup without a separate live test.

## Lighting walls through the middle of wall tiles — done 2026-12-03

Generated maps used to trace a lighting wall around every face of every `#` tile, boxing each wall tile in, so players never saw a building's walls, only fog where they should be. `compileWalls` now runs walls through the middle of wall tiles (`centerline`): from outside you see the outer half of the wall art (and three quarters of each outside corner, whose two lines meet as an L), from inside the inner half, and doorways stay one tile wide. A first version crossed the lines at corners (`centerline-crossed`), which hid the corner's outer quarter; it is kept only so a page built with it still verifies. Publications record `wallStyle`; older ones without it keep verifying against the legacy `outline` geometry. Upgrade a published page in place with `npx tsx scripts/upgrade-scene-walls.ts [--bundle <id>] [--dry-run]` (creates and verifies the new walls before removing the old ones; keeps the original fingerprint via `fingerprintWallStyle`).
