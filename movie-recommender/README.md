# Movie Recommender

A private app for two people who watch together. Each of you taps the films and series you have seen, says in
private what you thought (Loved, Liked, It was OK, Didn't like, or Can't remember), and sees the titles you both
liked. When the app is used normally, your rating of a title stays hidden from the other person until both of you
have rated it, unless you both switch on "Share my Loved list", which shows each of you the titles the other rated
Loved.

It is for two invited people only. It is not listed anywhere, and search engines are asked not to index it.
Address: `https://movie-recommender.hintwise.org`.

## What it does now (milestones 1 to 5)

- **Pair up.** A HintWise admin starts the pair and makes an invitation link (valid for 7 days, used once). The
  other person opens it, signs in (Google or an emailed code) and accepts. Either can leave; the starter can remove
  the other.
- **Tap what you have seen.** Films and series, most voted first, 20 at a time, from the decades you pick (1950s to
  2020s, each screen from one of them in turn; this browser remembers the choice), in any language or one.
- **Rate.** One title at a time, with Undo; the keys 4, 3, 2, 1, 0 and U press the buttons.
- **Both liked.** The titles you both rated Liked or Loved, with both ratings, as two joined ticket stubs.
- **Your ratings.** Everything you marked seen, by kind, rating and language; change a rating or remove a mark.
- **Put each other's titles first** (off until both of you switch it on): the grid mixes in titles the other has
  rated, and your card puts them first. It shows that they rated a title, never what they thought. "Keep to myself"
  takes single titles out.
- **Download my data** (a JSON file) and **Delete my data** (your marks and ratings, and your membership).
- **A daily purge** keeps no facts from TMDB longer than 180 days, as TMDB's terms ask.
- **Import what you watched** from Netflix ("Download all" in Viewing activity) or Prime Video (Amazon's "Request My
  Data"; made for a format not yet seen, so it asks which column holds the title if it cannot tell, and which
  profiles are yours). The file is read in your browser and never sent: only title names go to the film search.
  Episodes become one series, with how many you watched. You check the list (Which one?, An episode of ...?, Not
  found, untick anything wrong) before "Mark as seen"; an import marks titles seen and never rates them.
- **Series by episodes watched.** The card puts first the series you watched most of, and says "You watched N
  episodes"; series with one or two episodes come last.
- **We watched this together.** On a title you have seen, press it: the other person is asked "Seen it?" about that
  title, and learns nothing else of yours. You are not told their answer.

- **New for both** (Lists): once you have both rated 20 films (or 10 series), titles neither of you has seen that
  both of you would probably like, films and series apart, each with its reasons (a title you liked, or both liked,
  that TMDB recommends it for or that shares a director, creator or cast member with it; or "Well known"). It is
  worked out each time by counting and fixed weights over both people's ratings and TMDB's facts, never a trained
  model. The list is headed "These are guesses" unless "Test my suggestions" passes for both of you: each title you
  rated is hidden in turn and scored from the rest, and the test passes when it puts titles you liked above ones you
  did not at least 5 points more often than ordering by popularity does. Each of you sees only your own numbers.
  If the other person uses programming tools to get around the app, they can find out what you thought of a title they
  choose; the Accept screen and About say so plainly (accepted because a pair is two people, one invited by the other).
- **Show each other** (Lists; off until both of you switch on "Share my Loved list" on the Pair page): "Show me"
  lists the titles the other rated Loved that you have not seen, and "Show <their name>" your Loved titles they have
  not seen. It shows no other rating. "Keep to myself" takes single titles out.
- **We disagree** (Lists): the titles you have both rated two or more steps apart, with both ratings.
- **Want to see** and **Not for me** on a suggested or shown title: "Want to see" is a badge only you see; "Not for
  me" takes the title out of New for both and Show me. Press either again, while the title is still on the screen, to
  take it back. **Seen it** marks the title seen, so it waits on Rate for your rating and leaves those lists.

A later milestone adds what you can stream tonight (see the plan in the project's records).

## What is stored, and where

- **Your marks and ratings (with "Want to see" and "Not for me"), your pair and your sharing choices, when you first
  and last used the app, and an invitation's fingerprint** (never the code): in HintWise's Supabase database (Postgres, US East), in the schema `app_movie_recommender`,
  behind row level security. Every read that crosses two people goes through a database function that shows only
  what the About page says.
- **Your sign-in** (email address and name): Supabase Auth, shared by HintWise apps.
- **Facts about films and series** (names, years, posters' paths; and from milestone 4 running times, directors or
  creators, the first five cast, TMDB's recommendations and whether a title is among TMDB's 500 most voted): a shared
  cache with no person in it, from [TMDB](https://www.themoviedb.org/). Posters load from TMDB's image server.
- **Suggestions and test results**: not stored. New for both is worked out each time it is opened.
- **"We watched this together" presses**, and for each mark its source (a tap, Netflix or Prime Video), the episode
  count from an import and whether you answered a "Seen it?": in the same database.
- **An imported file**: only in your browser's memory while the page is open. The names in it go to TMDB's search
  through the app's function, which keeps and logs none of them.
- **In your browser**: the sign-in, a random browser id, an invitation code for at most an hour, the decades you
  picked, and your light or dark choice.

The app calls no AI model. The About page in the app lists all of this row by row.

## How to download or delete

On the Pair page (or the first page, if you are no longer in a pair), "Download my data" saves a JSON file of what
the app keeps of yours, and "Delete my data" removes your marks and ratings and ends your membership; your sign-in
stays. "Delete my account", in your account at the top right, deletes your HintWise account and every row this app
keeps about you.

## Two honest limitations

The ratings are hidden from the other person when the app is used normally (apart from what you both choose to
share), but whoever runs HintWise's database could read them outside the app. For this app, that is the person who started the pair.

If the other person in your pair uses programming tools to get around the app, they can find out what you thought of
a title they choose, such as whether you liked it, without rating it themselves. This is accepted because a pair is
just two people, one invited by the other.

## For developers

```bash
npm ci
npm run lint && npm run typecheck && npm run coverage && npm run build
npm run e2e        # Playwright: two people on a stand-in back end; MR_CHROMIUM=<path> for another Chromium build
```

- The database tests run every migration (`supabase/migrations/`, in order) in PGlite. The concurrency tests and the
  timing of New for both (AC-60) need a real Postgres:
  `MR_PG_URL=postgres://postgres:race@127.0.0.1:55441/postgres` (CI starts one).
- The function at `/api/*` (`src/server/`) holds `TMDB_READ_TOKEN`. Tests and builds use made-up TMDB answers only.
  `/api/search` takes names in a POST body only and logs nothing. Each TMDB request, its body included, has a
  3-second limit and each call 8 seconds, so a TMDB that is slow to answer or to send its body gets the function's own
  503, and an import stops with "Try again", keeping what it found. `/api/details` lists in `gone` the ids TMDB no
  longer knows or answers with no usable title, and the page records them as checked; an id whose request fails is
  left out of its answer without failing the other titles (the call fails only when every request does, or TMDB
  refuses the token).
  The scoring of New for both is in the database only (`0004_new_for_both.sql`); `test/score-ref.ts` writes section
  5's formula a second time for the tests. The import's parser is `src/core/imports.ts`;
  every test file is invented.
- The scheduled function `purge` (`src/server/purge*.ts`) runs daily (its schedule is in the built file) and calls
  `purge_stale_titles` as `anon`, the one database function `anon` may run. It answers `{"ok":true}` only, with no
  count.

This product uses the TMDB API but is not endorsed or certified by TMDB.
