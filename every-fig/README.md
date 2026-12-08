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

Without Supabase keys the app runs on an on-device **local store** (no accounts, no sync;
"shared" posts stay on the device, so nothing is moderated), which is handy for trying it out and for tests.

### Supabase

1. Create a project, enable **Anonymous sign-ins** (Authentication > Sign In / Providers).
   Everyone starts anonymous; linking an email later keeps their tree.
2. Apply `supabase/migrations/*.sql` (`supabase db push`, or paste into the SQL editor).
3. Put the project URL and publishable (anon) key in `.env.local`.
4. Moderation (needed before anything reaches the feed):
   ```bash
   supabase secrets set OPENAI_API_KEY=...        # used only by the moderate function
   supabase functions deploy moderate
   ```
   The app calls `moderate` right after each share. Also schedule it every few minutes as a
   backstop (Dashboard > Integrations > Cron, or `pg_cron` + `pg_net` calling the function URL
   with the service role key), so posts whose check failed or that changed when a branch grew
   get checked. Until it runs, posts stay pending and nobody else sees them.
5. Email sign-in uses 6-digit codes (no links to open). In Authentication > Email Templates, put
   `{{ .Token }}` in the **Magic Link** template (signing in on a new device) and the **Change
   Email Address** template (saving an anonymous tree under an email). Set up custom SMTP
   (Authentication > SMTP) before release: the built-in sender only allows a few emails an hour.
6. Account deletion: `supabase functions deploy delete-account`. It removes the caller's photos
   and auth user; everything else goes with it through on-delete-cascade.
7. Moderators: add a row to `moderators` (dashboard SQL editor:
   `insert into moderators (user_id) values ('<their user id>');`). They get "Review reported
   posts" in Account. The terms promise reports are reviewed within 24 hours.
8. Terms and privacy: set `EXPO_PUBLIC_OPERATOR_NAME` and `EXPO_PUBLIC_SUPPORT_EMAIL`, and have
   `src/legal/index.ts` reviewed before release. The web build serves them at `/legal/terms` and
   `/legal/privacy`, which can be the store listings' URLs.

## Project layout

