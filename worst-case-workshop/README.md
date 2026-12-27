# Worst Case Workshop

https://worst-case-workshop.hintwise.org

## What it is

A puzzle about one sorting method. Twenty cards hold the numbers 1 to 20. Every time you move them, the page sorts
them with quicksort and counts how many comparisons it took. Your job is to arrange the cards so that quicksort works
as hard as possible. An average shuffle costs about 80 comparisons; par is 118, the number reached by McIlroy's
adversary, a program that makes up its input while the sort runs.

## How to play

- Swap two cards: drag one onto the other, or press one and then the other. On a keyboard, Tab to the cards, move with
  the arrow keys, and press Enter or Space on two cards.
- The count changes at once, with "Up", "Down" or "No change" beside it.
- "Sorted", "Reversed" and "Shuffle" set all the cards at once; "Undo" takes back the last change.
- "Your best" is the highest count you have made. "Show it" puts that arrangement back on the cards.

## What is stored and where

**Your cards and best in this browser.** They are kept in this browser until you clear this site's data. Clearing
this site's data in your browser removes your cards, your best and your light or dark choice. Only people who use this
browser can see them. They stay in this browser, so no download from HintWise holds them. Netlify serves the page
and, like any web host, sees the address each request comes from; your cards are not sent to it, and they leave this
browser only if you save them to your account or share a link to them.

**Visit counts.** They are kept with no set end date. They cannot be picked out and deleted for one person, because
they hold no name, email or IP address and cannot be linked from one day to the next. Nobody sees them as yours:
HintWise sees totals, counted without cookies. No download holds them, because they are not tied to you. Supabase
stores the counts.

## Delete your data

Clearing this site's data in your browser removes your cards, your best and your light or dark choice.

## One honest limit

The counts are for one version of quicksort: the median of the first, middle and last card as the pivot, and a
partition that keeps each side in order. Textbooks also print versions that rearrange the cards in place, and those
count differently.
