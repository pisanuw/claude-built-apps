/**
 * Where World 4's rule is kept (AC-65, S3-3): in this browser, and in the account while someone is signed in.
 *
 * - Signed out, the rule is kept under `line-break:rule`. Signed in, this browser keeps the person's copy apart, under
 *   `line-break:rule:u:<user id>`, and their account keeps it in `rules`; a change of person removes the copy of the
 *   person before (AC-50), as src/lib/cloud.ts does with progress.
 * - At sign-in the account's rule is shown. A rule this browser held that differs from it (and is not the starter)
 *   is offered beside it, never written over it without the player's choice (S3-3); with no rule in the account, the
 *   browser's is taken and saved there.
 * - The device's best recorded World 4 result (AC-67) is kept under `line-break:w4`, with the hash it was posted
 *   under, so it counts only for this device's id.
 */
import type { Cloud } from './cloud';
import type { RuleApi } from './rule-api';
import { STARTER_RULE } from '../rules/starter';
import { MAX_RULE_CHARACTERS } from '../rules/limits';

export const RULE_KEY = 'line-break:rule';
export const RULE_PERSON_PREFIX = 'line-break:rule:u:';
export const ruleKey = (userId: string | null): string => (userId ? `${RULE_PERSON_PREFIX}${userId}` : RULE_KEY);
export const RECORDED_KEY = 'line-break:w4';

interface Kept {
  readonly source: string;
  /** The rule this browser held at sign-in, offered beside the account's. */
  readonly offer?: string;
}

/** The best result this device has had recorded for a set key. */
export interface Recorded {
  readonly key: string;
  readonly hash: string;
  readonly total: number;
  readonly steps: number;
  readonly optimal: boolean;
  /** The ten settings as sent (without p.n), and the variant they were sent as (R5.1-4). */
  readonly canon?: string;
  readonly variant?: number;
}

/** idle; loading: the account's rule is being read; unloaded: it could not be read; saving; unsaved: a save failed. */
export type RuleStatus = 'idle' | 'loading' | 'unloaded' | 'saving' | 'unsaved';

const clip = (s: string) => s.slice(0, MAX_RULE_CHARACTERS);

export class RuleKeeper {
  private person: string | null = null;
  private gen = 0;
  private state: RuleStatus = 'idle';
  private memory = new Map<string, string>();
  private readonly listeners = new Set<() => void>();

  constructor(
    private readonly storage: () => Storage | null,
    cloud: Cloud,
    private readonly api: RuleApi | null,
  ) {
    cloud.on((e) => {
      if (e === 'person') this.onPerson(cloud.person()?.id ?? null);
    });
    const now = cloud.person()?.id ?? null;
    if (now) this.onPerson(now);
  }

  // ---- storage, with the page's own copy while storage cannot be used ---------------------------------------------
  private read(key: string): string | null {
    try {
      const s = this.storage();
      if (s) {
        const v = s.getItem(key);
        if (v !== null || !this.memory.has(key)) return v;
      }
    } catch {
      // blocked: the page's copy
    }
    return this.memory.get(key) ?? null;
  }

  private write(key: string, value: string | null): void {
    if (value === null) this.memory.delete(key);
    else this.memory.set(key, value);
    try {
      const s = this.storage();
      if (!s) return;
      if (value === null) s.removeItem(key);
      else {
        s.setItem(key, value);
        this.memory.delete(key);
      }
    } catch {
      // blocked or full: kept for this page
    }
  }

  private kept(userId: string | null): Kept | null {
    try {
      const raw = JSON.parse(this.read(ruleKey(userId)) ?? 'null') as Partial<Kept> | null;
      if (raw && typeof raw.source === 'string') return { source: clip(raw.source), ...(typeof raw.offer === 'string' ? { offer: clip(raw.offer) } : {}) };
    } catch {
      // unreadable: none
    }
    return null;
  }

  private keep(userId: string | null, k: Kept | null): void {
    this.write(ruleKey(userId), k ? JSON.stringify(k) : null);
  }

  on(f: () => void): () => void {
    this.listeners.add(f);
    return () => this.listeners.delete(f);
  }

  private emit(): void {
    for (const f of [...this.listeners]) f();
  }

  private setStatus(s: RuleStatus): void {
    this.state = s;
    this.emit();
  }

  status(): RuleStatus {
    return this.state;
  }

  /** The rule to show: the person's (or the signed-out visitor's), else the starter. */
  source(): string {
    return this.kept(this.person)?.source ?? STARTER_RULE;
  }

