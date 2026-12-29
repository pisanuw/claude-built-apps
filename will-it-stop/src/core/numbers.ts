/**
 * Large numbers (SPEC section 2): a value or total with more than 15 digits is shown in short form, its first three
 * digits without rounding, such as "1.26 × 10^30"; its accessible name gives the short form and the number of digits.
 */
export interface NumberWords {
  /** What the page shows. */
  text: string;
  /** What a screen reader says (the same as `text` for a number of 15 digits or fewer). */
  label: string;
}

export function numberWords(v: bigint | number): NumberWords {
  const digits = (typeof v === 'bigint' ? v : BigInt(v)).toString();
  if (digits.length <= 15) {
    const text = BigInt(digits).toLocaleString('en-US');
    return { text, label: text };
  }
  const text = `${digits[0]}.${digits.slice(1, 3)} \u00d7 10^${digits.length - 1}`;
  return { text, label: `${text}, a number of ${digits.length} digits` };
}
