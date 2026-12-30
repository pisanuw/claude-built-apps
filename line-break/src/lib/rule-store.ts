/**
 * Where World 4's rule is kept (AC-65, S3-3): in this browser, and in the account while someone is signed in.
 *
 * - Signed out, the rule is kept under `line-break:rule`. Signed in, this browser keeps the person's copy apart, under
 *   `line-break:rule:u:<user id>`, and their account keeps it in `rules`; a change of person removes the copy of the
 *   person before (AC-50), as src/lib/cloud.ts does with progress.
 * - At sign-in the signed-out rule moves to the person's copy, and the account's rule is read. Nothing is written to
 *   the account until that read has succeeded (R5.1-6): Run, leaving the editor and Reset keep the rule on the device
 *   only while the read is out or has failed.
 * - The person's copy notes the text the account is known to hold (`held`, set by a successful read or save, as D-81
 *   does for progress). After the read:
 *   - the account has a rule: it is shown. A rule this browser held from before the sign-in, or newer work not yet
 *     saved while the account changed elsewhere, is offered beside it, with words that say which; nothing replaces the
 *     account's rule until the player chooses (S3-3). Newer work on a copy whose `held` is still the account's rule is
 *     kept and saved (R5.1-8).
 *   - the account has none: a copy marked as held was deleted from the account elsewhere ("Delete my data" on another
 *     device), so it is dropped and never saved back (R5.1-7); an unmarked copy (the signed-out rule, or work never
 *     saved) is taken and saved there.
 * - "Delete my data" runs through `whileDeleting`, which waits for a save already out and starts none until the
 *   delete is answered (R5.1-7).
 * - The device's best recorded World 4 result (AC-67) is kept under `line-break:w4`, with the hash it was posted
 *   under, so it counts only for this device's id. It goes where the device id is renewed: a change away from a
 *   person, "Clear it" and "Delete my data" (R5.1-5).
 */
import type { Cloud } from './cloud';
import type { RuleApi } from './rule-api';
import { STARTER_RULE } from '../rules/starter';
import { MAX_RULE_CHARACTERS } from '../rules/limits';

export const RULE_KEY = 'line-break:rule';
export const RULE_PERSON_PREFIX = 'line-break:rule:u:';
export const ruleKey = (userId: string | null): string => (userId ? `${RULE_PERSON_PREFIX}${userId}` : RULE_KEY);
export const RECORDED_KEY = 'line-break:w4';

/** Why a rule is offered beside the account's: written before the sign-in, or newer work the account did not get. */
export type OfferWhy = 'before' | 'unsaved';

interface Kept {
  readonly source: string;
  /** A rule offered beside the account's, and why. */
  readonly offer?: string;
  readonly offerWhy?: OfferWhy;
  /** The text the account is known to hold, from a successful read or save. */
  readonly held?: string;
  /** The signed-out rule, moved here at sign-in and not yet compared with the account's. */
  readonly anon?: true;
  /**
   * The account's rule was deleted on another device while this copy held newer work (R5.2-4, D-160): the work is kept
   * and said so, and saved only when the player runs it or leaves the editor, never by a read.
   */
  readonly deletedElsewhere?: true;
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
  /** Whether the account's rule has been read for this person (nothing is saved before, R5.1-6). */
  private loaded = false;
  private deleting = false;
  /** Every save that is out: "Delete my data" waits for all of them, as D-97 does for syncs (R5.2-3). */
  private readonly saving = new Set<Promise<void>>();
  private memory = new Map<string, string | null>();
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

  // ---- storage, with the page's own copy of what storage refused --------------------------------------------------
  /** The page's copy comes first: it holds only what storage refused, which is newer than what storage has (R5.1-9). */
  private read(key: string): string | null {
    if (this.memory.has(key)) return this.memory.get(key) ?? null;
    try {
      return this.storage()?.getItem(key) ?? null;
    } catch {
      return null;
    }
  }

  private write(key: string, value: string | null): void {
    this.memory.set(key, value);
    try {
      const s = this.storage();
      if (!s) return;
      if (value === null) s.removeItem(key);
      else s.setItem(key, value);
      this.memory.delete(key);
    } catch {
      // blocked or full: kept for this page
    }
  }

