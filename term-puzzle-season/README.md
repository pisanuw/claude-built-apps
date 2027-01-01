# Term Puzzle Season

https://term-puzzle-season.hintwise.org

## What it is

For instructors and coding-club advisers who want a short, friendly puzzle season for their own group, on their own
calendar. Every player gets their own puzzle input with one checked answer, so answers cannot simply be passed around,
and the board counts the days a player solves, not how fast.

Seasons are opt-in and ungraded, and players must be 13 or older. The app is free, and it has no prices, plans or
waiting list.

![The board of a season, on a phone](docs/board.png)

## How to run a season in five steps

1. **Sign in and make a group.** Sign in with Google or an emailed code, give the group a name and its time zone. It
   comes with a two-week warm-up season and its first puzzle, Lantern Row, open at once.
2. **Set up the season.** Open "Set up" under the season. Pick puzzles from the library of six, two at each of three
   levels (Lantern Row and Bakery Queue; Seed Trays and Postcard Swaps; Stepping Stones and Vault Clock), and put them
   in the order you want. "Try it" shows an example input and, when you ask, its answers, so you can judge a puzzle
   before you add it. Choose daily or weekly, the first opening and how long each puzzle stays open (clock changes are
   handled), whether AI help is allowed, whether players see when each other solved, and how long the group's player data is
   kept after its last puzzle closes, in any season. You can also add a puzzle of your own (below), and change any one puzzle's times by
   hand afterwards.
3. **Invite your players.** Give out the join code or the invite link from the group's page. Players join with a
   nickname, never their email, and see the season's rule on AI help when they join and on every puzzle. "New code"
   retires the old code and link; you can remove a player, and a player can leave.
4. **Let them solve.** Each player gets their own input for each puzzle and checks their answer; the second stage
   opens as soon as the first is solved. A closed puzzle still shows a player their input and their result.
5. **Follow the board, and keep a copy.** Each season's board counts the days (or weeks) each player solved and their
   streaks, never speed, and ties share a rank. Share a read-only link to it (it works without signing in and shows
   nicknames and counts only; "New link" retires the old one), and download it as a CSV file before player data is
   deleted. Start another season in the same group when this one ends.

### A puzzle of your own

Under "Your own puzzles" on the setup page: a title, the statement players read (shown as plain text with your line
breaks, from the moment the puzzle opens, so for two stages write both questions in it), one or two stages, and a CSV
file of inputs with their answers. Each player gets a different input. The answers are turned into salted hashes in
your browser before anything is sent, so the app never stores them. The page shows how many inputs are used ("12 of
30 inputs used"); "Add more pairs" adds a file of new ones, and "Preview as a player" shows the statement and the
first input, with its answer from the file you just chose (after a reload, choose the file again: the answers are not
kept anywhere).

### The file for a puzzle of your own

Save the file as UTF-8 ("CSV UTF-8" in Excel; Google Sheets' CSV download already is), with commas between the
fields. A file saved in another encoding (Excel's plain "CSV (Comma delimited)" on Windows) is refused, with the way to
save it, because its accented letters would arrive damaged and an answer holding one could never be given; a file with
semicolons or tabs between its fields (Excel where the list separator is `;`) is refused too. The page never guesses an
encoding or a separator.

The first line is `input,answer1` for one stage or `input,answer1,answer2` for two, then one input and its answers a
line. If the first line ends with a comma (a spreadsheet column that was once used and then cleared), delete the empty
columns and save again. Put a field in double quotes when it holds a comma, a quote or a line break (a quote inside is written twice),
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

Sign-in and the group's data are kept in the HintWise database, in the United States (East):

- your account's email, held by sign-in and never shown to your group;
- the groups you run: their names, time zone, settings, seasons and puzzles, and for a puzzle of your own its
  statement and inputs (its answers never in plain form: only as salted hashes, which no page of the app shows, to you either);
- in each group you join: your nickname, when you joined and when you confirmed you are 13 or older, the puzzle input
  you were handed, each stage you solved and when, and the time of each wrong answer (used to slow down guessing);
- when you first and last used the app, and the time of any join code you typed that did not exist (deleted at the
  next clean-up after it is 10 minutes old; the clean-up runs at least once a day, so it is kept at most about a day).

Your group sees your nickname, days solved, streaks and stages solved on the board, never your email. The board shows
when each player last solved only if the organiser turns that on; the organiser can always see it, in the board's CSV. If the organiser shares a
season's board, anyone with the link sees it without signing in: every player's nickname, days solved, streaks and
stages solved, never emails. Player data in a group is deleted the number of days that the organiser chose (7 to 365,
30 by default) after the group's last puzzle closes, in any of its seasons: a season's player data is not deleted on
its own, and if the organiser adds another season's puzzles before that date, everything in the group is kept until
that many days after the group's last puzzle closes, counting the new ones. Someone who joins after that date is
deleted at the next daily run. A group with no puzzle at all keeps its players until they leave or the organiser
removes them. To run the service, HintWise admins
can see the email and account name of everyone who has signed in to the app, when they first and last used it, and
how many groups they run and joined, and each group's name, its organiser's email and its numbers of players, puzzles
and active days; they do not see nicknames or answers. Visits are counted without cookies, and nothing is graded or
sent to a learning platform.

## Delete your data

Signed in, on the home page, "Delete my data" deletes the groups you run (with every player's progress in them) and
your own progress in other groups, and keeps your account. "Export my data" first gives you a file of what is kept
for you, with gaps, among them: your wrong answers are in it as a count for each puzzle, and the text of an input
of an organiser's own puzzle is not in it (a library puzzle's input is, as the seed it is made from). If you gave a
wrong answer in the last 10 minutes, the deletion (and "Leave this group") waits until that answer is 10 minutes old,
so that leaving never resets the limit on guessing; the page says until when.

## Delete your account

Signed in, open your name at the top right and choose "Delete my account". That deletes your account, and your data
in every HintWise app but UpvoteMe, PasteMD, YPai, Chess TD and MeetMe. It does not reach those five: if you used any
of them, delete what you made there, or email support@hintwise.org. If you run a group, the group and every player's
progress in it are deleted too.

## One honest limit

The app cannot stop a player from asking an AI for help, and it does not try to. That is why the board counts the days
a player solves and their streaks, not speed, why each season states its rule on AI help on every puzzle, and why
seasons are ungraded. The same goes for the library's solvers: they are published with the app's source, so a player
who runs one on their own input gets their answer. Per-player inputs stop answers being shared between players, not
this. A puzzle of your own keeps its answers to itself (only their hashes are stored), but a player can still ask an AI
to solve it.

The full list of what is kept, who sees it and for how long is on the app's privacy page:
https://term-puzzle-season.hintwise.org/#/privacy
