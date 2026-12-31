/** Small pieces several pages draw: the AI-use policy (AC-26), a status line, an alert and the way back. */
import { policySentence } from '../core/policy';
import type { Answer, Refusal } from '../lib/api';
import { h } from './dom';

export function isRefusal<T>(x: Answer<T> | { ok: boolean }): x is Refusal {
  return x.ok === false;
}

/** The season's AI-use policy sentence, and the organiser's note as plain text (AC-26). */
export function policyBlock(season: { ai_policy: string | null; ai_note: string | null }, cls = 'policy'): HTMLElement {
  const note = season.ai_note?.trim() ? h('p', { class: 'policy-note' }, `Note from the organiser: ${season.ai_note}`) : null;
  return h('div', { class: cls }, h('p', { class: 'policy-sentence' }, policySentence(season.ai_policy)), note);
}

export const statusLine = (text: string) => h('p', { role: 'status' }, text);
export const alertLine = (text: string) => h('p', { role: 'alert' }, text);
export const backTo = (href: string, text: string) => h('p', {}, h('a', { href }, text));

/**
 * An organiser's statement as players read it (AC-46): plain text with its line breaks (CSS `pre-wrap`), never HTML, so
 * `<script>` or `<img onerror=...>` in it shows as written and runs nothing.
 */
export function plainStatement(text: string, id?: string): HTMLElement {
  return h('div', { class: 'statement-text', id }, text);
}
