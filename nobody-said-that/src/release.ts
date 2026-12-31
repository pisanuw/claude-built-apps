/**
 * Release switches, in a module of their own so the browser steps can read them and a flipped copy of the build can be
 * made for its steps (e2e/flipped.vite.config.ts; D-77, R6.1-4).
 *
 * Whether the platform's `delete-account` function answers this app (SPEC question 6; AC-55). True since the function was
 * deployed again on 2026-12-31 with this app in the platform's app list: both "Delete my account" places are the
 * template's control, which sends the request. False would show DELETE_NOTICE in both instead, with no control that
 * sends one, as before that redeploy, when the function refused this app's origin and the control would have told the
 * person to check their connection. Every test and browser step reads this value (D-77).
 */
export const DELETE_ACCOUNT_WORKS = true;
