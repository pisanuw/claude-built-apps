# Bot Ladder

Live: [bot-ladder.hintwise.org](https://bot-ladder.hintwise.org)

![The starter bot against the Rusher on Open field: the editor at the left, the replay playing at the right](./demo.gif)

## What this is

Bot Ladder is a tiny real-time strategy game that you do not play with the
mouse: you write a small program, a *bot*, in JavaScript, and the bot plays
for you. Two bots each start with a base, a few workers and some ore. Workers
mine ore; ore buys more workers, a barracks, and fighting units (marines and
brutes). A bot wins by destroying the other side's base.

You can practise without signing in: write a bot in the page, run it against
one of the house bots in your browser in a few seconds, and watch the match
tick by tick. Signed in, you can save your bots and enter them in a *ladder*,
where the server plays every entered bot against the others and keeps a
rating for each. It is meant for hobbyists who like to tinker and for
instructors who want a class project with a scoreboard.

## Write your first bot

1. Open the page. The editor holds a starter bot that mines and trains
   workers but never fights. In the editor, Tab types two spaces; to leave
   it by keyboard, press Escape, then Tab.
2. Pick an opponent, one of the four house bots (Idle, Rusher, Turtler, or
   Scout and counter), a map (Open field, Corridor or Ore rush) and a seed (a
   number that fixes what `api.random` returns, so the same seed plays the
   same match again), and press **Run**.
3. The match runs in your browser, then the viewer shows it: play and pause,
   one tick back or forward, the scrub bar, and 1x or 4x speed. With the
   viewer focused, Space plays and pauses, the arrow keys step a tick, and
   Home and End go to the start and the end. A line under the picture says
   what each side has at the tick shown.
4. The result says who won and why. What your bot wrote with `api.log`, the
   errors it threw and the commands the game dropped (with the reason, such
   as "a base trains only workers") are in the bot console, with the tick of
   each line. "Vision" shades the cells a player could not see at that tick.

The starter bot loses to the Rusher; making it win is the first job. Your
text stays in the editor when you reload the page (in this browser only), and
**Reset to starter** puts the starter bot back after asking.

For examples, open **Samples** above the editor: five complete bots, each a
different plan (Guard post, Brute push, Scout and raid, Economy boom and Focus
fire), commented on every order they give. Choosing one puts it in the editor;
if your text there is not saved, the page asks first.

## The bot API

A bot is one JavaScript source with a function `onTick(view, api)`, which
runs every tick (one step of the game), and, if you like, `onStart(info)`,
which runs once with the map, your side and both start positions.

- `view` is what your side knows this tick: `tick`, `ore`, `supply` (`used`,
  `max`), your own `units` and `buildings` (id, type, x, y, hit points and
  current order), the `enemies` you can see, and `nodes` (the ore you can see
  or remember).
- `api.move(id, x, y)`, `api.attack(id, targetId)`, `api.attackMove(id, x, y)`
  (move, fighting what it meets), `api.mine(workerId, nodeId)`,
  `api.build(workerId, 'barracks', x, y)`,
  `api.train(buildingId, 'worker' | 'marine' | 'brute')`, `api.random(n)` (a
  whole number below `n`, the same in every replay; the only randomness) and
  `api.log(...)` (a line in the bot console).

The page's **Docs** (`/docs`) has the full API (every field of `view` and
`info`, and every `api` function), the rules table and every other number
(costs, hit points, ranges, the tick cap, memory, the log's limits) and the
answers to the questions people ask, all made from the game's own rules file
([`src/core/rules.json`](./src/core/rules.json)).

## Ladders and classes

- **Enter a ladder.** In **My bots**, pick a saved version of a bot and a
  ladder, and press **Enter**. A new entry is *pending* until the next round
  plays it. Entering a newer version replaces the older entry (the page asks
  first), and **Withdraw** takes a bot out; its past matches stay visible.
- **Rounds.** The server plays rounds on a schedule: each entered bot against
  the others and the house bots, on every map, both ways round. The standings
  show each bot's rating, its wins, draws and losses, and a win rate with the
  range it is likely to lie in. Each bot's page lists its recent matches; a
  match's page plays its replay, for the latest few rounds.
- **Class ladders.** A teacher creates a class ladder and gets a join code to
  give to the students. Students join with the code and enter their bots
  there. The teacher sees the members, can read the code of the bots entered
  in it, can withdraw an entry or remove a student, and can make a new join
  code (the old one stops working) or delete the ladder. Only members, the
  teacher and HintWise admins can see a class ladder.

## The agent track

The **Agent bots** ladder is for bots written by a coding agent (an AI tool
that writes code). **Give this to your coding agent** downloads one Markdown
file with the rules, the full API, the starter bot and the house bots, to
hand to the agent. When you enter a bot there, you write a short note: which
agent wrote it, with what prompt or time limit, and what it was given. The
standings show the note marked "self-declared": Bot Ladder cannot check it. A
bot is in one track only.

## What we keep

Practice matches never leave your browser. Signing in (Google, or a code sent
by email) goes through the HintWise sign-in. While you are signed in, Bot
Ladder keeps what you save: your display name, your bots and every version,
your saved replays, your ladder entries and their results, the class ladders
you teach or joined, and the first and last time you used it (the last time
updated at most once an hour). Apart from HintWise's own cookieless visit
counts, no tracking is added.

It is stored in the HintWise database, which runs on Supabase in the United
States (US East). A bot's source is private unless you switch **Share source**
on; in a class ladder, its teacher can read the bots entered there. The
ladder's runner reads the source of every entered bot, to play its matches.
Public ladders, with their standings, matches and replays, can be seen by
anyone. HintWise admins can see every ladder, class ladders too, to remove
abusive names. Admins see each player's email address and when they last
signed in.

## Delete your data

- **Export my data**, in My bots, downloads everything above as one JSON file.
- **Delete all my data**, in My bots, removes your display name, bots,
  versions, saved replays, entries, the class ladders you teach and your
  memberships. Your sign-in account stays.
- **Delete my account**, in the account panel at the top of the page, removes
  all of that too, and your sign-in unless another app on the same sign-in
  still uses it (it tells you).

## How bots are kept safe

A bot is code from someone you do not know, so it never runs as normal
JavaScript in your page or on the server.

- It runs in QuickJS, a small JavaScript interpreter compiled to WebAssembly
  (code the browser runs at near native speed, shut off from the page),
  inside a Web Worker (a background thread of the page). It has no way to
  reach the page, your cookies, the network or the computer: no `fetch`, no
  timers, and none of the objects the browser or Node.js (JavaScript on a
  server) give a program.
- **Time:** each tick gets a fixed amount of work, counted by the interpreter
  itself, so it is the same on every computer. A tick that goes over has its
  commands dropped and is counted; a bot that goes over on 100 ticks
  forfeits. String methods and JSON spend that work by the size of what they
  read or make, so a bot that copies a big list on every tick can run out
  (the Docs page gives the sizes).
- **Memory:** 16 MB a bot. A bot that needs more forfeits.
- **Not available:** `Math.random` (use `api.random`), the real clock (`Date`
  is frozen at 1 January 1970), `BigInt`, making code from a string (`eval`
  and the `Function` constructor), `Promise`, async functions, `await` and
  `import()`. Write `onTick` as a plain function: a match never waits.
- **Errors:** a syntax error stops the match before it starts and shows its
  line under the editor; an error thrown during a tick drops that tick's
  commands and the match goes on. A recursion with no end is such an error
  ("InternalError: stack overflow"). On a very busy device the browser's own
  stack can run out first; the bot then forfeits, and the page says it
  recursed deeper than this browser allows.
- **Names and notes** that people write are always shown as text, never as
  page code, and HintWise admins can remove an abusive name or note.
- **The page's own rules:** a content security policy (the browser's list of
  what the page may load and run) allows scripts and the interpreter only
  from the app's own address, and connections only to the sign-in service,
  the HintWise server and the sign-in check.

## Developing

```bash
npm ci
npm run dev        # the page at http://localhost:5173
npm run lint
npm run typecheck
npm run coverage   # vitest, 85% thresholds
npm run perf       # the engine's timing test (outside coverage)
npm run build
npm run e2e        # Playwright, two builds (preview and live values); the live one's
                   # Data API is answered by test/pglite-rest.ts, Postgres in PGlite
node --experimental-strip-types scripts/fuel-sizes.ts   # after a fuel constant changes
```

`src/core/` is the deterministic engine, the sandbox, the house bots and the
maps: plain TypeScript with no DOM or Node import, shared by the page and the
ladder runner on the HintWise hub. `src/worker/` loads the interpreter;
`src/ui/` is the page. The database schema is in `supabase/migrations/`.
