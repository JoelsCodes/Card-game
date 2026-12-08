# Every Fig

Inspired by the fig tree in Sylvia Plath's *The Bell Jar*, but flipped: you don't have to
choose one life. Every path you try becomes a branch on your own tree, and nothing you've
tried ever withers.

React Native + Expo (SDK 58, Expo Router), React Native Skia for the tree, Supabase for
accounts, data and photos.

![Onboarding](docs/preview-onboarding.png)
![Tree](docs/preview-tree.png)

*Previews are from the web build in a 390x800 headless browser with placeholder art.*

## Run it

```bash
npm install                 # also copies Skia's canvaskit.wasm into public/ for web
cp .env.example .env.local  # optional: add Supabase keys (see below)
npx expo start              # needs a development build (Skia, Reanimated): npx expo run:ios|android
```

Without Supabase keys the app runs on an on-device **local store** (no accounts, no sync,
no sharing), which is handy for trying it out and for tests.

### Supabase

1. Create a project, enable **Anonymous sign-ins** (Authentication > Sign In / Providers).
   Everyone starts anonymous; linking an email later keeps their tree.
2. Apply `supabase/migrations/*.sql` (`supabase db push`, or paste into the SQL editor).
3. Put the project URL and publishable (anon) key in `.env.local`.

## Project layout

```
src/
  app/                      Expo Router screens
    _layout.tsx             fonts, gesture root, TreeProvider, stack
    index.tsx               routes to onboarding or the tree
    onboarding/             1 name · 2 seed planting · 3 choices · 4 something new
    tree.tsx                the tree, share toggle, + button
    add.tsx                 add an entry (note / photo / journal) to a new or existing path
    branch/[id].tsx         a branch's entries, share this branch
  tree/
    layout.ts               PURE layout: branches + entries -> geometry, hit testing
    layout.test.ts          unit tests (node --test)
    TreeCanvas.tsx          Skia drawing, pan / pinch / tap
    art.ts                  art manifest + drawing conventions
    random.ts               seeded randomness
  config/growth.ts          every growth number (fig threshold, trunk, branches, zoom)
  data/
    store.ts                TreeStore interface
    supabaseStore.ts        Supabase implementation
    localStore.ts           on-device implementation (no keys configured)
    TreeProvider.tsx        React context: useTree()
  components/               paper page, ink buttons/inputs, seed-planting animation
assets/tree/                tree art (placeholders now; see its README)
supabase/migrations/        schema, RLS, storage, feed view, onboarding RPC
supabase/tests/             Postgres-level RLS checks (run.sh)
tests/e2e/web.js            headless walk-through on the web build
scripts/make-placeholder-art.js
```

## Data model

| Table | What it holds |
|---|---|
| `profiles` | one per user: `display_name`, `tree_visibility` (private / shared), `onboarded_at` |
| `limbs` | main limbs the trunk grows on its own (structure only): `ordinal`, `side`, `angle`, `seed` |
| `branches` | a path: `title`, `origin` (choice / trying / path), `parent_branch_id` + `fork_entry_id` (sub-paths), stored placement `limb_id`, `attach_t`, `side`, `angle`, plus `layout_seed`, `visibility`, `entry_count`, `last_grown_at` |
| `entries` | one segment each: `kind` (note / photo / journal), `name` (required), `body`, `photo_path`, and the segment's look: `segment_variant`, `segment_scale` (0.85-1.15), `segment_angle` (degrees) |
| `follows` | `follower_id` -> `followee_id` |
| `photo_limits`, `default_photo_limits` | per-user photo quota; no row / null = unlimited |
| `feed_items` (view) | shared trees and shared branches, with owner name and growth stats |

- **Private by default.** RLS lets others read a branch only if it is shared or the whole tree is.
- The segment's random look is chosen **once** when the entry is saved and stored, so the tree
  looks identical on every device and never shuffles.
