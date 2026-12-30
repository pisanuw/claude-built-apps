# Tangle to Untie

https://tangle-to-untie.hintwise.org

A loop that looks knotted and is not. Goeritz's 11-crossing drawing (1934) can be untied, but no move makes it
smaller, or even keeps it the same size, until you first make it bigger. Untie it with true Reidemeister moves.

It is for anyone with a few minutes and a liking for puzzles, and for teachers who want a hands-on example of why
"always make it simpler" is not always the way. It is free, runs in the browser on a phone or a computer, and never
asks you to sign in to play.

![Playing the 18-move way: a twist takes the loop up to 12 crossings, then slides, pulls apart and untwists bring it down to a plain circle, with the chart of crossings beside it](demo.gif)

## How to play

- **Tap a strand** to twist it: four pictures show the loop on either side, with either end crossing over. A twist adds one crossing.
- **Tap a lit region**, or press its button under "Moves you can make now":
  - *Untwist* a loop (one crossing on its edge),
  - *Pull apart* a region with two crossings where one strand is over at both ends,
  - *Slide* a strand across a region with three crossings.
- **Push a strand** pushes one strand over or under another across a region they share (two crossings more): pick a strand, then one on a region with it, then over or under.
- **Add a twist** numbers the strands on the drawing and lists them as buttons, so you can also play with a keyboard alone (Tab, Enter, Escape) or a screen reader, which hears each move, the count and how many moves are lit.
- **Undo** and **Start again** are always there. The chart shows your crossing count after every move. A reload brings your game back.
- **Hint** shows the next move of a way to the circle (searched in the background, so the page keeps answering), and the winning panel counts the hints you took. If no short way is found from where you are, it offers to go back a few moves.
- **Warm up (1 minute)** opens a smaller loop that lit moves alone untie. **Watch a solution** replays one shortest way, after asking, since it gives the puzzle away. **How it works** shows each move and where the loop comes from.
- At 0 crossings the loop is a plain circle. **Copy link** shares your line of moves; whoever opens it can replay it step by step, or play on from any step.

For teachers: every obvious move is blocked at the start; the way down needs a step up first. Without going above 12 crossings the shortest way is 18 moves.

## What is stored

Your light or dark choice, and your current game (its moves and the hints taken; the warm-up keeps its own), are kept in this browser until you press "Start again", play on from a replay ("Play from here" replaces it), or clear the site's data. A finished warm-up is removed when you go on to the real one, and a line of more than 5,000 moves is not kept. Visits and a few events (a first twist, a hint, a solve, a replay opened) are counted without cookies, with counts only: never your moves or anything about you.

Signing in is optional (Google, or a code by email) and only keeps your solves. Signed in, the move that finishes the puzzle saves the solve (the puzzle, moves, peak, hints, the date and the line of moves; lines over 600 moves are not saved); a finished line you bring back by reloading is saved only when you press "Save to my solves". Only your newest 100 solves are kept. The app also keeps when you first and last used it. Under "My solves" (open your account's menu) you can see them, **export** them with your first and last visit as a JSON file, and **delete all of them**. **"Delete my account"** in the same menu deletes what this app keeps for you and your data in the other HintWise apps it reaches, and your sign-in unless another app still uses it (see "Deleting your account" below). HintWise admins see your email, your name, your first and last visit, the number of your solves and your fewest moves, never the solves themselves. Supabase keeps sign-in and data (US East); Netlify serves the pages; Cloudflare runs the domain and the email sign-in check; Resend sends the sign-in code; Google only if you choose Google sign-in. The full table is on the "How it works" page.

Signing in also keeps a few things in this browser. While you are signed in, it keeps your sign-in, until you press "Sign out" or the sign-in ends. That is your email address, your account's id, the keys that keep you signed in, how you signed in, the account's dates (such as when it was made and last signed in), your name and picture address where the account has them and, if you have used Google sign-in, Google's own id for you. Asking for a code by email keeps a random id for this browser, which the sign-in service uses against abuse. The id is sent with each request for a code and each code you type. It stays after "Sign out" and after "Delete my account", until you clear the site's data. The time of your last code request is kept until your next sign-in. Signing in with Google keeps a one-time value that checks Google's answer, until you sign out or clear the site's data. HintWise's sign-in service logs each request for a code for 30 days. The log holds your email address, your network address and the browser id only as keyed hashes, never as plain text. The code itself is kept only as a keyed hash, until it is used or soon after its 10 minutes are up.

## Deleting your account

Signed in, open your account's menu, then **"Delete my account"**. The menu is the button with your initial in a round
badge: on a computer it is at the right of the top bar, beside your email address; on a phone it is the round button
with your initial in the header's second row. Type DELETE and press the button. If you signed in more than 15 minutes
ago, it asks you to sign in again first. It cannot be undone, and it deletes:

- what this app keeps for you on the server: your saved solves and your first and last visit;
- what the other HintWise apps keep for you, except in UpvoteMe, PasteMD, YPai, Chess TD and MeetMe, which it does not
  reach (delete what you made there first; the control names them before you confirm and again after);
- your HintWise sign-in itself, unless another app on the same sign-in service still uses it. Then the sign-in is kept,
  the control says so, and you can email support@hintwise.org from that address to have it removed.

To delete only your solves, use **"Delete all my solves"** under "My solves". What this browser keeps goes when you
clear the site's data.

## One honest limitation

The loop is drawn on a grid, so it looks like a circuit diagram rather than the classical rope picture, and the drawing can turn and shift between moves.

## Developing

```bash
npm ci
npm run lint && npm run typecheck && npm run coverage && npm run build
npm run e2e                      # Playwright; E2E_PORT picks another port
python3 -B scripts/make-fixtures.py # rewrites test/fixtures from scripts/reference/*.py (copies of the spec's research)
python3 -B scripts/make-hint-fixtures.py # rewrites test/fixtures/hints.json (the hint search; about 10 minutes)
```

The engine (`src/engine/`), the hint search (`src/engine/search.ts`) and the layout (`src/draw/layout.ts`) are ports of the reference Python in
`scripts/reference/`; the fixtures pin them move for move and point for point.
