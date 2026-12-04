# Handoff: get users, get noticed (PManager relay)

This is the rolling handoff for the PManager relay (the session-relay skill). Each handover rewrites it; the last section holds the owner's standing instructions, the relay parameters and Scheduling.

- **Written:** 3 December 2026, drafted from the repositories at 12:50 to 12:57 Barcelona time (11:50 to 11:57 UTC); fact-checked and brought up to date at 13:00 to 13:15 Barcelona (12:00 to 12:15 UTC).
- **By:** session_01JyJzMZE22xXn5grfKJace9 ("PManager: Nov 30"), at the handover check of 3 December. Condition (1) holds: 527,082 used tokens at 11:50Z (get_session), over the 500,000 mark. The session is 3 days old (created 2026-11-30T11:27:30Z), lineage depth 4 of limit 8. Its worker restarted often (worker epoch 60 at 11:50Z).
- **The session-start routine** (trig_01HzUDzqtFU5XcSgnVn85xf6, 05:52 Los Angeles, 14:52 Barcelona) starts the next session once the commit `docs: the handoff of 3 December` is on main. The new session moves the six routines aimed at the previous one (Scheduling) and then archives it.

## 1. Goal

The owner's words, 2 November 2026: "Get people using these projects, advertise these projects to get customers that may want me to build similar projects for them." "One way to be noticed is for github repos to be noticed, forked and get stars."
- Customers, in order: small businesses, startups, edtech, universities (a strong preference, not absolute). Since 1 December the small-business target is at least a third of new projects, and fun projects are welcome again (section 5).
- Every app lives at `<app>.hintwise.org`.

The owner's words, 18 November 2026: "I want a more structured approach to my web app development ... help me structure it, choose what models should be used for each entity, define their boundaries and write their instructions."
- The result is the HintWise workflow in **pisan-labs/hintwise-workflow** (private), and this session is its **PManager**: roles/pmanager/ROLE.md.

## 2. Status

Times are Barcelona time (UTC+1), with UTC where a record uses it. The ledger is hintwise-workflow decisions/2026-12.md; the open questions are in its inbox/ and on the cards in inbox/cards/ (the newest sent card is inbox/cards/2026-12-03T0548Z.md; its Needs-you email run 47045274206 passed).

