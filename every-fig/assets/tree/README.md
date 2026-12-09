# Tree art

The tree is drawn from the pieces below. Until real art is added, each one is a **placeholder**
drawn by `scripts/make-placeholder-art.js` (the `*.png` files in this folder; `placeholders.json`
lists them).

## Adding the real art

1. Draw each piece in ink and soft watercolor **on plain white paper** (scan or export it on white;
   no transparency needed). Put the files in `raw/` with the names below (`.png`, `.jpg`, `.webp`
   or `.tif`; `leaf-1` and `leaf_1` both work).
2. From `every-fig/`, run:
   ```bash
   node scripts/process-tree-art.js
   ```
   It turns the white transparent (soft edges, no white halo; art that already has a real
   transparent background keeps its own), trims the empty space, fits each
   piece to its frame, and writes it to `art/` at 2x and 3x (`name@2x.png`, `name@3x.png`, plus
   `name.png`, a copy of 2x, which the web build loads). It also rewrites
   `src/tree/art.generated.ts`, which tells the app which real pieces exist.
3. Start the app (or `npx expo export -p web`): the tree uses the real pieces. Anything without a
   real version keeps its placeholder. Leaves and figs are all-or-nothing: once there is one real
   leaf, only real leaves are used.

`art/` is rebuilt from `raw/` on every run, so remove a file from `raw/` and run the script again
to take it out. Commit `raw/`, `art/` and `src/tree/art.generated.ts` together.

The script warns about files it does not recognise and about drawings too small to stay crisp
at 3x. Draw every piece at least at its 3x size; larger is better (it is scaled down).

### Generating it with the OpenAI image API instead

`scripts/generate-tree-art.js` paints the pieces with `gpt-image-1` (storybook style: loose ink
outline, visible brush strokes, soft watercolor bleeding past the lines) and saves them to `raw/`:
5 leaves, 5 figs, 1 grass, bark, ground and paper. Leaves, figs, grass and bark are asked for on a
transparent background; ground and paper are full textures.

```bash
echo 'OPENAI_API_KEY=sk-...' >> .env       # .env is git-ignored; the key is never printed
node scripts/generate-tree-art.js          # makes every piece not yet in raw/
node scripts/generate-tree-art.js fig-3    # redo one piece you didn't like
node scripts/process-tree-art.js           # then clean up and wire in as above
```

It skips pieces already in `raw/` unless you name them or pass `--force`, since each image costs
money (about $0.17–0.25). Look at the leaves and figs before committing; delete any that look
off from `raw/` and run `process-tree-art.js` again. `bark.png` is made because it was asked
for, but the app does not use it (see below). Behind an HTTPS proxy, add `NODE_USE_ENV_PROXY=1`.

## The pieces

Sizes are the frame each piece ends up in: 1x (the app's drawing units), then the 2x and 3x
files the script writes. "Faces" is the direction to draw it in: the app turns and bends pieces
itself, so draw them exactly this way round.

| File in `raw/` | Frame 1x / 2x / 3x (px) | Faces | Notes |
|---|---|---|---|
| `leaf-1.png` … `leaf-5.png` | 128x128 / 256x256 / 384x384 | **Pointing right** (0°), lying horizontal, stem on the left | 1 to 5 versions. The stem's end goes at the left middle of the frame, so keep the leaf level, not tilted. Each leaf's version comes from its path's stored seed, so a tree always looks the same. |
| `fig-1.png` … `fig-5.png` | 128x128 / 256x256 / 384x384 | **Hanging straight down**, stem at the top | 1 to 5 versions. The stem's tip goes at the top centre. |
| `grass-1.png` … `grass-3.png` | 128x128 / 256x256 / 384x384 | **Upright**, standing on its base | One tuft of a few blades. Stands on the bottom centre. Ink only, or with a faint wash. |
| `cluster-1.png` … `cluster-3.png` | 256x256 / 512x512 / 768x768 | Any way (turned at random) | A loose cluster of 7-10 leaves in light, faded greens, gaps between them. Drawn behind the branches. |
| `trunk-1.png` … `trunk-5.png` | 384x1024 / 768x2048 / 1152x3072 | **Upright**: roots at the bottom, top cut flat | Stage 1 young, stage 5 mature (30+ branches). Draw it to fill a 3:8 frame: roots at the bottom edge (they may flare to the sides), the trunk **72%** of the width just above the roots and **36%** at the top. Stretched to the trunk's height, so prefer vertical bark detail. |
| `branch-1.png` … `branch-6.png` | 512x96 / 1024x192 / 1536x288 | **Horizontal, running left to right** | A straight piece of branch, both ends cut flat and solid (pieces join end to end). Draw it about **9 times as long as it is thick**; it is stretched to fill the middle 60% of the frame. Give it an ink outline along both long edges. Flipped top-to-bottom on left-side branches, so keep the shading even. |
| `branch-tip.png` | 192x96 / 384x192 / 576x288 | **Pointing right**: thick end on the left | The growing end: as thick as a branch piece on the left, tapering to a point on the right (about 3.3:1). Bent into curls, so keep it simple. |
| `ground.png` | 768x240 / 1536x480 / 2304x720 | Horizontal | A soft watercolor wash that fades out with **no hard edge**, maybe a few faint ground lines; no grass, no outline. The trunk stands on the horizon, 32% down from the top. Stretched wider as the tree grows. |
| `paper.png` | 512x512 / 1024x1024 / 1536x1536 | Any | A seamless tile of white storybook paper. Stays opaque. |

**Wood** (trunk, branch pieces, tip) is made solid inside its ink outline, so branches can tuck
behind each other. Outline the long edges; a pale highlight inside the outline stays (opaque).
A soft wash outside the outline stays soft.

**Ground**: the script keeps the whole image (no trimming) but removes its white like the other
pieces. An opaque ground would show as a white box on the tiled paper.

There is no separate bark texture (`bark.png`): wood is drawn from the whole pieces above, with
their outlines, bent along each branch.

## Conventions the app relies on

These live in `ART_METRICS` in `src/tree/art.ts` and in `scripts/process-tree-art.js`: wood band
60% of the branch/tip height, trunk 72%/36%, leaf stem at (0, 64), fig stem at (64, 4), grass base
at (64, 124), ground horizon at 32%. If they change, change both.
