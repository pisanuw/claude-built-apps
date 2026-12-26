/**
 * The numbers migration 0001 enforces (SPEC section 5, with S3-1, S3-5 b, R1a.1-3 and R1a.1-4; build/DECISIONS.md). The page and the
 * function keep to them so the database never has to refuse what they send; test/limits.test.ts finds each one in the
 * migration's text.
 */
export const LIMITS = {
  /** An answer to one paragraph: at most this many break positions... */
  maxBreaks: 120,
  /** ...each from 1 to this. */
  maxPosition: 4000,
  /** A set key's answer holds exactly this many answers. */
  setAnswers: 10,
  maxMoves: 10_000,
  maxSteps: 1_000_000_000,
  answersPerHashAndKey: 20,
  rowsPerLevelKey: 20_000,
  rowsPerSetKey: 5_000,
  answersInAll: 1_000_000,
  /** Bytes of answer text (octet_length of the jsonb's text) in all, in `answers` and in `class_answers` each. */
  answerBytesInAll: 100_000_000,
  rowsAMinute: 600,
  rowsADay: 100_000,
  /** Bytes of answer text a UTC day, both tables together. */
  answerBytesADay: 20_000_000,
  /** The most answer text one public read (level_answers, set_answers, class_level_answers) lists. */
  readAnswerBytes: 5_000_000,
  classAnswersPerMemberAndKey: 20,
  classRowsPerMember: 200,
  classRowsPerPerson: 30_000,
  classBytesPerPerson: 5_000_000,
  classAnswersInAll: 200_000,
  classesPerPerson: 20,
  membersPerClass: 200,
  progressRowsPerPerson: 200,
  progressAnswerBytes: 4096,
  ruleCharacters: 20_000,
} as const;
