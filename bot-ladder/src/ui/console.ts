/**
 * The bot console beside the viewer (AC-14): the visitor's bot's log lines and the errors it threw, in tick order,
 * with "Log cut off" when the match's cap was reached (the sandbox keeps at most rules.logLinesPerMatch lines of
 * rules.logLineChars characters, AC-6). The lines of the tick being shown are marked and scrolled into view as the
 * viewer moves, and "Only the tick shown" lists just those (D-27). After a practice run it also lists the commands the
 * engine dropped for the visitor's bot (AC-96), with a cap of their own; a stored replay holds none, and then the
 * console says nothing about them.
 */
import type { Replay } from '../core/replay.ts';
import type { PracticeDrops } from '../worker/protocol.ts';

export const CONSOLE_EMPTY = 'Lines your bot logs with api.log, and errors it throws, appear here with their tick.';
/** The same after a practice run, which also carries the dropped commands (AC-96). */
export const CONSOLE_EMPTY_RUN = 'Lines your bot logs with api.log, errors it throws and commands the game dropped appear here with their tick.';
export const LOG_CUT = 'Log cut off';
export const DROPS_CUT = 'Dropped commands cut off';
export const NOTHING_THIS_TICK = 'Nothing on this tick.';

interface Row {
  tick: number;
  text: string;
  cls: 'console-log' | 'console-error' | 'console-drop';
}

/** A drop's line after "Tick 3: " (AC-96): "train brute was dropped: a base trains only workers". */
export const dropLine = (command: string, reason: string) => `${command} was dropped: ${reason}`;

export class BotConsole {
  readonly root: HTMLElement;
  readonly list: HTMLOListElement;
  private readonly empty: HTMLElement;
  private readonly onlyBox: HTMLInputElement;
  private readonly quiet: HTMLElement;
  private rows: Row[] = [];
  private cut = false;
  private dropsCut = false;
  private tick = 0;

  constructor(root: HTMLElement) {
    this.root = root;
    const head = document.createElement('div');
    head.className = 'console-head';
    const h = document.createElement('h3');
    h.textContent = 'Bot console';
    const label = document.createElement('label');
    this.onlyBox = document.createElement('input');
    this.onlyBox.type = 'checkbox';
    this.onlyBox.id = 'console-only-tick';
    label.append(this.onlyBox, ' Only the tick shown');
    head.append(h, label);
    this.empty = document.createElement('p');
    this.empty.className = 'console-empty';
    this.empty.textContent = CONSOLE_EMPTY;
    this.quiet = document.createElement('p');
    this.quiet.className = 'console-empty console-quiet';
    this.quiet.textContent = NOTHING_THIS_TICK;
    this.quiet.hidden = true;
    this.list = document.createElement('ol');
    this.list.id = 'bot-console';
    this.list.className = 'console';
    this.list.setAttribute('aria-label', 'Bot console');
    root.append(head, this.empty, this.quiet, this.list);
    this.onlyBox.addEventListener('change', () => this.render());
  }

  /**
   * The visitor's bot's lines (side A) of a replay, or none, and its dropped commands when the replay comes from a
   * run just made (`drops`); the opponent's drops are not shown (AC-96).
   */
  setReplay(replay: Replay | null, drops?: PracticeDrops): void {
    const rows: [number, number, string, Row['cls']][] = [];
    for (const [tick, side, text] of replay?.logs ?? []) if (side === 'a') rows.push([tick, 0, text, 'console-log']);
    for (const [tick, side, message, line] of replay?.errors ?? []) if (side === 'a') rows.push([tick, 1, `${message}${line ? ` (line ${line})` : ''}`, 'console-error']);
    for (const d of replay ? (drops?.list ?? []) : []) if (d.side === 'a') rows.push([d.tick, 2, dropLine(d.command, d.reason), 'console-drop']);
    rows.sort((x, y) => x[0] - y[0] || x[1] - y[1]);
    this.rows = rows.map(([tick, , text, cls]) => ({ tick, text, cls }));
    this.cut = !!replay?.logCut?.[0];
    this.dropsCut = !!(replay && drops?.cut[0]);
    this.empty.textContent = replay && drops ? CONSOLE_EMPTY_RUN : CONSOLE_EMPTY;
    this.tick = 0;
    this.render();
  }

  /** The viewer drew `tick`: mark its lines (AC-14, "for the tick being shown"). */
  showTick(tick: number): void {
    // With the whole match listed only the marks move, so the lines (and a selection in them) are not built again on
    // every tick drawn (R2.2-6 (5)).
    if (!this.onlyBox.checked) {
      this.tick = tick;
      this.mark();
      return;
    }
    if (tick === this.tick && this.list.childElementCount > 0) return;
    this.tick = tick;
    this.render();
  }

  get onlyThisTick(): boolean {
    return this.onlyBox.checked;
  }

  private render(): void {
    const only = this.onlyBox.checked;
    const shown = only ? this.rows.filter((r) => r.tick === this.tick) : this.rows;
    this.list.replaceChildren(
      ...shown.map((r) => {
        const li = document.createElement('li');
        li.className = r.cls;
        li.dataset.tick = String(r.tick);
        li.textContent = `Tick ${r.tick}: ${r.text}`;
        return li;
      }),
    );
    for (const [on, text] of [[this.cut, LOG_CUT], [this.dropsCut, DROPS_CUT]] as const) {
      if (!on || only) continue;
      const li = document.createElement('li');
      li.className = 'console-note';
      li.textContent = text;
      this.list.append(li);
    }
    this.empty.hidden = this.rows.length > 0;
    this.quiet.hidden = !(only && this.rows.length > 0 && shown.length === 0);
    this.mark();
  }

  private mark(): void {
    let first: HTMLElement | null = null;
    for (const li of Array.from(this.list.children) as HTMLElement[]) {
      const now = li.dataset.tick === String(this.tick);
      li.classList.toggle('console-now', now);
      if (now) {
        li.setAttribute('aria-current', 'true');
        first ??= li;
      } else li.removeAttribute('aria-current');
    }
    // Keep the tick's lines in view inside the console's own scroll box (not the page).
    if (first && typeof first.offsetTop === 'number' && this.list.scrollHeight > this.list.clientHeight) this.list.scrollTop = Math.max(0, first.offsetTop - this.list.offsetTop - 8);
  }
}
