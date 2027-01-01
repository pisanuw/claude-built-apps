# Will It Stop?

**https://will-it-stop.hintwise.org**

Read a program of a few lines, bet whether it ever stops, then see a reason you
can check yourself for why you were right or wrong. No programming background
needed: a program is a few plain sentences about jars of counters ("Start: red
13. Stop when red is even. Otherwise: take 4 from red.").

Each day brings five new programs, from gentle to tricky, the same for
everyone (a new set at 00:00 UTC; a program comes back only after 60 days).
You start the day with 100 play chips, stake 10, 25 or 50 on each call, and
finish with a score you can share. Chips are only for fun: they cannot be
bought, and they reset each day. Under each result you see how everyone else
called that program.

After the day's five, "More programs" offers the rest of the bank, one at a
time with no chips, and counts your right calls in a row. "Send this program
to a friend" copies a link that opens one program. "Why?" shows why no
computer can always tell, and "The one nobody knows" lets you run a famous
program (the Collatz problem) that nobody has proved always stops.

"Make your own" lets you build a program from lists of the same words, ask
the referee to prove what it does, and copy a challenge link for a friend:
"A friend bets you cannot call this one." The link holds the program and
nothing else; your friend's browser judges it again before showing the
answer.

Every part of the game plays without signing in. Signing in (with Google, or
a 6-digit code sent to your email) keeps your history across devices: "My
record" shows the days you played, your streak of full days, your best day's
chips and how often you are right, with "Download my data" and "Delete my
history". The "Privacy" page says what is kept and who sees it.

## For a class

Will It Stop? needs no accounts, no setup and nothing installed, so a class can
start at once, on phones or laptops:

- **Five minutes at the start of a lesson.** Everyone plays the same five
  programs on the same day, so the class can call them together, compare
  answers and argue about the reasons before reading the referee's. The day
  card's "Share my score" gives a three-line score to post or compare.
- **One program for everyone.** "Send this program to a friend" copies a link
  that opens exactly one program; put it on the board, take a vote, then run
  it together and step through "Check it yourself".
- **Students set the puzzles.** In "Make your own", each student builds a
  program the referee can prove, then sends its challenge link to a partner:
  "A friend bets you cannot call this one."
- **Why no program can always tell.** "Why?" walks through Contrary, the
  program that does the opposite of whatever it is told it will do, and "The
  one nobody knows" lets the class run the Collatz problem from any start up to
  a million: a program nobody has proved always stops.

Students do not need to sign in. If they do, it is only to keep their own
record across devices; a teacher sees nothing of theirs.

## How it decides

A referee written for this game runs each program and gives a verdict you can
check: it stopped after so many turns; it came back to a position it had
already been in, so it goes round for ever; or a fact stays true every turn
and rules out the stop (and, often, a total that grows every turn). The
referee is plain code that runs in your browser (for a program you make or
are sent, in a background worker, given at most 10 seconds; if that worker
cannot start, as with the network gone, in the page itself).

## What is stored

Without signing in, your bets stay in your browser (`localStorage`): today's,
the earlier days' (so "More programs" skips what you have played, and a link
to one of them shows your result), and your "More programs" bets. A reload
does not lose them, and "Delete my history" on My record removes them.

Signed in, each settled bet is also saved in the HintWise database as one row
of your record (the program's number, the day, whether it was one of today's
five or from "More programs", your side, your stake, any bonus guess and
whether it was right, whether you were right, the chips, and when the bet was
saved), with when you first and last used the app. Only you can read, add or delete your rows; the admin page
shows HintWise's admins how many bets and days each person has, not the bets.
Your browser keeps its copy under your account, and shows it only while you
are signed in; a save that could not be sent waits there and is sent the next
time you are signed in. "Download my data" gives you a file with your email,
those two times and every saved bet; "Delete my history" deletes the saved
bets and this browser's copy; "Delete my account" (in the sign-in panel)
deletes the account and everything with it, and this browser's copy; if
another app on HintWise's shared sign-in still uses your sign-in, it deletes
your data here but keeps the sign-in, and its message says so. A copy in
another browser where you were signed in stays until you delete it there or
clear that browser. Bets you played before signing in join your account only
if you say yes when asked.

