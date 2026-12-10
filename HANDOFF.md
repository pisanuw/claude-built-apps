# Handoff: get users, get noticed (PManager relay)

This is the rolling handoff for the PManager relay (the session-relay skill). Each handover rewrites it; the last section holds the owner's standing instructions, the relay parameters and Scheduling.

- **Written:** 10 December 2026, drafted from the repositories at 13:55 to 14:15 Barcelona time (12:55 to 13:15 UTC), then fact-checked by a subagent.
- **By:** session_01JyJzMWtWTxjcvyK8VFFZoT ("PManager: Dec 4"), for the handover check of 10 December (12:56Z). Condition (1) holds: 535,199 used tokens at 12:56Z (get_session; 500,150 at 05:47Z), over the owner's 500,000 mark. Condition (2) nearly: the session was created 2026-12-04T13:52:49Z. Lineage depth 6 of limit 8, so the next session is depth 7.
- **The session-start routine** (trig_0161NyhxLds1crRpKmy9v2mm, 05:52 Los Angeles, 14:52 Barcelona, 13:52Z) starts the next session once the commit `docs: the handoff of 10 December` is on main. The new session moves the six routines aimed at this one (Scheduling) and then archives it.

## 1. Goal

The owner's words, 2 November 2026: "Get people using these projects, advertise these projects to get customers that may want me to build similar projects for them." "One way to be noticed is for github repos to be noticed, forked and get stars."
- Customers, in order: small businesses, startups, edtech, universities (a strong preference, not absolute). Since 1 December the small-business target is at least a third of new projects, and fun projects are welcome again (section 5).
- Every app lives at `<app>.hintwise.org`. The ideas site (Studio) lives at https://hintwise.org since 6 December; studio.hintwise.org 301s there.

The owner's words, 18 November 2026: "I want a more structured approach to my web app development ... help me structure it, choose what models should be used for each entity, define their boundaries and write their instructions."
- The result is the HintWise workflow in **pisan-labs/hintwise-workflow** (private), and this session is its **PManager**: roles/pmanager/ROLE.md.

## 2. Status

Times are Barcelona time (UTC+1), with UTC where a record uses it. The ledger is hintwise-workflow decisions/2026-12.md; the open questions are in its inbox/ and on the cards in inbox/cards/ (the newest sent card is inbox/cards/2026-12-10T0547Z.md, "Needs you (Thu 10 Dec, 06:46 Barcelona)").

**Today (Thu 10 Dec), in flight**
- **Bot Ladder is live and launching.** Milestone 7, with the five sample bots the owner asked for ("It ladder should have at least 5 sample programs so users can see examples", 9 Dec), was released at 01:06 (00:06Z): PR #60, squash 94e6a5d, `[skip render]`, Deploy 48436653661, live check passed (releases/m7.md). A fresh Manager's live acceptance and the launch review ended READY TO LAUNCH at 01:41 (00:41Z; acceptance/launch.md). Both public ladders have played rounds since the owner's two clicks ("Runner authorized", "Round done", "human bots have ran a round", 9 Dec). The Stage line is `launch (waiting, ...)`. Launch step 1 is on main with #60: the mirror files, the catalog row and the PROJECTS.md write-up (ledger 01:49Z). **Waiting on the owner:** the merge of pisanuw/daily-project-ideas PR #11 (section 11, item 1). The auto-mode permission check refused this session's push and merge to that repository's main; do not retry. When the owner says "11 merged": fire the Marketer routine (trig_01753Q4m5drQMFdXXcnPDT5t) with the text `bot-ladder` and move the card to `market`.
- **Keeper's weekly run** (session_01JyJzMX4sZwaJeCkQDuiejH, started 07:43Z) stopped on the five-hour usage limit: its subagents at about 09:11Z, the session's turn at 09:38Z (reset 12:10Z). Keeper's record says it resumed all seven subagents at 13:02Z (maintenance/2026-12-10.md, line 3); PManager's restart message (CHARTER.md standing authorization 13) reached it at about 13:03Z. It has opened claude-built-apps PRs #61 to #77 and StepWise PR #8, and filed 12 release items (inbox/2026-12-10-*); the rest were still in review (maintenance/2026-12-10.md, "Issues and what happened"). #65's CI shows one failed job (heard-as-check-worker) on 286be61; its release item names it (e64008c). #68 has a new head, 3cbfcad (13:02Z), CI running.
- **The Finder and the build routine** both failed at start today on the usage limit (09:51Z and 10:49Z). PManager restarted both at 12:59Z (ledger 12:59Z, d3e32fe): the Finder in cse_01JyJzMZdyCLAn9zE5eUecG8, the build routine in cse_01JyJzMXmT6LUBCNWkeR7aae. The build run ended at 13:01Z with no build work: Bot Ladder is at `launch`, and brick-by-constraint (already picked) starts only once Bot Ladder moves to `market`; the day count stays at 11 of 11 (projects/bot-ladder/runs/2026-12-10T1301Z-conductor.json, 9ad8915). So #11's merge also unblocks the next build. The Finder was still working at 13:05Z.
- **Footer redeploys:** rows 45 and 46 (repo-weight-map, reverse-minesweeper-studio) ran today, run 48545226519, both current (24c26f3). Next are rows 47 and 48 (schema-storyteller, sound-sketchpad) on 11 Dec; 14 apps remain.

