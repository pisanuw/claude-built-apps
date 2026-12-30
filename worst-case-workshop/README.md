# Worst Case Workshop

https://worst-case-workshop.hintwise.org

## What it is

A puzzle about one sorting method. Twenty cards hold the numbers 1 to 20. Every time you move them, the page sorts
them with quicksort and counts how many comparisons it took. Your job is to arrange the cards so that quicksort works
as hard as possible. Sorted cards cost 68 comparisons and an average shuffle about 80. Par is 118, the number reached
by McIlroy's adversary, a program that makes up its input while the sort runs. The most any arrangement can cost is
127.

It is free, and you do not need an account to play.

## How to play

- Swap two cards: drag one onto the other, or press one and then the other. On a keyboard, Tab to the cards, move
  with the arrow keys, and press Enter or Space on two cards.
- The count changes at once, with "Up", "Down" or "No change" beside it.
- "Sorted", "Reversed" and "Shuffle" set all the cards at once; "Undo" takes back the last change.
- "Your best" is the highest count you have made. "Show it" puts that arrangement back on the cards. A line under it
  tells you when you beat an average shuffle, reach par, beat the adversary, or reach 127.
- "Where the comparisons go" lists every step of the sort with what it cost, so you can see which steps to make
  more lopsided.
- "Copy link" gives you a link to the cards as they are, to send to a friend.
- "Save" keeps the cards in a list in this browser. Signed in, the list is kept in your account, on any device.
- "Watch the adversary" shows McIlroy's adversary at work, one comparison at a time: it gives a card a number only
  when the sort compares two blank cards. "Use these cards" brings its arrangement back to the workshop, where one
  swap can beat it.
- "What happens with 1,000 cards?" has a size slider: at 20 cards the adversary costs 1.7 times as much as sorted
  cards; at 1,000 cards, 28 times as much.

## For a class

- Ask students to beat an average shuffle, then par, before anyone mentions the answer. The status line says which
  of these they have reached, and a shared link lets them hand in an arrangement that anyone can check.
- "Where the comparisons go" shows the cost of every call of the sort, indented by depth, so students can see why an
  even split is cheap and a lopsided one is not.
- "Watch the adversary" is a ready demonstration of an adversary argument: the input is decided only when the sort
  forces a decision, yet at the end it is one fixed arrangement that costs exactly as much when sorted again.
- "What happens with 1,000 cards?" shows the gap between the usual case and the worst case growing with the size of
  the list, in a table, a chart on a logarithmic scale and a dot plot of the adversary's arrangement.
- "How it works" writes out the version of quicksort the page uses and, behind a spoiler, why 127 is the most
  possible with 20 cards. It cites M. Douglas McIlroy, "A Killer Adversary for Quicksort", Software: Practice and
  Experience 29(4), 1999.

## What is stored and where

**Your cards and best in this browser.** They are kept in this browser until you clear this site's data. Clearing
this site's data in your browser removes your cards, your best and your light or dark choice. Only people who use this
browser can see them, unless you save them to your account or share a link to them. "Download my data" holds them
only if you saved them to your account. Netlify serves the page and, like any web host, sees the address each request
comes from; your cards are not sent to it, and they leave this browser only if you save them to your account or share
a link to them.

**Visit counts.** They are kept with no set end date. They cannot be picked out and deleted for one person, because
they hold no name, email or IP address and cannot be linked from one day to the next. Nobody sees them as yours:
HintWise sees totals, counted without cookies. No download holds them, because they are not tied to you. Supabase
stores the counts.

**Your email and name.** They are kept until you delete your account; a record of each emailed-code request, with the
address and IP hashed, is kept for 30 days. This browser also keeps some things for the sign-in, named at the end of
this section. "Delete my account" removes them; if your sign-in is also used by an app outside HintWise, the sign-in
itself stays and the page tells you to email support@hintwise.org. You and HintWise admins can see your email and your
name. They are not in the download: they belong to your sign-in, shared by all HintWise apps. Supabase stores them (US
East); Google signs you in if you choose Google; Resend emails the code; Cloudflare checks the sign-in form when a
check is needed.

**When you used the app.** It is kept until you press "Delete all my data" or delete your account. "Delete all my
data" or "Delete my account" removes it; if you keep using the app signed in, a new visit record starts. You and
HintWise admins can see when you first and last used the app. It is in the download. Supabase stores it (US East).

**Arrangements saved to your account.** They are kept until you delete them or your account. "Delete" on a row,
"Delete all my data" or "Delete my account" removes them. You and HintWise admins can see your saved arrangements.
They are in the download. Supabase stores them (US East).

**Arrangements saved in this browser.** They are kept in this browser until you delete them, also after you sign out.
"Delete" on a row, "Delete all my data" when signed in, or clearing this site's data removes them. Only people who use
this browser can see them. They are not in the download, which holds what your account keeps. They are not sent
anywhere unless you copy them to your account.

Signing in also keeps a few things in this browser. While you are signed in, it keeps your sign-in, until you press
"Sign out" or "Delete my account", or the page finds that the sign-in has ended. That is your email address, your
account's id, the keys that keep you signed in, how you signed in, the account's dates (such as when it was made and
last signed in), your name and picture address where the account has them and, if you have used Google sign-in,
Google's own id for you. After you sign in with Google it can also hold a key that Google issued for your basic
profile, until the sign-in is next renewed or you sign out. Asking for a code by email keeps a random id for this
browser. The id is sent with each request for a code and each code you type, and the sign-in service uses it against
abuse. The 30-day record of code requests holds it only in hashed form. The id stays after "Sign out" and after
"Delete my account", until you clear this site's data. The time a code was last emailed to you is kept until your next
sign-in, or until you clear this site's data. Pressing "Sign in with Google" keeps a one-time value that checks
Google's answer. It stays, whether or not you finish signing in, until you clear this site's data or sign out after
any sign-in.

## Delete your data

- Clearing this site's data in your browser removes your cards, your best, your light or dark choice, the arrangements
  saved in this browser and what the sign-in keeps in this browser, which signs you out here.
- "Delete" on a saved row removes that one arrangement, in this browser or in your account.
- Signed in, "Download my data" gives you a file of the arrangements saved to your account and when you first and
  last used the app. "Delete all my data" removes those, then the arrangements saved in this browser; the cards on
  screen and your best stay.
- "Delete my account", in the panel that opens from your name at the top of the page, removes everything above that
  belongs to your account, and your sign-in; if your sign-in is also used by an app outside HintWise, the sign-in
  itself stays and the page tells you to email support@hintwise.org.

## One honest limit

The counts are for this one version of quicksort: the median of the first, middle and last card as the pivot, and a
partition that keeps each side in order. Other versions count differently. Textbooks also print versions that
rearrange the cards in place, and with those the same cards give other numbers, so the 118 and the 127 here are
this version's, not every quicksort's.
