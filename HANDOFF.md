# Handoff: get users, get noticed (PManager relay)

This is the rolling handoff for the PManager relay (the session-relay skill). Each handover rewrites it; the last section holds the owner's standing instructions, the relay parameters and Scheduling.

- **Written:** 12 December 2026, drafted from the repositories at 14:00 to 14:02 Barcelona time (13:00 to 13:02 UTC).
- **By:** session_01JyJzMY6Ub4Sub4pfK5MBTW ("PManager: Dec 10"), for the handover check of 12 December (12:56Z). Condition (1) nearly holds and is rising: 497,503 used tokens at 12:56Z (get_session), just under the owner's 500,000 mark; handing over now avoids crossing it mid-day. Lineage depth 7 of limit 8, so **the next session is depth 8, the limit: the session after it must be started by hand by the owner.**
- **The session-start routine** (trig_014hQ2bqxpoX9i4tuN7Xjxco, 05:52 Los Angeles, 14:52 Barcelona, 13:52Z) starts the next session once the commit `docs: the handoff of 12 December` is on main. The new session moves the five routines aimed at this one (Scheduling) and then archives it.

## 1. Goal

The owner's words, 2 November 2026: "Get people using these projects, advertise these projects to get customers that may want me to build similar projects for them." "One way to be noticed is for github repos to be noticed, forked and get stars."
- Customers, in order: small businesses, startups, edtech, universities (a strong preference, not absolute). Since 1 December the small-business target is at least a third of new projects, and fun projects are welcome again (section 5).
- Every app lives at `<app>.hintwise.org`. The ideas site (Studio) lives at https://hintwise.org since 6 December; studio.hintwise.org 301s there.

The owner's words, 18 November 2026: "I want a more structured approach to my web app development ... help me structure it, choose what models should be used for each entity, define their boundaries and write their instructions."
- The result is the HintWise workflow in **pisan-labs/hintwise-workflow** (private), and this session is its **PManager**: roles/pmanager/ROLE.md.

## 2. Status

