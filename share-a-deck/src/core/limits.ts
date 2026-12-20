/**
 * The terms and limits of SPEC section 4, in one place. Migration 0001 repeats each number as a constant in its
 * checks; test/schema.test.ts runs every database rule at its limit and one past it with these values, so the two
 * cannot drift apart without a test failing.
 */
export const LIMITS = {
  decksPerPerson: 50,
  cardsPerDeck: 200,
  minCardsToPlay: 5,
  cardText: 40,
  hintText: 60,
  deckTitle: 60,
  topicNote: 120,
  reportNote: 200,
  teamName: 20,
  roundSeconds: [30, 45, 60, 90, 120] as const,
  defaultRoundSeconds: 60,
  countdownSeconds: 3,
  teams: { min: 1, max: 6 },
  imposterPlayers: { min: 3, max: 12 },
  shareCodeLength: 12,
  shareCodeAlphabet: '23456789abcdefghjkmnpqrstuvwxyz',
  hideAfterReporters: 3,
  reporterId: { min: 16, max: 64 },
  adminUsers: 2000,
} as const;

/** The sentence the database answers for a person's 51st deck (AC-11, AC-16). */
export const DECK_LIMIT_SENTENCE = `You have ${LIMITS.decksPerPerson} saved decks. Delete one to save another.`;
