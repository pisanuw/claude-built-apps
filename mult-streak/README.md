# mult-streak

A tiny multiplication-streak game. You get a problem (two factors, each 2-3
digits, i.e. 10-999). Type the product. Right answers grow your streak; a wrong
answer resets it to zero. Reach **10 in a row** and you win a crown and are
**locked out for 24 hours**.

- **Live site:** served by the shared [`backend-hub`](../backend-hub) Render service
  at its `/mult-streak/` mount (the standalone `mult-streak.onrender.com` service
  is superseded).
- **Source:** https://github.com/pisanuw/Claude-capstone/tree/main/mult-streak
- **Host:** Render (persistent Node web service). A Netlify variant lives in
  [`../mult-streak-edge`](../mult-streak-edge).

## How it works

- **Identity is the browser, no login.** Each browser gets an anonymous id in a
  cookie. Streak and the 24h lockout are keyed to that cookie.
- **Game state lives in a signed cookie.** Streak, lockout, and the current
  problem are stored in the cookie, HMAC-signed with `COOKIE_SECRET` so a player
  cannot forge a streak or clear a lockout by editing it. (Clearing cookies
  starts a fresh anonymous player; that is inherent to cookie identity.)
- **"Players stopped" digest.** The one piece of server-side state is a small
  JSON file tracking each player's last activity. A player who answered at
  least one problem and has been idle past a threshold (`IDLE_MINUTES`, default
  5 here) counts as stopped; a visitor who only loaded the page never does. A
  60-second background sweep, the only place that sends, emails `ADMIN_EMAIL`
  from `mult-streak@hintwise.org` via Resend at most once every 15 minutes,
  whatever the traffic: the number of players who stopped since the last
  digest, then up to 20 of them (anonymous id prefix, streak, minutes idle,
  last active), then "and N more". A request never sends. A player is in at
  most one digest that was sent; a digest whose send fails keeps its players
  for the next one. The time of the last digest is written to the file as soon
  as a digest is sent, and each start of the server counts as a digest, so the
  first one after a start or a deploy goes 15 minutes later at the earliest.

## Run locally

Node 20+.

```bash
cd mult-streak
npm install
npm run dev      # http://localhost:3000
```

The app runs fully without any configuration; email is simply disabled until
`RESEND_API` and `ADMIN_EMAIL` are set. See [`.env.example`](./.env.example).

```bash
npm test         # 42 tests
npm run coverage # ~94% statements
npm run build && npm start   # production build + run
```

## Configuration

All via environment variables (see [`.env.example`](./.env.example)). Notable
ones: `COOKIE_SECRET` (sign the state cookie; set a long random value in prod),
`IDLE_MINUTES` (idle threshold), `RESEND_API` + `ADMIN_EMAIL` (enable email),
`FROM_EMAIL` (defaults to `mult-streak@hintwise.org`, domain verified in Resend).

## Deploy

Deployed through the repo's config-driven pipeline as part of
[`backend-hub`](../backend-hub): the hub consumes this package as a
`file:../mult-streak` dependency and its `deploy/target.yml` deploys the
combined Render service. Secrets (`RENDER_API_KEY`, `RESEND_API`,
`ADMIN_EMAIL`, `COOKIE_SECRET`) are GitHub repo secrets injected at run time;
none live in the repo.

## Note on the file store

The activity file persists while the hub's Render instance runs (it is always
on); each deploy resets it. On the hub `IDLE_MINUTES` is 5: a player who
answered counts as stopped after 5 minutes without activity and is in the next
digest. This is the documented trade of choosing a file store over a database.
The game and lockout are unaffected (their state is in the cookie).

The store keeps at most 10,000 players (over that, the visitors who never
answered go first, then the longest idle players), drops a player once they are
in a digest that was sent or after a day without activity (also when the file is
loaded), and writes
the file at most once every 5 seconds rather than on each request, so a
request's cost does not grow with the number of players seen
(`src/store.ts`). The changes of the last few seconds before the process ends
are not written.