**Today (Thu 3 Dec), in flight**
- **Bot Ladder, day 3 of 7**, in build session session_01JyJzMXnmxjTkkFfczHyr4R (its main turn ended at 12:38, 11:38Z; a background subagent, the m2 diff-check Reviewer, was still working at 13:01, 12:01Z, per list_events). The card's Stage line still reads "Day 2 of 7"; its log has day 3 (started 11:51, 10:51Z).
  - Milestone 1's live acceptance: no criterion fails live (12:04; acceptance/m1.md "Live", d8368ea). Signed-in clauses are not checked live (the acceptance record: test account deferred by the owner).
  - Milestone 2: Builder's fix after PManager's ruling is at 1708872 (12:25; R2.3-1, D-46, and Keeper's RE2E.1-2 line, D-47). Manager ACCEPT WITH CHANGE REQUESTS on AC-38 at 1708872 (12:37). CI green on 1708872 (runs 47094464275 and 47094473061). A fresh Reviewer's diff check (build/review-m2-fix1.md) was still running at 13:01 (12:01Z); no review file on main yet.
  - Next: milestone 2's release item, then milestone 3 stacked on build/bot-ladder-m3.
- **Keeper's weekly run stopped at 10:16 (09:16Z) on the five-hour usage limit** (reset 10:30Z), session session_01JyJzMYceXsN3ojRFjnv28N. Four Reviewers it had running stopped with it. Before the stop it filed the 3 Dec items in sections 4 and 11, and the release item for #48.
- **The Finder's daily run of 3 Dec failed at 10:51 (09:51Z) on the same limit** (list_triggers: last_run FAILED, USAGE_LIMIT_REACHED; session session_01JyJzMXboAmvhVsAxdAEmvy).
- **Both resumed at 13:00 (12:00Z)** by PManager, once each, under standing authorization 13 (ledger 2026-12-03T12:00Z, 701b95b): the first resume of each run today, so a second stop of either today goes to the owner. Both sessions were working at 13:00 (get_session). Keeper has since pushed maintenance/2026-12-03.md (25b1459, 13:01, "reviews still running") and its records (c7bab92, 13:03), and is resuming its four Reviewers. daily-project-ideas main still had no ideas/2026-12-03.json at 13:08 (12:08Z).
- **Merged today:** claude-built-apps #48 (three racy e2e tests, test files only) at 12:48 as 4fc967f, with `[skip netlify] [skip render]`, no deploy (projects/heard-as-check/releases/2026-12-03-fix-racy-e2e-tests.md). CI on main passed (run 47099457373). No Deploy run in claude-built-apps today (13:05).
- **New, not on any record or card yet: Mirror apps run 47099457461 on 4fc967f failed** (12:48): `fatal: Authentication failed` pushing pisan-labs/tagging-doctor and pisan-labs/heard-as-check, so those two public mirrors lack #48's test changes. The previous mirror runs passed (last 2 Dec 18:59, 84eaaf6). Cause not checked beyond the log (it reads as the MIRROR_TOKEN secret refused).

**Live, and landed since the last handoff (30 Nov 12:17)**
- **Heard-As Check** released and launched on 30 Nov. Milestones 4 to 7 went out in one squash, 31cadff (18:29), Deploy 46473830249, the page and backend-hub once. A fresh Manager's live acceptance passed (db627b8). Launch files, Studio entry and image (daily-project-ideas fc40c27, 54d4844), Marketer fired (18:52), the portfolio entry (pisanorg/yusuf master e7c91f6, after "portfolio go"), Netlify analytics on ("Analytics enabled"). Check 10 (gapMs on Render) is still not read: no RENDER_API_KEY in this session.
- **Studio navigation redesign** live on 1 Dec at 10:45 (daily-project-ideas main moved 0751611 to c09f0be on "Studio deploy yes"). All ten live checks passed except one half of check 1 not run. It brought the light and dark switch to the Studio. Left: R4-1 (`sizes` on thumbnails) and slice 3 (subtopics), a second release (projects/daily-project-ideas/releases/studio-navigation.md).
- **Bot Ladder** at https://bot-ladder.hintwise.org since 2 Dec 19:04: milestone 1, the practice arena in the browser with sign-in. Merged 84eaaf6 at 18:58 from approved head a746202; Deploy 46935229375; live check passed. The first-deploy redeploys (Supabase admin sign-in-link 46937775735, delete-account 46937795212) ran on the owner's approval ("Sign in link and delete account approved") and passed at 20:00. projects/bot-ladder/releases/m1.md.
- **Rules changed on the owner's instruction** (each has a ledger line):
  - the top tier's entry in routines/tier-map.env (1 Dec, 06:10Z);
  - the Finder's and Picker's rules loosened, package A by default (1 Dec, 102e452); an extra Finder run may ship two fun ideas ("1 cap at 2", 17:16Z);
  - the Needs you cards by email at 07:00 and 19:00 Barcelona (2 Dec, bbb4c65): the check routine moved to `CRON_TZ=Europe/Madrid 46 0-22/2 * * *`; the Needs-you email workflow mails each card added to inbox/cards/ on main to builder@hintwise.org; incident notices are cards too.
- **New projects picked** ("Push ideas, implement 1 and 3", 1 Dec): bot-ladder first, brick-by-constraint second (one after the other, by default). term-puzzle-season third ("Term Puzzle Season"; its place by default, 1 Dec 17:33Z).
- **Ideas:** 1 Dec, 5 under the old rules (fdae6b5) and 2 from an extra run under the new ones (b03e736: Every Call on the Client Timeline, and Term Puzzle Season); 2 Dec, 5 (72137e3).
- **Owner actions done:** www.mychessmaster.net removed ("3 done", checked 1 Dec); nothing posted about UpvoteMe ("8 no"); the hand-made Netlify token revoked ("Netlify token revoked, sync works", 2 Dec); the stray branches pisanorg/yusuf `main` and claude-built-apps `wip/handoff-1-december` deleted by the owner on 2 Dec (seen by PManager at 18:47, 17:47Z; checked on 3 Dec at 13:05: `gh api repos/pisanorg/yusuf/branches` lists only `master` and `claude/stoic-darwin-8vo07d`, and claude-built-apps' fetch pruned `wip/handoff-1-december`).
- **Footer redeploys:** 30 of 60 done (rows 24 to 29 since the last handoff; projects/platform/footer-redeploys.md). Today's run (rows 30 and 31) is due at 13:23 (12:23Z) and had not fired at 13:08 (list_triggers: last fired 2 Dec 12:23Z).

## 3. Current state

- **Commits (12:08Z):** claude-built-apps origin/main 4fc967f; hintwise-workflow origin/main c7bab92 (Keeper's records; PManager's resume line is 701b95b); daily-project-ideas origin/main 00e5c9d.
- **Open pull requests, claude-built-apps:**
  - **#46** Bot Ladder milestone 2 (head 1708872, base main). It adds no migration; its merge deploys the page (it changes bot-ladder/deploy/target.yml).
  - **#47** the analytics path mask (head b2dce6d, base main). Its release item is T3 and waits on the owner (section 11).
  - **#37** draft, `feat/theme-switch-held` (HOLD, light and dark for shortcut-sprint and code-analogy-forge; they deploy on any source change).
- **hintwise-workflow and daily-project-ideas:** no open pull requests.
- **Own repositories:** not reachable from the session that drafted this, so not re-checked on 3 Dec. As of 30 Nov: light and dark drafts screen-reader-journeys #24, photo2pgn #9 (needs its R2-1 fix), pastemd #7, understanding-debt #3; batch B branches `feat/theme-switch` in chess-tournament-director (5719d2c), visualizing-data-structures (70b1c0f, on `next`), meetme (ce377d8), myuni (f9e1844); chess-analyzer `chessprep-host` (its delete failed on 29 Nov). Keeper's run of 3 Dec pushed more fix branches there, per maintenance/2026-12-03.md (status at 12:05Z; not re-checked in the repositories): analytics copies `fix/upvoteme-analytics-mask` 9e6db2b, `fix/chesstd-analytics-mask` 4ce21d2, `fix/ypai-analytics-mask` 1079dde, `fix/myuni-analytics-mask` 7ff5377, `fix/stepwise-analytics-mask` ea0c770 (from `next`); the sign-in code box `fix/photo2pgn-sign-in-code` c2afb69 and `fix/udebt-sign-in-code` bd5fc6b; PasteMD's magic-link limit `fix/paste-md-magic-link-limit` 55cb0f3 (a High: no rate limit on sign-in emails); UpvoteMe's schema move `fix/upvoteme-app-schema` 78a601a. Their reviews stopped on the limit and are being resumed; no release items for them are filed yet, and none of the copies may merge before #47.
- **Branches not merged, claude-built-apps** (`git ls-remote`, 11:50Z; re-checked at 12:05Z: every branch not in main's history is listed here):
  - hold work: `build/bot-ladder-m2` (1708872, #46); `fix/platform-analytics-mask-paths` (b2dce6d, #47); `feat/theme-switch-held` (d5d4295, #37); `feat/netlify-env-addresses` (ecb5f15, the Netlify env tool, work in progress, not reviewed); `backup-b3-before-rebuild` (585bba5, a superseded copy of light and dark batch 3, kept so nothing is local only).
  - released by squash, no work beyond main: the Heard-As stack `build/heard-as-check-m4` to `-m7` (m4's and m7's tree equals 31cadff's except the root HANDOFF.md, which main had moved on) and `build/heard-as-check`, `-m3` (m1 to m3 released 27 to 29 Nov).
  - older branches whose work reached main by squash (checked before 3 Dec, not re-checked: four-ghosts, the account-deletion test, the email opt-out function, the stream-abort docs, the platform theme switch #27): `claude/magical-cray-8vo07d`, `feat/account-deletion`, `feat/email-footer-optout`, `fix/platform-gateway-check`, `fix/platform-gateway-streaming`, `feat/platform-theme-switch`.
- **Branches not merged, elsewhere:** hintwise-workflow `claude/gifted-cannon-883cr9` (draft PR #1, closed by default on 22 Nov, branch kept) and `pmanager/checks-baseline-2026-11-26` (applied to main on the owner's "Merge it", 26 Nov). daily-project-ideas: six `claude/*` branches from 22 to 31 Oct and `studio/paste-md-upvoteme` (9 Nov), not checked; `fix/daily-project-ideas-business-topics` was squash-merged as 09d77c1. pisanorg/yusuf: `claude/stoic-darwin-8vo07d` (one commit of 31 Oct not on master; not checked further).
- **Sessions:** the relay (this one); the Bot Ladder build session session_01JyJzMXnmxjTkkFfczHyr4R (working: a background Reviewer); Keeper session_01JyJzMYceXsN3ojRFjnv28N and the Finder session_01JyJzMXboAmvhVsAxdAEmvy (both stopped on the limit, resumed at 12:00Z, both working at 12:00Z); the Paddle session session_01JyJzMVmMLCD5P562RRmj9g (idle since 28 Nov; delegated, do not archive).
- **Stale gated run:** Set Netlify domain #7, run 46309750088, still `waiting` at the owner-approval gate (read at 12:04Z on 3 Dec; dispatched 2026-11-29T21:01:17Z).

## 4. Next step

**First:** the takeover prompt's steps (move the routines, record the takeover, a short card, archive session_01JyJzMZE22xXn5grfKJace9 once you have started work). Re-check each item against git and the session records before starting it.

1. **Keeper and the Finder, stopped on the usage limit this morning, resumed once each at 13:00 Barcelona (12:00Z)** by PManager under standing authorization 13 (ledger 2026-12-03T12:00Z). Do not resume them again. Check that both finished: Keeper's four Reviewers, the release items that follow them (PasteMD, photo2pgn, udebt, UpvoteMe's schema move, the five analytics copies) and its run record (runs/2026/12/<UTC time>-keeper.json, written last; maintenance/2026-12-03.md is on main since 25b1459); the Finder's ideas/2026-12-03.json and its record on daily-project-ideas main (none at 12:08Z). Read each session's transcript (list_events), not only get_session. **A second stop of either run today goes to the owner** (a card), not to a second resume. Tell the owner on the next card that both were resumed.
2. **Bot Ladder** (projects/bot-ladder/README.md). Watch the build session (get_session; list_events with kinds assistant and result; and the conductor's card log).
   - Milestone 2's release item: check the release criteria (APPROVE and ACCEPT on the head, CI green, at most one production deploy per app per UTC day), merge #46, watch the Deploy, check the live page. It is T1 under standing authorization 2 if it still carries no migration.
   - Day 4 (Fri 4 Dec) at the earliest: milestone 3 is merged with `[skip render]` and not deployed; milestone 4's merge deploys both and is the single backend-hub release the owner approved ("2 yes to a b c"). It restarts the hub's apps and resets mult-streak's stored scores, which cannot be restored. The deploy generates BOT_LADDER_RUNNER_KEY with render.generateEnv.
   - Milestone 5 carries CR-7's migration, so its release needs the owner's yes (T3). After it, the owner's two clicks ("Authorize the runner", then "Run round now") with copy-paste steps in the release item.
   - Milestone 6 has `/docs` (AC-79) and CR-9, around 6 to 7 Dec. Then the launch and Marketer.
   - Then brick-by-constraint (its card at `picked`), then term-puzzle-season.
3. **Cards at the 06:46 and 18:46 Barcelona checks** (05:46Z and 17:46Z): push the card to inbox/cards/<UTC time>.md, check that its Needs-you email run passed, then SendUserFile. Tonight's card adds:
   - the T3 item for #47 and `deploy-function app-events` (not yet on a card);
   - the stale Set Netlify domain run for the owner to cancel (not yet on a card);
   - Keeper's and the Finder's stops and resumes (and whether they finished); the handover;
   - the failed Mirror apps run (item 11), if its fix needs the owner.
4. **December's read-only check-schema runs** (inbox 2026-12-03-keeper-check-schema-december, T1, PManager's): twelve `app_*` schemas, one Supabase admin run at a time, then runs/2026/12/<UTC time>-pmanager-check-schema.md with each run's link, result and warnings. Keeper reads it on 10 Dec. Look at app_delivery_canary's five definer-function warnings.
5. **The daily record for 3 Dec** at the first check after 00:00Z (the 01:46Z check, 02:46 Barcelona, on 4 Dec).
6. **Footer redeploys** at 13:23 Barcelona daily (trig_01TSRn53nAojw6fRgsTL8vuH): today's run is due at 13:23 (12:23Z) and had not fired at 13:08 Barcelona. If this session does not run it before the handover, the new session runs it once (rows 30 and 31, leap-second-lab and letter-ledger) after moving the routine; check footer-redeploys.md and today's Deploy runs first, so it does not run twice. Skip an app already deployed that day (no Deploy run in claude-built-apps today at 12:05Z).
7. **Monitor's list for PManager** (reports/daily/2026-12-03.md, section 6):
   - an account of the two Watchdog emails (1 Dec 03:22 and 2 Dec 17:48 Barcelona), both false alarms from GitHub starting its slots 12 to 23 hours late;
   - run records for the Studio and Picker subagent calls (1 Dec), the drill (29 Nov) and the handoff fact-check (30 Nov);
   - close the answered items: the six Heard-As items of 26 and 27 Nov, and 2026-11-23-analytics-followups;
   - save the two 30 Nov cards not saved (the takeover card at 12:29, the launch card at about 18:55);
   - the Finder's note that export.arxiv.org answered 403 on every path.
8. **Answered at 11:49Z, waiting on Keeper's next run:** StepWise's code box (inbox 2026-12-03-platform-sign-in-code-stepwise; it ships only at the owner's "deploy"); the worker test and loose labels left from #48 (inbox 2026-12-03-ci-racy-e2e-tests).
9. **Admin panels** (owner, 28 Nov; standing requirement 14): plan in projects/platform/maintenance/2026-11-28-admin-panels.md. Nothing moved since 30 Nov. One agent at a time, after the day's build.
10. **Backlog, in order:** the Netlify env tool (feat/netlify-env-addresses), then Bundle B (inbox/2026-11-20-code-review-bundles.md); MeetMe CI and registry (inbox/2026-11-21-meetme-ci-and-registry.md); light and dark for pisan-analytics, RankedVote, UpvoteMe, mult-streak, held #37, photo2pgn #9 (R2-1 fix), SRJ #24; the night-merge refusals fix proposal; Marketer's next older app, US Duty Price Sheet, after a redeploy that adds analytics (inbox/2026-11-23-marketer-older-apps.md; no record of it yet); Studio R4-1 and slice 3. The PIPELINE.md rollback line is on Monitor's proposals for Mon 7 Dec.
11. **The failed Mirror apps run** (claude-built-apps run 47099457461, 4fc967f, 12:48 Barcelona): `Authentication failed` for pisan-labs/tagging-doctor and pisan-labs/heard-as-check (the job log). Find why the push credential was refused (for example an expired MIRROR_TOKEN; not checked). A new or renewed secret is the owner's (only the owner adds GitHub secrets; T3); once fixed, re-run the failed job (`rerun-failed-jobs`) so both mirrors get #48. Record it in the ledger; it is not on any card or record yet.

## 5. Decisions and why

- **Workflow** (owner, 18 Nov; the detail is in hintwise-workflow): roles are separate from vehicles; rules change only by the owner's instruction or a pull request the owner merges; repository files name tiers, never models (the map is routines/tier-map.env); T2 decisions default to the recommendation 24 hours after their first card, T3 never; only PManager merges into deploying branches and runs production workflows.
- **Release criteria** (PIPELINE.md): APPROVE and ACCEPT on the head, CI green, at most one production deploy per app per UTC day unless the owner says yes, squash with the message written out. A backend-hub redeploy is T3 (it resets mult-streak's file store and is not rolled back under standing authorization 8). Bot Ladder's one hub release has the owner's yes.
- **Rollback** (H13, 29 Nov): in claude-built-apps a revert deploys nothing by itself; a manual Deploy builds main as it is, which can hold merged code that was never live (projects/workflow/h13-rollback-steps.md).
- **Reporting zone** (owner, 18 Nov): Los Angeles by default; Barcelona while the owner travels, until 6 January 2027.
- **Cards by email** (owner, 2 Dec): "PManager should send me an email at 7am and 7pm each day with actions waiting for me (Barcelona time for now). I may continue to monitor the session, but emails will be the main way I will get my info. My responses will still be directly in the session". To undo: "cards back to 9 and 6", "no incident email" or "no card email".
- **Next projects** (owner, 1 Dec): "Bring new project ideas, loosen the commercial demand component, fun projects are ok once again", then "Push ideas, implement 1 and 3". Loosening package A by default: a game or toy is rejected only with no sign anyone wants it; up to 2 fun ideas a run; ranking by score, validation as a tie-break; every shortlist has a fun option; the small-business target is at least a third. Undo phrases: "loosen B", "loosen C", "unloosen"; "both now"; "tps 2", "tps 3", "tps no".
- **Bot Ladder** (owner, 1 and 2 Dec): "Accepting all four" (Q2, Q5, Q6, Q7); "bl 2 yes, 2 yes to a b c," (S3-1 option 1; the hub release a, b and c); "cr7 1" and "cr9 1" (change requests at 1.17 of 1 build day; CR-8 read as within it). "bl rules" option 1 by default (the starter comment fixed in m2; `/docs` in m6); undo "bl rules 2" or "bl rules 3".
- **Rulings for Reviewer** (PManager, T1): m1 on 1 Dec 20:47Z and m2 on 2 Dec 21:48Z: Builder fixes the open major, a fresh Reviewer checks the diff once, then the release item. If that check does not approve, it goes to the owner (T2).
- **StepWise's code box** (PManager, 3 Dec 11:49Z): directed work for Keeper's next run; the shared sign-in email keeps its link for requests without `withCode` until StepWise's box is released.
- **Mirrors:** the monorepo is the source of truth; pisan-labs repositories are subtree mirrors (mirror.yml), so every push to an app folder reaches its public mirror (but the run on 4fc967f failed: section 4, item 11).
- **Netlify credits:** a push deploys only targets whose target.yml changed (plus shortcut-sprint and code-analogy-forge source).
- **Addresses:** `<app>.hintwise.org` everywhere; target.yml keeps `customDomain: <app>.pisan.me` and the runner swaps the domain. The "Set Netlify domain" workflow adds a name (DNS-only CNAME, certificate request); it is gated on owner-approval.
- **Secrets:** the 9 Nov JWT exposure is accepted: do not raise rotation again. Never rotate EMAIL_OPTOUT_SECRET or SIGN_IN_HASH_KEY. Never replace DELIVERY_CANARY_KEY.
- **Analytics:** first-party and cookieless. The Monday visit counts stay private (owner, 23 Nov): never in a public repository, a pull request or a workflow log. They stay "not read" (default of 1 Dec 08:49Z) until the owner adds SUPABASE_DB_URL for a read-only role and replies "counts db added".
- **Light and dark switch in every app** (owner, 27 Nov): no deploys of its own; apps here ship it at their next deploy; own-repository apps keep it on a branch until their next release; one batch at a time, after the day's build.
- **Admin panels** (owner, 28 Nov): "3,4,5 all yes": one admin list (platform.admins), no panel for apps without sign-in, panels ride each app's next deploy.
- **Marketer:** nobody tracks which posts went out (owner, 25 Nov).
- **The server move** (owner, 29 Nov): not now; raise it again in mid-January 2027 (one-shot trig_018Pq6TushFYiAbvXwnZVGZJ, 2027-01-15T13:37Z).
- **mychessmaster.net** is outside the roles: the owner publishes from halflife (`npm run publish-web`); halflife's AEP loop may publish main unasked; commits there are descriptive messages, pushed to main, no em dashes. A Paddle session was delegated on 28 Nov (session_01JyJzMVmMLCD5P562RRmj9g).

## 6. Tried and rejected

- A second SQL copy of the gateway cap rules: check mode reuses `decide()` instead.
- Redeploying every app on a runner edit: it ran Netlify out of credits on 2 Nov.
- A database trigger on auth.users: Supabase refuses it.
- Moving the Python backends (chatwithdigitalme, fide-lookup, udebt-api, notreptile-backend) into backend-hub: a Python hub would need more than 512 MB.
- The hourly status report: replaced on 18 Nov by the cards and Monitor's digest.
- A redirect for chessprep.hintwise.org: the owner chose a second full address ("1b", 29 Nov).
- Keeping mychessmaster.net behind Cloudflare's proxy: Netlify could not verify the name; the owner switched to DNS only.
- Cancelling run 46309750088 from the relay (3 Dec): the auto-mode permission check refused it as a destructive action. Not retried another way; it is the owner's.
- Deleting a branch from the relay (1 Dec): git push and the API both refused (403 through the proxy). The owner deletes stray branches.

## 7. Constraints and gotchas

- **Commits:** Conventional Commits (`git config core.hooksPath .git-hooks`); fetch before work and before every push; never force-push main.
- **hintwise-workflow commits:** gate each on its consistency check: `out=$(python3 .github/scripts/consistency.py 2>&1 | tail -1); case "$out" in *" 0 new"*) git push;; esac` (32 known findings, 0 new, on 3 Dec). Ledger tiers are exactly T0 to T3, with any reason at the start of the question column. Deleting an inbox item that a Stage line names needs the Stage line updated in the same commit. Never write `[skip ci]`-style tags there.
- **Times:** take every time from `date -u`; never estimate. A correction is a new record beside the old one.
- **GitHub:** use `gh api` (REST) only; the GitHub MCP tools were retired here on 30 Nov, and GraphQL and `gh pr`/`gh issue` are refused. Re-run failed jobs with `gh api -X POST repos/{owner}/{repo}/actions/runs/{run_id}/rerun-failed-jobs`; page with `per_page=100&page=N`. A `git fetch origin main` updates only main: use `git ls-remote --heads origin` for the real branch list.
- **GitHub Actions** had an Actions and webhooks outage on 2 Dec (reported 18:13Z). The Watchdog's scheduled slots have started 12 to 23 hours late since 30 Nov, and a late slot checks the wrong day.
- **The approval gate:** gated runs show "waiting" until the owner approves them in GitHub. Ask in the card with the run's link.
- **Supabase admin:** one run at a time; its logs are public, so print counts only.
- **Never print secrets or put them in workflow inputs. Never ask the owner to paste a key.**
- **Playwright here:** `require('playwright')` works; launch Chromium with no options. Headless Playwright sets `navigator.webdriver`, so analytics send nothing. The footer is a `site-footer` element with a shadow root.
- **Render deploys:** confirm "live" from the Deploy log or Render, not from the runner's health check against the old instance. Sleeping Render services (SRJ's worker, the FIDE lookup) take 30 to 90 s to answer.
- **The egress proxy** resets a TLS connection whose SNI differs from the CONNECT host; `dig` is not installed (use `https://dns.google/resolve?name=...&type=A`).
- **StepWise:** main moves only when the owner says "deploy". **MyUni:** its `npm test` needs pytest (and `CI=true`).
- **Flaky CI:** heard-as-check's and tagging-doctor's racy e2e tests turned four Bot Ladder CI runs red on 2 Dec; #48 fixed three. heard-as-check-worker's `test/ci-script.test.ts` (AC-68) can still time out. Superseded CI runs show as cancelled, which is not a failure.

## 8. How to run and verify

- **App** (its folder): `npm ci && npm run lint && npm run typecheck && npm run coverage && npm run build`.
- **Before pushing docs to main:** `node --test scripts/site-footer.test.mjs`.
- **Live footer:** `curl -s https://<app>.hintwise.org/ | grep -c data-site-footer` prints 1.
- **Footer audit:** `node scripts/footer-audit.mjs --json`.
- **Heard-As health:** `curl -s https://backend-hub-wk2e.onrender.com/heard-as-check/api/health`.
- **A routine's last run:** list_triggers shows `last_run` with its status and failure reason (USAGE_LIMIT_REACHED, for example).

## 9. Key files

- **pisan-labs/hintwise-workflow:** README.md, CHARTER.md (standing authorizations 13 and 14), PIPELINE.md; roles/*/ROLE.md; routines/README.md, routines/relay-check.md, relay-handover.md, relay-start.md, build-day.md; decisions/2026-12.md; registry/scheduled-tasks.md; projects/<slug>/ (cards, releases, reviews); inbox/ and inbox/cards/; reports/daily/; .github/workflows/needs-you-email.yml.
- **claude-built-apps:** BUILD_ROUTINE.md; docs/platform.md and docs/new-app-guide.md; accessibility-lens/deploy/ (the deploy runner, set-domain.mjs, render-domain.mjs); backend-hub/README.md; CHANGES.md, BRIEFING.md.

## 10. Background jobs

Times are Barcelona time, with UTC or Los Angeles time where the schedule uses it. Ids are in Scheduling.
- **Relay routines** (aimed at the previous session; move them at takeover): the PManager check every two hours at :46 past the even Barcelona hours (cards at the 06:46 and 18:46 checks); the handover check 13:56 (04:56 LA); the session start 14:52 (05:52 LA); footer redeploys 13:23 daily; one-shots: reporting zone ends (2027-01-05T08:37Z), the server move again (2027-01-15T13:37Z). This session's worker restarts delayed routines by up to 3.5 hours on 2 Dec.
- **Owner's routines:** Finder 10:51 (01:51 LA), build "Build an idea I choose" 11:49 (02:49 LA; Bot Ladder's days), TPT 06:37.
- **Workflow routines:** Monitor daily 08:13; Monitor weekly Mondays 07:37 (next 7 Dec, with proposals); Keeper Thursdays 08:43 (next 10 Dec); Marketer Mondays 10:23 (next 7 Dec).
- **Workflow Actions (hintwise-workflow):** Watchdog 13:17 and 22:17 (12:17 and 21:17 UTC, often hours late); Rules guard on each push to a rule file; Needs-you email on each new card in inbox/cards/; Checks.
- No background process runs in this container.

## 11. Open questions

Waiting on the owner (the newest card is inbox/cards/2026-12-03T0548Z.md, items 1 and 2):
1. **Tagging Doctor:** one signed-in run, due Fri 4 Dec, before its first post (inbox/2026-11-26-tagging-doctor-posts-ready.md). Reply "TD run done".
2. **Heard-As Check:** one signed-in check and one CI check before Mon 14 Dec (inbox/2026-11-30-heard-as-check-posts-ready.md). Reply "hac checks done", "hac signed-in only" or "hac neither".

Not yet on a card:
3. **Cancel Set Netlify domain run 46309750088** (https://github.com/pisanuw/claude-built-apps/actions/runs/46309750088), waiting at the gate since 29 Nov 22:01 (inbox/2026-12-03-keeper-set-netlify-domain-waiting.md). Auto mode refused PManager's cancel.
4. **T3, no default:** release claude-built-apps #47 and run `deploy-function app-events` (Supabase admin, gated), inbox/2026-12-03-platform-fix-analytics-mask-paths.md. The own-repository copy branches wait for #47.

Sent at 12:27Z on 3 Dec (inbox/cards/2026-12-03T1227Z-incident.md), both T2, defaulting to recommendation 1 at 17:46Z (18:46 Barcelona) on 3 Dec:
5. **"tier":** the top tier (fable in routines/tier-map.env) is refused until 7 Dec 03:00Z, a weekly limit (inbox/2026-12-03-keeper-top-tier-limit.md, urgent). Recommendation 1: top-tier work runs on the strong tier meanwhile and is recorded; approvals that touch security or data get a top-tier recheck after 7 Dec. This relay runs on the strong tier, so it is not affected.
6. **"m2":** Bot Ladder m2's fix diff check found R2.F1-1, a new loss of kept text when the sign-in email's link opens a second tab (inbox/2026-12-03-bot-ladder-m2-fix1.md). Recommendation 1: fix first, one fresh Reviewer diff check, a Manager re-check of AC-38, then the release item. Record the answer or the default in decisions/2026-12.md and on the card.

The owner's own submissions (T1, nothing defaults): Screen Reader Journeys' W3C tools-list submission on Mon 7 Dec (inbox/2026-11-30-screen-reader-journeys-posts-ready.md); Tagging Doctor's on Thu 10 Dec, after the signed-in run (inbox/2026-11-30-tagging-doctor-posts-ready.md).

Coming: Bot Ladder milestone 5's release (CR-7's migration, T3) and the owner's two clicks after it; Keeper's release items after its resumed reviews (UpvoteMe's schema move is T3; the privacy wording of the two `hintwise.*` storage keys, RP2C.1-7 and RUDC.1-4, is for the owner, per maintenance/2026-12-03.md); possibly a new mirror secret (section 4, item 11).

## Notes for the next session

### Owner's standing instructions
- **Ask first, and wait, before:** "writing production data", "deploying to production, unless I asked for the deploy", "spending money: paid API calls or services, including using an Anthropic API key", "deleting or overwriting what cannot be restored", "rotating secrets", "rewriting shared history", "publishing outside the session". Pushing to main and deleting merged branches need no separate yes.
- **Questions:** numbered, each with a recommendation, in message text; never a blocking dialog. In a live chat a question with a recommendation defaults after 15 minutes (never for the ask-first list); say what was chosen and how to undo it. Workflow T2 items default 24 hours after their first card; T3 never. Every question for the owner is an inbox item.
- **Approvals typed in another session** count when PManager read them in that session's transcript as the owner's own message; the ledger names where and when.
- **Times:** the reporting zone is Barcelona (Europe/Madrid) until 6 January 2027, then Los Angeles unless the owner names another. Label every time.
- **Reports:** no periodic status report. The check runs every two hours; with nothing to report it prints nothing, or exactly one line "HH:MM Nothing to report." The Needs you card goes at the 06:46 and 18:46 Barcelona checks when anything waits on the owner: push it to inbox/cards/<UTC time>.md (the push emails it to builder@hintwise.org, the owner's main channel), check the email run, and also send it with SendUserFile (status proactive). Incidents are cards too (inbox/cards/<UTC time>-incident.md), emailed at once. Cards are self-contained, and their text comes last in the reply. The owner still answers in the session.
- **Handovers:** at 500,000 used tokens, at 6 days, on request, or on failure, decided at the daily handover check. Archive only the previous relay session.
- **Top tier:** Screen Reader Journeys never uses the top tier. The tier map is routines/tier-map.env (the owner's file).
- **Pace:** one agent at a time, after the day's build (the light and dark rollout and the admin panels).
- **GitHub comments** only when the owner asks. Use they/them for the owner. No model names in repository files.
- **Repo rules:** CHANGES.md is append-only (`YYYY-MM-DD [type] text`). Conventional Commits, except chess-analyzer (descriptive messages, pushed to main, no em dashes in prose). Run lint and tests before committing.

### Lessons from 1 to 3 December
- Take every time from `date -u`; never estimate. On 1 Dec three times were written without reading the clock and had to be corrected.
- Before resuming a stopped build session, read the conductor's card log and the session's transcript, not only get_session's status. A second usage-limit stop of a run in one day goes to the owner. On 2 Dec the relay missed one (ledger correction of 2026-12-03T07:47Z).
- The build hit the five-hour usage limit three times in two days (1 Dec 16:15Z; 2 Dec 12:22Z and about 19:0xZ). On 3 Dec Keeper and the Finder hit it too, and were resumed only at 12:00Z, two to three hours after the stops and 1.5 hours after the 10:30Z reset, because checks delayed by worker restarts did not find them (ledger 2026-12-03T12:00Z). Check list_triggers' `last_run` for every routine at each check, and get_session for each routine's session: Keeper's `last_run` read SUCCEEDED (its first turn ended at 07:56Z) although the session stopped on the limit at 09:16Z.
- The ledger line of 2026-12-03T12:00Z says the stops were found "at about 12:50Z"; it was 12:50 Barcelona (11:50Z). A correction line beside it is due (a new record, not an edit).
- GitHub Actions had an outage on 2 Dec; runs went late, and the Watchdog's late slots sent two false alarms.
- This session's worker restarted many times (epoch 38 on 2 Dec 06:43Z, 60 on 3 Dec 11:50Z) and delayed routines by up to 3.5 hours. A fresh session does not fix the container's restarts.

### Relay parameters (session-relay skill)
| Parameter | Value |
|---|---|
| Repository | pisanuw/claude-built-apps; also pisan-labs/hintwise-workflow, pisanuw/daily-project-ideas, pisanorg/yusuf, pisan-labs/chess-tournament-director, pisan-labs/screen-reader-journeys, pisan-labs/photo2pgn, pisan-labs/visualizing-data-structures, pisanuw/upvote, pisanuw/pastemd, pisanuw/understanding-debt, pisanuw/myuni, pisanuw/meetme, pisanuw/ranked-voting, pisanuw/digitalme; read-only pisanuw/dashboards, pisanuw/chess-analyzer |
| Handoff document | HANDOFF.md (this file) |
| Routine time zone | America/Los_Angeles (the check and the footer redeploys run on Europe/Madrid) |
| Report time zone | Europe/Madrid (Barcelona) until 6 January 2027, then America/Los_Angeles by default |
| Check | `CRON_TZ=Europe/Madrid 46 0-22/2 * * *`; cards at 06:46 and 18:46 Barcelona |
| Handover check | 04:56 America/Los_Angeles |
| Session start | 05:52 America/Los_Angeles; new sessions are titled "PManager: <Mon D>" |
| Handoff marker | a commit on main titled `docs: the handoff of <D Month>` |
| Merge rule | push to main after `node --test scripts/site-footer.test.mjs` passes |

### Scheduling
- **Earlier sessions:** session_01JyJzMXY6RAmKb5w3vkqBjo ("PManager: Nov 18", depth 0, archived 20 Nov); session_01JyJzMZdo2cwHjA4hcPLrcu ("PManager: Nov 19", depth 1, archived 20 Nov); session_01JyJzMVBimGQPKqzrxuBkMX ("PManager: Nov 20", depth 2, archived 24 Nov 13:59 UTC); session_01JyJzMUrEkFwaycALEn2jxc ("PManager: Nov 24", depth 3, archived 30 Nov 11:29 UTC).
- **Previous session: session_01JyJzMZE22xXn5grfKJace9 ("PManager: Nov 30"),** lineage depth 4 of limit 8, parent session_01JyJzMUrEkFwaycALEn2jxc (archived). Created 30 Nov 11:27:30 UTC; took over 30 Nov 11:28 UTC. Handed over at the handover check of 3 Dec (this commit), on used tokens over 500,000. The next session should read depth 5 of 8.
- **Current session: session_01JyJzMVTpddYonoR2pr3PZZ ("PManager: Dec 3"),** lineage depth 5 of limit 8, parent session_01JyJzMZE22xXn5grfKJace9. Created 3 Dec 15:47:26 UTC; took over 3 Dec 15:49 UTC (16:49 Barcelona): the six relay routines were recreated aimed at it and the old ones deleted. The previous session, session_01JyJzMZE22xXn5grfKJace9, was archived at 15:50 UTC (16:50 Barcelona); it was idle.
- **Relay routines, aimed at the current session since 3 Dec 15:49 UTC:** trig_011NniuJwj1dUQwFVBX3SJ3g (PManager check, every 2 hours); trig_017XzciCfUKnEPSr18UCGY8c (Plabs handoff check); trig_01UcmjZZBoDVP9TfcUt7CkHv (Plabs daily handoff: start the next session); trig_01GKvbahp1yX9r6mqrxHn7ud (Footer redeploys); one-shot trig_017SYnpjbPKqPNQtduQHiwCi (reporting zone ends 6 Jan, 2027-01-05T08:37Z); one-shot trig_01NSP6TKgc3RCeL9taiqbhYM (server move again, 2027-01-15T13:37Z). The ids in the next list are deleted.
- **Relay routines, aimed at the previous session** (move them at takeover; ids checked with list_triggers at about 11:53Z and again at 12:03Z on 3 Dec, all six aimed at session_01JyJzMZE22xXn5grfKJace9, matching registry/scheduled-tasks.md):
  - trig_01H2EzLLjdufi9GZDwDpYCSW: "PManager check, every 2 hours", `CRON_TZ=Europe/Madrid 46 0-22/2 * * *` since 2 Dec 06:43Z (reads routines/relay-check.md; the 06:46 and 18:46 Barcelona checks write the Needs you card, emailed by pushing it to inbox/cards/);
  - trig_019rw1XMMCveZqi1pmpjsEuL: "Plabs handoff check: hand over only when due", `CRON_TZ=America/Los_Angeles 56 4 * * *` (reads routines/relay-handover.md);
  - trig_01HzUDzqtFU5XcSgnVn85xf6: "Plabs daily handoff: start the next session (create_session)", `CRON_TZ=America/Los_Angeles 52 5 * * *` (reads routines/relay-start.md);
  - trig_01TSRn53nAojw6fRgsTL8vuH: "Footer redeploys, two apps a day", `CRON_TZ=Europe/Madrid 23 13 * * *`;
  - one-shot trig_0112tWNkiF2nD8jJmxPdfF5T: "HintWise: reporting zone ends 6 Jan", 2027-01-05T08:37Z;
  - one-shot trig_018Pq6TushFYiAbvXwnZVGZJ: "HintWise: raise the server move again (mid-January)", 2027-01-15T13:37Z.
- **Leave alone** (not aimed at the relay):
  - the owner's routines: Finder trig_01NKR83ysfRfzGnpP4WyHJFk (`CRON_TZ=America/Los_Angeles 51 1 * * *`), "Build an idea I choose" trig_01BAP9nsXTtxTdpMiwk5GdXE (`CRON_TZ=America/Los_Angeles 49 2 * * *`), "TPT daily product builder" trig_013VN2RNYCwh2k3F2ZjgnK6U (`CRON_TZ=Europe/Madrid 37 6 * * *`);
  - the workflow routines: Monitor daily trig_01UYXZfnrmu5nBozbutpwJbq (`CRON_TZ=Europe/Madrid 13 8 * * *`), Monitor weekly trig_01LFVjPSBTNb6QCBKc1r37gg (`CRON_TZ=Europe/Madrid 37 7 * * 1`), Keeper trig_011fPUzUbmBx8UMYhjtwZCBH (`CRON_TZ=Europe/Madrid 43 8 * * 4`), Marketer trig_01753Q4m5drQMFdXXcnPDT5t (`CRON_TZ=Europe/Madrid 23 10 * * 1`);
  - the Elf Calculator and Elf K2-sub relay routines (pisanuw/kaggle-), aimed at their own sessions.
- **Registry:** hintwise-workflow registry/scheduled-tasks.md lists every task; update the relay rows' ids after the move.
- **Dated tasks:**
  - 3 Dec: footer redeploys 13:23 (12:23Z; not yet fired at 13:08); the handover check 13:56 (12:56Z) and the session start 14:52 (13:52Z); check that Keeper's and the Finder's resumed runs finished; the 18:46 card;
  - 4 Dec 01:46Z check: the daily record for 3 Dec;
  - Fri 4 Dec: Tagging Doctor's signed-in run is due, and its first post; Bot Ladder day 4, the backend-hub release at the earliest;
  - Mon 7 Dec: Screen Reader Journeys' W3C submission and Qualified Overtime Checker's first post (the owner's); Monitor weekly 07:37 with its proposals; the Monday counts at the 07:46Z check ("not read" unless the owner added the credential); Marketer 10:23; Bot Ladder day 7 if no day is skipped;
  - Thu 10 Dec: Tagging Doctor's W3C submission (the owner's); Keeper 08:43, which reads the check-schema record;
  - Mon 14 Dec: Heard-As Check's signed-in and CI checks are due before then; its W3C submission and post 1;
  - early January 2027: Term Puzzle Season's warm-up season, its validation test;
  - 5 Jan 2027 08:37Z: the reporting-zone reminder; from 6 January 2027 reports go back to Los Angeles time;
  - 15 Jan 2027 13:37Z: the server move again.
