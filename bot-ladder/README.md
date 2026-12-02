# Bot Ladder

Write a bot in JavaScript for a tiny real-time strategy game, run it against
a house bot in your browser in a few seconds, and watch the replay tick by
tick. No sign-in is needed to practise.

Live: [bot-ladder.hintwise.org](https://bot-ladder.hintwise.org)

## Playing

1. Open the page. The editor holds a starter bot that mines and trains
   workers but never fights.
2. Pick an opponent (Idle, Rusher or Turtler), a map (Open field or
   Corridor) and a seed, and press **Run**.
3. The match runs in your browser. The viewer then shows it: play, pause, a
   step back or forward, the scrub bar and 1x or 4x speed. The result says who
   won and why. The lines your bot logged and the errors it threw appear in
   the bot console with their tick.

The starter bot loses to Rusher. Making it win is the first job.

## Your bot

A bot is one JavaScript source. `onStart(info)` is optional and runs once
with the map, your side and both start positions. `onTick(view, api)` runs
every tick.

- `view`: `tick`, `ore`, `supply` (`used`, `max`), your `units` and
  `buildings` (id, type, x, y, hp, current order), the `enemies` you can see,
  and `nodes` (the ore you can see or remember).
- `api.move(id, x, y)`, `api.attack(id, targetId)`, `api.attackMove(id, x, y)`,
  `api.mine(workerId, nodeId)`, `api.build(workerId, 'barracks', x, y)`,
  `api.train(buildingId, 'worker' | 'marine' | 'brute')`, `api.random(n)` (a
  whole number below `n`, the same in every replay; the only randomness) and
  `api.log(...)` (a line in the bot console).

All the numbers (costs, hit points, ranges, the tick cap of 3,000) are in
[`src/core/rules.json`](./src/core/rules.json), with the answers to the rules
questions people ask.

## Limits on a bot

Bots run in a QuickJS interpreter compiled to WebAssembly, inside a Web
Worker, with no way to reach the page or the network.

- **Time:** at least one unit of work per tick, counted by the interpreter, so
  it is the same on every computer. A tick may get a little more than one unit,
  depending on where the last tick left the counter, so leave room: a bot that
  does close to one unit on every tick goes over on some of them. A tick that
  goes over has its commands dropped and is counted; a bot that goes over on
  100 ticks forfeits.
- **Memory:** 16 MB. A bot that needs more forfeits.
- **Not available:** `Math.random` (use `api.random`), the real clock (`Date`
  is frozen at 1 January 1970), `BigInt`, `eval` and the `Function`
  constructor, `Promise`, async functions and `await`, `import()`, timers,
  `fetch` and every other browser or Node object. Write `onTick` as a plain
  function: a match never waits for a promise.
- **Errors:** a syntax error stops the match before it starts and shows its
  line under the editor; an error thrown during a tick drops that tick's
  commands and the match goes on.

## Developing

```bash
npm ci
npm run dev        # the page at http://localhost:5173
npm run lint
npm run typecheck
npm run coverage   # vitest, 85% thresholds
npm run perf       # the engine's timing test (outside coverage)
npm run build
npm run e2e        # Playwright, two builds (preview and live values)
```

`src/core/` is the deterministic engine, the sandbox, the house bots and the
maps: plain TypeScript with no DOM or Node import, shared by the page and,
later, the ladder runner. `src/worker/` loads the interpreter; `src/ui/` is
the page. The database schema is `supabase/migrations/0001_init.sql`.

## Privacy

Practice matches never leave your browser. Signing in (Google, or a code by
email) is through the HintWise sign-in; saving bots and the ladders arrive in
later releases.
