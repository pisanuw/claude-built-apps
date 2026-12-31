# Share-a-Deck

**https://share-a-deck.hintwise.org**

Kid-safe guessing-game decks for a classroom, a family or a party. Pick a deck, hold the phone up so the others can
see the word, and guess it from their clues before the time runs out. Free, and nobody needs to sign in to play.

![A round of Share-a-Deck on a phone: the deck maker, a round, the classroom screen and the printed sheet](docs/screens/demo.gif)

## What it is

- Ten starter decks: animals, food, around the house, jobs, sports and games, weather and nature, school, things
  that go, space, and actions to act out.
- Your own decks: type a topic and the deck maker writes the cards, or paste a word list you already have. Change,
  add or remove cards before you play; a card the kid-safe check does not pass is marked and left out.
- One link for a whole class or family: share a deck, and anyone who opens the link plays it without signing in.
- Four ways to play every deck: on one phone, on the classroom projector, as the imposter word game, or on printed
  cards.

## Make a deck and play in five steps

1. Open Share-a-Deck and press **Make a deck**.
2. Type a topic (for example "farm animals" or "this week's spelling words") and press **Make a deck**, or paste
   your list: one word a line, words separated by commas, or two columns copied from a spreadsheet (the second
   column becomes each card's clue). Making a deck from a topic needs you to be signed in (HintWise's daily
   allowance: 10 decks a day and 30 a week) or your own Anthropic key; a pasted list always works.
3. Look over the cards, then press **Play** to try a round straight away.
4. To keep the deck, sign in (accounts are for adults; children play without one), confirm once that you are 18 or
   older, and press **Save**. **My decks** lists your decks with **Play**, **Edit**, **Duplicate**, **Share** or
   **Stop sharing**, and **Delete deck**.
5. Press **Share** and send the link. Whoever opens it can play on a phone, a projector or paper, make their own copy
   to change, or report a deck that is not right for children.

## Play on a phone, a projector or paper

- **On a phone:** a 3-2-1 countdown, a timer, and big **Correct** and **Pass** buttons. Tilt the phone down for
  Correct and up for Pass, or keep to the buttons. Set the time, the passes, the text size, the card colours and the
  sounds, and play in 1 to 6 teams that take turns and keep score. The round pauses when the phone switches to
  another app, and works with the phone held either way up.
- **On the classroom screen:** one big word on the projector, a timer bar, the teams' scores, and buttons with their
  keys written on them, so a presentation clicker works too (Page Down for Correct, Page Up to go back).
- **The imposter game:** everyone but the imposters gets the same secret word; pass the phone round, talk, vote, and
  reveal.
- **On paper:** twelve cards to a page on Letter or A4, with dotted cut lines and the clues if you like, or the
  words as a numbered list.

![The home page](docs/screens/home.png) ![A round on a phone](docs/screens/phone-round.png)

![The classroom screen](docs/screens/classroom.png) ![A printed sheet of cards](docs/screens/print-sheet.png)

## What is stored and where

Playing stores nothing about the players: the words of a round, the scores and team names stay on the device. Visits
are counted without cookies. If an adult signs in (with Google or an emailed code), Share-a-Deck keeps the dates
they first and last used it, in HintWise's database (Supabase, US East), and the date they confirmed they are 18 or
older. Accounts are for adults.

A deck you paste, type or make stays in this browser tab, and is gone when you close the tab; it is not sent to
HintWise until you save it. A saved deck (its title, topic note, cards and clues, where it came from, whether it is
shared, its play count, and when it was made and last changed) is kept in that database until you delete it, delete
all your decks in **My data**, or delete your account. Once you share a deck, anyone with its link can see its title,
topic note, cards, clues and play count, and nothing about you; **Stop sharing** ends the link. A signed-in adult
with the link can also keep their own copy with **Make my own copy**; that copy is theirs, and it stays after you stop
sharing or delete your deck. A round played from a link adds one to the deck's play count and sets the time of its
last play, and records nothing about the player. A report keeps its reason, its note and its time with the deck, and
a code made from a random number that this browser keeps for reports (until you clear the site's data) and the
deck, so one browser reports a deck once; it holds no name or address. Report notes are deleted when an admin
dismisses the reports or restores the deck, and reports go with the deck when it is deleted. HintWise's admins see
the email and name of each person who signed in, when they first and last used the app, how many decks they saved
and share, whether their sharing is blocked, and a reported or hidden deck's cards, reports and owner's email.

To make a deck from a topic, the topic and the choices beside it go to the model provider, Anthropic: through
HintWise's gateway when you are signed in, which records who made a deck, when, and its size in tokens for the daily
allowance, and the first and last time it saw you, but not the topic; or straight from your browser with your own
key. HintWise does not keep the topic, except in the deck's title, which the deck maker fills from it and you can
change. If you save your own key, it stays in this browser only, is sent only to Anthropic, and stays after you sign
out until you press **Forget my key**.

Signing in also keeps a few things in this browser. While you are signed in, it keeps your sign-in, until you press
"Sign out" or the sign-in ends: your email address, your account's id, the keys that keep you signed in, how you
signed in, the account's dates (such as when it was made and last signed in), your name and picture address where the
account has them and, if you used Google sign-in, Google's own id for you. Signing in with Google also keeps a
one-time value that checks Google's answer, until you sign out or clear the site's data. Asking for a code by email
keeps a random id for this browser, which the sign-in service uses against abuse; it is sent with each request for a
code and each code you type, and it stays after "Sign out" and after "Delete my account", until you clear the site's
data. The time of your last code request is kept until your next sign-in. HintWise's sign-in service logs each request
for a code for 30 days. The log holds your email address, your network address and the browser id only as keyed
hashes, never as plain text. The code itself is kept only as a keyed hash, until it is used or soon after its 10
minutes are up.

The app's **Privacy** page says the same in short.

## Delete your data

**My data** downloads every deck you saved as one file (`share-a-deck-decks.json`), or deletes them all after you
type DELETE; their shared links stop working. Signed in, open your name at the top right (or go to **My data**) and
choose **Delete my account**: your account is deleted, and so is your data in every HintWise app but UpvoteMe,
PasteMD, YPai, Chess TD and MeetMe. It does not reach those five: if you used any of them, delete what you made
there, or email support@hintwise.org.

## One honest limit

The kid-safe check on shared decks is a word list (English and the most common Spanish and French terms) and a
model's care, not a promise that every deck is perfect. Text in other scripts is not checked by the list. A shared
deck can be reported with **Report this deck**: after reports from three different browsers (a private window counts
as another) the deck is hidden until an admin looks at it.
