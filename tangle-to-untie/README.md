# Tangle to Untie

https://tangle-to-untie.hintwise.org

A loop that looks knotted and is not. Goeritz's 11-crossing drawing (1934) can be untied, but no move makes it
smaller, or even keeps it the same size, until you first make it bigger. Untie it with true Reidemeister moves.

## How to play

- **Tap a strand** to twist it: four pictures show the loop on either side, with either end crossing over. A twist adds one crossing.
- **Tap a lit region**, or press its button under "Moves you can make now":
  - *Untwist* a loop (one crossing on its edge),
  - *Pull apart* a region with two crossings where one strand is over at both ends,
  - *Slide* a strand across a region with three crossings.
- **Add a twist** numbers the strands on the drawing and lists them as buttons, so you can also play with a keyboard alone (Tab, Enter, Escape) or a screen reader, which hears each move, the count and how many moves are lit.
- **Undo** and **Start again** are always there. The chart shows your crossing count after every move. A reload brings your game back.
- At 0 crossings the loop is a plain circle. **Copy link** shares your line of moves; whoever opens it can replay it step by step, or play on from any step.

For teachers: every obvious move is blocked at the start; the way down needs a step up first. Without going above 12 crossings the shortest way is 18 moves.

## What is stored

Your light or dark choice, and your current game (its moves and the hints taken), are kept in this browser until you press "Start again" or clear the site's data. Nothing about you is sent to a server by the puzzle; visits are counted without cookies, with counts only. (Signing in to keep solves comes in a later version, and this file will say what it stores.)

## One honest limitation

The loop is drawn on a grid, so it looks like a circuit diagram rather than the classical rope picture, and the drawing can turn and shift between moves.

## Developing

```bash
npm ci
npm run lint && npm run typecheck && npm run coverage && npm run build
npm run e2e                      # Playwright; E2E_PORT picks another port
python3 -B scripts/make-fixtures.py # rewrites test/fixtures from scripts/reference/*.py (copies of the spec's research)
```

The engine (`src/engine/`) and the layout (`src/draw/layout.ts`) are ports of the reference Python in
`scripts/reference/`; the fixtures pin them move for move and point for point.
