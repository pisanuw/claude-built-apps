import { describe, expect, it } from 'vitest';
import { LIMITS } from '../src/core/limits';
import { MIGRATION } from './db';

describe('src/core/limits.ts and migration 0001 agree', () => {
  it.each(Object.entries(LIMITS))('%s = %i is enforced in the migration', (_name, n) => {
    const code = MIGRATION.replace(/--[^\n]*/g, '');
    expect(code).toMatch(new RegExp(`(?<![0-9])${n}(?![0-9])`));
  });
});
