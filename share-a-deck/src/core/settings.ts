/**
 * The round's settings (AC-26): one versioned JSON object in `localStorage` under `share-a-deck.settings`, read back
 * on the next visit. It holds only the choices below: never a deck, never a team's name, and it is never sent
 * anywhere. Each field is checked on reading; a bad one takes its default, so a broken or newer value, or a storage
 * that throws, leaves the page working.
 */
import type { Sensitivity } from './tilt';

export const SETTINGS_KEY = 'share-a-deck.settings';
export const SETTINGS_VERSION = 1;

export type PassLimit = 'unlimited' | 3 | 5 | 10;
export type WordDirection = 'auto' | 'upright' | 'left' | 'right';
export type TextSize = 'normal' | 'large' | 'huge';
export type CardTheme = 'sunrise' | 'ocean' | 'meadow' | 'midnight';
export type Motion = 'device' | 'reduce';
export type PlayBy = 'buttons' | 'tilt';

export interface Settings {
  time: number;
  countdown: number;
  passLimit: PassLimit;
  passCost: 0 | 1;
  playBy: PlayBy;
  sensitivity: Sensitivity;
  direction: WordDirection;
  textSize: TextSize;
  sound: boolean;
  vibration: boolean;
  theme: CardTheme;
  motion: Motion;
}

/** Every choice the setup offers, with its words, in the order shown. */
export const CHOICES = {
  time: [30, 45, 60, 90, 120],
  countdown: [0, 3, 5],
  passLimit: ['unlimited', 3, 5, 10],
  passCost: [0, 1],
  playBy: ['buttons', 'tilt'],
  sensitivity: ['sensitive', 'normal', 'firm'],
  direction: ['auto', 'upright', 'left', 'right'],
  textSize: ['normal', 'large', 'huge'],
  sound: [true, false],
  vibration: [true, false],
  theme: ['sunrise', 'ocean', 'meadow', 'midnight'],
  motion: ['device', 'reduce'],
} as const satisfies { [K in keyof Settings]: readonly Settings[K][] };

export const DEFAULTS: Readonly<Settings> = Object.freeze({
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

const FIELDS = Object.keys(DEFAULTS) as (keyof Settings)[];

/** The storage, or null where reading it throws (a blocked or absent `localStorage`). */
export type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

/** Reads the settings: the defaults for every field that is missing, of the wrong kind or not one of its choices. */
export function readSettings(storage: () => StorageLike | null): Settings {
  let raw: string | null = null;
  try {
    raw = storage()?.getItem(SETTINGS_KEY) ?? null;
  } catch {
    raw = null;
  }
  if (raw === null) return { ...DEFAULTS };
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ...DEFAULTS };
  }
  // A newer version may mean something else by the same field: all defaults, and the stored value is kept.
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return { ...DEFAULTS };
  const obj = parsed as Record<string, unknown>;
  if (obj.v !== SETTINGS_VERSION) return { ...DEFAULTS };
  const out = { ...DEFAULTS } as Record<keyof Settings, unknown>;
  for (const f of FIELDS) {
    const v = Object.hasOwn(obj, f) ? obj[f] : undefined;
    if ((CHOICES[f] as readonly unknown[]).includes(v)) out[f] = v;
  }
  return out as Settings;
}

/** Writes the settings; a storage that throws (full, blocked) is ignored, so the page goes on with them in memory. */
export function writeSettings(storage: () => StorageLike | null, s: Settings): void {
  const clean: Record<string, unknown> = { v: SETTINGS_VERSION };
  for (const f of FIELDS) clean[f] = s[f];
  try {
    storage()?.setItem(SETTINGS_KEY, JSON.stringify(clean));
  } catch {
    /* kept in memory only */
  }
}
