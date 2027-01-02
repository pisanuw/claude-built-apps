# Movie Recommender

A private app for two people who watch together. Each of you taps the films and series you have seen, says in
private what you thought (Loved, Liked, It was OK, Didn't like, or Can't remember), and sees the titles you both
liked. Your rating of a title stays hidden from the other person until both of you have rated it.

It is for two invited people only. It is not listed anywhere, and search engines are asked not to index it.
Address: `https://movie-recommender.hintwise.org` (not live yet).

## What it does now (milestone 1)

- **Pair up.** A HintWise admin starts the pair and makes an invitation link (valid for 7 days, used once). The
  other person opens it, signs in (Google or an emailed code) and accepts. Either can leave; the starter can remove
  the other.
- **Tap what you have seen.** Films and series from the 1990s, most voted first, 20 at a time.
- **Rate.** One title at a time, with Undo.
- **Both liked.** The titles you both rated Liked or Loved, with both ratings, as two joined ticket stubs.

Later milestones add more decades, imports from Netflix and Prime Video, suggestions for two, and what you can
stream tonight (see the plan in the project's records).

## What is stored, and where

- **Your marks and ratings, your pair, when you first and last used the app, and an invitation's fingerprint**
  (never the code): in HintWise's Supabase database (Postgres, US East), in the schema `app_movie_recommender`,
  behind row level security. Every read that crosses two people goes through a database function that shows only
  what the About page says.
- **Your sign-in** (email address and name): Supabase Auth, shared by HintWise apps.
- **Facts about films and series** (names, years, posters' paths): a shared cache with no person in it, from
  [TMDB](https://www.themoviedb.org/). Posters load from TMDB's image server.
- **In your browser**: the sign-in, a random browser id, an invitation code for at most an hour, and your light or
  dark choice.

The app calls no AI model. The About page in the app lists all of this row by row.

## How to delete

Sign in, open your account at the top right, and press "Delete my account". It deletes your HintWise account and
every row this app keeps about you.

## One honest limitation

The ratings are hidden from the other person in the app, but whoever runs HintWise's database could read them
outside the app. For this app, that is the person who started the pair.

## For developers

```bash
npm ci
npm run lint && npm run typecheck && npm run coverage && npm run build
npm run e2e        # Playwright: two people on a stand-in back end; MR_CHROMIUM=<path> for another Chromium build
```

- The database tests run migration 0001 in PGlite. The concurrency tests need a real Postgres:
  `MR_PG_URL=postgres://postgres:race@127.0.0.1:55441/postgres` (CI starts one).
- The function at `/api/*` (`src/server/`) holds `TMDB_READ_TOKEN`. Tests and builds use made-up TMDB answers only.

This product uses the TMDB API but is not endorsed or certified by TMDB.
