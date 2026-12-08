import { activityKey, DIGEST_KEY, type BlobStore } from '../src/blobs.js';

export const tick = () => new Promise<void>((resolve) => setImmediate(resolve));

type SetOptions = { onlyIfMatch?: string; onlyIfNew?: boolean };
type Op = 'get' | 'set' | 'list' | 'delete';

/**
 * An in-memory Netlify Blobs store: conditional writes by ETag (atomic, as
 * Netlify's docs say), listing in key order in pages, every op async. `clock`
 * is a run's clock: each op adds its `cost` in milliseconds to it, so a test
 * can watch a run's deadlines without waiting.
 */
export class FakeBlobs implements BlobStore {
  data = new Map<string, { value: string; etag: string }>();
  ops: string[] = [];
  /** Off for the load tests: no list of every op. */
  keepOps = true;
  pageSize = 1000;
  now = 0;
  cost: Partial<Record<Op, number>> = {};
  failSet: (key: string) => boolean = () => false;
  failDelete: (key: string) => boolean = () => false;
  failList = false;
  /** Reads without the ETag, as Netlify's local dev server answers; `listEtags` false drops it from listings too. */
  readEtags = true;
  listEtags = true;
  beforeGet: (key: string) => void = () => {};
  private n = 0;

  readonly clock = (): number => this.now;

  private op(kind: Op, what: string): void {
    this.now += this.cost[kind] ?? 0;
    if (this.keepOps) this.ops.push(what);
  }

  async setJSON(key: string, value: unknown, options: SetOptions = {}) {
    await tick();
    this.op('set', `set ${key}`);
    if (this.failSet(key)) throw new Error('down at https://store.invalid/secret-path');
    const cur = this.data.get(key);
    if (options.onlyIfNew && cur) return { modified: false };
    if (options.onlyIfMatch !== undefined && (!cur || cur.etag !== options.onlyIfMatch)) return { modified: false };
    const etag = `"e${++this.n}"`;
    this.data.set(key, { value: JSON.stringify(value), etag });
    return { modified: true, etag };
  }

  async getWithMetadata(key: string) {
    await tick();
    this.op('get', `get ${key}`);
    this.beforeGet(key);
    const cur = this.data.get(key);
    return cur ? { data: JSON.parse(cur.value) as unknown, etag: this.readEtags ? cur.etag : undefined } : null;
  }

  async *list({ prefix }: { prefix: string; paginate: true }) {
    if (this.keepOps) this.ops.push('list');
    if (this.failList) throw new Error('down');
    const keys = [...this.data.keys()].filter((k) => k.startsWith(prefix)).sort();
    for (let i = 0; i < keys.length; i += this.pageSize) {
      await tick();
      this.now += this.cost.list ?? 0;
      yield { blobs: keys.slice(i, i + this.pageSize).map((key) => ({ key, etag: this.listEtags ? this.data.get(key)?.etag : undefined })) };
    }
  }

  async delete(key: string) {
    await tick();
    this.op('delete', `delete ${key}`);
    if (this.failDelete(key)) throw new Error('down');
    this.data.delete(key);
  }

  /** The activity keys held. */
  activity(): string[] {
    return [...this.data.keys()].filter((k) => k.startsWith('a/'));
  }

  record(): { lastDigestAt: unknown; sentThrough: unknown } | null {
    const r = this.data.get(DIGEST_KEY);
    return r ? JSON.parse(r.value) : null;
  }

  /** An answer as the request path writes it. */
  answer(id: string, streak: number, at: number): void {
    this.data.set(activityKey(id, at), { value: JSON.stringify({ lastActivity: at, streak }), etag: `"e${++this.n}"` });
  }
}

export const id = (i: number) => `${String(i).padStart(8, '0')}-0000-4000-8000-000000000000`;
