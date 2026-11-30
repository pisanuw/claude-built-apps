# Handoff: get users, get noticed (PManager relay)

This is the rolling handoff for the PManager relay (the session-relay skill). Each handover rewrites it; the last section holds the owner's standing instructions, the relay parameters and Scheduling.

- **Written:** 30 November 2026, 12:17 Barcelona time (11:17 UTC).
- **By:** session_01JyJzMUrEkFwaycALEn2jxc ("PManager: Nov 24"), on the owner's request: "Do handover now" (received before 2026-11-30T11:13:40Z). At 08:46Z it had used 408,606 tokens (under 500,000; compacted on 29 Nov), and 527,704 at 11:21Z (get_session), the session 5 days old, lineage depth 3 of limit 8.
- **The session-start routine** (trig_01NpknBA6FGhae74775wcmDQ) starts the next session once the commit `docs: the handoff of 30 November` is on main. Because the owner asked for the handover now, the previous session fires that routine by hand right after this commit, so the new session does not wait for 13:52 UTC. The new session moves the six routines aimed at the previous one (Scheduling) and then archives it.

## 1. Goal

The owner's words, 2 November 2026: "Get people using these projects, advertise these projects to get customers that may want me to build similar projects for them." "One way to be noticed is for github repos to be noticed, forked and get stars."
- Customers, in order: small businesses, startups, edtech, universities (a strong preference, not absolute).
- Every app lives at `<app>.hintwise.org`.

The owner's words, 18 November 2026: "I want a more structured approach to my web app development ... help me structure it, choose what models should be used for each entity, define their boundaries and write their instructions."
- The result is the HintWise workflow in **pisan-labs/hintwise-workflow** (private), and this session is its **PManager**: roles/pmanager/ROLE.md.

## 2. Status

Times are Barcelona time (UTC+1), with UTC where a record uses it. The ledger is hintwise-workflow decisions/2026-11.md; the open questions are in its inbox/ and on the cards in inbox/cards/.

**Today (Mon 30 Nov), in flight: Heard-As Check, the rest of the build, its release and its launch.**
- The owner's words (received before 07:13:21Z): "HAC do all the rest of the build and polish, multiple days work today to release today"; then "hac hub yes" and "hac launch today" (before 07:17:42Z). Ledger 2026-11-30T07:14Z and 07:17Z; projects/heard-as-check/README.md, Directives.
- PManager fired the build routine early at 08:14 (07:14:34Z): build session **cse_01JyJzMYimPbKcbz1CdFbf4t** runs days 4 to 7 back to back. The owner answered M4's escalation in that session ("Fix and continue", about 08:04Z to 08:06Z), so the days continue in that one session.
- Done by 12:17: **M4** (intended reading, eight fault classes, CR-7) APPROVE and ACCEPT at 347e522, PR #40 (head 06305a5, base main); **M5** (veraPDF beside it, quirks, history) APPROVE at df46e2e (round 3) and ACCEPT, PR #42 (head cc27a0c, base build/heard-as-check-m4); **M6** (keep text, export and delete, API keys, the hub's CI routes) built (10:58Z) and in review: round 1 CHANGES at 2ff724f (one major, R6.1-1, and six minors; build/review-m6-r1.md, on main at 11:18Z), PR #43 (head 2ff724f, base build/heard-as-check-m5). **M7** (polish, launch review, launch files) follows.
- The scheduled 11:49 build run stood down (cse_01JyJzMVA3JmqsrDg6SshTyp, 49aaddc; ledger 2026-11-30T10:53Z).

