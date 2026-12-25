/**
 * The device's reporter id (AC-66, section 5 "In the browser only"): a random 128-bit value as 32 hex digits, made at
 * the first report and never before, kept in `localStorage` under `share-a-deck.reporter`, or in page memory when the
 * storage is blocked. The database stores only a hash of it with the deck's id, so one device's reports on two decks
 * cannot be linked; it is never sent with anything else.
 */
export const REPORTER_KEY = 'share-a-deck.reporter';
const VALID = /^[0-9a-f]{32}$/;

export interface ReporterStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** 16 random bytes as 32 lowercase hex digits. */
export function randomReporter(random: (bytes: Uint8Array) => void = (b) => void crypto.getRandomValues(b)): string {
  const bytes = new Uint8Array(16);
  random(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export class ReporterId {
  private memory: string | null = null;

  constructor(
    private readonly storage: () => ReporterStorage | null,
    private readonly random: () => string = () => randomReporter(),
  ) {}

  /** The id kept on this device, or null when none has been made (nothing is made by reading). */
  peek(): string | null {
    if (this.memory) return this.memory;
    try {
      const v = this.storage()?.getItem(REPORTER_KEY) ?? null;
      return v && VALID.test(v) ? v : null;
    } catch {
      return null;
    }
  }

  /** The id for a report: the kept one, or a new one, kept from now on (in memory when the storage refuses it). */
  get(): string {
    const have = this.peek();
    if (have) return have;
    const id = this.random();
    try {
      const s = this.storage();
      if (!s) throw new Error('no storage');
      s.setItem(REPORTER_KEY, id);
      if (s.getItem(REPORTER_KEY) !== id) throw new Error('not kept');
    } catch {
      this.memory = id;
    }
    return id;
  }
}