Signing in also keeps a few things in this browser. While you are signed in,
it keeps your sign-in (`sb-auth-auth-token`), until you press "Sign out" or
the sign-in ends: your email address, your account's id, the keys that keep
you signed in, how you signed in, the account's dates, your name and picture
address where the account has them and, if you have used Google sign-in,
Google's own id for you; after a Google sign-in it may also hold the key
Google gave for that sign-in. Asking for a code by email keeps a random id for this
browser (`hintwise.browserId`), which the sign-in service uses against abuse;
it is sent with each request for a code and each code you type, and it stays
after "Sign out", "Delete my account" and "Delete my history", until you clear
the site's data. The time of your last code request (`hintwise.signInCodeAt`,
a time only, not your address or the code) is kept until your next sign-in.
Signing in with Google keeps a one-time value that checks Google's answer. It
holds nothing about you and cannot be used again once Google has sent you
back, and it stays until you sign out or clear the site's data. HintWise's
sign-in service logs each request for a code for 30 days, then deletes it when
a later request is logged; the log holds your email address, your network
address and the browser id only as keyed hashes, never as plain text. The code itself is kept only as a keyed hash, until it is
used or a new code replaces it; an unused code is deleted an hour or more
after its 10 minutes are up.

The browser also keeps a list of program numbers (`wis.counted`): the programs
bet on here and, once you sign in, every program in your saved record, so that
no bet is counted twice. For the last 20 of them it also keeps the counts the
database sent back and when the bet was sent (`wis.crowd.said`, so a second tab
can show them without asking again). The list holds no side and no result, and
it stays after "Delete my history", "Sign out" and "Delete my account", until
you clear the site's data. The crowd counts are two
numbers per program, how many bets said it stops and how many said it never
stops, kept in the HintWise database: when you bet, one is added to the side
you chose, with nothing about who you are. A challenge bet is not counted or
kept anywhere. Visits to the page are counted without cookies, with three
game events: a bet (its level from 1 to 5, the side and whether it was
right), a finished day (its chips) and a copied challenge link (nothing
more). No program, link or number you chose is in them.

## Delete your account

Sign in, press the button with your email (or its first letter) at the top of
the page to open the panel, open "Delete my account", type DELETE and press "Delete my account". It deletes your
sign-in and what HintWise apps keep for you (here, your saved bets and when you
first and last used the app), and this browser's copy of your bets; the panel names the few HintWise apps it does not reach.
If you signed in more than 15 minutes ago, it asks you to sign in again first.
If another app on HintWise's shared sign-in still uses your sign-in, it deletes
your data and keeps the sign-in, and its message says so.

To delete only your bets and keep the account, use "Delete my history" on My
record. Without an account, "Delete my history" removes the bets kept in this
browser.

## One honest limit

The referee proves only what it can say in one of its few sentences. For some
programs it cannot prove either answer, and those are never in the daily set.

## For developers

Vite and TypeScript, built from the HintWise app template. `npm run lint`,
`npm run typecheck`, `npm run coverage`, `npm run build` and `npm run e2e`.
The daily bank is `src/data/bank.json`, written by `npm run gen-bank` from a
fixed seed; `node scripts/gen-bank.mjs --lock` adds a release's new ids to
`src/data/bank.lock.json`, which a test holds every released id to.
The database tests need nothing; the race tests run when `WIS_PG_URL` points
at a throwaway Postgres (see `test/schema-race.test.ts`).

The lettering is Charis SIL (SIL International, SIL Open Font License 1.1), two
weights served from `public/fonts/`, with the licence and the source in
`FONTS.txt` beside them. `node scripts/make-social.mjs` draws the link preview,
`public/social.png`, from `scripts/social.html`.
