/**
 * The health's self-test (AC-43): a one-tick match on Open field, through the hub's own sandboxes, in a worker
 * thread of its own like any match. Each bot is loaded and called once; each must answer within its fuel with the
 * tick it was shown. A missing cap, a missing `.wasm` or a sandbox that cannot start fails it.
 */
import { BotSandbox, buildView, newGame, RULE_LIMITS, startInfo, type QuickJSFactory } from '../../bot-ladder/src/core/index.ts';

export const SELF_TEST_BOT = 'function onTick(view, api) { api.log("tick " + view.tick); }';

export interface SelfTestOutcome {
  ok: boolean;
  detail: string;
  /** R3b.F1-2 (D-93): the clock AC-46's time bound reads on this host, set by the thread's self-test. */
  clock?: 'cpu' | 'wall';
}

export async function selfTestMatch(newModule: QuickJSFactory): Promise<SelfTestOutcome> {
  const state = newGame('open-field', 1);
  const boxes: BotSandbox[] = [];
  try {
    for (const side of [0, 1] as const) {
      const mod = await newModule();
      if (!(typeof mod.memoryMaxBytes === 'number' && mod.memoryMaxBytes > 0)) return { ok: false, detail: 'the sandbox has no memory cap' };
      const loaded = BotSandbox.load(mod, SELF_TEST_BOT, { seed: 1, side, info: startInfo(state, side), limits: RULE_LIMITS });
      if (!loaded.ok) return { ok: false, detail: `load ${loaded.status}` };
      boxes.push(loaded.sandbox);
    }
    for (const side of [0, 1] as const) {
      const r = boxes[side].tick(JSON.stringify(buildView(state, side)));
      if (r.status !== 'ok' || r.logs[0] !== 'tick 0') return { ok: false, detail: `tick ${r.status}` };
    }
    return { ok: true, detail: 'one tick played' };
  } finally {
    for (const b of boxes) b.dispose();
  }
}