```
src/
  app/                      Expo Router screens
    _layout.tsx             fonts, gesture root, TreeProvider, stack
    index.tsx               routes to onboarding or the tree
    onboarding/             1 name · 2 seed planting · 3 choices · 4 something new
    tree.tsx                the tree, Share and Feed buttons, + button
    share.tsx               share your tree or a branch: pick its photo, preview, check status
    feed.tsx                shared trees and branches; report, block, blocked list
    account.tsx             save the tree under an email, sign out, terms, delete account
    signin.tsx              open a tree saved under an email (6-digit code)
    legal/[doc].tsx         terms of use and privacy policy (text in src/legal)
    review.tsx              moderators: reported posts; keep, remove, or ban the owner
    edit.tsx                rename or delete a path; edit or delete an entry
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
assets/tree/                tree art: placeholders, raw/ (your art, on white), art/ (processed); see its README
supabase/migrations/        schema, RLS, storage, feed view, onboarding RPC
supabase/tests/             Postgres-level RLS checks (run.sh)
tests/e2e/web.js            headless walk-through on the web build
scripts/make-placeholder-art.js
scripts/process-tree-art.js   raw/ art -> transparent, trimmed, 2x/3x in art/ + src/tree/art.generated.ts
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
| `posts` | what you share: `kind` (tree / branch), `branch_id`, `photo_entry_id` (one photo, already on that branch), `content` (the last snapshot that passed moderation), `pending_content`, `check_status` (pending / approved / rejected), `hidden`, `report_count` |
| `reports` | `post_id`, `reporter_id`, `reason`, `note` (one per person per post) |
| `blocks` | `blocker_id` -> `blocked_id` |
| `moderators`, `banned_users` | who reviews reports; who may no longer share (service role / moderators only) |

- **Accounts** start anonymous. Saving under an email attaches it to the same account (code
  confirmed), so the tree stays. Deleting an account (`delete-account` function) removes it all.
- **Terms**: `profiles.terms_accepted_at` / `terms_version`. The database refuses posts until they
  are accepted (`posts_gate`), and from banned users. The app asks again when `TERMS_VERSION` changes.
- **Review** (`*_accounts_review_editing.sql`): `mod_queue()` lists posts with open reports or
  hidden; `mod_resolve()` keeps (reports resolved, post shown again), removes, or bans (all the
  owner's posts deleted, no more sharing). Moderators can open the photos of posts in review.
- **Editing**: a path keeps at least one entry; deleting the entry a sub-path forks from moves
  the sub-path to the entry before it. `delete_branch()` deletes a path with its sub-paths and
  returns their photo paths for the app to remove from storage.

- **Private, always.** Profiles, limbs, branches and entries are readable only by their owner.
  Others only ever see posts, through `feed_posts()`.
- **Sharing** (`*_posts_and_moderation.sql`): every post is a whole tree or one branch; there are
  no standalone photo or text posts. The database takes the snapshot itself (`post_snapshot()`):
  your name, branch name, entry titles and dates, and for a tree its shape. Journal text and notes
  are never copied. The photo must be on an entry of that branch (for a tree, any of yours); the
  share screen picks the newest by default.
- **Moderation**: a new or changed snapshot waits in `pending_content`. The `moderate` Edge
  Function (`supabase/functions/moderate`) sends the new text and photo to OpenAI's
  `omni-moderation-latest` and calls `moderation_apply()` (service role only). Passing posts
  replace `content`; rejected ones keep showing the last version that passed (or nothing). If the
  check cannot run, the post stays pending: it fails closed. When the branch grows or is renamed,
  the snapshot is taken again and re-checked.
- **Report and block** on every post. Three reports hide a post until a moderator looks at it
  (`hidden`, service role). A report also hides it for the reporter at once. Blocking works both
  ways: neither person sees the other's posts, or their shared photos.
- Shared photos can be signed for others only while a visible post uses them (`photo_is_shared()`).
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

- **Shape**: an oak or fig. A thick trunk splits, about a third of the way up (the **fork**), into
  **main limbs** that angle outward: two with the first path, then a third (reaching up through
  the middle) and for some trees a fourth (wide and low), one every 8-10 paths. After that a
  **side limb** grows from a main limb every 8-10 paths. Limbs are structure only (no entries, no
  label, not tappable). Main limbs lengthen with every path that grows from them and a little with
  the whole tree, so the crown spreads wide.
- **Branches**: every path is a branch. A new path sprouts from a random point along a limb
  (favoring limbs and sides with fewer paths): outward and a little flatter than a main limb, or
  (about 30%) up and inward to fill the middle of the crown; a little steeper than a side limb.
- **Forks**: only a sub-path (e.g. Baking under Cooking) forks a branch, off its parent path.
- **Spacing**: attach points on each limb (paths and side limbs) stay at least 1.5 leaf clumps
  apart. When a new branch would not fit, it goes further out and the limb grows to make room.
- The **trunk** is as tall as half the crown above it (so the fork stays a third of the way up as
  the tree grows) and **thicker** with every branch (mature at about 30, then it keeps going, no
  cap). It is drawn as one piece of wood with its most upright main limb, so the fork has no seam;
  the other main limbs come out from behind it. Trunk art steps through 5 stages.
- Everything is placed from stored values and creation order, so the tree draws the same way
  everywhere, and the tree at any earlier moment is the same tree, smaller (tested): each branch
  and limb keeps its shape and only grows, ready for a time lapse.
- Each **entry** adds one curved segment (85-115% of the base length). Branches wander in slow
  waves and most end in a curl; wood thickness follows how much grows beyond each point, so limbs
  taper to twigs. The straight hand-drawn images are bent along these curves (Skia meshes).
- **Foliage** never hides the branches: clumps of 3-5 leaves (30-54 units) along the outer wood
  and around the tips, and
  loose hand-inked leaf clusters (faded greens, crisp edges) *behind* the wood, with gaps.
- **Labels** sit at branch tips, fully on screen, never overlapping each other or any wood
  (`src/tree/labels.ts`, laid out when the view comes to rest). A name that does not fit is hidden:
  the first tap on its branch shows it, the next tap (or tapping a name) opens the path.
- **Fixed scale**: the tree is drawn at one scale (`view.scale`) at every size, so leaves, grass
  (fixed-size tufts) and roots stay the same size on screen and only the tree grows taller, wider
  and thicker. The view opens at that scale, trunk centered, the ground and grass just above the
  + button; paper fades in under the header, so nothing shows behind the title or its button. A
  big tree reaches past the screen: pan in any direction, pinch to zoom, or tap **Whole tree** to
  fit it all on screen (tap again to come back).
- A branch bears **figs** from `figs.minEntries` (5) entries, one more every 3 entries.
  `figs.minDaysSpan` can require the entries to span some days.
- Drag to follow branches past the screen edge, pinch to zoom, tap a branch (or its label or figs)
  to open its entries.

## Tree art

The tree's images are placeholders until the real ink and watercolor art is added:

1. Draw each piece on plain white and save it in `assets/tree/raw/` under the names in
   `assets/tree/README.md` (`leaf-1.png` … `leaf-5.png`, `fig-1.png` … `fig-5.png`,
   `grass-1.png`, `trunk-1.png`, `branch-1.png`, `branch-tip.png`, `ground.png`, `paper.png`, …).
   That README gives each piece's size and which way it should face.
2. Run `node scripts/process-tree-art.js`. It removes the white with soft edges (no halo), trims,
   fits each piece to its frame and writes 2x and 3x versions to `assets/tree/art/`, then updates
   `src/tree/art.generated.ts`.
3. Run the app. Pieces without real art keep their placeholder.

To paint them with the OpenAI image API instead, put `OPENAI_API_KEY=...` in `every-fig/.env`
(git-ignored) and run `node scripts/generate-tree-art.js` before step 2; see `assets/tree/README.md`.

Up to 5 leaf and 5 fig drawings are used. Which one each leaf or fig gets comes from its path's
stored seed and its place on the path (`pickVersion` in `src/tree/random.ts`), so a tree always
looks the same and the time lapse replays exactly; adding drawings never moves anything.

## Tests

```bash
npm run typecheck
npm test                                              # layout unit tests
npx expo export -p web && NODE_PATH=$(npm root -g) node --import tsx tests/e2e/web.js   # headless walk-through
supabase/tests/run.sh                                 # schema + RLS on a throwaway Postgres
```

## Not built yet

- Follow buttons (the `follows` table is in place; the feed shows everyone for now).
- Exporting your data (the privacy policy offers it by email for now).
- Changing the email a tree is saved under.
- Payments and ads (intentionally left out).
