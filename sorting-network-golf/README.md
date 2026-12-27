# Sorting Network Golf

Play it at https://sorting-network-golf.hintwise.org. It is free.

## What it is

A puzzle for anyone who likes one: no coding and no maths background needed. Each hole is a set of wires, from 2 to 8. Join two wires with a comparator and it puts the smaller of their two values on the upper wire. Add comparators until every input comes out sorted, in as few strokes as you can. Par is the proven fewest comparators that sort that many wires.

## How to play

- Click one wire, then another, to join them with a comparator. You can also drag from one wire to another, tap two wires on a phone, or use the keyboard: Tab to a wire's button and press Enter, or, with the board focused, type two wire numbers.
- The line above the board counts the inputs of 0s and 1s that still come out wrong, and the board follows one of them through your network: a 1 is drawn thicker than a 0, a comparator that swapped is outlined, and each output in the wrong place is circled.
- "Undo" (or Ctrl+Z) takes back the last change, "Clear" empties the hole, and "Undo" right after "Clear" puts it back.
- When every input comes out sorted, the hole is solved and you see your score against par: Par, Bogey (+1), Double bogey (+2) and so on. A list of real numbers then runs through your network and comes out in order; "Another list" runs a new one, and "Replay" plays the trace again.
- "How it works", at the top of the page, explains the rules, what a comparator does, why checking only 0s and 1s proves a network sorts every list, and where the pars come from.
- Under the board, the list shows your comparators in order. "Remove" takes out any one of them, and "Undo" puts it back in its place. A comparator that never swaps anything is drawn dashed and its row says "Does nothing: remove it".
- The scorecard shows your best on each hole (the fewest strokes with which you have sorted it) and how far over par it is.

Your progress (each hole's network, your best on each hole and the hole you last played) is kept in this browser, on this device, and shared by the game's tabs in it. "Reset all progress", under the scorecard, deletes it, in every open tab of the game; so does clearing this site's data in your browser.

## Challenge a friend

Once you have solved a hole, "Copy link", under the scorecard, copies a line such as "Sorting Network Golf: 2 of 7 holes, at par" and a link to your card. If the browser will not copy it, the line and the link are shown, selected, for you to copy.

The link holds your best network on each hole you have solved, in the part after the `#`, which the browser does not send to the server. A friend who opens it sees "Their card": your strokes and how far over par on each of those holes, with each network hidden until they choose to see it. The page checks every network in the link again, so a card shows only what its networks earn, and a link that has been changed or cut short says "This link is not a valid scorecard." Opening a card does not change the friend's own progress. A card proves the networks sort, not who found them.
