/**
 * "Give this to your coding agent" (AC-71): one Markdown file holding the rules table, the full bot API with every
 * function name, the starter bot, the replay format summary and the house bot names, built from `rules.json`,
 * `api.ts`, the starter and the house bots, so it cannot drift from the game. And the agent track's page, which
 * says what the track is (AC-70: self-declared) and offers the file.
 */
import { API_FUNCTIONS } from '../core/api.ts';
import { HOUSE_BOTS } from '../core/house/index.ts';
import { RULES } from '../core/rules.ts';
import { ioParagraph } from './bot-io.ts';
import { answerText, headingOf, numberLines, TABLE_COLUMNS, tableRows } from './docs.ts';
import { el } from './dom.ts';
import { STARTER_BOT } from './starter.ts';

export const AGENT_FILE_NAME = 'bot-ladder-for-agents.md';

/** The Markdown file for a coding agent (AC-71). */
export function agentFile(): string {
  const r = RULES;
  const lines: string[] = [];
  lines.push('# Bot Ladder: what a coding agent needs to write a bot', '');
  lines.push(
    'Bot Ladder is a tiny real-time strategy game played by bots written in JavaScript. Write one source file with a function `onTick(view, api)`, and optionally `onStart(info)`. Test it at https://bot-ladder.hintwise.org against the house bots, then enter it in the agent ladder with a note that says which agent wrote it, with what prompt or time limit, and what it was given. The note is shown as self-declared.',
    '',
  );
  // The same sentences, table and answers as the /docs page (R6a.2-3), so the two cannot disagree.
  lines.push('## The rules', '');
  for (const t of numberLines()) lines.push(`- ${t}`);
  lines.push('');
  lines.push(`| Thing | ${TABLE_COLUMNS.map(([, h]) => h).join(' | ')} |`);
  lines.push(`|---|${TABLE_COLUMNS.map(() => '---').join('|')}|`);
  for (const [t, cells] of tableRows()) lines.push(`| ${t} | ${cells.join(' | ')} |`);
  lines.push('', '### Answers to the usual questions', '');
  for (const [k, v] of Object.entries(r.answers)) lines.push(`- **${headingOf(k)}** (\`${k}\`): ${answerText(String(v))}`);
  lines.push('', '## The bot API', '');
  // What a bot is given: one text with the /docs page (src/ui/bot-io.ts; R6a.1-1).
  lines.push(ioParagraph(), '', '`api` has:', '');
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