- There is no decay state anywhere: branches never wither.
- **Sub-paths** (`*_branch_forks.sql`): a path can be a sub-path of another of the same user's
  paths, forking off at one of its entries (default: its latest). A trigger blocks loops and other
  people's paths; deleting the parent turns its sub-paths into paths of their own.
- **Placement** (`*_limbs_and_placement.sql`): each path's limb, attach point, side and angle are
  stored when it is created (by `src/tree/placement.ts`, or filled by a trigger for onboarding) and
  cannot change afterwards, so the tree draws the same everywhere and a time lapse can replay it.
- Photos live in the private `entry-photos` bucket at `{user_id}/{entry_id}.jpg`. The upload
  policy calls `photo_quota_ok()`; to limit storage later, set `default_photo_limits` or add a
  `photo_limits` row. No payments or ads.
- `complete_onboarding(name, choices[], trying)` creates the profile, starting branches and their
  first entries in one transaction.

## How the tree grows

All numbers are in `src/config/growth.ts`.

- **Limbs**: the trunk grows a new main limb on its own about every 8-10 paths, on the lighter
  side at a random angle. Limbs are structure only (no entries, no label, not tappable) and
  lengthen and thicken a little with each path on them.
- **Branches**: every path is a branch. A new path sprouts from a random point along a limb
  (favoring limbs and sides with fewer paths), angled up and outward; from the trunk while there
  are no limbs yet.
- **Forks**: only a sub-path (e.g. Baking under Cooking) forks a branch, off its parent path.
- **Spacing**: attach points on the trunk and on each limb stay at least 1.5 leaf clumps apart.
  When a new branch would not fit, it goes further up or out and the trunk or limb grows to make
  room. Limbs also lengthen slowly as the whole tree grows; early limbs spread low, later ones
  reach up, so the crown stays rounded and widens as it rises.
- The trunk gets **taller** with every path and entry (new limbs grow near the top) and **thicker**
  with every branch (mature at about 30, then it keeps going). It tapers into its limbs, which
  alternate sides and spread evenly up its height. Above the last limb it curves (away from the
  newest limb) into one more leafy **crown limb** that tapers to a fine tip, drawn as one piece of
  wood with the trunk so no seam or blunt end shows. Trunk art steps through 5 stages.
- Everything is placed from stored values and creation order, so older parts never move: the tree
  at any earlier moment is the same tree cut short (tested), ready for a time lapse.
- Each **entry** adds one curved segment (85-115% of the base length). Branches wander in slow
  waves and most end in a curl; wood thickness follows how much grows beyond each point, so limbs
  taper to twigs. The straight hand-drawn images are bent along these curves (Skia meshes).
- **Foliage** never hides the branches: clumps of 3-5 leaves (30-54 units) along the outer wood
  and around the tips, and
  loose hand-inked leaf clusters (faded greens, crisp edges) *behind* the wood, with gaps.
- **Labels** sit at branch tips, fully on screen, never overlapping each other or any wood
  (`src/tree/labels.ts`, laid out when the view comes to rest). A name that does not fit is hidden:
  the first tap on its branch shows it, the next tap (or tapping a name) opens the path.
- The view opens with the ground near the bottom and the tree standing a set share of the screen
  height by path count (`view.heightOnScreen`: 5 paths 35%, 30 paths 60%, 80 paths 90%, then
  past the top: pan up). It pans in every direction.
- A branch bears **figs** from `figs.minEntries` (5) entries, one more every 3 entries.
  `figs.minDaysSpan` can require the entries to span some days.
- Drag to follow branches past the screen edge, pinch to zoom, tap a branch (or its label or figs)
  to open its entries.

## Tests

```bash
npm run typecheck
npm test                                              # layout unit tests
npx expo export -p web && NODE_PATH=$(npm root -g) node --import tsx tests/e2e/web.js   # headless walk-through
supabase/tests/run.sh                                 # schema + RLS on a throwaway Postgres
```

## Not built yet

- Feed screen and follow buttons (schema, RLS and the `feed_items` view are in place).
- Email sign-in / linking an email to the anonymous account.
- Editing or deleting entries.
- Payments and ads (intentionally left out).
