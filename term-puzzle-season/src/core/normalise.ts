/**
 * SPEC section 4, "Normalise", written twice: here and as the SQL function `normalise_answer(text)` in
 * supabase/migrations/0001_init.sql; AC-10's table keeps the two equal.
 *
 * White space is exactly space, tab, carriage return and line feed. Leading and trailing white space go, each inner
 * run becomes one space, and only the ASCII letters A to Z are lower-cased. Then a result that is an optional `+` or
 * `-` and ASCII digits only loses the `+` and its leading zeros (one digit is kept), and `-0` becomes `0`.
 */
export function normalise(answer: string): string {
  // The ends by two index loops: the pattern `^[ \t\r\n]+|[ \t\r\n]+$` is quadratic in V8 on a long run inside the
  // text (review R5.1-9: 22 s for 200,000 spaces). Collapsing each inner run is linear.
  const ws = (c: number) => c === 32 || c === 9 || c === 13 || c === 10;
  let a = 0;
  let b = answer.length;
  while (a < b && ws(answer.charCodeAt(a))) a++;
  while (b > a && ws(answer.charCodeAt(b - 1))) b--;
  let s = answer.slice(a, b).replace(/[ \t\r\n]+/g, ' ');
  s = s.replace(/[A-Z]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 32));
  const m = /^([+-]?)([0-9]+)$/.exec(s);
  if (!m) return s;
  const digits = m[2].replace(/^0+/, '') || '0';
  return m[1] === '-' && digits !== '0' ? `-${digits}` : digits;
}