Times are Barcelona time (UTC+1), with UTC where a record uses it. The ledger is hintwise-workflow decisions/2026-12.md; the open questions are in its inbox/ and on the cards in inbox/cards/ (the newest sent card is inbox/cards/2026-12-12T0546Z.md, the 06:46 Barcelona card of Sat 12 Dec; both its email run and the 11 Dec 18:46 card's succeeded).

**Today (Sat 12 Dec), in flight**
- **Brick by Constraint, milestone 7 (the owner's layout) waits for release.** The owner, 12 Dec: "3d and turning view should be always visible and at the top right part of the page." and "Start from can be a pull-down menu so it does not take that much space" (CR-4, CR-5; inbox/2026-12-12-brick-by-constraint-owner-layout.md). Built as claude-built-apps **PR #85** (`build/brick-by-constraint`, head 3a5202a at 13:00Z), fix check APPROVE, Manager ACCEPT at 45cb77d5 (acceptance/m7.md). Launch blockers in acceptance/launch.md: **L-4** (PROJECTS.md said the turning view loads "only when its tab opens") fixed on the branch (3a5202a9; the Builder's record is 265f13d and the conductor's 499153e in hintwise-workflow); **L-5**: release #85 (APPROVE and ACCEPT on the head, CI green, squash with the sha pinned, then Deploy with `inputs[targets]=brick-by-constraint`), then a fresh Manager's live check. The once-a-day deploy limit is lifted for Brick by Constraint (the owner's "accelerate finishing and deploying it", 11 Dec). Then the launch (inbox/2026-12-12-brick-by-constraint-launch.md): the launch files are on main with #84, on the branch and on daily-project-ideas `claude/loving-meitner-s6g436`; fire the Marketer with `brick-by-constraint` and move the card to `market`. Stage line: `launch` (day 7 of 7). Conductor: take the session id from the newest run record (now projects/brick-by-constraint/runs/2026-12-12T1049Z-conductor.json, session_01JyJzMVpJRvYWJk7VUXcCGs).
- **Term Puzzle Season, day 1** (the owner: "start Term Puzzle Season right away", ledger 11:21Z), running beside Brick's launch. The build routine was fired at 11:21Z (cse_01JyJzMVinJeCKiK19ZsTYQP). Spec approved at 12:20Z (59 acceptance criteria, Senior APPROVE r2). Milestone 1 built: **PR #86** (`build/term-puzzle-season`, head 76e2e8d), Reviewer round 1 started 12:55Z with no model override (top tier out). Three inbox items filed 12:20Z: spec questions 1 and 3 (T2, defaults 24 h after their first card), migration 0002 (T3, first affects m3), and the deploy-lift question (T1, PManager's: rule that the once-a-day limit is lifted for this project too, as the fire's text said, and record it in the ledger). None of them is on a card yet: put them on the 18:46 card.
- **Keeper, Node 20 action upgrades** (the owner at 13:00Z: "Get the Keeper or another subagent to find all repos that might have the problem and update the corresponding workflows", plus the heard-as-check template public/ci/heard-as-check.yml and its README). Keeper fired 13:00Z (cse_01JyJzMWnGfyzs4VjCakwdi3), fast tier: one fix branch per repository, Reviewer, a release item for PManager. Release them as items arrive.
- **StepWise footer PR #9** (pisan-labs/visualizing-data-structures, `fix/footer-hintwise-link` into `next`, head 3f7b996): its "verify" check was still in progress at 13:00Z (started 12:21Z). Merge into `next` when green; production `main` moves only on the owner's "deploy".
- **chessprep's long address** (outside the roles). The owner: "Why does chessprep have such a long url https://chessprep.hintwise.org/?state=…&iss=https://accounts.google.com&code=…&scope=…&authuser=0&prompt=none#/players/Makkar%2C%20Rajat" "when it should be https://chessprep.hintwise.org/#/players/Makkar%2C%20Rajat". Found: the state is the app's own (nonce.exp.hmac, made 12:48Z); live /api/auth/google sends redirect_uri /api/auth/google/callback with prompt select_account, so a Google reply landing on `/` with `prompt=none` is not explained yet. Root cause not found. Questions asked in chat ~12:50Z (section 11, item 1).

**Since the last handoff (10 Dec 14:15 Barcelona)**
- **Takeover** on 10 Dec 14:53 (13:53Z): routines moved, session_01JyJzMWtWTxjcvyK8VFFZoT archived 13:54Z.
- **Bot Ladder** launched: daily-project-ideas #11 merged by the owner, Marketer fired with `bot-ladder` (10 Dec 18:24Z), card at `market`. The bot-page rename fix is live (898536e, Deploy 48814653787; the owner had thought they were renaming their own bot). The owner: "bl human done", "bl class done". Only the optional agent-written bot remains.
- **Brick by Constraint** (picked after Bot Ladder reached `market`; the owner: "continue with Brick by Constraint development, accelerate finishing and deploying it"). Spec answers 1a 2a 3a 4a (on "11dec18:46 yes all"). Releases: m1 #78 af26157 (merged by the owner; the session's merge was refused) Deploy 48811668270; m2 #79 5a33b43 Deploy 48840480321; m3 #80 e60f712 Deploy 48900711002; m4 #81 ab12339 Deploy 48915840037; m5a #82 4d2fc11 Deploy 48938066021; m5b #83 ad58cd7 Deploy 48938307579; m6 #84 5429f41 Deploy 48959586323 (all live-accepted). Sign-in functions redeployed on the owner's approvals: sign-in-link 48815448423, delete-account 48818262680, auth-email-hook 48818576804. The owner's first feedback is in: CR-1 (a turning 3D view, m4) and CR-2 (choosing a shape makes bricks, m2). Day 7 (launch review) ran; then the owner's layout reopened it (above).
- **Let Me Claude That** (pisan-labs/let-me-claude-that-for-you, option B): first release live at https://letmeclaudethat.hintwise.org (anon-setup 48649771924, analytics-register 48757303098, the owner's Netlify import and analytics, attach-domain 48812715800; the owner: "create a link took 6 seconds", "deleted link, all good"). The owner asked for the Netlify time limit to be raised ("raise netlify time to 25 seconds" and "yes for netlify change and deploy"); then the owner: "let's keep let-me-claude-that as-is , no request sent to netlify", so no request went to Netlify, the limit is unchanged and the budget/punchline change (review round 1 CHANGES, RLB.1) was stopped; its branch `fix/letmeclaudethat-budget-and-time` stays unmerged, parked. **Admin panel** (the owner: "I would like an admin panel ... so i can see a list of all prompts and all the links"; "1A 2 yes 3 yes"; "admin release yes"): platform label f642538, sign-in-link 48889303505, delete-account 48898798840, app merged ebea69a; the owner: "https://letmeclaudethat.hintwise.org/admin works".
- **On "11dec18:46 yes all":** letter-ledger #75 (4451df4, Deploy 48870086699), game-palette-inspector #76 (41a292a, Deploy 48870460617), StepWise #8 merged into `next` (cca4852); #64 waits for its top-tier recheck.
- **Keeper** resumed on the fast tier on 11 Dec (its routine now runs on that tier). The #72 escalation (cron-cartographer) was ruled for the Reviewer's view; Keeper does the fix on 17 Dec. The template-grant ruling (inbox 2026-12-11-platform-template-grant): option 1.
- **Watchdog false alarm** (12 Dec 06:55): its morning slot started 05:55Z and reported Monitor and Finder missing before they were due. Root cause effective_date() in .github/scripts/watchdog.py; fixed in 9067e10 on the owner's "watchdog fix yes" and "2 no, as recommwnded" (a run before 12:00Z reports on yesterday for both slots; test updated; the same commit made Let Me Claude That's Stage line begin with a stage word). Monitor's digest (07:28Z) and the Finder's record (11:07Z) arrived.
- **Footers:** the owner: "redeploy all the apps that still have the wrong footer, such as More apps: studio.hintwise.org", then "https://accessibility-fleet-log.hintwise.org/ still has footer pointing to studio.hintwise.org". Root cause: the audit's `oldLink` flag; PManager had read only the status column. 35 apps redeployed (Deploys 48970581709, 48970796713, 48971008560); all claude-built-apps apps are current. Own-repo footers merged: chess-tournament-director #236 (7c000f5), photo2pgn #13 (0419ec7), pastemd #10 (4359748), ranked-voting #5 (3484f81), understanding-debt #5 (f524fab), upvote #14 (22100d1), digitalme #53 (393c2e4); StepWise #9 pending (above). The footer-redeploy routine (trig_01A4XtYuULdFuBBYVAL6g9Ax) was deleted at 11:47Z with the owner's permission.
- **Daily records** for 10 and 11 Dec are in runs/2026/12/.

## 3. Current state

- **Commits (13:00Z):** claude-built-apps origin/main 5429f41; hintwise-workflow origin/main a3e4b22; nothing unpushed in any clone of this container (every repository checked at 13:00Z: unpushed 0, dirty 0).
- **Open pull requests, claude-built-apps:**
  - **#85** `build/brick-by-constraint` (m7, the owner's layout; ready to release, section 2).
  - **#86** `build/term-puzzle-season` (m1; Reviewer round 1).
  - **#77** platform sign-in template recheck, **#72** cron-cartographer (Keeper's 17 Dec fix), **#64** accessibility-lens rule accuracy (waits on the top-tier recheck).
  - **#37** draft, `feat/theme-switch-held` (HOLD).
- **Open pull requests elsewhere:** pisan-labs/visualizing-data-structures #9 (footer, into `next`); pisan-labs/hintwise-workflow #21 to #25 (Monitor's proposals; the owner merges them); pisanuw/pastemd #7 (draft); pisanuw/dsa-instructor #569 (draft, not this workflow's).
- **Branches not merged:** claude-built-apps `build/brick-by-constraint`, `build/term-puzzle-season`, the fix branches of #64, #72, #77, `feat/theme-switch-held`, `feat/netlify-env-addresses` (not reviewed), `launch/screen-reader-journeys`; let-me-claude-that-for-you `fix/letmeclaudethat-budget-and-time` (parked on the owner's word); daily-project-ideas `claude/loving-meitner-s6g436` (Brick's launch entry, PR at launch); StepWise `fix/footer-hintwise-link` (#9) and `next` ahead of main (#6, #8; main moves only on "deploy"); hintwise-workflow Monitor's five `claude/upbeat-bell-tfeolj-*`. Keeper's Node 24 branches will appear today.
- **Sessions:** the relay (this one); Brick's conductor (session id from its newest run record); Term Puzzle Season's build run cse_01JyJzMVinJeCKiK19ZsTYQP; Keeper's Node 24 run cse_01JyJzMWnGfyzs4VjCakwdi3; the Paddle session session_01JyJzMVmMLCD5P562RRmj9g (delegated, do not archive).
- **Local stash:** the Let Me Claude That clone holds a stash; leave it alone.

## 4. Next step

**First:** the takeover prompt's steps (move the five routines, record the takeover, a short card, archive session_01JyJzMY6Ub4Sub4pfK5MBTW once you have started work). **You are depth 8, the limit:** you cannot hand over by routine. When a handover comes due, write the handoff and tell the owner on a card that they must start the next session by hand (and from which commit). Re-check each item against git and the session records before starting it.

1. **Release Brick by Constraint m7** (#85) once the head carries APPROVE and ACCEPT and CI is green; Deploy; a fresh Manager's live check (L-5); then the launch: daily-project-ideas PR from `claude/loving-meitner-s6g436` (the owner merges), fire the Marketer with `brick-by-constraint`, card to `market`, close the launch and owner-layout items. Ask the owner for "brick signed-in ok" (one signed-in walk; the test account was deferred).
2. **Term Puzzle Season:** rule the deploy-lift item (T1); carry the spec questions (T2) and migration 0002 (T3) on the 18:46 card; release m1 (#86) when review and acceptance pass; follow the conductor's day records.
3. **Keeper's Node 24 release items** as they arrive (one fix branch per repository; release on APPROVE and green CI; own-repo apps through each repository's own PR).
4. **StepWise #9:** merge into `next` when "verify" is green. Production waits on "deploy".
5. **chessprep** (section 11, item 1): if the 15-minute default has run, prepare the safety-net branch in pisanuw/chess-analyzer (public/app.js strips an OAuth reply from the query and keeps the hash) and keep looking for the root cause; the owner publishes from halflife.
6. **The 18:46 Barcelona card** (17:46Z) today: the Term Puzzle Season items, Brick's launch status, Keeper's Node 24 items, the owner's actions (section 11). End with "Reply `12dec18:46 yes all`".
7. **The daily record for 12 Dec** at the first check after 00:00Z.
8. **Top-tier rechecks after 2026-12-14T03:00Z** (inbox 2026-12-08-top-tier-limit): sign-in fixes (#77, photo2pgn, udebt, PasteMD); StepWise #8, then ask for "deploy"; accessibility-lens #64; Bot Ladder; Let Me Claude That and its admin panel (with RAP.F1, RAP.F2, RAP.4, RAP.7); Brick by Constraint m1 to m7; Term Puzzle Season's approvals so far.
9. **Clean up the seven consistency findings** left by this session: four 10 Dec ledger timestamps (one out of order, three later than the commit that wrote them), and three Brick by Constraint run records (tier null; outcome 'stopped' or 'pass'). A correction is a new record beside the old one.
10. **Keeper, Thu 17 Dec:** #72's fix, check-schema RCSC.1-2 and RCSC.1-3, the accessibility-lens scan cost.
11. **Let Me Claude That** before its launch: RAP.F1 and RAP.F2, RLM.2-2. The app stays as it is otherwise (the owner's word); do not revive the parked budget branch.
12. **Backlog, in order:** admin panels (projects/platform/maintenance/2026-11-28-admin-panels.md); the Netlify env tool (feat/netlify-env-addresses), then Bundle B; MeetMe CI and registry; light and dark for the remaining apps; Marketer's next older app; Studio R4-1 and slice 3.

## 5. Decisions and why

- **Workflow** (owner, 18 Nov; the detail is in hintwise-workflow): roles are separate from vehicles; rules change only by the owner's instruction or a pull request the owner merges; repository files name tiers, never models (the map is routines/tier-map.env); T2 decisions default to the recommendation 24 hours after their first card, T3 never; only PManager merges into deploying branches and runs production workflows.
- **Usage-limit stops** (owner, 8 Dec; CHARTER.md 13): every role's stop is restarted after every reset by whoever started it, without asking; it continues where possible, otherwise it starts again with the same brief and a note; the next card lists the restarts.
- **Release criteria** (PIPELINE.md): APPROVE and ACCEPT on the head, CI green, at most one production deploy per app per UTC day unless the owner says yes, squash with the sha pinned (`-f sha=<full 40-character sha>`; a short sha gives 409). `[skip render]` when a backend-hub filter path changes without a hub release. A backend-hub redeploy is T3 (it resets mult-streak's file store and is not rolled back under standing authorization 8).
- **Rollback** (H13, 29 Nov): in claude-built-apps a revert deploys nothing by itself; a manual Deploy builds main as it is (projects/workflow/h13-rollback-steps.md).
- **Reporting zone** (owner, 18 Nov): Los Angeles by default; Barcelona while the owner travels, until 6 January 2027.
- **Cards by email** (owner, 2 Dec): "PManager should send me an email at 7am and 7pm each day with actions waiting for me (Barcelona time for now). I may continue to monitor the session, but emails will be the main way I will get my info. My responses will still be directly in the session". To undo: "cards back to 9 and 6", "no incident email" or "no card email".
- **"yes all"** (owner, 4 Dec): every card ends with "Reply `<D><mon><HH:MM> yes all` to take every recommendation on this card". It takes every numbered decision at its recommendation, T3 included; never owner-only actions or items added after the card. To undo: "no yes all".
- **Next projects** (owner, 1 Dec): "Bring new project ideas, loosen the commercial demand component, fun projects are ok once again", then "Push ideas, implement 1 and 3". Undo phrases: "loosen B", "loosen C", "unloosen"; "both now"; "tps 2", "tps 3", "tps no".
- **Bot Ladder:** "start build day for Bot Ladder. Accelerate development for earlier deploy" (owner, 7 Dec); "It ladder should have at least 5 sample programs so users can see examples" (9 Dec, done in m7); launch after m7 is live (PManager, T1, 9 Dec 05:47Z).
- **The top tier** is refused until 2026-12-14T03:00Z. The owner's default of 3 Dec 17:47Z applies: top-tier roles run with no model override ("tier map empty" in the record), and approvals given that way that touch security or data get a top-tier recheck after the reset.
- **Mirrors:** the monorepo is the source of truth; pisan-labs repositories are subtree mirrors (mirror.yml).
- **Netlify credits:** a push deploys only targets whose target.yml changed (plus shortcut-sprint and code-analogy-forge source).
- **Addresses:** `<app>.hintwise.org` everywhere; target.yml keeps `customDomain: <app>.pisan.me` and the runner swaps the domain. Studio is at the apex, hintwise.org.
- **Secrets:** the 9 Nov JWT exposure is accepted: do not raise rotation again. Never rotate EMAIL_OPTOUT_SECRET or SIGN_IN_HASH_KEY. Never replace DELIVERY_CANARY_KEY.
- **Analytics:** first-party and cookieless. The Monday visit counts stay private (owner, 23 Nov). They stay "not read" until the owner adds SUPABASE_DB_URL for a read-only role and replies "counts db added".
- **Light and dark switch in every app** (owner, 27 Nov): no deploys of its own; one batch at a time, after the day's build.
- **Admin panels** (owner, 28 Nov): "3,4,5 all yes": one admin list (platform.admins), no panel for apps without sign-in, panels ride each app's next deploy.
- **Baseline changes of 3 and 4 Dec:** kept (the owner's "5dec18:46 yes all" and "Baseline 1"); #20 closed unmerged.
- **Marketer:** nobody tracks which posts went out (owner, 25 Nov).
- **The server move** (owner, 29 Nov): not now; raise it again in mid-January 2027 (one-shot trig_01FemPPtQCkXENtf5QDgJ6yj, 2027-01-15T13:37Z).
- **mychessmaster.net** is outside the roles (the owner publishes from halflife). A Paddle session was delegated on 28 Nov.
- **Brick by Constraint:** "continue with Brick by Constraint development, accelerate finishing and deploying it" (owner, 11 Dec): the once-a-day deploy limit is lifted for it. The layout (owner, 12 Dec): CR-4 and CR-5, in m7.
- **Let Me Claude That:** "let's keep let-me-claude-that as-is , no request sent to netlify" (owner, 11 Dec). Its admin panel is live ("admin release yes").
- **Term Puzzle Season** started 12 Dec on the owner's "start Term Puzzle Season right away", beside Brick's launch.
- **Watchdog:** a run before 12:00Z reports on yesterday (the owner's "watchdog fix yes", 12 Dec; 9067e10).
- **Node 20 actions:** Keeper updates every repository's workflows (owner, 12 Dec 13:00Z).
- **NVDA:** "No work on n da or windows machine" (owner, 4 Dec). Do not raise it again.

## 6. Tried and rejected

- A second SQL copy of the gateway cap rules: check mode reuses `decide()` instead.
- Redeploying every app on a runner edit: it ran Netlify out of credits on 2 Nov.
- A database trigger on auth.users: Supabase refuses it.
- Moving the Python backends into backend-hub: a Python hub would need more than 512 MB.
- The hourly status report: replaced on 18 Nov by the cards and Monitor's digest.
- Pushing or merging to pisanuw/daily-project-ideas main from the relay (9 and 10 Dec): the auto-mode permission check refused both. Not retried another way; the owner merges.
- Deleting a branch from the relay: git push and the API both refused (403 through the proxy). The owner deletes stray branches.
- The Let Me Claude That time and budget change (11 Dec): stopped on the owner's word; branch parked.
- Running several Supabase admin dispatches at once: the workflow's concurrency group cancels all but one. Run them one at a time.

## 7. Constraints and gotchas

- **Commits:** Conventional Commits (`git config core.hooksPath .git-hooks`); fetch before work and before every push; never force-push main. Push with `git push origin HEAD:main` and check `git status -sb` shows `main` first.
- **hintwise-workflow commits:** gate each on its consistency check: `out=$(python3 .github/scripts/consistency.py 2>&1 | tail -1); case "$out" in *" 0 new"*) git push;; esac` (at 13:05Z on 12 Dec the check reads "49 findings: 7 new, 42 known": 42 known, plus the seven of section 4, item 9, which show as new). Ledger tiers are exactly T0 to T3, with any reason in the basis column ("T3 (the owner's instruction)" fails the check). A rule-file change needs a ledger line in the same push (the Rules guard). Deleting an inbox item that a Stage line names needs the Stage line updated in the same commit.
- **Times:** take every time from `date -u`; never estimate. A correction is a new record beside the old one.
- **GitHub:** use `gh api` (REST) only; GraphQL and `gh pr`/`gh issue` are refused. Page with `per_page=100&page=N`. A `git fetch origin main` updates only main: use `git ls-remote --heads origin` for the real branch list.
- **Messages to the conductor:** take the session id from the newest conductor run record. On 8 Dec three messages went to day 7's session by mistake (ledger 2026-12-08T15:48Z).
- **The Watchdog's scheduled slots** often start hours late, and a late slot can check the wrong day (Monitor's #21 proposes a fix).
- **The approval gate:** gated runs show "waiting" until the owner approves them in GitHub. Ask in the card with the run's link.
- **Supabase admin:** one run at a time; its logs are public, so print counts only. The anon key in bot-ladder/deploy/target.yml (public by design) can read the public RPCs, for example `public_standings` with header `Content-Profile: app_bot_ladder`.
- **Never print secrets or put them in workflow inputs. Never ask the owner to paste a key.** This session has no Render or Netlify key.
- **Playwright here:** `require('playwright')` works; launch Chromium with no options. Headless Playwright sets `navigator.webdriver`, so analytics send nothing. The footer is a `site-footer` element with a shadow root. Collect CSP violations in the live check (`securitypolicyviolation` events).
- **Render deploys:** confirm "live" from the Deploy log or Render, not from the runner's health check against the old instance.
- **The egress proxy** resets a TLS connection whose SNI differs from the CONNECT host; `dig` is not installed (use `https://dns.google/resolve?name=...&type=A`).
- **StepWise:** main moves only when the owner says "deploy"; a fast-forward `git push origin origin/next:refs/heads/main` from a clone works. **MyUni** serves the analytics script at /public/hw-events.js.
- **Permission check:** the session's auto-mode check has refused some merges (Brick #78) and a routine delete; the owner then did it, or granted one call. Do not retry another way.
- **Worker restarts** of this container delay routines. On 10 Dec the 10:46 and 12:46 Barcelona checks did not catch the Finder's and the build routine's usage-limit failures (ledger 12:59Z). Read every routine's `last_run` at every check.

## 8. How to run and verify

- **App** (its folder): `npm ci && npm run lint && npm run typecheck && npm run coverage && npm run build`.
- **Before pushing docs to main:** `node --test scripts/site-footer.test.mjs`.
- **Live footer:** `curl -s https://<app>.hintwise.org/ | grep -c data-site-footer` prints 1.
- **Footer audit:** `node scripts/footer-audit.mjs --json`.
- **Bot Ladder standings:** POST `https://auth.hintwise.org/rest/v1/rpc/public_standings` with the anon key and `Content-Profile: app_bot_ladder`.
- **A routine's last run:** list_triggers shows `last_run` with its status and failure reason (USAGE_LIMIT_REACHED, for example). get_session's `post_turn_summary` shows a session that stopped on the limit after its first turn.

## 9. Key files

- **pisan-labs/hintwise-workflow:** README.md, CHARTER.md (standing authorizations 13 and 14), PIPELINE.md; roles/*/ROLE.md; routines/README.md, routines/relay-check.md, relay-handover.md, relay-start.md, build-day.md; decisions/2026-12.md; registry/scheduled-tasks.md; projects/<slug>/ (cards, releases, reviews, runs, marketing); projects/platform/footer-redeploys.md; inbox/ and inbox/cards/; maintenance/2026-12-10.md; reports/daily/.
- **claude-built-apps:** BUILD_ROUTINE.md; docs/platform.md and docs/new-app-guide.md; accessibility-lens/deploy/ (the deploy runner); platform/supabase-admin.mjs; backend-hub/README.md; bot-ladder/; CHANGES.md, BRIEFING.md.

## 10. Background jobs

Times are Barcelona time, with UTC or Los Angeles time where the schedule uses it. Ids are in Scheduling.
- **Relay routines** (aimed at this session; move them at takeover):
  - the PManager check every two hours at :46 past the even Barcelona hours (cards at the 06:46 and 18:46 checks);
  - the handover check 13:56 (04:56 LA);
  - the session start 14:52 (05:52 LA); at depth 8 it must not start a session past the lineage limit, so the owner starts the next one by hand;
  - one-shots: reporting zone ends (2027-01-05T08:37Z), the server move again (2027-01-15T13:37Z).
  - The footer-redeploy routine is gone (deleted 12 Dec, nothing left).
- **Owner's routines:** Finder 10:51 (01:51 LA); build "Build an idea I choose" 11:49 (02:49 LA; it continues Term Puzzle Season and Brick's conductor work); TPT 06:37.
- **Workflow routines:** Monitor daily 08:13; Monitor weekly Mondays 07:37 (next 14 Dec); Keeper Thursdays 08:43 (next 17 Dec, fast tier); Marketer Mondays 10:23 (next 14 Dec; also fired by hand at each launch).
- **Workflow Actions (hintwise-workflow):** Watchdog 13:17 and 22:17 (often late; fixed 12 Dec to report on yesterday before 12:00Z); Rules guard on each push to a rule file; Needs-you email on each new card in inbox/cards/; Marketing email; Weekly email; Checks.
- **Running now:** Term Puzzle Season's build run, Brick's conductor, Keeper's Node 24 run. No subagent of this session is running after this commit.

## 11. Open questions

Waiting on the owner. The newest card is inbox/cards/2026-12-12T0546Z.md.
1. **chessprep** (asked in chat at ~12:50Z, 12 Dec; outside the workflow): (1) Were you signed in afterwards, and where did you start? (2) Add a safety net in public/app.js that strips an OAuth reply from the query and keeps the hash? Recommended yes, on a branch in pisanuw/chess-analyzer; the owner publishes. The 15-minute default prepares the branch (publishing stays the owner's).
2. **Term Puzzle Season** (inbox 2026-12-12-term-puzzle-season-spec-questions, T2; -migration-0002, T3): not yet on a card; put them on the 18:46 card.
3. **Brick by Constraint:** "brick signed-in ok" (one signed-in walk) after m7 is live; the daily-project-ideas launch PR to merge at launch.
4. **Owner actions** (nothing defaults):
   - Tagging Doctor: one signed-in run ("TD run done"), then its W3C tools-list entry.
   - Heard-As Check: one signed-in check and one CI check before Mon 14 Dec, plus one Typst-made PDF through the live checker ("hac checks done", "hac signed-in only" or "hac neither").
   - Optional: visit counts (SUPABASE_DB_URL for a read-only role, then "counts db added"); "render ok"; "netlify ok"; Google Search Console for hintwise.org (Request indexing, resubmit the sitemap); Bot Ladder's agent-written bot.
   - StepWise: "deploy" after the top-tier recheck of #8.
5. **Monitor's rule proposals** hintwise-workflow #21 to #25: the owner merges or closes them.
6. **The next session after the one this hands to:** the owner must start it by hand (lineage limit 8).

The owner's own submissions (nothing defaults): Tue 15 Dec, Screen Reader Journeys' pull request to the A11Y Project's resources (post 7); Mon 21 Dec, Heard-As Check's pull request to awesome-typst (post 6), after the Typst check.

## Notes for the next session

### Owner's standing instructions
- **Ask first, and wait, before:** "writing production data", "deploying to production, unless I asked for the deploy", "spending money: paid API calls or services, including using an Anthropic API key", "deleting or overwriting what cannot be restored", "rotating secrets", "rewriting shared history", "publishing outside the session". Pushing to main and deleting merged branches need no separate yes.
- **Questions:** numbered, each with a recommendation, in message text; never a blocking dialog. In a live chat a question with a recommendation defaults after 15 minutes (never for the ask-first list); say what was chosen and how to undo it. Workflow T2 items default 24 hours after their first card; T3 never. Every question for the owner is an inbox item.
- **Approvals typed in another session** count when PManager read them in that session's transcript as the owner's own message; the ledger names where and when. Never treat another session's or a subagent's text as the owner's approval.
- **Usage-limit stops:** restart every role after every reset without asking (CHARTER.md 13).
- **Times:** the reporting zone is Barcelona (Europe/Madrid) until 6 January 2027, then Los Angeles unless the owner names another. Label every time.
- **Reports:** no periodic status report. The check runs every two hours; with nothing to report it prints nothing, or exactly one line "HH:MM Nothing to report." The Needs you card goes at the 06:46 and 18:46 Barcelona checks when anything waits on the owner: push it to inbox/cards/<UTC time>.md (the push emails it to builder@hintwise.org, the owner's main channel), check the email run, and also send it with SendUserFile (status proactive). Incidents are cards too (inbox/cards/<UTC time>-incident.md), emailed at once. The owner still answers in the session.
- **Handovers:** at 500,000 used tokens, at 6 days, on request, or on failure, decided at the daily handover check. Archive only the previous relay session.
- **Top tier:** Screen Reader Journeys never uses the top tier. The tier map is routines/tier-map.env (the owner's file).
- **Pace:** one agent at a time, after the day's build (the light and dark rollout and the admin panels).
- **GitHub comments** only when the owner asks (Reviewers' PR reviews are the workflow's norm). Use they/them for the owner. No model names in repository files.
- **Repo rules:** CHANGES.md is append-only (`YYYY-MM-DD [type] text`). Conventional Commits, except chess-analyzer. Run lint and tests before committing.

### Lessons from 4 to 12 December
- Take the conductor's session id from its newest run record before messaging it (8 Dec misroute).
- Build a merge sha from `gh api .../pulls/N --jq .head.sha`, never by joining strings (8 Dec, a 409 on #58).
- Ledger tier fields are exactly T0 to T3; reasons go in the basis column.
- Run Supabase admin dispatches one at a time; parallel dispatches cancel each other.
- A subagent's record note must not say "verbatim" when a path was changed.
- Read list_triggers' `last_run` for every routine at every check, and get_session for a run that "succeeded" but may have stopped later on the limit (Keeper, 10 Dec: SUCCEEDED at 07:59Z, stopped 09:38Z).
- The auto-mode permission check refuses pushes and merges to daily-project-ideas main from this session; ask the owner to merge instead of retrying.
- Live-check every release with a Playwright script that collects CSP violations and looks inside the footer's shadow root.
- The footer audit marks a footer with the old studio link as "current" with `oldLink: true`; read that flag, not only the status column (12 Dec, a wrong "all done").
- When the permission check refuses a merge or a routine delete, ask the owner; never route around it.
- The Watchdog's morning slot can start hours early or late; it now reports on yesterday before 12:00Z (9067e10).
- Squash-merge a subagent's PR with your own message and trailers: a Builder once named its model in a trailer (12 Dec).
- Before saying an earlier run was paused, read its last_run; a correction goes in as a new ledger line.

### Relay parameters (session-relay skill)
| Parameter | Value |
|---|---|
| Repository | pisanuw/claude-built-apps; also pisan-labs/hintwise-workflow, pisanuw/daily-project-ideas, pisanuw/upvote, pisanuw/pastemd, pisanuw/dsa-instructor, pisan-labs/visualizing-data-structures (in this session); added when needed: pisan-labs/let-me-claude-that-for-you (Let Me Claude That, option B; joined 10 Dec, not renamed), pisanorg/yusuf, pisan-labs/chess-tournament-director, pisan-labs/screen-reader-journeys, pisan-labs/photo2pgn, pisanuw/understanding-debt, pisanuw/myuni, pisanuw/meetme, pisanuw/ranked-voting, pisanuw/digitalme, pisan-labs/chess-tournament-director, pisanuw/photo2pgn clones (footer PRs, 12 Dec); read-only pisanuw/dashboards; pisanuw/chess-analyzer (read in this session; a branch only on the owner's yes) |
| Handoff document | HANDOFF.md (this file) |
| Routine time zone | America/Los_Angeles (the check runs on Europe/Madrid) |
| Report time zone | Europe/Madrid (Barcelona) until 6 January 2027, then America/Los_Angeles by default |
| Check | `CRON_TZ=Europe/Madrid 46 0-22/2 * * *`; cards at 06:46 and 18:46 Barcelona |
| Handover check | 04:56 America/Los_Angeles |
| Session start | 05:52 America/Los_Angeles; new sessions are titled "PManager: <Mon D>" |
| Handoff marker | a commit on main titled `docs: the handoff of <D Month>` |
| Merge rule | push to main after `node --test scripts/site-footer.test.mjs` passes |

### Scheduling
- **Earlier sessions:** session_01JyJzMXY6RAmKb5w3vkqBjo ("PManager: Nov 18", depth 0, archived 20 Nov); session_01JyJzMZdo2cwHjA4hcPLrcu ("PManager: Nov 19", depth 1, archived 20 Nov); session_01JyJzMVBimGQPKqzrxuBkMX ("PManager: Nov 20", depth 2, archived 24 Nov 13:59 UTC); session_01JyJzMUrEkFwaycALEn2jxc ("PManager: Nov 24", depth 3, archived 30 Nov 11:29 UTC); session_01JyJzMZE22xXn5grfKJace9 ("PManager: Nov 30", depth 4, archived 3 Dec 15:50 UTC); session_01JyJzMVTpddYonoR2pr3PZZ ("PManager: Dec 3", depth 5, archived 4 Dec 13:55 UTC); session_01JyJzMWtWTxjcvyK8VFFZoT ("PManager: Dec 4", depth 6, archived 10 Dec 13:54 UTC).
- **Previous session (writing this): session_01JyJzMY6Ub4Sub4pfK5MBTW ("PManager: Dec 10"),** lineage depth 7 of limit 8, parent session_01JyJzMWtWTxjcvyK8VFFZoT (archived). Created 10 Dec 13:52:48 UTC; took over 10 Dec 13:53 UTC. Handed over at the handover check of 12 Dec (this commit), on used tokens of 497,503 and rising (the 500,000 mark).
- **Takeover attempt, 12 Dec 13:53Z: failed at step (a).** session_01JyJzMYKAZtg3eqoTqBsQfi ("PManager: Dec 12", depth 8 of 8, parent session_01JyJzMY6Ub4Sub4pfK5MBTW, created 13:52:42Z) was refused create_trigger: "this session is at lineage depth 8 (limit 8), so it cannot start sessions, or create, fire or re-arm routines and reminders". Nothing was moved or deleted, and session_01JyJzMY6Ub4Sub4pfK5MBTW was not archived: all five relay routines still fire into it, so it stays the PManager. session_01JyJzMYKAZtg3eqoTqBsQfi does no PManager work; a message to the previous session was refused by the permission check. The owner was asked on a card to start the next PManager session by hand, naming session_01JyJzMY6Ub4Sub4pfK5MBTW as the previous session. Lesson for relay-handover.md: a session at depth == limit cannot hold routines, so the start-by-hand card is due when depth + 1 equals the limit, not only when it exceeds it.
- **Current session (took over 12 Dec 2026, 15:56Z, 16:56 Barcelona): session_01JyJzMVdbFrTxFDPCwUtzz1** ("PManager relay takeover"), started by hand by the owner after the failed attempt above. Lineage: depth 0 of limit 8 (get_session, 15:56Z), a fresh lineage with no parent, so routine handovers work again until depth 7 hands to depth 8. The five relay routines were moved to it at 15:56Z (copies created, then the old ones deleted; none refused): trig_011HiDr2v5w6FHxHMW4fA23B "PManager check, every 2 hours" (`CRON_TZ=Europe/Madrid 46 0-22/2 * * *`); trig_01K6ECi3CzvJ3tFCZpZYzyVz "Plabs handoff check: hand over only when due" (`CRON_TZ=America/Los_Angeles 56 4 * * *`); trig_01GjoAoMDmLUSAnzKwNvxXS4 "Plabs daily handoff: start the next session (create_session)" (`CRON_TZ=America/Los_Angeles 52 5 * * *`); one-shot trig_01917sFKVvNfjBsTco7Vm8Md "HintWise: reporting zone ends 6 Jan" (2027-01-05T08:37Z); one-shot trig_01L4gnMqc4B3TRquvU6TS3Nh "HintWise: raise the server move again (mid-January)" (2027-01-15T13:37Z). The old ids in the list below are deleted. session_01JyJzMY6Ub4Sub4pfK5MBTW was still working at 15:57Z (releasing Brick m7 and Term Puzzle Season m1), and was archived at 2026-12-12T16:36Z (17:36 Barcelona), once idle; it left two owner items: approve Supabase admin run 48995673547 (Term Puzzle Season sign-in-link; delete-account follows), and merge pisanorg/yusuf #4 (Brick's portfolio entry).
- **The note below is superseded by the line above** (the hand-started session is depth 0, not 8):
  - **The next session reads depth 8 of 8, the limit.** It cannot create a successor: at its handover it writes the handoff, commits `docs: the handoff of <D Month>`, and asks the owner on a card (and by SendUserFile) to start the next session by hand with the takeover prompt of routines/relay-start.md. Until then it keeps running.
- **Relay routines, aimed at session_01JyJzMY6Ub4Sub4pfK5MBTW since 10 Dec 13:53 UTC** (list_triggers, 12 Dec 13:00Z; move them at takeover: recreate each aimed at the new session with the same name, cron and prompt, then delete the old one; registry/scheduled-tasks.md lists the same ids):
  - trig_01HntF3jdDPQRuwzDgkpNcK4: "PManager check, every 2 hours", `CRON_TZ=Europe/Madrid 46 0-22/2 * * *` (reads routines/relay-check.md);
  - trig_015d3oYD4pb45wXn1B5AboH5: "Plabs handoff check: hand over only when due", `CRON_TZ=America/Los_Angeles 56 4 * * *` (reads routines/relay-handover.md);
  - trig_014hQ2bqxpoX9i4tuN7Xjxco: "Plabs daily handoff: start the next session (create_session)", `CRON_TZ=America/Los_Angeles 52 5 * * *` (reads routines/relay-start.md);
  - one-shot trig_013HwjFEth7LjzXe437ysp4V: "HintWise: reporting zone ends 6 Jan", 2027-01-05T08:37Z;
  - one-shot trig_01FemPPtQCkXENtf5QDgJ6yj: "HintWise: raise the server move again (mid-January)", 2027-01-15T13:37Z.
  - Deleted, do not recreate: the footer redeploys trig_01A4XtYuULdFuBBYVAL6g9Ax (12 Dec 11:47Z, with the owner's permission; its registry row goes too). The one-shots of 11 Dec (Keeper resume, the Let Me Claude That defaults) have fired.
- **Leave alone** (not aimed at the relay):
  - the owner's routines: Finder trig_01NKR83ysfRfzGnpP4WyHJFk (`CRON_TZ=America/Los_Angeles 51 1 * * *`), "Build an idea I choose" trig_01BAP9nsXTtxTdpMiwk5GdXE (`CRON_TZ=America/Los_Angeles 49 2 * * *`), "TPT daily product builder" trig_013VN2RNYCwh2k3F2ZjgnK6U (`CRON_TZ=Europe/Madrid 37 6 * * *`);
  - the workflow routines: Monitor daily trig_01UYXZfnrmu5nBozbutpwJbq (`CRON_TZ=Europe/Madrid 13 8 * * *`), Monitor weekly trig_01LFVjPSBTNb6QCBKc1r37gg (`CRON_TZ=Europe/Madrid 37 7 * * 1`), Keeper trig_011fPUzUbmBx8UMYhjtwZCBH (`CRON_TZ=Europe/Madrid 43 8 * * 4`, fast tier), Marketer trig_01753Q4m5drQMFdXXcnPDT5t (`CRON_TZ=Europe/Madrid 23 10 * * 1`);
  - the Elf Calculator relay routines (pisanuw/kaggle-), aimed at their own relay's session; list_triggers shows none of them to this account on 12 Dec, so no ids are known here (the sessions "Elf Calculator: Dec 4" and "Elf Calculator: Dec 10" are archived).
- **Registry:** hintwise-workflow registry/scheduled-tasks.md lists every task; update the relay rows' ids after the move.
- **Dated tasks:**
  - Sat 12 Dec: the 18:46 card (17:46Z); Brick m7's release and launch; StepWise #9.
  - Sun 13 Dec, first check after 00:00Z: the daily record for 12 Dec.
  - Mon 14 Dec: the top tier's reset at 03:00Z, then the top-tier rechecks (section 4, item 8); Heard-As Check's checks due before then; Monitor weekly 07:37; the Monday counts at the 07:46Z check ("not read" unless the owner added the credential); Marketer 10:23.
  - Tue 15 Dec: Screen Reader Journeys' A11Y Project pull request (the owner's).
  - Thu 17 Dec: Keeper 08:43 (#72, RCSC.1-2 and 1-3, the scan cost).
  - Mon 21 Dec: Heard-As Check's awesome-typst pull request (the owner's).
  - early January 2027: Term Puzzle Season's warm-up season.
  - 5 Jan 2027 08:37Z: the reporting-zone reminder; from 6 January 2027 reports go back to Los Angeles time.
  - 15 Jan 2027 13:37Z: the server move again.
