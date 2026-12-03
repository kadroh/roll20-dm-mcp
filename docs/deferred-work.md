# Deferred work

## Warm hearth glow — deferred at user request, 2026-11-25

Return to the Drowsy Lantern's fireplace appearance later. No further glow work is needed for the current live test.

The user confirmed that untinted Roll20 light looks clear and works with player vision and wall blocking. Keep the working light color `transparent`; orange and pale-white tints washed out the map and tokens in player view.

When revisiting this, add a localized warm glow near the fireplace in the artwork, preserving floor and token contrast. Continue using Roll20 dynamic lighting for visibility and wall blocking. Validate the result in player view before adopting it for generated maps.

Current tested hearth source: object layer, 70 × 70 pixels, 60 feet of bright light, low light disabled, color `transparent`. Page daylight is off and vision updates continuously. Do not return to the earlier one-pixel hidden light setup without a separate live test.
