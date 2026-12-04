# assets

Committed visual assets (README + wiki screenshots, diagrams). See `docs/SCREENSHOTS.md`
for what goes here and how to capture each. `assets/*.png|jpg` is exempted from the repo-wide
image ignore in `.gitignore`.

## Battlemap art

The DM's generated maps (`scripts/map-art.mjs`) are painted from these folders. The map grid stays
the source of truth for walls, movement, cover and fog; the art only paints it.

- `textures/`: CC0 ground, floor and wall textures from ambientCG, listed with their sources in
  `textures/manifest.json`. Committed; without them the flat renderer is used.
- `local/` (gitignored): an optional prop pack you supply. Any kind it doesn't cover is drawn by
  the fallback shapes in `scripts/map-art-objects.mjs`, so maps work without one.
- `prop-presets/fa-core.json`: the mapping for Forgotten Adventures' free Core Mapmaking Pack. Unzip
  its PNG parts to `assets/local/fa-core`, then run `node scripts/build-fa-props.mjs --install` to
  write `assets/local/props.json` (it measures each image, so run it rather than copying the
  preset). For another pack, `node scripts/draft-props.mjs <folder>` drafts a mapping from file names.

### The look of a map

A layout's optional `style` sets the biome (what open ground, trees and clutter look like), wall and
floor materials, wealth and time of day; omitted fields follow the biome (`scripts/map-art-style.mjs`).
`style.seed` sets the adventure's look: wood tone, cloth colours, tree variant and a faint colour
cast. The DM loop gives each adventure its own seed (kept in its memory, or `DM_MAP_LOOK`), so every
map of one adventure shares a feel and the next adventure looks different.
