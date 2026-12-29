# chess-peeps: database migrations only

chess-peeps (https://chess-peeps.hintwise.org) lives in its own private
repository, pisanuw/chess-peeps. Its only data in the shared HintWise
Supabase project is the access list, schema `app_chess_peeps`; the chess data
stays in that repository and its Netlify Function. Its migrations are applied
from here with the Supabase admin workflow (`migrate chess-peeps`, then
`expose-schema app_chess_peeps` and `check-schema app_chess_peeps`), so they
are recorded in `platform.migrations` like every other app's.

Copy each migration here byte for byte from that repository (check its
sha256), never edit an applied file, and put later changes in a new
`000N_...sql` file.

- `0001_init.sql`: from pisanuw/chess-peeps commit 7d46e12 (main), sha256
  fd1cf81ef766112136fb320117b59008200a94db5bf5d8c6b738fe851455f1b9; the
  owner's request of 27 Dec 2026 ("turn https://chess-peeps.hintwise.org/
  into a netlify site, I should be the admin so I can add/remove people to
  the access list"). Reviewed (APPROVE at 96951f9; the file is unchanged
  since).