**Live, and landed since the last handoff (24 Nov 14:05):**
- **Heard-As Check** (heard-as-check.hintwise.org): m1 released 27 Nov (the page, sign-in, schema); **m2** (the capture mount in backend-hub) released 29 Nov 18:14 as 7a8653e, hub live 18:19 (Render dep-dc65ra95efls73ak6fn0), `/heard-as-check/api/health` 200 with `capture: true`, `payloadVersion: 1`; **m3** (transcript, three recorded examples) released 29 Nov 18:28 as c533586, page live 18:29. Records: projects/heard-as-check/releases/m1.md to m3.md.
- **Tagging Doctor** launched 26 Nov (after the fix #25 for AC-53); Marketer's campaign drafted; its post 1 waits on the owner's signed-in run (card item 4).
- **Screen Reader Journeys** launched 25 Nov; #18 to #23 released; worker stays on Render's free plan (owner, 29 Nov).
- **RankedVote** at ranked-voting.hintwise.org on the shared Supabase project (released 28 Nov; the owner's signed-in check "rv works", 29 Nov).
- **mychessmaster.net** (pisanuw/chess-analyzer, outside the roles; the owner publishes from halflife):
  - Paddle checkout live; sales open since 29 Nov ("Mychessmaster sales open, redeployed and checked");
  - Cloudflare now "DNS only" (the owner's switch, seen 29 Nov 21:55);
  - **chessprep.hintwise.org** is a second full address: its own certificate, Google sign-in, legal pages naming both, Paddle approved (29 Nov). It is Netlify's primary domain (owner "1 yes"); www.mychessmaster.net is to be removed by the owner ("2 yes", card item 1).
- **photo2pgn:** the payments panel released 29 Nov 01:48 (e474fb9); the owner's first grant worked.
- **The rollback drill (H13)** ran on Diagram Layout Engine on 29 Nov: rollback in 3 min 10 s (hintwise-workflow runs/2026-11-29T1736Z-incident-drill-diagram-layout-engine.md).
- **Light and dark switch:** on main for 64 apps in claude-built-apps (batches 1 to 8, the last merged as 1975ac1); each app ships it at its next deploy, footer redeploys included. Own-repository batches A (draft PRs) and B (pushed branches, no PRs) approved; each waits for its app's next release.
- **Footer redeploys:** 24 of the 60 done (rows 1 to 23 and 36; projects/platform/footer-redeploys.md), two a day at 13:23.
- Also: PasteMD, UpvoteMe, Chess TD, MyUni, photo2pgn and udebt follow-up releases on 26 Nov; the Finder widened (25 Nov); ads.txt (26 Nov); the dashboards sync on one token (27 Nov).

## 3. Current state

- **Commits:** claude-built-apps origin/main eb3aee7 before this handoff commit; hintwise-workflow main at the handoff (see its log); pisan-labs/screen-reader-journeys b63348c; pisan-labs/photo2pgn e474fb9; pisanuw/chess-analyzer f002f51 (halflife pushes data and ops commits there hourly).
- **Open pull requests:**
  - claude-built-apps **#40** (M4, head 06305a5, base main), **#42** (M5, head cc27a0c, base build/heard-as-check-m4), **#43** (M6, head 2ff724f, base build/heard-as-check-m5), M7's to come; all for today's combined release.
  - claude-built-apps **#37** draft, `feat/theme-switch-held` (HOLD, light and dark for shortcut-sprint and code-analogy-forge; they deploy on any source change).
  - Light and dark, own repositories, drafts until each app's release: screen-reader-journeys #24, photo2pgn #9 (needs its R2-1 fix and an update), pastemd #7, understanding-debt #3.
- **Branches not merged** (pushed): the four above; batch B `feat/theme-switch` at chess-tournament-director 5719d2c, visualizing-data-structures 70b1c0f (on `next`), meetme ce377d8, myuni f9e1844; claude-built-apps feat/netlify-env-addresses (ecb5f15, the Netlify env tool, not reviewed); claude-built-apps backup-b3-before-rebuild (585bba5, a superseded copy of batch 3, pushed at this handoff so nothing is local only); chess-analyzer chessprep-host (0788452, rebased onto main as b684d32a, with the legal-pages commit e391bd7f after it; its delete failed).
- **Sessions:** the Heard-As build session cse_01JyJzMYimPbKcbz1CdFbf4t (working); the Paddle session session_01JyJzMVmMLCD5P562RRmj9g (idle; delegated, do not archive).
- **Clean:** nothing uncommitted in this session's checkouts.

## 4. Next step

**First:** the takeover prompt's steps (move the routines, record the takeover, a short card, archive session_01JyJzMUrEkFwaycALEn2jxc once you have started work). Re-check each item against git before starting it.

1. **Done 30 Nov 18:52 Barcelona:** Heard-As Check released (31cadff, page and hub once, Deploy run 46473830249) and launched (live acceptance PASS, hintwise-workflow db627b8; Marketer fired; card to market). Left: the portfolio entry in pisanorg/yusuf (add_repo refused here; owner asked), Netlify analytics (owner), check 10 gapMs on Render (needs RENDER_API_KEY). The plan as it was: **Heard-As Check: release and launch today** (owner's directive; inbox/2026-11-30-heard-as-check-release-today.md, -release-m4.md, -release-m5.md, and M6's and M7's items when filed). Watch cse_01JyJzMYimPbKcbz1CdFbf4t (get_session; list_events with kinds assistant and result). When day 7 ends:
   - Check the release criteria for each milestone (APPROVE and ACCEPT on its head, CI green, no migration without its yes).
   - **One page deploy and one hub deploy** (the owner's "release today" and "hac hub yes"). A squash merge into main that changes a `deploy/target.yml` starts a Deploy run, so four merges into main would be four page deploys. A way that gives one: merge the stack from the top into the branch under it (M7's PR into build/heard-as-check-m6, then #43 into m5, #42 into m4), which deploys nothing, check that build/heard-as-check-m4's tree equals M7's approved tree, let CI run, then squash-merge #40 into main once, with `[skip netlify] [skip render]` in the title and the message written out. Check which targets that one Deploy run deploys: if `backend-hub/deploy/target.yml` is not in the diff, run Deploy by hand with `targets: backend-hub` (mult-streak's stored scores reset; Tagging Doctor answers "busy" for about 6 s at the hub's start).
   - Live checks: the page (200, footer, the examples signed out); the hub (`/heard-as-check/api/health` 200, `capture: true`, the payloadVersion the page expects; `/api/health`, `/mult-streak/`, `/tagging-doctor/api/health` as before).
   - Then a fresh Manager checks it live (PIPELINE.md, Release criteria, Live acceptance: "Live" in acceptance/launch.md), and PManager launches (PIPELINE.md, Launch: mirror files, catalog row and PROJECTS.md, implemented.json, the Studio entry and image, the portfolio entry), moves the card to `market`, and fires the Marketer routine (trig_01753Q4m5drQMFdXXcnPDT5t) with `heard-as-check`.
   - If the day runs short: the plan's cut orders by change request (M4: AC-46, then AC-44; M6: AC-61). The owner prefers cuts to missing the release.
2. **Cards at 08:46Z and 16:46Z.** Today's 16:46Z card adds: the next project (inbox/2026-11-30-next-project.md, T2, the Picker's four options: three projects, or validate first; its 24 hours start at its first card); Marketer's Posts ready for Screen Reader Journeys and Tagging Doctor (W3C tools-list submissions, 7 and 10 Dec, the owner's to submit). Carry the five items of the 08:46Z card (inbox/cards/2026-11-30T0846Z.md) that are still open.
3. **The daily record** at the first check after 00:00Z (runs/YYYY/MM/<time>-pmanager.json), for 30 Nov.
4. **Footer redeploys** at 13:23 Barcelona time daily (trig_01TSRn53nAojw6fRgsTL8vuH): skip an app already deployed that day.
5. **Admin panels** (owner, 28 Nov: an admin panel in every app, at least who signed in; standing requirement 14): plan in projects/platform/maintenance/2026-11-28-admin-panels.md: the shared sign-in record and admin list first (a platform migration and function deploy: the owner's release item), then docs/new-app-guide.md's section, a pilot, batches. After the day's build, one agent at a time.
6. **Backlog, in order:** the Netlify env tool (feat/netlify-env-addresses), then Bundle B (inbox/2026-11-20-code-review-bundles.md); MeetMe CI and its older light contrast; light and dark for Studio, pisan-analytics, RankedVote, UpvoteMe, mult-streak, held #37, photo2pgn #9 (R2-1 fix), SRJ #24; the night-merge refusals fix proposal; a PIPELINE.md rollback-line proposal for Monitor (from the drill: a revert needs a manual Deploy; "CI green" means the rollback commit's run).

## 5. Decisions and why

- **Workflow** (owner, 18 Nov; the detail is in hintwise-workflow): roles are separate from vehicles; rules change only by the owner's instruction or a pull request the owner merges; repository files name tiers, never models (the map is routines/tier-map.env); T2 decisions default to the recommendation 24 hours after their first card, T3 never; only PManager merges into deploying branches and runs production workflows.
- **Release criteria** (PIPELINE.md): APPROVE and ACCEPT on the head, CI green, at most one production deploy per app per UTC day unless the owner says yes, squash with the message written out. A backend-hub redeploy is T3 (it resets mult-streak's file store and is not rolled back under standing authorization 8).
- **Rollback** (H13, 29 Nov): in claude-built-apps a revert deploys nothing by itself; a manual Deploy builds main as it is, which can hold merged code that was never live (projects/workflow/h13-rollback-steps.md).
- **Reporting zone** (owner, 18 Nov): Los Angeles by default; Barcelona while the owner travels, until 6 January 2027.
- **Mirrors:** the monorepo is the source of truth; pisan-labs repositories are subtree mirrors (mirror.yml), so every push to an app folder reaches its public mirror.
- **Netlify credits:** a push deploys only targets whose target.yml changed (plus shortcut-sprint and code-analogy-forge source).
- **Addresses:** `<app>.hintwise.org` everywhere; target.yml keeps `customDomain: <app>.pisan.me` and the runner swaps the domain. The "Set Netlify domain" workflow adds a name (DNS-only CNAME, certificate request); it is gated on owner-approval.
- **Secrets:** the 9 Nov JWT exposure is accepted: do not raise rotation again. Never rotate EMAIL_OPTOUT_SECRET or SIGN_IN_HASH_KEY. Never replace DELIVERY_CANARY_KEY.
- **Analytics:** first-party and cookieless. The Monday visit counts stay private (owner, 23 Nov): never in a public repository, a pull request or a workflow log. This session had no shared-database credential, so the 30 Nov counts are "not read" (inbox/2026-11-30-pmanager-counts-credential.md asks the owner for one).
- **Light and dark switch in every app** (owner, 27 Nov): no deploys of its own; apps here ship it at their next deploy; own-repository apps keep it on a branch until their next release; one batch at a time, after the day's build.
- **Admin panels** (owner, 28 Nov): see section 4 item 5; "3,4,5 all yes": one admin list (platform.admins), no panel for apps without sign-in, panels ride each app's next deploy.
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
- Keeping mychessmaster.net behind Cloudflare's proxy: Netlify could not verify the name, which held back chessprep.hintwise.org's certificate; the owner switched to DNS only.

## 7. Constraints and gotchas

- **Commits:** Conventional Commits (`git config core.hooksPath .git-hooks`); fetch before work and before every push; never force-push main.
- **hintwise-workflow commits:** gate each on its consistency check: `out=$(python3 .github/scripts/consistency.py 2>&1 | tail -1); case "$out" in *" 0 new"*) git push;; esac` (32 known findings on 30 Nov). Ledger tiers are exactly T0 to T3, with any reason at the start of the question column. Deleting an inbox item that a Stage line names needs the Stage line updated in the same commit. Never write `[skip ci]`-style tags there.
- **Times:** take every time from `date -u`; never estimate. A correction is a new record beside the old one.
- **GitHub:** the GitHub MCP tools were retired here on 30 Nov; use `gh api` (REST) only. GraphQL and `gh pr`/`gh issue` are refused. Re-run failed jobs with `gh api -X POST repos/{owner}/{repo}/actions/runs/{run_id}/rerun-failed-jobs`; page with `per_page=100&page=N`.
- **The approval gate:** gated runs show "waiting" until the owner approves them in GitHub. Ask in the card with the run's link.
- **Supabase admin:** one run at a time; its logs are public, so print counts only.
- **Never print secrets or put them in workflow inputs. Never ask the owner to paste a key.**
- **Playwright here:** `require('playwright')` works; launch Chromium with no options. Headless Playwright sets `navigator.webdriver`, so analytics send nothing. The footer is a `site-footer` element with a shadow root.
- **Render deploys:** confirm "live" from the Deploy log or Render, not from the runner's health check against the old instance.
- **The egress proxy** resets a TLS connection whose SNI differs from the CONNECT host, so an origin certificate cannot be read with `--connect-to`; `dig` is not installed (use DNS over HTTPS: `https://dns.google/resolve?name=...&type=A`).
- **StepWise:** main moves only when the owner says "deploy". **MyUni:** its `npm test` needs pytest, which this container has (pytest 9.1.1, checked 30 Nov).
- **Superseded CI runs** show as cancelled, which is not a failure.

## 8. How to run and verify

- **App** (its folder): `npm ci && npm run lint && npm run typecheck && npm run coverage && npm run build`.
- **Before pushing docs to main:** `node --test scripts/site-footer.test.mjs`.
- **Live footer:** `curl -s https://<app>.hintwise.org/ | grep -c data-site-footer` prints 1.
- **Footer audit:** `node scripts/footer-audit.mjs --json`.
- **Heard-As health:** `curl -s https://backend-hub-wk2e.onrender.com/heard-as-check/api/health`.

## 9. Key files

- **pisan-labs/hintwise-workflow:** README.md, CHARTER.md, PIPELINE.md; roles/*/ROLE.md; routines/README.md, routines/relay-check.md, relay-handover.md, relay-start.md, build-day.md; decisions/2026-11.md; registry/scheduled-tasks.md; projects/<slug>/ (cards, releases, reviews); inbox/ and inbox/cards/.
- **claude-built-apps:** BUILD_ROUTINE.md; docs/platform.md and docs/new-app-guide.md; accessibility-lens/deploy/ (the deploy runner, set-domain.mjs, render-domain.mjs); backend-hub/README.md; CHANGES.md, BRIEFING.md.

## 10. Background jobs

Times are Barcelona time, with UTC or Los Angeles time where the schedule uses it. Ids are in Scheduling.
- **Relay routines** (aimed at the previous session; move them at takeover): PManager check every two hours at :46 of even UTC hours (cards at the 08:46Z and 16:46Z checks); handover check 13:56 (04:56 LA); session start 14:52 (05:52 LA); footer redeploys 13:23 daily; one-shots: reporting zone ends (2027-01-05T08:37Z), the server move again (2027-01-15T13:37Z).
- **Owner's routines:** Finder 10:51 (01:51 LA), build "Build an idea I choose" 11:49 (02:49 LA; tomorrow's run is day 1 of the next project only if one is picked), TPT 06:37.
- **Workflow routines:** Monitor daily 08:13; Monitor weekly Mondays 07:37; Keeper Thursdays 08:43 (next 3 Dec: the Screen Reader Journeys admin page item); Marketer Mondays 10:23.
- **Workflow Actions (hintwise-workflow):** Watchdog 13:17 and 22:17 (12:17 and 21:17 UTC, often late); Rules guard on each push to a rule file.
- No background process runs in this container.

## 11. Open questions

Waiting on the owner (the 08:46Z card, inbox/cards/2026-11-30T0846Z.md):
1. **www.mychessmaster.net:** remove it in Netlify and delete its Cloudflare record (the owner's "2 yes"; inbox/2026-11-29-chess-netlify-dns-verification.md closes when it is gone).
2. **The Monday counts' database credential** (T2; default "not read" at 2026-12-01T08:49Z): inbox/2026-11-30-pmanager-counts-credential.md.
3. **Dashboard:** revoke the hand-made Netlify token "pisan-analytics sync".
4. **Tagging Doctor:** one signed-in run before Fri 4 Dec (inbox/2026-11-26-tagging-doctor-posts-ready.md).
5. **UpvoteMe:** post the leak review's details on its pull request? (T3; recommendation no.)

New since that card: the next project (T2, inbox/2026-11-30-next-project.md); Posts ready for Screen Reader Journeys and Tagging Doctor (T1, the owner's submissions).

## Notes for the next session

### Owner's standing instructions
- **Ask first, and wait, before:** "writing production data", "deploying to production, unless I asked for the deploy", "spending money: paid API calls or services, including using an Anthropic API key", "deleting or overwriting what cannot be restored", "rotating secrets", "rewriting shared history", "publishing outside the session". Pushing to main and deleting merged branches need no separate yes.
- **Questions:** numbered, each with a recommendation, in message text; never a blocking dialog. In a live chat a question with a recommendation defaults after 15 minutes (never for the ask-first list); say what was chosen and how to undo it. Workflow T2 items default 24 hours after their first card; T3 never. Every question for the owner is an inbox item.
- **Approvals typed in another session** count when PManager read them in that session's transcript as the owner's own message; the ledger names where and when (the M4 "Fix and continue" of 30 Nov is one).
- **Times:** the reporting zone is Barcelona (Europe/Madrid) until 6 January 2027, then Los Angeles unless the owner names another. Label every time.
- **Reports:** no periodic status report. The check runs every two hours; with nothing to report it prints nothing, or exactly one line "HH:MM Nothing to report." Cards at the 08:46Z and 16:46Z checks when anything waits on the owner (scratchpad needs-you.md, sent with SendUserFile, status proactive, a copy saved to inbox/cards/), and at once for an incident. Cards are self-contained, and their text comes last in the reply.
- **Handovers:** at 500,000 used tokens, at 6 days, on request, or on failure, decided at the daily handover check. Archive only the previous relay session.
- **Top tier:** Screen Reader Journeys never uses the top tier. The tier map is routines/tier-map.env (the owner's file).
- **Pace:** one agent at a time, after the day's build (the light and dark rollout and the admin panels).
- **GitHub comments** only when the owner asks. Use they/them for the owner. No model names in repository files.
- **Repo rules:** CHANGES.md is append-only (`YYYY-MM-DD [type] text`). Conventional Commits, except chess-analyzer (descriptive messages, pushed to main, no em dashes in prose). Run lint and tests before committing.

### Relay parameters (session-relay skill)
| Parameter | Value |
|---|---|
| Repository | pisanuw/claude-built-apps; also pisan-labs/hintwise-workflow, pisanuw/daily-project-ideas, pisanorg/yusuf, pisan-labs/chess-tournament-director, pisan-labs/screen-reader-journeys, pisan-labs/photo2pgn, pisan-labs/visualizing-data-structures, pisanuw/upvote, pisanuw/pastemd, pisanuw/understanding-debt, pisanuw/myuni, pisanuw/meetme, pisanuw/ranked-voting, pisanuw/digitalme; read-only pisanuw/dashboards, pisanuw/chess-analyzer |
| Handoff document | HANDOFF.md (this file) |
| Routine time zone | America/Los_Angeles |
| Report time zone | Europe/Madrid (Barcelona) until 6 January 2027, then America/Los_Angeles by default |
| Handover check | 04:56 America/Los_Angeles |
| Session start | 05:52 America/Los_Angeles; new sessions are titled "PManager: <Mon D>" |
| Handoff marker | a commit on main titled `docs: the handoff of <D Month>` |
| Merge rule | push to main after `node --test scripts/site-footer.test.mjs` passes |

### Scheduling
- **Earlier sessions:** session_01JyJzMXY6RAmKb5w3vkqBjo ("PManager: Nov 18", depth 0, archived 20 Nov); session_01JyJzMZdo2cwHjA4hcPLrcu ("PManager: Nov 19", depth 1, archived 20 Nov); session_01JyJzMVBimGQPKqzrxuBkMX ("PManager: Nov 20", depth 2, archived 24 Nov 13:59 UTC).
- **Previous session: session_01JyJzMUrEkFwaycALEn2jxc ("PManager: Nov 24"),** lineage depth 3 of limit 8, parent session_01JyJzMVBimGQPKqzrxuBkMX. Created 24 Nov 13:55:33 UTC; took over 24 Nov 13:58 UTC. Handed over on the owner's request on 30 Nov (this commit). The next session should read depth 4 of 8.
- **Current session: session_01JyJzMZE22xXn5grfKJace9 ("PManager: Nov 30"),** lineage depth 4 of limit 8, parent session_01JyJzMUrEkFwaycALEn2jxc. Created 30 Nov 11:27:30 UTC; took over 30 Nov 11:28 UTC (12:28 Barcelona time). Previous session session_01JyJzMUrEkFwaycALEn2jxc archived at 11:29 UTC on 30 Nov (12:29 Barcelona time; its status_bucket was completed).
- **Relay routines, aimed at the current session** (moved at 11:28 UTC on 30 Nov; the old ids were deleted):
  - trig_01H2EzLLjdufi9GZDwDpYCSW: "PManager check, every 2 hours", `46 */2 * * *` (reads routines/relay-check.md; was trig_01KPgQhAmBk9U8onEojqtAvV);
  - trig_019rw1XMMCveZqi1pmpjsEuL: "Plabs handoff check: hand over only when due", `CRON_TZ=America/Los_Angeles 56 4 * * *` (reads routines/relay-handover.md; was trig_01X1iMAtW8Umux4NBCsKU2VR);
  - trig_01HzUDzqtFU5XcSgnVn85xf6: "Plabs daily handoff: start the next session (create_session)", `CRON_TZ=America/Los_Angeles 52 5 * * *` (reads routines/relay-start.md; was trig_01NpknBA6FGhae74775wcmDQ);
  - trig_01TSRn53nAojw6fRgsTL8vuH: "Footer redeploys, two apps a day", `CRON_TZ=Europe/Madrid 23 13 * * *` (was trig_01Hzq63DmueoXD1MRbWRSnRu);
  - one-shot trig_0112tWNkiF2nD8jJmxPdfF5T: "HintWise: reporting zone ends 6 Jan", 2027-01-05T08:37Z (was trig_01RahqrV68MH2xGVZ5jFpTxz);
  - one-shot trig_018Pq6TushFYiAbvXwnZVGZJ: "HintWise: raise the server move again (mid-January)", 2027-01-15T13:37Z (was trig_01L1HLmv8N1nHrBqdSC4uEgi).
- **Leave alone** (not aimed at the relay):
  - the owner's routines: Finder trig_01NKR83ysfRfzGnpP4WyHJFk (`CRON_TZ=America/Los_Angeles 51 1 * * *`), "Build an idea I choose" trig_01BAP9nsXTtxTdpMiwk5GdXE (`CRON_TZ=America/Los_Angeles 49 2 * * *`), "TPT daily product builder" trig_013VN2RNYCwh2k3F2ZjgnK6U (`CRON_TZ=Europe/Madrid 37 6 * * *`);
  - the workflow routines: Monitor daily trig_01UYXZfnrmu5nBozbutpwJbq (`CRON_TZ=Europe/Madrid 13 8 * * *`), Monitor weekly trig_01LFVjPSBTNb6QCBKc1r37gg (`CRON_TZ=Europe/Madrid 37 7 * * 1`), Keeper trig_011fPUzUbmBx8UMYhjtwZCBH (`CRON_TZ=Europe/Madrid 43 8 * * 4`), Marketer trig_01753Q4m5drQMFdXXcnPDT5t (`CRON_TZ=Europe/Madrid 23 10 * * 1`);
  - the Elf Calculator routines (pisanuw/kaggle-), aimed at other sessions: on session_01JyJzMXd83GZFsRCE3yzJfd trig_01FGAfgQ4nD4SvYRxXRXpnS7 (status report), trig_01QFPCXEq23Ju8p4vyp3nvaB (handoff check), trig_01GzRBXfduuJt68gkPhK9xtA (session start); on session_01JyJzMVcEQRApRut7WmybDM (K2-sub) trig_015WdPtsyte5MeDhTnTQVm1b (status report), trig_01N1asFPobiASciLkYse4GB9 (handoff check), trig_01ERaTeYJ9xmxaf1WbCNjYLP (session start). Also two switched-off "Elf basins" relay routines on session_01JyJzMZKgr6GQbDKJdLDZZT (trig_01WBBWcJbyN5cvb2pDCLG3eN session start, trig_017ABSBTUqGHbFPAenba6wyR handoff check), seen 30 Nov.
- **Registry:** hintwise-workflow registry/scheduled-tasks.md lists every task; update the relay rows' ids after the move.
- **Dated tasks:**
  - 30 Nov, today: Heard-As Check's combined release and launch (section 4 item 1); the 16:46Z card;
  - 1 Dec 08:49Z: the counts-credential item's default ("not read");
  - 1 Dec 00:46Z check: the daily record for 30 Nov;
  - 3 Dec 07:43Z: Keeper's weekly run (the Screen Reader Journeys admin page);
  - 4 Dec: Tagging Doctor's signed-in run is due before then;
  - 7 Dec and 10 Dec: the W3C tools-list submissions for Screen Reader Journeys and Tagging Doctor (the owner's);
  - 5 Jan 2027 08:37Z: the reporting-zone reminder; from 6 January 2027 reports go back to Los Angeles time;
  - 15 Jan 2027 13:37Z: the server move again.
