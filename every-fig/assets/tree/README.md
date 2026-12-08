# Tree art

Every image here is a **placeholder** drawn by `scripts/make-placeholder-art.js`.
`placeholders.json` lists each placeholder with its hash. Replace a file with the
real hand-drawn art under the **same name** and the app uses it. The script never
overwrites a file whose hash no longer matches, so real art is safe.

Style: storybook illustration, ink line with soft watercolor wash, transparent
background (except the paper). Export as PNG at the sizes below or any multiple.

| File | Size | Anchor / convention |
|---|---|---|
| `trunk_stage_1..5.png` | 384 x 1024 | The whole trunk, roots at the bottom edge, top edge cut flat. Stretched to the trunk's height (so prefer vertical bark detail). Keep the trunk centered: **72%** of the image width just above the roots, **36%** at the top; roots may flare to the edges. Stage 1 is a young tree; stage 5 is mature (30+ branches). The wood must be **opaque** so branches tuck behind it cleanly. |
| `branch_segment_1..6.png` | 512 x 96 | A straight-ish piece of branch running from the left edge (joins the trunk or previous piece) to the right edge (joins the next piece). The wood is the middle **60%** of the height, centered. Both ends should be cut flat and the wood **opaque** so pieces join cleanly; they overlap 6%. Mirrored vertically on left-side branches. |
| `branch_tip.png` | 192 x 96 | The growing end of a branch, same thickness as a segment at the left edge, tapering to a point on the right. |
| `leaf_1..3.png` | 128 x 128 | Stem at the **left middle**, leaf pointing right. |
| `fig.png` | 128 x 128 | Stem at the **top center**, fig hanging down. |
| `paper_texture.png` | 512 x 512 | Seamless tile of white storybook paper. |

To add more segment or leaf variations, add the files and list them in
`src/tree/art.ts`. Nothing else changes.