**Since the last handoff (4 Dec 13:00 Barcelona)**
- **Takeover** on 4 Dec 14:53 to 14:55 (13:53 to 13:55Z): routines moved, the previous session archived at 13:55Z.
- **Bot Ladder:** m3a and m3b were merged with `[skip render]`. m4 (PR #52, squash 2122710, 8 Dec 08:32Z) was the one backend-hub release: Deploy 48020483710 (hub live 08:36Z) and mult-streak-edge in Deploy 48021202459. It shipped PR #53 (the backend-hub handler fix, R-HC.1-1, merged 7 Dec as 19a58ba with `[skip render]`; the owner's "hub fix with m4") and PManager's platform follow-ups #55 (6eb53d1, 08:20Z) (releases/m4.md). m5 (PR #56, CR-7's migrations 0002 to 0004, on the owner's "m5 yes") on 8 Dec 17:47Z, squash ef88c69, Deploy 48122526872. m6a and m6b together (PR #58, with #59 fast-forwarded into it) on 9 Dec 00:15Z, squash 93fd67c, Deploy 48194371181. m7 (above). Change requests CR-13 to CR-32 were answered by the owner or by default (ledger).
- **The owner's standing rule on usage-limit stops** (8 Dec): "When usage limit stops finder, builder, reviewer or any of the other roles, restarting them should be the fault instruction. Record it" ("fault" read as "default"). CHARTER.md standing authorization 13 was widened (60b5d01) and routines/build-day.md, "Calling a role", says the same.
- **claude-built-apps #57** (check-schema counts column-level grants) merged 8 Dec, squash ed8d2eb, before m5. Its follow-ups RCSC.1-2 and RCSC.1-3 are inbox 2026-12-08-platform-check-schema-followups (T1, PManager's to rule; Keeper waits on it).
- **UpvoteMe's schema move** ran 4 to 6 Dec on the owner's "upvote move yes" (and "upvote warn 1" for the pre-check's WARN): migrate.sql 4 Dec 19:32Z, pisanuw/upvote #12 merged 5 Dec 19:06Z, the final post-check passed 6 Dec 06:05Z.
- **Studio moved to https://hintwise.org** on 6 Dec (daily-project-ideas #6; the owner's option A). Google still picks https://studio.hintwise.org/ as canonical for the home page (the owner, 10 Dec). PManager advised Request indexing, a sitemap resubmit, and #63 (section 11, item 3).
- **MIRROR_TOKEN** renewed by the owner on 4 Dec (ledger 22:00Z); Mirror apps passes again.
- **Footer redeploys:** rows 34 to 46 done (projects/platform/footer-redeploys.md).
- **Daily records** for 4 to 9 Dec are in runs/2026/12/ (the last, 2026-12-10T0148Z-pmanager.json for 9 Dec).
- **Answered in chat, no workflow change:** chess-peeps.hintwise.org redirecting in the owner's Chrome was a cached permanent redirect (clearing the cache fixed it); sign-in persistence (PasteMD 7 days fixed; the shared Supabase apps until sign-out, unless a dashboard session timebox is set, which is not verified).

## 3. Current state

- **Commits (13:10Z):** claude-built-apps origin/main 94e6a5d; hintwise-workflow origin/main e64008c (Keeper's and the conductor's commits after PManager's d3e32fe); daily-project-ideas origin/main 49a0c63.
- **Open pull requests, claude-built-apps:**
  - **#61 to #77**, Keeper's run of 10 Dec (fix/* branches). 10 of the 17 have a release item in inbox/2026-12-10-* naming its PR, lane and tier; two more items are not claude-built-apps PRs (the daily-project-ideas tax topic, and UpvoteMe's follow-ups on pisanuw/upvote `fix/upvoteme-followups-2`, no PR yet). #61 UpvoteMe ops SQL removal; #62 platform old-studio link (T1, `[skip netlify]`); #63 platform sign-in email link (T3, with redeploys of sign-in-link and auth-email-hook); #64 accessibility-lens; #65 popup-check (one failed check run); #66 health-page-tracker-watch; #67 consent-leak-watch; #68 donation-receipts (High); #69 qualified-overtime-checker; #70 delivery-canary; #71 misrepresentation-preflight; #72 cron-cartographer; #73 cache-miss-theater; #74 bombe-bench; #75 letter-ledger; #76 game-palette-inspector; #77 platform sign-in template.
  - **#37** draft, `feat/theme-switch-held` (HOLD, light and dark for shortcut-sprint and code-analogy-forge; they deploy on any source change).
- **Open pull requests elsewhere:**
  - pisan-labs/hintwise-workflow #21 to #25: Monitor's proposals (rule files; the owner merges them).
  - pisanuw/daily-project-ideas #11: Bot Ladder's launch entry (PManager's, the owner merges).
  - pisan-labs/visualizing-data-structures #8 (`fix/stepwise-sign-in-code`, Keeper's, opened 13:06Z; StepWise's code box).
  - pisanuw/pastemd #7 (draft, light and dark); pisanuw/dsa-instructor #569 (draft, not this workflow's).
- **Branches not merged, claude-built-apps** (`git ls-remote`, 13:00Z; every branch not in main's history):
  - work: Keeper's 17 fix branches above; `feat/theme-switch-held` (#37); `feat/netlify-env-addresses` (ecb5f15, the Netlify env tool, in progress, not reviewed); `launch/screen-reader-journeys` (not re-checked today).
  - released by squash, no work beyond main (each tip is a merged PR's head): every `build/bot-ladder*` branch (m2 to m7 and their fix and CR branches), `fix/platform-check-schema-columns` (#57), `fix/platform-analytics-mask-paths` (#47), `fix/backend-hub-handler-catch` (#53), `fix/platform-hub-followups` (#55), `fix/platform-favicon-encode` (#51), `fix/footer-hintwise-link` (#54), `feat/ranked-voting-shared-supabase` (#26), `drill/h13-diagram-layout-engine` (#41), the eight `feat/theme-switch-batch-*` (#28 to #36), `fix/platform-gateway-check` (#8), `fix/platform-gateway-streaming` (#7), `feat/platform-theme-switch` (#27), the Heard-As stack `build/heard-as-check*` and the Tagging Doctor stack `build/tagging-doctor*`.
  - older: `backup-b3-before-rebuild` (a superseded copy of light and dark batch 3), `claude/magical-cray-8vo07d`, `feat/account-deletion`, `feat/email-footer-optout`.
- **Branches not merged, elsewhere:** hintwise-workflow `claude/gifted-cannon-883cr9`, `pmanager/checks-baseline-2026-11-26`, `pmanager/revert-baseline-2026-12-03` (#20, closed unmerged on the owner's "5dec18:46 yes all" and "Baseline 1") and Monitor's five `claude/upbeat-bell-tfeolj-*`. StepWise's `fix/stepwise-indexing` was merged into `next` as #6 (449b42f, 7 Dec) and deleted; `next` is one log commit ahead of main, and main moves only on the owner's "deploy". Others as in the handoff of 4 Dec; not re-checked today.
- **Sessions:** the relay (this one); Keeper session_01JyJzMX4sZwaJeCkQDuiejH (restarted ~13:03Z); the Finder cse_01JyJzMZdyCLAn9zE5eUecG8 (fired 12:59Z, working); the build routine's run cse_01JyJzMXmT6LUBCNWkeR7aae (fired 12:59Z, done 13:01Z, no work due); Bot Ladder's conductor: take its session id from the newest run record, projects/bot-ladder/runs/*-conductor.json (now 2026-12-10T1301Z, cse_01JyJzMXmT6LUBCNWkeR7aae; the m7 build days ran in session_01JyJzMWZf9Y1516uMqTRVpU; never cse_01JyJzMYFDgi77hxr7Yw5AKZ, day 7's session, where messages were misrouted on 8 Dec); the Paddle session session_01JyJzMVmMLCD5P562RRmj9g (delegated, do not archive).
- **Local-only branches in this container** (claude-built-apps `pr57`, pastemd `fix/paste-md-upload-ios`, daily-project-ideas `fix/studio-favicon-file` and `review-pr5`, hintwise-workflow `pmanager/revert-baseline-2026-12-03`) are all on GitHub or superseded by merged PRs (#57, #9, #10, #5); nothing is unpushed.

## 4. Next step

**First:** the takeover prompt's steps (move the routines, record the takeover, a short card, archive session_01JyJzMWtWTxjcvyK8VFFZoT once you have started work). Re-check each item against git and the session records before starting it.

1. **Check the restarted runs** (Keeper and the Finder; the build run is done): get_session for each, and list_triggers' `last_run` for every routine at every check. A second usage-limit stop is restarted again after the reset (CHARTER.md 13); say so on the next card.
2. **Bot Ladder's launch** (inbox 2026-12-09-bot-ladder-launch; PIPELINE.md, Launch): on "11 merged", fire the Marketer with `bot-ladder`, move the card to `market`, close the launch item. On "portfolio pr", add_repo pisanorg/yusuf (push) and open a PR to aiprojects.md from hintwise-workflow projects/bot-ladder/marketing/portfolio-entry.md; on "portfolio skip", close that part.
3. **Keeper's release items of 10 Dec** (inbox/2026-12-10-*; 12 items, plus PRs #64, #67, #68, #72, #75, #76 and #77 and StepWise #8 still in review when it stopped): release only when each item's criteria hold on the head (APPROVE, CI green, the lane's tier). At most one production deploy per app per UTC day (none of Keeper's apps is in the footer queue's remaining rows 47 to 60).
   - **Added by Keeper after this handoff's commit (13:12Z to 13:44Z):** release items for donation-receipts (#68, round 3 APPROVE), the sign-in template recheck (#77, photo2pgn, udebt), PasteMD's follow-ups and consent-leak-watch (#67); a decision item on accessibility-lens' scan cost; and two escalations to PManager after third review rounds, accessibility-lens #64 and letter-ledger #75 (inbox/2026-12-10-*-escalation.md). Rule the escalations first. T3 items (each app change the release item marks T3, #63, the tax topic in daily-project-ideas, UpvoteMe's followups) wait for the owner's yes on a card. #62 is T1 with no deploy. #61 is T1 (`[skip netlify] [skip render]`).
4. **The 18:46 Barcelona card** (17:46Z) today: push it to inbox/cards/<UTC time>.md, check its Needs-you email run, SendUserFile it, end with the "yes all" line carrying the card's own time. It carries: #11 and the portfolio (unless answered), "63 yes", Keeper's T3 release items, the restarts of today, the owner's actions (section 11).
5. **The daily record for 10 Dec** at the first check after 00:00Z (the 01:46Z check on 11 Dec).
6. **Footer redeploys** at 13:23 Barcelona daily (trig_01U3DpufniDxDCUeW1Xea6q8): rows 47 and 48 on 11 Dec. Skip an app already deployed that day.
7. **Top-tier rechecks after 2026-12-14T03:00Z** (the owner's default of 2026-12-03T17:47Z; inbox 2026-12-08-top-tier-limit): Bot Ladder m5's migrations, admin functions and grants; #57; and every approval of Keeper's 10 Dec run that touches security or data (#63, #77, UpvoteMe, PasteMD, photo2pgn and udebt sign-in).
8. **Rule on inbox 2026-12-08-platform-check-schema-followups** (T1, PManager's): whether Keeper takes check-schema's RCSC.1-2 and RCSC.1-3. Keeper is waiting on it (maintenance/2026-12-10.md, section 4).
9. **Optional, offered to the owner today:** "netlify redirect pr": hintwise.netlify.app serves a 200 duplicate of hintwise.org (its canonical tag is right); a redirect PR in daily-project-ideas. Not asked for yet.
10. **Then brick-by-constraint** (its card at `picked`): the build routine starts it on the first run after Bot Ladder reaches `market`; then term-puzzle-season.
11. **Backlog, in order:** admin panels (projects/platform/maintenance/2026-11-28-admin-panels.md); the Netlify env tool (feat/netlify-env-addresses), then Bundle B; MeetMe CI and registry; light and dark for the remaining apps; Marketer's next older app (US Duty Price Sheet); Studio R4-1 and slice 3.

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
- **The server move** (owner, 29 Nov): not now; raise it again in mid-January 2027 (one-shot trig_01K5cC8jLAzzzkqfMNfmP565, 2027-01-15T13:37Z).
- **mychessmaster.net** is outside the roles (the owner publishes from halflife). A Paddle session was delegated on 28 Nov.
- **NVDA:** "No work on n da or windows machine" (owner, 4 Dec). Do not raise it again.

## 6. Tried and rejected

- A second SQL copy of the gateway cap rules: check mode reuses `decide()` instead.
- Redeploying every app on a runner edit: it ran Netlify out of credits on 2 Nov.
- A database trigger on auth.users: Supabase refuses it.
- Moving the Python backends into backend-hub: a Python hub would need more than 512 MB.
- The hourly status report: replaced on 18 Nov by the cards and Monitor's digest.
- Pushing or merging to pisanuw/daily-project-ideas main from the relay (9 and 10 Dec): the auto-mode permission check refused both. Not retried another way; the owner merges.
- Deleting a branch from the relay: git push and the API both refused (403 through the proxy). The owner deletes stray branches.
- Running several Supabase admin dispatches at once: the workflow's concurrency group cancels all but one. Run them one at a time.

## 7. Constraints and gotchas

- **Commits:** Conventional Commits (`git config core.hooksPath .git-hooks`); fetch before work and before every push; never force-push main. Push with `git push origin HEAD:main` and check `git status -sb` shows `main` first.
- **hintwise-workflow commits:** gate each on its consistency check: `out=$(python3 .github/scripts/consistency.py 2>&1 | tail -1); case "$out" in *" 0 new"*) git push;; esac` (47 known findings, 0 new, at 13:00Z on 10 Dec). Ledger tiers are exactly T0 to T3, with any reason in the basis column ("T3 (the owner's instruction)" fails the check). A rule-file change needs a ledger line in the same push (the Rules guard). Deleting an inbox item that a Stage line names needs the Stage line updated in the same commit.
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
  - the session start 14:52 (05:52 LA);
  - footer redeploys 13:23 daily;
  - one-shots: reporting zone ends (2027-01-05T08:37Z), the server move again (2027-01-15T13:37Z).
- **Owner's routines:** Finder 10:51 (01:51 LA); build "Build an idea I choose" 11:49 (02:49 LA); TPT 06:37.
- **Workflow routines:** Monitor daily 08:13; Monitor weekly Mondays 07:37 (next 14 Dec); Keeper Thursdays 08:43 (next 17 Dec); Marketer Mondays 10:23 (next 14 Dec).
- **Workflow Actions (hintwise-workflow):** Watchdog 13:17 and 22:17 (often late); Rules guard on each push to a rule file; Needs-you email on each new card in inbox/cards/; Marketing email; Weekly email; Checks.
- **Running now:** Keeper's session (restarted) and the Finder's restarted run. No subagent of this session is running after this commit.

## 11. Open questions

Waiting on the owner. The newest card is inbox/cards/2026-12-10T0547Z.md; nothing on it defaults (both decisions publish outside the session).
1. **Merge daily-project-ideas PR #11** (Bot Ladder implemented, its Studio entry and image). Reply "11 merged". Then the Marketer and `market`.
2. **Bot Ladder's portfolio entry** in pisanorg/yusuf aiprojects.md: "portfolio pr" (recommended) or "portfolio skip".
3. **"63 yes"** (asked in this session on 10 Dec, T3, no default): release claude-built-apps #63 (the sign-in emails' "More apps" link to hintwise.org instead of studio.hintwise.org) and redeploy the sign-in-link and auth-email-hook functions. It helps Google settle the canonical on hintwise.org.
4. **Keeper's T3 release items of 10 Dec** (inbox/2026-12-10-*), not yet on a card: put them on the 18:46 card once their reviews are done.
5. **Owner actions** (nothing defaults):
   - Tagging Doctor: one signed-in run ("TD run done"); its W3C tools-list entry is due today, Thu 10 Dec, after the run.
   - Heard-As Check: one signed-in check and one CI check before Mon 14 Dec, plus one Typst-made PDF through the live checker ("hac checks done", "hac signed-in only" or "hac neither").
   - Visit counts: SUPABASE_DB_URL for a read-only role, then "counts db added".
   - Optional: "render ok" (backend-hub memory steady since 8 Dec 09:36) and "netlify ok" (mult-streak-edge's `digest` function listed, every 15 minutes).
   - Google Search Console for hintwise.org: Request indexing and resubmit the sitemap (advised 10 Dec; no reply needed).
6. **Monitor's rule proposals** hintwise-workflow #21 to #25: the owner merges or closes them.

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

### Lessons from 4 to 10 December
- Take the conductor's session id from its newest run record before messaging it (8 Dec misroute).
- Build a merge sha from `gh api .../pulls/N --jq .head.sha`, never by joining strings (8 Dec, a 409 on #58).
- Ledger tier fields are exactly T0 to T3; reasons go in the basis column.
- Run Supabase admin dispatches one at a time; parallel dispatches cancel each other.
- A subagent's record note must not say "verbatim" when a path was changed.
- Read list_triggers' `last_run` for every routine at every check, and get_session for a run that "succeeded" but may have stopped later on the limit (Keeper, 10 Dec: SUCCEEDED at 07:59Z, stopped 09:38Z).
- The auto-mode permission check refuses pushes and merges to daily-project-ideas main from this session; ask the owner to merge instead of retrying.
- Live-check every release with a Playwright script that collects CSP violations and looks inside the footer's shadow root.

### Relay parameters (session-relay skill)
| Parameter | Value |
|---|---|
| Repository | pisanuw/claude-built-apps; also pisan-labs/hintwise-workflow, pisanuw/daily-project-ideas, pisanuw/upvote, pisanuw/pastemd, pisanuw/dsa-instructor, pisan-labs/visualizing-data-structures (in this session); added when needed: pisan-labs/let-me-claude-that-for-you (Let Me Claude That, option B; joined 10 Dec, not renamed), pisanorg/yusuf, pisan-labs/chess-tournament-director, pisan-labs/screen-reader-journeys, pisan-labs/photo2pgn, pisanuw/understanding-debt, pisanuw/myuni, pisanuw/meetme, pisanuw/ranked-voting, pisanuw/digitalme; read-only pisanuw/dashboards, pisanuw/chess-analyzer |
| Handoff document | HANDOFF.md (this file) |
| Routine time zone | America/Los_Angeles (the check and the footer redeploys run on Europe/Madrid) |
| Report time zone | Europe/Madrid (Barcelona) until 6 January 2027, then America/Los_Angeles by default |
| Check | `CRON_TZ=Europe/Madrid 46 0-22/2 * * *`; cards at 06:46 and 18:46 Barcelona |
| Handover check | 04:56 America/Los_Angeles |
| Session start | 05:52 America/Los_Angeles; new sessions are titled "PManager: <Mon D>" |
| Handoff marker | a commit on main titled `docs: the handoff of <D Month>` |
| Merge rule | push to main after `node --test scripts/site-footer.test.mjs` passes |

### Scheduling
- **Earlier sessions:** session_01JyJzMXY6RAmKb5w3vkqBjo ("PManager: Nov 18", depth 0, archived 20 Nov); session_01JyJzMZdo2cwHjA4hcPLrcu ("PManager: Nov 19", depth 1, archived 20 Nov); session_01JyJzMVBimGQPKqzrxuBkMX ("PManager: Nov 20", depth 2, archived 24 Nov 13:59 UTC); session_01JyJzMUrEkFwaycALEn2jxc ("PManager: Nov 24", depth 3, archived 30 Nov 11:29 UTC); session_01JyJzMZE22xXn5grfKJace9 ("PManager: Nov 30", depth 4, archived 3 Dec 15:50 UTC); session_01JyJzMVTpddYonoR2pr3PZZ ("PManager: Dec 3", depth 5, archived 4 Dec 13:55 UTC).
- **Previous session (writing this): session_01JyJzMWtWTxjcvyK8VFFZoT ("PManager: Dec 4"),** lineage depth 6 of limit 8, parent session_01JyJzMVTpddYonoR2pr3PZZ (archived). Created 4 Dec 13:52:49 UTC; took over 4 Dec 13:54 UTC. Handed over at the handover check of 10 Dec (this commit), on used tokens over 500,000. The next session should read depth 7 of 8; after it, one more handover fits (depth 8), and the one after that needs the owner to start a session by hand.
- **Current session: session_01JyJzMY6Ub4Sub4pfK5MBTW ("PManager: Dec 10"),** lineage depth 7 of limit 8 (get_session), parent session_01JyJzMWtWTxjcvyK8VFFZoT. Created 10 Dec 13:52:48 UTC; took over 10 Dec 13:53 UTC (14:53 Barcelona). The next handover fits (depth 8); the one after that needs the owner to start a session by hand.
- **Relay routines, aimed at the current session since 10 Dec 13:53 UTC** (the old ids, deleted at the takeover, in brackets):
  - trig_01HntF3jdDPQRuwzDgkpNcK4 (was trig_01PfgkR8TUoDeFMiEFzWEzru): the check every 2 hours;
  - trig_015d3oYD4pb45wXn1B5AboH5 (was trig_01LXjvqP93nsXhJGKGxeDsQa): the handover check;
  - trig_014hQ2bqxpoX9i4tuN7Xjxco (was trig_0161NyhxLds1crRpKmy9v2mm): the session start;
  - trig_01A4XtYuULdFuBBYVAL6g9Ax (was trig_01U3DpufniDxDCUeW1Xea6q8): footer redeploys;
  - one-shot trig_013HwjFEth7LjzXe437ysp4V (was trig_01Pg3D9aY3FDKfHVcD5UwJQf): reporting zone ends, 2027-01-05T08:37Z;
  - one-shot trig_01FemPPtQCkXENtf5QDgJ6yj (was trig_01K5cC8jLAzzzkqfMNfmP565): the server move again, 2027-01-15T13:37Z.
- **Previous session archived:** session_01JyJzMWtWTxjcvyK8VFFZoT, 10 Dec 13:54 UTC (14:54 Barcelona), after the routines were moved.
- **Relay routines, as they were until the takeover of 10 Dec (old ids, all deleted)** (move them at takeover; recreate each aimed at the new session with the same name, cron and prompt, then delete the old one; registry/scheduled-tasks.md lists the same ids):
  - trig_01PfgkR8TUoDeFMiEFzWEzru: "PManager check, every 2 hours", `CRON_TZ=Europe/Madrid 46 0-22/2 * * *` (reads routines/relay-check.md);
  - trig_01LXjvqP93nsXhJGKGxeDsQa: "Plabs handoff check: hand over only when due", `CRON_TZ=America/Los_Angeles 56 4 * * *` (reads routines/relay-handover.md);
  - trig_0161NyhxLds1crRpKmy9v2mm: "Plabs daily handoff: start the next session (create_session)", `CRON_TZ=America/Los_Angeles 52 5 * * *` (reads routines/relay-start.md);
  - trig_01U3DpufniDxDCUeW1Xea6q8: "Footer redeploys, two apps a day", `CRON_TZ=Europe/Madrid 23 13 * * *`;
  - one-shot trig_01Pg3D9aY3FDKfHVcD5UwJQf: "HintWise: reporting zone ends 6 Jan", 2027-01-05T08:37Z;
  - one-shot trig_01K5cC8jLAzzzkqfMNfmP565: "HintWise: raise the server move again (mid-January)", 2027-01-15T13:37Z.
- **Leave alone** (not aimed at the relay):
  - the owner's routines: Finder trig_01NKR83ysfRfzGnpP4WyHJFk (`CRON_TZ=America/Los_Angeles 51 1 * * *`), "Build an idea I choose" trig_01BAP9nsXTtxTdpMiwk5GdXE (`CRON_TZ=America/Los_Angeles 49 2 * * *`), "TPT daily product builder" trig_013VN2RNYCwh2k3F2ZjgnK6U (`CRON_TZ=Europe/Madrid 37 6 * * *`);
  - the workflow routines: Monitor daily trig_01UYXZfnrmu5nBozbutpwJbq (`CRON_TZ=Europe/Madrid 13 8 * * *`), Monitor weekly trig_01LFVjPSBTNb6QCBKc1r37gg (`CRON_TZ=Europe/Madrid 37 7 * * 1`), Keeper trig_011fPUzUbmBx8UMYhjtwZCBH (`CRON_TZ=Europe/Madrid 43 8 * * 4`), Marketer trig_01753Q4m5drQMFdXXcnPDT5t (`CRON_TZ=Europe/Madrid 23 10 * * 1`);
  - the Elf Calculator relay routines (pisanuw/kaggle-), aimed at their own session (session_01JyJzMUqETzUMhdZ5xFWUZx).
- **Registry:** hintwise-workflow registry/scheduled-tasks.md lists every task; update the relay rows' ids after the move.
- **Dated tasks:**
  - 10 Dec: the 18:46 card (17:46Z); Tagging Doctor's W3C entry (the owner's, after the signed-in run);
  - 11 Dec 01:46Z check: the daily record for 10 Dec; 12:23Z footer redeploys rows 47 and 48;
  - Mon 14 Dec: the top tier's reset at 03:00Z, then the top-tier rechecks (section 4, item 7); Heard-As Check's checks due before then; Monitor weekly 07:37; the Monday counts at the 07:46Z check ("not read" unless the owner added the credential); Marketer 10:23;
  - Tue 15 Dec: Screen Reader Journeys' A11Y Project pull request (the owner's);
  - Thu 17 Dec: Keeper 08:43;
  - Mon 21 Dec: Heard-As Check's awesome-typst pull request (the owner's);
  - early January 2027: Term Puzzle Season's warm-up season;
  - 5 Jan 2027 08:37Z: the reporting-zone reminder; from 6 January 2027 reports go back to Los Angeles time;
  - 15 Jan 2027 13:37Z: the server move again.
