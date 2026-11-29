/**
 * The three recorded examples (AC-27): results of the fixtures good-table,
 * rtl-reversed and no-alt, captured with the pinned viewer pair and committed
 * as files of the built page (`npm run samples` records them again, AC-28).
 * Each is its own chunk, loaded only when a visitor opens it; opening one
 * asks the capture service nothing.
 */
export interface Sample {
  name: string;
  fileName: string;
  /** The date it was recorded, YYYY-MM-DD (UTC). */
  recordedAt: string;
  payload: unknown;
}

export const SAMPLES = [
  { name: 'good-table', title: 'A table tagged with header cells', load: () => import('./good-table.json') },
  { name: 'rtl-reversed', title: 'Hebrew stored in visual order, with no ActualText', load: () => import('./rtl-reversed.json') },
  { name: 'no-alt', title: 'A figure with no description', load: () => import('./no-alt.json') },
] as const;

export type SampleName = (typeof SAMPLES)[number]['name'];

/** Loads one sample's file; throws when it cannot be loaded. */
export async function loadSample(name: string): Promise<Sample> {
  const s = SAMPLES.find((x) => x.name === name);
  if (!s) throw new Error(`no sample ${name}`);
  const m = (await s.load()) as { default: Sample };
  return m.default;
}
