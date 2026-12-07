# mult-streak-edge

The Netlify deployment of [mult-streak](../mult-streak): the same
multiplication-streak game (two 2-3 digit factors, type the product, 10 correct
in a row wins a 24-hour crown), packaged for Netlify's serverless platform.

- **Live site:** https://mult-streak.hintwise.org  *(Netlify, live)*
- **Source:** https://github.com/pisanuw/Claude-capstone/tree/main/mult-streak-edge
- **Host:** Netlify (static page on the CDN + the API as a serverless function).

## What is the same, and what differs from the Render version

The game logic is identical and shared verbatim: factors 10-999, streak grows on
correct answers and resets to 0 on a wrong one, 10 in a row wins and locks the
player out for 24 hours. Players are anonymous, identified by a signed cookie,
and **all game state (streak, lockout) lives in that cookie**, so the game and
the lockout work exactly as on Render.

The one real difference is how the **"players stopped" digest** is sent (at
most one email every 15 minutes listing the players who answered and then went
idle; see [`../mult-streak`](../mult-streak)). That feature needs the server to
remember each player's last activity and a background sweep to send it: a
request never sends. Netlify Functions have no shared disk between invocations
and no long-running process, so on Netlify (since the owner's decision of
7 December 2026, question 4):

- **The players are kept in Netlify Blobs**, in a site-wide store
  `mult-streak-activity`. An answer is recorded as one small key
  (`a/<minute>/<player id>`, holding the time and the streak), written blind:
  no read, no other key, the same work however many players are stored. A page
  load or a mode change writes nothing, so a visitor who never answered is
  never stored, and a player's last activity is their last answer (on the
  hub, their last request of any kind). The API function waits for that one
  write before it answers.
- **A Netlify Scheduled Function sends the digest every 15 minutes**
  ([`netlify/functions/digest.mjs`](./netlify/functions/digest.mjs)). It lists
  the keys, keeps each player's newest one, at most 10,000 players (the
  longest idle go first) and none past a day, and calls mult-streak's own
  `sendDigest`: the same rules and the same wording as the hub. Two runs at
  once send one digest (the first to write the digest record, a conditional
  write, sends). A digest that was sent drops its players; a send that fails
  keeps them for the next one. The run counts time in whole minutes, since
  Netlify starts a run a few seconds after its minute.
- **Why keys, not the hub's store in shared blobs:** the API function runs in
  Netlify's Lambda compatibility mode, where Blobs reads are eventually
  consistent only, so a read-change-write of a shared blob could lose
  activity. The minute in the key name tells the sweep who is idle from the
  listing alone; it reads values only for the 20 lines it prints. Within one
  minute the lines are in key order, not to the millisecond.
- **Cost** (Netlify's docs, read 7 December 2026): scheduled functions are
  billed as ordinary function compute (GB-hours), Blobs has no meter of its
  own on credit-based plans, and a scheduled run stops after 30 seconds; one
  run here does at most 30 list pages, 40 reads and 1,000 deletes.
- **Limits:** the 10,000-player cap and the day are applied by the sweep, so
  between two runs the store can briefly hold more. Scheduled functions run
  only on the published deploy, not on Deploy Previews.

Run locally (`npm run dev`), this package uses mult-streak's file store and
background sweep instead. Without `RESEND_API` and `ADMIN_EMAIL` nothing is
recorded and nothing is sent; `GET /api/health` says `email: false`.

## Architecture on Netlify

- `npm run build` compiles the server and copies the static game page to
  `dist/public`, which Netlify serves from its CDN.
- `netlify/functions/api.mjs` wraps the same Express app with `serverless-http`;
  [`netlify.toml`](./netlify.toml) routes `/api/*` to it and serves the SPA
  otherwise.
- `netlify/functions/digest.mjs` is the scheduled digest (`config.schedule`,
  `*/15 * * * *`, declared in the file because the deploy runner writes its own
  `netlify.toml`); both functions share `src/blobs.ts`.

## Run locally

It runs as a normal Node server locally (the Netlify wrapper is only used in
production):

```bash
cd mult-streak-edge
npm install
npm run dev      # http://localhost:3000
npm test         # 165 tests
```

## Deploy

Config-driven, like the rest of the repo: editing
[`deploy/target.yml`](./deploy/target.yml) and pushing triggers a Netlify deploy
via GitHub Actions, using the `NETLIFY_AUTH_TOKEN` repo secret. The site name is
`mult-streak-edge-pisan` (Netlify subdomains are globally unique).
