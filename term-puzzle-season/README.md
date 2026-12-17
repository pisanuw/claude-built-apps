# Term Puzzle Season

https://term-puzzle-season.hintwise.org

For instructors and coding-club advisers who want a short, friendly puzzle season for their own group, on their
own calendar. Every player gets their own puzzle input with one checked answer, so answers cannot simply be passed
around, and the board counts the days a player solves, not how fast.

Seasons are opt-in and ungraded, and players must be 13 or older. The app is free.

## What works today

- Sign in with Google or an emailed code.
- Make a group: it comes with a two-week warm-up season and its first puzzle, Lantern Row.
- Set up a season on your own calendar: pick puzzles from the library of six, two at each of three levels (Lantern
  Row and Bakery Queue; Seed Trays and Postcard Swaps; Stepping Stones and Vault Clock), put them in the order you
  want, daily or weekly, the first opening in your group's time zone and how long each puzzle stays open. Clock changes
  are handled. You can change any one puzzle's times by hand afterwards.
- "Try it" on any library puzzle shows an example input made on the spot, the puzzle's text and, when you ask, its
  answers, so you can judge whether it suits your group. Nothing is saved.
- Say whether AI help is allowed in the season; players see it when they join and on every puzzle.
- Choose how long player data is kept after the last puzzle closes, and start another season in the same group.
- Give out the join code or the invite link; players join with a nickname, never their email.
- Each player gets their own input for each puzzle and checks their answer; the second stage opens as soon as the
  first is solved. A closed puzzle shows your input and your result.
- The group page lists the seasons, the players and how many stages each has solved. The organiser can remove a
  player, and can draw a new join code (the old code and invite link stop working); a player can leave a group.
- Each season has a board that counts the days (or weeks) a player solved and their streaks, never speed. Ties
  share a rank. The organiser can share a read-only link to the board, which works without signing in and shows
  nicknames and counts only, make a new link that retires the old one, and download the board as a CSV file.
- Player data is deleted automatically the number of days after the last puzzle closes that the organiser set
  (once a day, and also when someone signs in or the organiser opens the group). Download the CSV first if you want
  to keep a copy of the board.
- "Export my data" downloads everything the app keeps for you as one file; "Delete my data" deletes it and keeps
  your account.
- Add a puzzle of your own to a season: a title, the statement players read (shown as plain text with your line
  breaks), one or two stages, and a CSV file of inputs with their answers. Each player gets a different input. The
  answers are turned into salted hashes in your browser before anything is sent, so the app never stores them. The
  page shows how many inputs are used ("12 of 30 inputs used"); "Add more pairs" adds a file of new ones, and
  "Preview as a player" shows the statement and the first input, with its answer from the file you just chose (after
  a reload, choose the file again: the answers are not kept anywhere).

### The file for a puzzle of your own

Save the file as UTF-8 ("CSV UTF-8" in Excel; Google Sheets' CSV download already is), with commas between the
fields. A file saved in another encoding (Excel's plain "CSV (Comma delimited)" on Windows) is refused, with the way to
save it, because its accented letters would arrive damaged and an answer holding one could never be given; a file with
semicolons or tabs between its fields (Excel where the list separator is `;`) is refused too. The page never guesses an
encoding or a separator.

The first line is `input,answer1` for one stage or `input,answer1,answer2` for two, then one input and its answers a
line. Put a field in double quotes when it holds a comma, a quote or a line break (a quote inside is written twice),
so an input can span several lines. At most 500 pairs, an input at most 20 KB, an answer at most 200 characters and
the file at most 2 MB. Answers are compared the way players' answers are: spaces at the ends and runs of spaces are
ignored, A to Z ignore case, and "007" is "7". A row that repeats an earlier input with the same answer is left out;
the same input with a different answer is refused, as is an input already in the puzzle.

```csv
input,answer1,answer2
"3 1 4
1 5 9",23,9
"2, 7, 1",10,7
```

## What is stored and where

Sign-in and the group's data are kept in the HintWise database (Supabase, US East):

- your account's email, held by sign-in and never shown to your group;
- the groups you run: their names, time zone, settings, seasons and puzzles, and for a puzzle of your own its
  statement and inputs (its answers never in plain form: only as salted hashes, which no page of the app shows, to you either);
- in each group you join: your nickname, when you joined and when you confirmed you are 13 or older, the puzzle input
  you were handed, each stage you solved and when, and the time of each wrong answer (used to slow down guessing);
- when you first and last used the app, and the time of any join code you typed that did not exist (kept 10
  minutes).

Your group sees your nickname and your stages solved, never your email. The board shows when each player last solved
only if the organiser turns that on; the organiser can always see it, in the board's CSV. Player data in a group is
deleted the number of days after its last puzzle closes that the organiser chose (7 to 365, 30 by default); someone
who joins after that date is deleted at the next daily run. A group with no puzzle at all keeps its players until
they leave or the organiser removes them.

## Delete your data

Signed in, on the home page, "Delete my data" deletes the groups you run (with every player's progress in them) and
your own progress in other groups, and keeps your account. "Export my data" first gives you a copy. If you gave a
wrong answer in the last 10 minutes, the deletion (and "Leave this group") waits until that answer is 10 minutes old,
so that leaving never resets the limit on guessing; the page says until when.

## Delete your account

Signed in, open your name at the top right and choose "Delete my account". That deletes your account and your data
in every HintWise app. If you run a group, the group and every player's progress in it are deleted too.
