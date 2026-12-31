/**
 * The season's AI-use policy (SPEC AC-26): one of three choices the organiser must make, stored as `allowed`,
 * `with_credit` or `not_allowed` (null until chosen), and the sentence players see on the join confirmation, the season
 * page and above the statement on every puzzle page. The note is shown as plain text.
 */
export const AI_POLICIES = [
  { value: 'allowed', label: 'AI help is allowed' },
  { value: 'with_credit', label: 'AI help is allowed if you say so' },
  { value: 'not_allowed', label: 'No AI help' },
] as const;

export type AiPolicy = (typeof AI_POLICIES)[number]['value'];

export const NO_POLICY = 'The organiser has not said whether AI help is allowed.';

export function isPolicy(x: unknown): x is AiPolicy {
  return AI_POLICIES.some((p) => p.value === x);
}

/** The sentence for a stored policy; null or anything else is the "not said" sentence. */
export function policySentence(policy: string | null | undefined): string {
  const p = AI_POLICIES.find((x) => x.value === policy);
  return p ? `${p.label}.` : NO_POLICY;
}
