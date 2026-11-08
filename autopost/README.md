# Autopost

Schedule posts and stories, and have them published automatically to **Instagram, Facebook, X, LinkedIn, TikTok, Threads and Pinterest**. Each post gets a phone preview that copies the layout of every network it goes to.

Zero dependencies: Node 20+ only.

## Features

- **Secure sign-in.** Passwords are hashed with scrypt. Sessions use HttpOnly SameSite cookies. Writes need a CSRF token. Login attempts are rate limited. A strict CSP is set. After the first account is created, sign-up is closed (set `ALLOW_SIGNUP=true` to reopen it).
- **Connecting accounts** uses each platform's official OAuth 2.0 login (with PKCE for X and TikTok). Autopost never sees your social passwords. Access tokens are encrypted at rest with AES-256-GCM and refreshed automatically before they expire.
- **Composer:**
  - Pick accounts and a format: Post, Story or Reel/Video.
  - Write a caption, with optional per-network versions (for example a shorter one for X).
  - Character counters for each network.
  - Upload photos or videos by drag and drop. Photos are converted to JPEG, which Instagram requires, and their GPS data is stripped.
  - Live checks for each platform's rules.
- **True-to-platform previews:**
  - Instagram feed, carousel, story and reel
  - Facebook post, story and reel
  - X post (the overflow past 280 characters is highlighted)
  - LinkedIn post
  - TikTok video or photo post
  - Threads post
  - Pinterest pin
- **Scheduling:**
  - Set a date and time (in your local time zone), or use a quick pick.
  - A background worker publishes at the set time.
  - Failures that are likely to be temporary (rate limits, server errors, slow media processing) are retried with backoff.
  - If a login has expired, the account is marked so you can reconnect it.
- **Dashboard** (upcoming, published, needs attention, drafts), **monthly calendar** (click a day to schedule) and **Accounts** page.
- **Demo mode:** a platform without API keys gets "Demo account" buttons. You can try the full flow, and publishing is simulated. Nothing is sent.

## Run it

```bash
cd autopost
cp .env.example .env      # fill in APP_SECRET and any platform keys
npm start                 # http://localhost:3000
```

Open the app and create your account. The first sign-up becomes the owner.

## Connecting real accounts

For each network you want to use, create a developer app, add its keys to `.env`, and register this redirect URL in that app:

```
<PUBLIC_URL>/oauth/<platform>/callback      e.g. https://posts.example.com/oauth/instagram/callback
```

The Accounts page shows the exact URL for each platform.

| Platform | Where | Scopes requested | Notes |
|---|---|---|---|
| Instagram | developers.facebook.com → app with *Instagram API with Instagram Login* | `instagram_business_basic`, `instagram_business_content_publish` | Business or Creator account. Posts, carousels, reels, **stories**. |
| Facebook | developers.facebook.com → *Facebook Login for Business* | `pages_show_list`, `pages_read_engagement`, `pages_manage_posts` | Publishes to Pages: posts, reels, **stories**. Every Page you manage is added. |
| X | developer.x.com → OAuth 2.0, type "Web App" | `tweet.read tweet.write users.read media.write offline.access` | Free tier has a monthly post cap. |
| LinkedIn | linkedin.com/developers → products *Share on LinkedIn* + *Sign In with LinkedIn (OpenID)* | `openid profile w_member_social` | Posts to your personal profile. Tokens last 60 days. |
| TikTok | developers.tiktok.com → *Content Posting API* (Direct Post) | `user.info.basic,video.publish` | Until TikTok audits your app, posts are private (SELF_ONLY). Verify your `PUBLIC_URL` domain for URL pulls. |
| Threads | developers.facebook.com → *Threads API* | `threads_basic`, `threads_content_publish` | Text, image, video, carousel. |
| Pinterest | developers.pinterest.com | `user_accounts:read boards:read pins:read pins:write` | Choose the target board on the Accounts page. |

Most platforms only grant publishing permissions after an app review. Until then, only test or developer users you add in each console can connect.

### Media must be publicly reachable
Instagram, Threads, TikTok, Facebook (by URL) and Pinterest **download** your media from `PUBLIC_URL/media/...` at publish time. Uploaded files get unguessable 144-bit random names. Deploy behind HTTPS on a public domain, or use a tunnel (e.g. `cloudflared`, `ngrok`) while testing.

## Production checklist
- Set `PUBLIC_URL` to your `https://` address. This turns on Secure cookies, HSTS and `__Host-` cookie names.
- Set a long random `APP_SECRET`. It encrypts the stored tokens, so keep it stable and back it up.
- Back up `data/` (the JSON store and uploads). For multiple servers, swap `server/db.js` for Postgres.
- Keep the process running, for example with systemd, pm2 or Docker. The scheduler runs inside the server, and posts that a restart interrupts are picked up again.

## Layout
```
server/index.js        HTTP server, auth, API, OAuth flow, static files
server/publisher.js    scheduler + publishing with retries and token refresh
server/platforms/*.js  one adapter per network (OAuth + publish)
server/crypto.js       scrypt, AES-GCM token encryption, PKCE
public/                web app (app.js, previews.js, icons.js, app.css)
test/e2e.js            Playwright end-to-end test (demo mode)
```

## Tests
```bash
NODE_PATH=$(npm root -g) node test/e2e.js
```
The test starts a throwaway server and checks:
- security rules (auth, CSRF, closed sign-up, password hashing, encrypted tokens, path traversal)
- uploads, previews and per-network captions
- story rules, scheduling, auto-publish by the worker, and "Post now"
- the calendar
- the phone layout (390×800)

Screenshots go to `test/shots/`.

Real publishing to each network was not tested here, because that needs your developer apps and accounts. The adapters follow each platform's current documented API. Verify each one with a test account before relying on it.

## Screenshots

![Composer](docs/composer.png)
![Platform previews](docs/previews.png)
![Calendar](docs/calendar.png)