  private kept(userId: string | null): Kept | null {
    try {
      const raw = JSON.parse(this.read(ruleKey(userId)) ?? 'null') as Partial<Kept> | null;
      if (raw && typeof raw.source === 'string')
        return {
          source: clip(raw.source),
          ...(typeof raw.offer === 'string' ? { offer: clip(raw.offer), offerWhy: raw.offerWhy === 'unsaved' ? 'unsaved' : 'before' } : {}),
          ...(typeof raw.held === 'string' ? { held: raw.held } : {}),
          ...(raw.anon === true ? { anon: true as const } : {}),
          ...(raw.deletedElsewhere === true ? { deletedElsewhere: true as const } : {}),
        };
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

  /** The rule offered beside the account's, or null. */
  offer(): string | null {
    return this.kept(this.person)?.offer ?? null;
  }

  offerWhy(): OfferWhy {
    return this.kept(this.person)?.offerWhy ?? 'before';
  }

  /** Whether the account's rule was deleted on another device while this browser kept newer work (R5.2-4). */
  deletedElsewhere(): boolean {
    return this.kept(this.person)?.deletedElsewhere === true;
  }

  /** The editor changed: kept on the device at once. */
  set(source: string): void {
    const k = this.kept(this.person);
    this.keep(this.person, { ...k, source: clip(source) });
  }

  // ---- the person --------------------------------------------------------------------------------------------------
  private onPerson(next: string | null): void {
    const prev = this.person;
    if (prev === next) return;
    this.gen++;
    if (prev) {
      this.keep(prev, null);
      // The device id is renewed when a person leaves (src/lib/cloud.ts), and the recorded best goes with it. At a
      // sign-in from nobody the id stays, and so does the best (R5.1-5).
      this.write(RECORDED_KEY, null);
    }
    this.person = next;
    this.state = 'idle';
    this.loaded = false;
    if (next) {
      // The signed-out rule moves to the person's copy (and the signed-out copy is emptied), as progress does.
      const anon = prev ? null : this.kept(null);
      if (!prev) this.keep(null, null);
      const mine = this.kept(next);
      if (anon) this.keep(next, { source: anon.source, anon: true, ...(mine?.held !== undefined ? { held: mine.held } : {}) });
      void this.load();
    }
    this.emit();
  }

  /** Reads the account's rule and settles the person's copy against it (S3-3, R5.1-7, R5.1-8). */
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
    this.loaded = true;
    this.state = 'idle';
    const k = this.kept(person);
    if (theirs === null) {
      if (k?.anon) {
        // The signed-out rule is new to this account: taken, and saved there.
        this.keep(person, { source: k.source });
        if (k.source !== STARTER_RULE) return this.save();
      } else if (k?.held !== undefined) {
        // The account held a rule and holds none now: deleted elsewhere. Not saved back (R5.1-7). Work typed here that
        // the account never had is not the account's to delete: it stays shown, unsaved, and the page says why (R5.2-4).
        this.keep(person, k.source !== k.held && k.source !== STARTER_RULE ? { source: k.source, deletedElsewhere: true } : null);
      } else if (k && k.source !== STARTER_RULE && !k.deletedElsewhere) return this.save();
      this.emit();
      return;
    }
    const shown = clip(theirs);
    const base = { source: shown, held: theirs };
    const offer = (text: string, why: OfferWhy) => this.keep(person, { ...base, offer: text, offerWhy: why });
    if (!k) this.keep(person, base);
    else if (k.anon) {
      if (k.source !== theirs && k.source !== STARTER_RULE) offer(k.source, 'before');
      else this.keep(person, base);
    } else if (k.held !== undefined && k.source !== k.held && k.source !== theirs) {
      // Work newer than the account's last known text.
      if (theirs === k.held) {
        // The account did not change meanwhile: the work stays shown and is saved (R5.1-8).
        this.keep(person, { source: k.source, held: theirs, ...(k.offer !== undefined && k.offer !== theirs ? { offer: k.offer, offerWhy: k.offerWhy } : {}) });
        return this.save();
      }
      offer(k.source, 'unsaved');
    } else if (k.held === undefined && k.source !== theirs && k.source !== STARTER_RULE) offer(k.source, 'unsaved');
    else if (k.offer !== undefined && k.offer !== theirs) offer(k.offer, k.offerWhy ?? 'before');
    else this.keep(person, base);
    this.emit();
  }

  /** Saves the shown rule to the account: signed in, after the account's rule was read, and not while it is deleted. */
  save(): Promise<void> {
    const person = this.person;
    const api = this.api;
    if (!person || !api || !this.loaded || this.deleting) return Promise.resolve();
    const gen = this.gen;
    const source = this.source();
    this.setStatus('saving');
    const done = (async () => {
      try {
        await api.save(person, source);
        if (gen !== this.gen || this.person !== person) return;
        // The account holds this text now.
        const k = this.kept(person);
        if (k) this.keep(person, { source: k.source, held: source, ...(k.offer !== undefined ? { offer: k.offer, offerWhy: k.offerWhy } : {}), ...(k.anon ? { anon: true as const } : {}) });
        this.setStatus('idle');
      } catch {
        if (gen === this.gen && this.person === person) this.setStatus('unsaved');
      }
    })();
    this.saving.add(done);
    void done.then(() => this.saving.delete(done));
    return done;
  }

  /** "Use this browser's rule": the offered rule replaces the shown one, and is saved. */
  useOffer(): void {
    const k = this.kept(this.person);
    if (!k?.offer) return;
    this.keep(this.person, { source: k.offer, ...(k.held !== undefined ? { held: k.held } : {}) });
    this.emit();
    void this.save();
  }

  /** "Keep my account's rule": the offer goes. */
  dropOffer(): void {
    const k = this.kept(this.person);
    if (!k) return;
    this.keep(this.person, { source: k.source, ...(k.held !== undefined ? { held: k.held } : {}) });
    this.emit();
  }

  /**
   * "Delete my data": waits for a save already out, and starts none until the delete is answered, so no save lands
   * after the account's rule is deleted (R5.1-7).
   */
  async whileDeleting<T>(remove: () => Promise<T>): Promise<T> {
    this.deleting = true;
    try {
      await Promise.all([...this.saving]);
      return await remove();
    } finally {
      this.deleting = false;
    }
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
