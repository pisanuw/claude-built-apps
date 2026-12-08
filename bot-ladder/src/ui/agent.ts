/**
 * "Give this to your coding agent" (AC-71): one Markdown file holding the rules table, the full bot API with every
 * function name, the starter bot, the replay format summary and the house bot names, built from `rules.json`,
 * `api.ts`, the starter and the house bots, so it cannot drift from the game. And the agent track's page, which
 * says what the track is (AC-70: self-declared) and offers the file.
 */
import { API_FUNCTIONS } from '../core/api.ts';
import { HOUSE_BOTS } from '../core/house/index.ts';
import { MAP_FILES } from '../core/maps/index.ts';
import { BUILDING_TYPES, RULES, UNIT_TYPES } from '../core/rules.ts';
import { el } from './dom.ts';
import { STARTER_BOT } from './starter.ts';

export const AGENT_FILE_NAME = 'bot-ladder-for-agents.md';

const cell = (v: unknown) => (v === null || v === undefined ? '-' : String(v));

/** The Markdown file for a coding agent (AC-71). */
export function agentFile(): string {
  const r = RULES;
  const lines: string[] = [];
  lines.push('# Bot Ladder: what a coding agent needs to write a bot', '');
  lines.push(
    'Bot Ladder is a tiny real-time strategy game played by bots written in JavaScript. Write one source file with a function `onTick(view, api)`, and optionally `onStart(info)`. Test it at https://bot-ladder.hintwise.org against the house bots, then enter it in the agent ladder with a note that says which agent wrote it, with what prompt or time limit, and what it was given. The note is shown as self-declared.',
    '',
  );
  lines.push('## The rules', '');
  lines.push(`- Each player starts with a base, ${r.startWorkers} workers and ${r.startOre} ore. Ore nodes hold ${r.nodeOre} ore each.`);
  lines.push(`- A match lasts at most ${r.tickCap} ticks. At most ${r.maxUnitsPerPlayer} units a player.`);
  lines.push(`- Time: each call of onTick gets ${r.fuelPerTick} unit of fuel (the interpreter's interrupt counter); a bot over budget on ${r.overBudgetForfeitTicks} ticks forfeits. Loading and onStart together get ${r.fuelAtLoad} units.`);
  lines.push(`- Memory: ${r.memoryLimitBytes / 1048576} MB a bot; a bot that passes it forfeits.`);
  lines.push(`- Maps: ${MAP_FILES.map((m) => `${m.name} (${m.width} by ${m.height})`).join(', ')}.`, '');
  lines.push('| Thing | Hit points | Vision | Move ticks | Cost | Build ticks | Range | Damage | Cooldown |');
  lines.push('|---|---|---|---|---|---|---|---|---|');
  for (const t of UNIT_TYPES) {
    const u = r.units[t];
    lines.push(`| ${t} | ${u.hp} | ${u.vision} | ${cell(u.moveTicks)} | ${cell(u.cost)} | ${cell(u.buildTicks)} | ${cell(u.range)} | ${cell(u.damage)} | ${cell(u.cooldown)} |`);
  }
  for (const t of BUILDING_TYPES) {
    const b = r.buildings[t];
    lines.push(`| ${t} | ${b.hp} | ${b.vision} | - | ${cell(b.cost)} | ${cell(b.buildTicks)} | - | - | - |`);
  }
  lines.push('', '### Answers to the usual questions', '');
  for (const [k, v] of Object.entries(r.answers)) lines.push(`- **${k}**: ${v}`);
  lines.push('', '## The bot API', '');
  lines.push(
    '`onStart(info)` (optional) runs once with the map size, your side and the rules. `onTick(view, api)` runs every tick. `view` has `tick`, `ore`, `supply`, your own `units` and `buildings` (id, type, x, y, hp, current order), the `enemies` you can see, and `nodes` (seen or remembered).',
    '',
  );
  for (const f of API_FUNCTIONS) lines.push(`- \`${f.signature}\` (\`${f.name}\`): ${f.doc}`);
  lines.push('', '## The starter bot', '', '```js', STARTER_BOT.trimEnd(), '```', '');
  lines.push('## The replay format', '');
  lines.push(
    'A replay is JSON with `v: 1`, the map id, the seed, the two bots (name, house key or null, and the SHA-256 of the source), `rulesSha256` (a hash of the rules and the map), the accepted commands of each tick as `[tick, commandsOfA, commandsOfB]` for the ticks that have any, and the result (winner, reason, ticks, over-budget ticks and errors of each side, and the final state hash). Re-simulating it reproduces the result. A practice replay also holds the bots\' log lines; a ladder replay holds none.',
    '',
  );
  lines.push('## The house bots', '');
  for (const b of HOUSE_BOTS) lines.push(`- ${b.name}: ${b.blurb}.`);
  lines.push('', 'Idle is for practice only. Rusher, Turtler and Scout and counter are in every ladder as anchors.', '');
  return `${lines.join('\n')}`;
}

export interface AgentPageDeps {
  download: (name: string, text: string, type?: string) => void;
}

/** The page "Give this to your coding agent" (`#/agent`). */
export function mountAgentPage(root: HTMLElement, d: AgentPageDeps): void {
  const status = el('p', { id: 'agent-status', role: 'status' });
  const btn = el('button', { type: 'button', id: 'agent-download', class: 'primary' }, 'Download');
  btn.addEventListener('click', () => {
    d.download(AGENT_FILE_NAME, agentFile(), 'text/markdown');
    status.textContent = `Downloaded ${AGENT_FILE_NAME}.`;
  });
  root.replaceChildren(
    el(
      'section',
      { class: 'pane', 'aria-labelledby': 'agent-heading' },
      el('h2', { id: 'agent-heading' }, 'Give this to your coding agent'),
      el('p', {}, 'One Markdown file with the rules table, the full bot API, the starter bot, the replay format and the house bots. Give it to a coding agent with a time limit, then test its bot here and enter it in the agent ladder.'),
      el(
        'p',
        {},
        'The agent track is self-declared: when you enter a bot as an agent bot, you write a note (the agent, the prompt or time limit, what the agent was given), and the standings show it with the label "self-declared". Bot Ladder cannot check it. A bot is in one track only.',
      ),
      btn,
      status,
    ),
  );
}
