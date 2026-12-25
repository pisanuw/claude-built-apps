# Share-a-Deck

**https://share-a-deck.hintwise.org**

Kid-safe guessing-game decks for a classroom, a family or a party. Pick a deck, hold the phone up so the others can
see the word, and guess it from their clues before the time runs out. Free, and nobody needs to sign in to play.

## What it is

- Ten starter decks: animals, food, around the house, jobs, sports and games, weather and nature, school, things
  that go, space, and actions to act out.
- A round on one phone: a 3-2-1 countdown, a 60-second timer, and big **Correct** and **Pass** buttons. The round
  pauses when the phone switches to another app, and the results list the words you got and the ones you passed.
- Tilt the phone down for Correct and up for Pass, or keep to the buttons; set the time, the passes, the text size,
  the card colours and the sounds, and play in 1 to 6 teams that take turns and keep score.
- The classroom screen: one big word on the projector, a timer bar, the teams' scores, and buttons with keys written
  on them, so a presentation clicker works too (Page Down for Correct, Page Up to go back).
- The imposter word game on one phone: everyone but the imposters gets the same secret word; pass the phone round,
  talk, vote, and reveal.
- Printed cards: twelve to a page on Letter or A4, with dotted cut lines, or the words as a numbered list.
- Make your own deck: paste or type a word list (one word a line, or words separated by commas; two or more rows of
  two columns copied from a spreadsheet give each card its clue), or type a topic and let the deck maker write the
  cards. Then change, add or remove cards, with **Undo**. A card the kid-safe check does not pass is marked and left
  out of play and of saving. Making a deck from a topic needs your own Anthropic key, or signing in once HintWise
  switches on its daily allowance for it.
- Save your decks: sign in (accounts are for adults; children play without one), confirm once that you are 18 or
  older, and press **Save**. **My decks** lists them with **Play**, **Edit**, **Duplicate**, **Share** or **Stop
  sharing**, and **Delete deck**. A deck you started before signing in is saved as soon as you are back.
- **My data**: download every deck you saved as one file, or delete them all.
- Share a deck with one link: anyone who opens it plays the deck on a phone, on the classroom screen, as the imposter
  game or on printed cards, without signing in. **Make my own copy** puts a private copy in your decks to change as
  you like. **Report this deck** tells HintWise's admins about a deck that is not right for children; after three
  reports from different browsers (a private window counts as another) the deck is hidden until an admin looks at it.
- **My decks** shows how often a shared deck was played (counted per round, and approximate).
- A light and a dark look, with the switch at the top of the page.

## What is stored and where

Playing stores nothing about the players. If an adult signs in (with Google or an emailed code), Share-a-Deck keeps
the dates they first and last used it, in HintWise's database (Supabase, US East), and the date they confirmed they
are 18 or older. Accounts are for adults.

A deck you paste, type or make stays in this browser tab, and is gone when you close the tab; it is not sent to
HintWise until you save it. A saved deck (its title, topic note, cards and clues, where it came from, whether it is
shared, its play count, and when it was made and last changed) is kept in that database until you delete it, delete
all your decks in **My data**, or delete your account. Once you share a deck, anyone with its link can see its title,
topic note, cards, clues and play count, and nothing about you; **Stop sharing** ends the link. A round played from a
link adds one to the deck's play count and sets the time of its last play, and records nothing about the player. A
report keeps its reason, its note and its time with the deck, and a code made from a random number that this browser
keeps for reports (`share-a-deck.reporter`, until you clear the site's data) and the deck, so one browser reports a
deck once; it holds no name or address. Report notes are deleted when an admin dismisses the reports or restores the
deck, and reports go with the deck when it is deleted. HintWise's admins see the email and name of each person who
signed in, when they first and last used the app, and how many decks they saved and share, whether their sharing is
blocked, and a reported or hidden deck's cards, reports and owner's email. To make a deck from a topic, the topic and
the choices beside it go to the model provider, Anthropic: through HintWise’s gateway when you are signed in, which
records who made a deck, when, and its size in tokens for the daily allowance but not the topic, or straight from
your browser with your own key. If you save your own key, it stays in this browser only, is sent only to Anthropic,
and stays after you sign out until you press **Forget my key**.

## Delete your data

**My data** downloads every deck you saved as one file (`share-a-deck-decks.json`), or deletes them all after you
type DELETE; their shared links stop working. Signed in, open your name at the top right (or go to **My data**) and
choose **Delete my account**: your account and your data in every HintWise app are deleted.

## One honest limit

The kid-safe check on shared decks is a word list (English and the most common Spanish and French terms) and a
model's care, not a promise that every deck is perfect. Text in other alphabets is not checked by the list.
