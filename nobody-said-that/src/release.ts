/**
 * Release switches, in a module of their own so the browser steps can read them and a flipped copy of the build can be
 * made for its steps (e2e/flipped.vite.config.ts; D-77, R6.1-4).
 *
 * Whether the platform's `delete-account` function has been deployed again since this app joined the platform's app
 * list (SPEC question 6; AC-55). Until it has, the live function refuses this app's origin, and the template's control
 * would tell the person to check their connection; so both "Delete my account" places show DELETE_NOTICE instead, and
 * no control that sends the request. The release that follows the redeploy sets this to true, and changes nothing
 * else: every test and browser step reads it (D-77).
 */
export const DELETE_ACCOUNT_WORKS = false;