  /** The browser's rule offered beside the account's, or null. */
  offer(): string | null {
    return this.kept(this.person)?.offer ?? null;
  }

  /** The editor changed: kept on the device at once. */
  set(source: string): void {
    const k = this.kept(this.person);
    this.keep(this.person, { ...(k?.offer !== undefined ? { offer: k.offer } : {}), source: clip(source) });
  }

  // ---- the person --------------------------------------------------------------------------------------------------
  private onPerson(next: string | null): void {
    const prev = this.person;
    if (prev === next) return;
    this.gen++;
    if (prev) this.keep(prev, null);
    // The recorded best goes with the device id it was posted under, which a change of person renews.
    this.write(RECORDED_KEY, null);
    this.person = next;
    this.state = 'idle';
    if (next) {
      // The signed-out rule moves to the person's copy (and the signed-out copy is emptied), as progress does.
      const anon = prev ? null : this.kept(null);
      if (!prev) this.keep(null, null);
      const mine = this.kept(next);
      const here = anon?.source ?? mine?.source;
      if (here !== undefined) this.keep(next, { source: here, ...(mine?.offer !== undefined ? { offer: mine.offer } : {}) });
      void this.load();
    }
    this.emit();
  }

  /** Reads the account's rule; a rule on the device that differs is offered beside it (S3-3). */
  async load(): Promise<void> {
    const person = this.person;
    const api = this.api;
    if (!person || !api) return;
    const gen = ++this.gen;
    this.setStatus('loading');
    let theirs: string | null;
    try {
      theirs = await api.load(person);
    } catch {
      if (gen === this.gen) this.setStatus('unloaded');
      return;
    }
    if (gen !== this.gen) return;
    const k = this.kept(person);
    const here = k?.source;
    if (theirs === null) {
      this.state = 'idle';
      // Nothing in the account: this browser's rule is taken, and saved there.
      if (here !== undefined && here !== STARTER_RULE) void this.save();
      else this.emit();
      return;
    }
    const offer = here !== undefined && here !== theirs && here !== STARTER_RULE ? here : k?.offer !== undefined && k.offer !== theirs ? k.offer : undefined;
    this.keep(person, { source: clip(theirs), ...(offer !== undefined ? { offer } : {}) });
    this.setStatus('idle');
  }

  /** Saves the shown rule to the account (signed in only). */
  async save(): Promise<void> {
    const person = this.person;
    const api = this.api;
    if (!person || !api) return;
    const gen = this.gen;
    const source = this.source();
    this.setStatus('saving');
    try {
      await api.save(person, source);
      if (gen === this.gen && this.person === person) this.setStatus('idle');
    } catch {
      if (gen === this.gen && this.person === person) this.setStatus('unsaved');
    }
  }

  /** "Use this browser's rule": the offered rule replaces the shown one, and is saved. */
  useOffer(): void {
    const k = this.kept(this.person);
    if (!k?.offer) return;
    this.keep(this.person, { source: k.offer });
    this.emit();
    void this.save();
  }

  /** "Keep my account's rule": the offer goes. */
  dropOffer(): void {
    const k = this.kept(this.person);
    if (!k) return;
    this.keep(this.person, { source: k.source });
    this.emit();
  }

  /** "Clear it" (signed out) and "Delete my data": this browser's rule and recorded best go. */
  clearDevice(): void {
    this.gen++;
    this.keep(null, null);
    if (this.person) this.keep(this.person, null);
    this.write(RECORDED_KEY, null);
    this.state = 'idle';
    this.emit();
  }

  // ---- the recorded best (AC-67) ----------------------------------------------------------------------------------
  recorded(key: string, hash: string): Recorded | null {
    try {
      const r = JSON.parse(this.read(RECORDED_KEY) ?? 'null') as Partial<Recorded> | null;
      if (r && r.key === key && r.hash === hash && typeof r.total === 'number' && typeof r.steps === 'number')
        return { key, hash, total: r.total, steps: r.steps, optimal: r.optimal === true, ...(typeof r.canon === 'string' && Number.isInteger(r.variant) ? { canon: r.canon, variant: r.variant } : {}) };
    } catch {
      // unreadable: none
    }
    return null;
  }

  setRecorded(r: Recorded): void {
    this.write(RECORDED_KEY, JSON.stringify(r));
  }

  /** The recorded best of any key, for the home screen. */
  anyRecorded(): Recorded | null {
    try {
      const r = JSON.parse(this.read(RECORDED_KEY) ?? 'null') as Recorded | null;
      return r && typeof r.total === 'number' ? r : null;
    } catch {
      return null;
    }
  }
}
