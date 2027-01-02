# practice-desk: database migrations only

Practice Desk (https://practice-desk.hintwise.org) lives in its own public
repository, pisan-labs/practice-desk, and Netlify builds its `main`. Its data
in the shared HintWise Supabase project is the schema `app_practice_desk`:
the week a signed-in player has under way at a desk, and their certificates.
Its migrations are applied from here with the Supabase admin workflow
(`migrate practice-desk`, then `expose-schema app_practice_desk` and
`check-schema app_practice_desk`), so they are recorded in
`platform.migrations` like every other app's.

Copy each migration here byte for byte from that repository (check its
sha256), never edit an applied file, and put later changes in a new
`000N_...sql` file.

- `0001_init.sql`: from pisan-labs/practice-desk commit 6b30d2e (branch
  `whole-week`, pull request 5), sha256
  aeb22726ce2c42d216797933d381065a655bd5410b06d91f9eec8d3d1bb93b05; the owner's request of 1 Jan 2027
  ("Certificates are stored in users account and are dated").
  Applied 1 Jan 2027 (run 53148947519).
- `0002_visits_and_admin.sql`: from pisan-labs/practice-desk commit 49fe9c28 (branch
  `admin-panel`, pull request 20), sha256
  c2cd2d723ba984b4c9e301d13603fd853b937eef1554beb11d79211b439ce6a3; the owner's request of 2 Jan 2027
  ("Add an admin panel so I can see who has logged in, how much time they spent on the site etc").
  Reads platform.admins, platform.profiles, platform.app_events and auth.users; writes nothing there.
  Not applied yet: it waits for the owner's yes.
