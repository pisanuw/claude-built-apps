# Sorting Network Golf

Play it at https://sorting-network-golf.hintwise.org. It is free: there is no account, nothing to sign up for and nothing to buy.

## What it is

A puzzle for anyone who likes one, with no coding and no maths needed. You build a sorting machine by clicking, over a course of seven holes, and see at once which input it still gets wrong.

Each hole is a set of wires, from 2 on the first hole to 8 on the last. A value travels along each wire from left to right. Join two wires with a comparator and it puts the smaller of their two values on the upper wire and the larger on the lower one. Add comparators until every input comes out sorted, smallest at the top, in as few strokes (comparators) as you can.

Like golf, each hole has a par: the proven fewest comparators that sort that many wires. Par cannot be beaten, only matched. It is a good puzzle for a class too: the game shows why trying only the inputs made of 0s and 1s is enough to prove a network sorts every list of numbers.

## How to play

- **Add a comparator.** Click one wire, then another. You can also drag from one wire to another, tap two wires on a phone, or use the keyboard: Tab to a wire's round button and press Enter, or, with the board focused, type two wire numbers (1 then 3 joins wires 1 and 3).
- **See what is still wrong.** The line above the board counts the inputs of 0s and 1s that still come out wrong. The board follows one of them through your network: its values are written at the left, a 1 is drawn thicker than a 0, a comparator that swapped two values is outlined, and each output in the wrong place is circled and marked "unsorted". The panel under the board says the same input in words.
- **Change your mind.** "Undo" (or Ctrl+Z, Cmd+Z on a Mac) takes back the last change, "Clear" empties the hole, and "Undo" right after "Clear" puts it all back. Under the board, the list shows your comparators in order: "Remove" takes out any one of them, and "Undo" puts it back in its place. A comparator that never swaps anything is drawn dashed and its row says "Does nothing: remove it".
- **Solve the hole.** When every input comes out sorted, the board turns green and you see your score against par: Par, Bogey (+1), Double bogey (+2) and so on. A list of real numbers then runs through your network and comes out in order; "Another list" runs a new one, and "Replay" plays the run again. "Next hole" goes on up the course, and every hole is open from the start.
- **Keep score.** The scorecard, under the list, shows your best on each hole (the fewest strokes with which you have sorted it) and how far over par it is.
- **Challenge a friend.** Once you have solved a hole, "Copy link", under the scorecard, copies a line such as "Sorting Network Golf: 2 of 7 holes, at par" and a link to your card. If the browser will not copy it, the line and the link are shown, selected, for you to copy. A friend who opens the link sees "Their card": your strokes and how far over par on each hole you solved, with each of your networks hidden until they choose to see it. The page checks every network in the link again, so a card shows only what its networks earn; a link that was changed or cut short says "This link is not a valid scorecard." Opening a card does not change the friend's own progress, and "Play the course" takes them to it.
- **Learn why it works.** "How it works", at the top of the page, explains the rules, what a comparator does, why checking only 0s and 1s proves a network sorts every list, and where the pars come from.

The game works on a phone (the board scrolls sideways in its own box on the bigger holes), with the keyboard alone, and with a screen reader, which hears each change to the network. The switch at the top right turns the page light or dark.

## What is stored

**On your device.** Your progress (each hole's network, your best on each hole and the hole you last played) is kept in this browser's own storage, on this device, and shared by the game's tabs in it. Your choice of light or dark is kept there too. Neither is sent anywhere. If the browser will not let the page keep anything, the game still plays and says "Progress is not being saved in this browser."

**In a card link.** The link that "Copy link" makes holds your best network on each hole you have solved, and nothing else, in the part after the `#`, which browsers do not send to the server. Once you have sent a link, it is out of your hands: whoever has it can open it, and deleting your progress does not take it back.

**Counted by HintWise.** Visits and four game events are counted by HintWise's own analytics, at `auth.hintwise.org` (Supabase). There is no cookie, the visitor is counted with a hash that changes daily, and no IP address is kept; the owner sees the counts as totals. A visit records:

- the path of the page (`/`, never the part after the `#`);
- how many seconds the page was on screen;
- the host of a link to another site that you click;
- up to three script errors on the page, with quoted text, email addresses and long numbers taken out;
- the host of the site that linked you to the page;
- whether the device is a phone, a tablet or a computer.

The four game events carry one number each, never a network:

- `hole_solved`, with the hole's number of wires, the first time a hole sorts on this device;
- `hole_par`, with the hole's number of wires, the first time your best on that hole reaches par;
- `card_copied`, with the number of holes on your card, when you copy its link;
- `card_opened`, with the number of holes on a card, when a card link is opened.

`card_opened` counts openings, not people: opening the same link again, or reloading it, counts again. `hole_solved` and `hole_par` count devices: once for each hole until "Reset all progress". Nothing is counted when the browser asks sites not to track it.

## Delete your progress

"Reset all progress", under the scorecard, asks first, and "Reset" then deletes everything the game keeps on this device: every hole's network, your bests and the hole you last played. It does so in every open tab of the game. Clearing this site's data in your browser deletes it too.

Two limits:

- A card link you have already sent stays with whoever has it.
- If two tabs of the game change the same hole while one of them cannot hear the other (for example a tab the browser has put to sleep), the later change to that hole is the one kept; your best on it is kept either way.

The counts kept by HintWise's analytics hold no name, no account and no IP address, so there is nothing in them to tie to you or to delete.

## One honest limit

The pars for 7 and 8 wires (16 and 19) are others' proofs, taken from published research and not proved again here; the pars for 2 to 6 wires are checked again by a search in the game's own tests. And the best networks for every hole are published, so a card proves that its networks sort, not that you found them yourself.
