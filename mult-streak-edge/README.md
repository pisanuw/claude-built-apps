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
  write, at most half a second; the write itself ends within 0.4 s, so it is
  over before the answer goes out and cannot land after a digest that covers
  its minute.
- **When the store fails or is slow**, the instance logs one line with the
  error's name and records no answer for a minute: an answer then waits at
  most half a second once a minute, not on every answer. The answers of that
  minute, and an answer whose write failed, are in no digest.
- **A Netlify Scheduled Function sends the digest every 15 minutes**
  ([`netlify/functions/digest.mjs`](./netlify/functions/digest.mjs)). It lists
  the keys, keeps each player's newest one, at most 10,000 players (the
  longest idle go first) and none past a day, and calls mult-streak's own
  `sendDigest`: the same rules and the same wording as the hub. Who is idle is
  counted in whole minutes; the digest in the schedule's quarter hours (:00,
  :15, :30, :45): at most one per quarter hour, and a run late in its quarter
  hour does not hold up the next. Two runs in one quarter hour send one digest:
  the first to write the digest record (a conditional write) sends, and the
  email carries the quarter hour as Resend's `Idempotency-Key`, so Resend too
  sends one per quarter hour (it keeps a key 24 hours). A digest that was sent
  drops its players; a send that fails keeps them for the next quarter hour.
- **A run ends inside Netlify's 30 seconds:** the listing stops at 30 pages
  or 8 s, no email starts after 12 s, no delete after 22 s, each request to
  the store ends within 3 s with no retry and none starts after 26 s, and the
  email's request gives up after 10 s.
- **Why keys, not the hub's store in shared blobs:** the API function runs in
  Netlify's Lambda compatibility mode, where Blobs reads are eventually
  consistent only, so a read-change-write of a shared blob could lose
  activity. The minute in the key name tells the sweep who is idle from the
  listing alone; it reads values only for the 20 lines it prints. Within one
  minute the lines are in key order, not to the millisecond.
- **Cost** (Netlify's docs, read 7 December 2026): Blobs has no meter of its
  own on the credits page, and scheduled functions are billed as ordinary
  function compute (10 credits per GB-hour; 1 GB here, so a second of function
  time is about 0.003 credits). What the feature adds is compute: each answer
  waits for one write (tens of milliseconds expected; to be measured live),
  and 96 runs a day (about 8 credits a month at a second each; a run that uses
  its whole 30 seconds costs about 0.08).
- **Limits:** every key is removed by the sweep, one delete each, until 22 s
  into the run, the oldest first: keys past the day, a player's older keys and
  players over the cap, then the keys of players already in a digest. So the
  store stays bounded only while answers come more slowly than a run deletes
  (thousands a run, depending on the store's speed). Above that it grows for
  as long as the load lasts. The listing is in key order, newest first; when
  it stops at 30,000 keys or 8 s the run logs it, the players past it (the
  longest idle) are dropped unsent, as the cap drops them, and no player is in
  two digests. A hard bound on the store would need another design (a fixed
  key space, or a limit on writes per instance). Scheduled functions run only
  on the published deploy, not on Deploy Previews.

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
  `netlify.toml`); both functions share `src/blobs.ts` (the store and the
  digest) and `src/netlify.ts` (their wiring: time limits, the email's key).

## Run locally

It runs as a normal Node server locally (the Netlify wrapper is only used in
production):

```bash
cd mult-streak-edge
npm install
npm run dev      # http://localhost:3000
npm test         # 179 tests
```

## Deploy

Config-driven, like the rest of the repo: editing
[`deploy/target.yml`](./deploy/target.yml) and pushing triggers a Netlify deploy
via GitHub Actions, using the `NETLIFY_AUTH_TOKEN` repo secret. The site name is
`mult-streak-edge-pisan` (Netlify subdomains are globally unique).
