/** AC-26: the settings, one versioned JSON object in localStorage, read back, checked field by field. */
import { describe, expect, it } from 'vitest';
import { CHOICES, DEFAULTS, readSettings, SETTINGS_KEY, SETTINGS_VERSION, writeSettings, type Settings, type StorageLike } from '../src/core/settings';

function memory(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  const store: StorageLike & { data: Map<string, string> } = {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
  };
  return store;
}

describe('AC-26 the settings', () => {
  it('has the defaults the criterion names', () => {
    expect(DEFAULTS).toEqual({
      time: 60,
      countdown: 3,
      passLimit: 'unlimited',
      passCost: 0,
      playBy: 'buttons',
      sensitivity: 'normal',
      direction: 'auto',
      textSize: 'large',
      sound: true,
      vibration: true,
      theme: 'sunrise',
      motion: 'device',
    });
    for (const [k, v] of Object.entries(DEFAULTS)) expect(CHOICES[k as keyof Settings] as readonly unknown[], k).toContain(v);
  });

  it('keeps every change as one versioned JSON object under share-a-deck.settings, and reads it back', () => {
    const store = memory();
    expect(readSettings(() => store)).toEqual(DEFAULTS);
    const mine: Settings = { ...DEFAULTS, time: 90, countdown: 5, passLimit: 3, passCost: 1, playBy: 'tilt', sensitivity: 'firm', direction: 'left', textSize: 'huge', sound: false, vibration: false, theme: 'midnight', motion: 'reduce' };
    writeSettings(() => store, mine);
    expect([...store.data.keys()]).toEqual([SETTINGS_KEY]);
    const saved = JSON.parse(store.data.get(SETTINGS_KEY)!);
    expect(saved).toEqual({ v: SETTINGS_VERSION, ...mine });
    expect(readSettings(() => store)).toEqual(mine);
  });

  it('never stores a deck or a team name: only the known fields are written', () => {
    const store = memory();
    writeSettings(() => store, { ...DEFAULTS, cards: ['x'], teamNames: ['Red'] } as unknown as Settings);
    const saved = store.data.get(SETTINGS_KEY)!;
    expect(saved).not.toMatch(/cards|Red|team/i);
    expect(Object.keys(JSON.parse(saved)).sort()).toEqual(['v', ...Object.keys(DEFAULTS)].sort());
  });

  it('uses the default for each bad field, and keeps the good ones', () => {
    const store = memory({ [SETTINGS_KEY]: JSON.stringify({ v: 1, time: 45, countdown: 4, passLimit: '3', passCost: 1, theme: 'ocean', sound: 'no', textSize: 'huge', direction: null, extra: 1 }) });
    expect(readSettings(() => store)).toEqual({ ...DEFAULTS, time: 45, passCost: 1, theme: 'ocean', textSize: 'huge' });
  });

  it('a broken value, another shape or a newer version gives the defaults; the stored value is left as it was', () => {
    for (const raw of ['{', 'null', '[]', '"x"', '42', JSON.stringify({ time: 30 }), JSON.stringify({ v: 2, time: 30 }), JSON.stringify({ v: '1', time: 30 })]) {
      const store = memory({ [SETTINGS_KEY]: raw });
      expect(readSettings(() => store), raw).toEqual(DEFAULTS);
      expect(store.data.get(SETTINGS_KEY)).toBe(raw);
    }
    // __proto__ in the JSON does not reach the object's prototype.
    const store = memory({ [SETTINGS_KEY]: '{"v":1,"__proto__":{"time":30},"constructor":1}' });
    expect(readSettings(() => store)).toEqual(DEFAULTS);
  });

  it('with localStorage throwing, or absent, the defaults are used and a write is ignored', () => {
    const throwing = () => {
      throw new Error('blocked');
    };
    expect(readSettings(throwing)).toEqual(DEFAULTS);
    expect(() => writeSettings(throwing, DEFAULTS)).not.toThrow();
    const full: StorageLike = {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
    };
    expect(readSettings(() => full)).toEqual(DEFAULTS);
    expect(() => writeSettings(() => full, DEFAULTS)).not.toThrow();
    expect(readSettings(() => null)).toEqual(DEFAULTS);
    expect(() => writeSettings(() => null, DEFAULTS)).not.toThrow();
  });

  it('nothing in src sends the settings anywhere: the module imports nothing that reaches the network', async () => {
    const { readFileSync } = await import('node:fs');
    const src = readFileSync('src/core/settings.ts', 'utf8');
    expect(src).not.toMatch(/fetch|XMLHttpRequest|sendBeacon|supabase|import (?!type)/);
  });
});
