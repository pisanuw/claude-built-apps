# Handoff: get users, get noticed (PManager relay)

This is the rolling handoff for the PManager relay (the session-relay skill). Each handover rewrites it; the last section holds the owner's standing instructions, the relay parameters and Scheduling.

- **Written:** 16 December 2026, drafted from the repositories at 13:57 to 14:10 Barcelona time (12:57 to 13:10 UTC).
- **By:** session_01JyJzMVdbFrTxFDPCwUtzz1 ("PManager"), for the handover check of 16 December (12:56Z). Condition (1) holds: 560,451 used tokens at 12:56Z (get_session), over the owner's 500,000 mark. Lineage depth 0 of limit 8, so the next session is depth 1 and routine handovers keep working.
- **The session-start routine** (trig_01GjoAoMDmLUSAnzKwNvxXS4, 05:52 Los Angeles, 14:52 Barcelona, 13:52Z) starts the next session once the commit `docs: the handoff of 16 December` is on main. The new session moves the five relay routines aimed at this one (Scheduling) and then archives it.

## 1. Goal

The owner's words, 2 November 2026: "Get people using these projects, advertise these projects to get customers that may want me to build similar projects for them." "One way to be noticed is for github repos to be noticed, forked and get stars."
- Customers, in order: small businesses, startups, edtech, universities (a strong preference, not absolute). Since 1 December the small-business target is at least a third of new projects, and fun projects are welcome again.
- Every app lives at `<app>.hintwise.org`. The ideas site (Studio) is https://hintwise.org; studio.hintwise.org 301s there.

The owner's words, 18 November 2026: "I want a more structured approach to my web app development ... help me structure it, choose what models should be used for each entity, define their boundaries and write their instructions."
- The result is the HintWise workflow in **pisan-labs/hintwise-workflow** (private), and this session is its **PManager**: roles/pmanager/ROLE.md.

## 2. Status

Times are Barcelona time (UTC+1), with UTC where a record uses it. The ledger is hintwise-workflow decisions/2026-12.md; open questions are in its inbox/ and on the cards in inbox/cards/ (the newest sent card is inbox/cards/2026-12-16T0546Z.md, 06:46 Wed 16 Dec; email run success). The daily record for 15 Dec is runs/2026/12/2026-12-16T0147Z-pmanager.json.

**Today (Wed 16 Dec), in flight**
- **AI for Professors** (pisan-labs/ai-for-professors, public; a free course for teachers; plan and card in hintwise-workflow projects/ai-for-professors/). Live at **https://ai-for-professors.hintwise.org/** (Netlify site `ai-for-professors`, imported by the owner; deploy previews on; https://ai-for-professors.netlify.app/* 301s to hintwise.org; security headers and a hash-based CSP; the owner approved Set Netlify domain run 49790724603). Merged today, each after a fresh Reviewer: #1 (all 20 modules, 39f53d6), #2 (Netlify ignore command), #4 (security headers), #5, #6, #7 (course CLAUDE.md: examples through the claude command-line tool, never an API key), #8 (netlify.app redirect), #3 (expansion slice: module 22, small projects, Run it here, gallery with thumbs up; three top-tier rounds; 77d3d0f), #9 (source pass, module 18 stays draft; b94b654), #11 (thinking disabled on gateway calls; migration 0002).
  - **Backend (login, gallery, HintWise key):** claude-built-apps #92 (b17dd0d: `ai-for-professors` in EXTERNAL_APP_LABELS, `ai-for-professors/supabase/migrations/0001_gallery.sql` byte for byte, sha256 0eb9fb4e..., `platform/supabase/ops/ai-for-professors-llm-caps.sql`) and #93 (6600aff: 0002 byte for byte, sha256 9f25a274...; caps doubled on the owner's "Double daily allowance for Ai-fir-professors": 20 calls a person a day, 60 a week, claude-haiku-5-5 only, max_tokens 1024, $2/$10/$20). The owner approved and ran sign-in-link 49798239105 and delete-account 49798256989 (both success) and `migrate ai-for-professors` run 49801626833 (success 13:01Z: 0001 and 0002 applied, hashes 0eb9fb4ea292 and 9f25a2743fde; the earlier 49798274737 was cancelled because it predated 0002). **Waiting at the owner's gate: `expose-schema app_ai_for_professors`, run 49802809322** (dispatched 13:02Z). Then, one at a time: `check-schema app_ai_for_professors` (read-only; two expected warnings: share_log and blocked_links have RLS and no policy by design), `sql platform/supabase/ops/ai-for-professors-llm-caps.sql` (gate; it enables the app, so run it last and check the printed row). Then tell the expansion session to flip `src/lib/backend.json` "live": true in a pull request; review it; merge; live-check sign-in, the gallery and Run it here on the HintWise key.
  - **The expansion session** session_01JyJzMVr8aLb1zPfYp4reLR (started by this session at the owner's request: "Start a separate session for this work below: I want lots of concrete examples ... Create an area where logged in users can share their claude artifacts publicly ... thumbs up ... List their names"). It opens pull requests only; PManager reviews and merges. In flight there: **#10** (clean runs of the claude tool: reworked to an allowlist environment, named auth path, a prompt-token bound, head e328df0 (pushed 13:00Z; a256ebf was the head before it); the first review was CHANGES with four majors; re-review it together with the re-runs PR) and **the re-runs PR** (all 54 worked examples re-run clean, stacked on #10, expected about 15:00 Barcelona; question 31 defaulted to "re-run all"). Why: a `claude -p` child inside a cloud session inherited the session's context (the owner's email and the attribution reminder); no committed file holds the email (checked every branch); roles/pmanager/KNOWLEDGE.md has the lesson.
  - **Open in the expansion session (the owner answers there):** questions 27 to 30, and the module-3 choice (10 calls is about three clicks; now 20 calls, about six).
- **Term Puzzle Season, day 5** (conductor routine "Build an idea I choose"). m3 released 00:10Z (d748b80, migration 0002 applied, purge live, so the deletion promise is kept before 21 Dec). m4 (the library) is **claude-built-apps #91** (`build/term-puzzle-season`, 5aa0bca), Stage `code review m4`. Release when its item comes (one deploy a day: m3 deployed 16 Dec UTC, so m4 not before 17 Dec 00:00Z).
- **Keeper, Thu 17 Dec 08:43:** directed work waiting: projects/platform/maintenance/2026-12-14-from-the-rechecks.md (the gateway app-only switch for Let Me Claude That, privacy wording in four apps), 2026-12-12-actions-latest-versions.md, 2026-12-13-check-google-state-referrer.md, projects/brick-by-constraint/maintenance/2026-12-16-flaky-e2e-ac80b.md, #72 (cron-cartographer); the registry row for AI for Professors (registry/ is Keeper's).

**Since the last handoff (12 Dec)**
- **Takeover** 12 Dec 15:56Z by hand (depth 0, a fresh lineage); routines moved; session_01JyJzMY6Ub4Sub4pfK5MBTW archived 16:36Z; "PManager: Dec 12" (session_01JyJzMYKAZtg3eqoTqBsQfi) archived 14 Dec on the owner's word.
- **Top-tier rechecks of 14 Dec** (the top tier came back 03:00Z): every approval given without it from 8 to 14 Dec that touches security or data CONFIRMED; released #77, photo2pgn #14, understanding-debt #6, pastemd #11, accessibility-lens #64 (after TR-AL-1), StepWise main to 9774654 on the owner's "deploy".
- **Term Puzzle Season** m2 (15 Dec 00:08Z, 40a4918) and m3 (16 Dec 00:10Z) released; the owner's "tps limit 3" (no answer-limit table).
- **Sitemaps** (the owner: "Create more extensive site maps", "1 done, site maps all"): #89 (per-app robots.txt and sitemap.xml), daily-project-ideas #15 (Studio sitemap, 173 addresses), batch redeploy of 70 Netlify apps.
- **Owner's "14dec06:46 yes all"** (baseline, gateway app-only switch, privacy wording); Monitor PRs #21 to #25 and #27 to #31 merged by the owner (from #28 the two-hourly check runs watchdog.py and consistency.py itself at the first checks after 12:17Z and 21:17Z); the Watchdog's broken merge fixed (957108d7); baselines of 14 and 16 Dec on the owner's word ("Add the three corrected terms").
- **Screen Reader Journeys' footer** linked studio.hintwise.org: pisan-labs/screen-reader-journeys #25 (45560fd).
- **Usage-limit restarts:** Monitor daily (14 Dec), Monitor weekly W50 (15 Dec), TPS conductor (15 Dec).
- **pisanorg/yusuf #4** (Brick's portfolio entry) was merged by the owner on 13 Dec; this session can read pisanorg/yusuf.

## 3. Current state

- **Commits (13:05Z):** claude-built-apps origin/main 6600aff; hintwise-workflow origin/main 8872290; ai-for-professors origin/main b94b654. Nothing unpushed: the only local commits not on a remote branch are already merged by squash (ai-for-professors `afp-pr1`, `claude/netlify-ignore-docs-only`; screen-reader-journeys `fix/screen-reader-journeys-footer-link`).
- **Open pull requests:** claude-built-apps #91 (TPS m4), #72 (cron-cartographer, Keeper's 17 Dec), #37 (draft, HOLD); ai-for-professors #10 (clean runs, head e328df0, with the re-runs PR to come); hintwise-workflow #33 (the course session's card-log line, a record: merge or close); pastemd #7 and screen-reader-journeys #24 (drafts, theme switch).
- **Open inbox items needing PManager:** 2026-12-16-ai-for-professors-backend and -gateway-caps (order above; the caps rest on the owner's "19-26 yes", read in the expansion session's transcript at 2026-12-16T11:20:12Z, plus "Double daily allowance"); 2026-12-16-ai-for-professors-netlify (the registry row for Keeper remains); 2026-12-16-ai-for-professors-setup (steps 3 to 5); 2026-12-14-pmanager-gateway-app-only and -privacy-wording (Keeper, 17 Dec).
- **Sessions:** the relay (this one); the AI for Professors expansion session session_01JyJzMVr8aLb1zPfYp4reLR (running; messages to it with send_message); TPS's conductor (session id from its newest run record); the Paddle session session_01JyJzMVmMLCD5P562RRmj9g (delegated, do not archive).

## 4. Next step

**First:** the takeover prompt's steps (move the five relay routines, record the takeover, archive session_01JyJzMVdbFrTxFDPCwUtzz1 once you have started work). Re-check each item against git and the session records before starting it.

1. **AI for Professors backend:** migrate is done (run 49801626833). When the owner approves expose-schema run 49802809322, check its log, then dispatch `check-schema app_ai_for_professors`, then the caps SQL, each from main and one at a time (the approval gate holds a waiting run without blocking others; once approved they run one by one). Then the live flag pull request from the expansion session, a review, the merge, and a live check of sign-in (Google and the emailed code), the gallery (share, thumbs up, report, remove) and Run it here on the HintWise key. Record each in the ledger and the AfP card.
2. **AI for Professors #10 and the re-runs PR:** one review of both (#10's four majors: allowlist env, recorded auth path, token bound, test on clean, auth, canary, raw; and every new transcript's raw usage under the bound). Merge #10 and the re-runs together; the 44 transcripts on main fail #10's new test until then.
3. **The 18:46 Barcelona card** (17:46Z) today if anything waits: the owner's actions (section 11), the AfP approvals not yet given.
4. **Term Puzzle Season m4** (#91): release when its item comes and the criteria hold, not before 17 Dec 00:00Z.
5. **The daily record for 16 Dec** at the first check after 00:00Z.
6. **Keeper, Thu 17 Dec:** make sure its run picks up the directed work in section 2.
7. **hintwise-workflow #33:** a record from the course session (one card-log line); merge it or close it if superseded.
8. **Backlog, in order:** Let Me Claude That's launch after Keeper's gateway switch (RAP.F1, RAP.F2, RLM.2-2); admin panels (projects/platform/maintenance/2026-11-28-admin-panels.md); AI for Professors' footer and analytics (hw-events.js; the CSP needs FOOTER_STYLE_CSP and the analytics host); the Netlify env tool; MeetMe CI and registry; light and dark for the remaining apps; chessprep root cause.

## 5. Decisions and why

- **Workflow** (owner, 18 Nov; the detail is in hintwise-workflow): roles are separate from vehicles; rules change only by the owner's instruction or a pull request the owner merges; repository files name tiers, never models (the map is routines/tier-map.env; the course AI for Professors in its own repository is an exception); T2 decisions default to the recommendation 24 hours after their first card, T3 never; only PManager merges into deploying branches and runs production workflows.
- **Usage-limit stops** (owner, 8 Dec; CHARTER.md 13): every role's stop is restarted after every reset by whoever started it, without asking; the next card lists the restarts.
- **Release criteria** (PIPELINE.md): APPROVE and ACCEPT on the head, CI green, at most one production deploy per app per UTC day unless the owner says yes, squash with the full sha pinned. A backend-hub redeploy is T3.
- **Top-tier trial** (Monitor's #30, merged 15 Dec): the top tier is rationed for reviews; work touching a person's data gets a top-tier review before release.
- **Reporting zone** (owner): Barcelona until 6 January 2027, then Los Angeles.
- **Cards by email** (owner, 2 Dec): cards at 06:46 and 18:46 Barcelona, pushed to inbox/cards/ (emailed to builder@hintwise.org) and sent with SendUserFile. "yes all" (owner, 4 Dec) takes every numbered decision on a card at its recommendation, never owner-only actions.
- **AI for Professors:** Netlify side taken over by PManager (T1, option 1); the address on the owner's question 8 ("7-8 yes"); the expansion in its own session (the owner's words above); Claude on the HintWise key only through the gateway with the caps the owner set; examples run through the claude command-line tool, never an API key, never invented.
- **Term Puzzle Season:** "tps limit 3" (no migration 0003; the gap goes in acceptance/launch.md).
- **Secrets:** the 9 Nov JWT exposure is accepted: do not raise rotation again. Never rotate EMAIL_OPTOUT_SECRET or SIGN_IN_HASH_KEY. Never replace DELIVERY_CANARY_KEY.
- **Analytics:** first-party and cookieless. The Monday visit counts stay private; "not read" until the owner adds SUPABASE_DB_URL for a read-only role.
- **Let Me Claude That:** "let's keep let-me-claude-that as-is , no request sent to netlify" (owner, 11 Dec); its launch waits for Keeper's gateway app-only switch (owner's "14dec06:46 yes all").
- **The server move** (owner, 29 Nov): raise it again mid-January 2027 (one-shot routine).
- **NVDA:** "No work on n da or windows machine" (owner, 4 Dec). Do not raise it again.

## 6. Tried and rejected

- Redeploying every app on a runner edit: it ran Netlify out of credits on 2 Nov (the AfP site now has an ignore command for documentation-only pushes).
- Pushing or merging to pisanuw/daily-project-ideas main from the relay: refused; the owner merges.
- Deleting a branch from the relay: refused through the proxy.
- A `claude -p` child run with only --system-prompt and --safe-mode as a "clean" run: it inherits the cloud session's context (16 Dec).
- Netlify secret scanning trips on key-shaped test strings; list only the public anon key in SECRETS_SCAN_SMART_DETECTION_OMIT_VALUES, never turn scanning off (AfP #3).

## 7. Constraints and gotchas

- **Commits:** Conventional Commits (`git config core.hooksPath .git-hooks`); fetch before work and before every push; never force-push main. A branch whose PR was squash-merged can be restarted from main with `--force-with-lease` (only merged history on it).
- **hintwise-workflow commits:** run `python3 .github/scripts/consistency.py` on a clone fetched with `--depth=3000`; it must say "0 new" (68 known at 13:00Z on 16 Dec, plus the one new finding in Open question 4). A rule-file change needs its table ledger line in the same commit. An inbox item's `raised:` must not be after the commit that adds it (write it from `date -u`). Run-record outcomes: done, draft, approve, revise, changes, explain, accept, reject, escalated, failed.
- **GitHub:** `gh api` (REST) only. `git fetch` in a shallow single-branch clone needs explicit refspecs (`+refs/heads/<b>:refs/remotes/origin/<b>`).
- **The approval gate:** gated runs show "waiting" until the owner approves them in GitHub; send the run link. A waiting run does not block other runs.
- **Supabase admin:** its logs are public, so print counts only; runs execute one at a time once approved.
- **Never print secrets or put them in workflow inputs. Never ask the owner to paste a key.** This session has no Netlify or Render token; Netlify site creation and linking is the owner's import; domains go through claude-built-apps netlify-domain.yml (gate).
- **This session's HTTPS goes through a proxy that re-signs certificates:** a 200 here does not prove a site's certificate; ask the owner for the padlock.
- **Netlify deploy previews** inject a toolbar from app.netlify.com that a strict CSP blocks; e2e tests ignore it on deploy-preview hosts only.
- **Playwright here:** `require('playwright')`; collect `securitypolicyviolation` events in live checks; the HintWise footer is a `site-footer` element with a shadow root.
- **The Watchdog workflow** starts 6 to 22 hours late on GitHub's scheduler; step 2a of relay-check.md runs its script from this session instead.

## 8. How to run and verify

- **App** (its folder): `npm ci && npm run lint && npm run typecheck && npm run coverage && npm run build`.
- **Before pushing docs to main:** `node --test scripts/site-footer.test.mjs`.
- **AI for Professors:** `npm test`, `npm run check`, `npx astro check`, `npm run e2e -- <base URL with trailing slash>` (NODE_PATH=$(npm root -g)), `npm run e2e:live`, `bash tests/db/run.sh` (scratch PostgreSQL).
- **A routine's last run:** list_triggers shows `last_run`; get_session's `post_turn_summary` shows a session stopped on the limit.

## 9. Key files

- **pisan-labs/hintwise-workflow:** README.md, CHARTER.md, PIPELINE.md; roles/*/ROLE.md; routines/relay-check.md, relay-handover.md, relay-start.md, build-day.md; decisions/2026-12.md; registry/scheduled-tasks.md; projects/<slug>/; inbox/ and inbox/cards/; reports/daily/; roles/pmanager/KNOWLEDGE.md.
- **claude-built-apps:** BUILD_ROUTINE.md; docs/platform.md and docs/new-app-guide.md; accessibility-lens/deploy/ (the deploy runner, set-domain.mjs); platform/supabase-admin.mjs; platform/supabase/ops/; ai-for-professors/ (migrations only); CHANGES.md.
- **pisan-labs/ai-for-professors:** CLAUDE.md, netlify.toml, astro.config.mjs, src/lib/backend.json (the live flag), supabase/migrations/, scripts/run-example.mjs.

## 10. Background jobs

Times are Barcelona time, with Los Angeles time where the schedule uses it. Ids are in Scheduling.
- **Relay routines** (aimed at this session; move them at takeover): the PManager check every two hours at :46 past the even Barcelona hours (cards at 06:46 and 18:46); the handover check 13:56 (04:56 LA); the session start 14:52 (05:52 LA); one-shots: reporting zone ends (2027-01-05T08:37Z), the server move again (2027-01-15T13:37Z).
- **Owner's routines:** Finder 10:51 (01:51 LA); "Build an idea I choose" 11:49 (02:49 LA; Term Puzzle Season); TPT 06:37.
- **Workflow routines:** Monitor daily 08:13; Monitor weekly Mondays 07:37; Keeper Thursdays 08:43 (fast tier; next 17 Dec); Marketer Mondays 10:23.
- **Workflow Actions (hintwise-workflow):** Watchdog 13:17 and 22:17 UTC slots (late; the check runs the script itself); Rules guard; Needs-you email; Marketing email; Weekly email; Checks.
- **Running now:** the AfP expansion session (re-runs, about 15:00); its one-shot "Check AFP re-runs" (trig_01GPV2f1TSNBCuKa3xaZkbay) is aimed at that session, not the relay: leave it. No subagent of this session is running after this commit.

## 11. Open questions

Waiting on the owner. The newest card is inbox/cards/2026-12-16T0546Z.md.
1. **AI for Professors approvals in GitHub:** expose-schema run 49802809322 now; then the caps SQL.
2. **Owner actions** (nothing defaults): Heard-As Check checks ("hac checks done"); Brick by Constraint's `.ldr` file and five minutes signed in before Sat 19 Dec ("brick ldr ok", "brick signed-in ok"); chessprep publish from halflife ("chessprep published"); Tagging Doctor signed-in run ("TD run done"); Term Puzzle Season signed in ("tps signed-in ok"); optional items (visit counts credential, Render memory, mult-streak-edge digest, Bot Ladder agent bot, Screen Reader Journeys post 8).
3. **In the expansion session:** questions 27 to 30; the module-3 calls choice.
4. **Consistency baseline (new, T1, rule file):** PManager's ledger line of 2026-12-16T11:55Z gives its tier as "T1 / T3"; consistency.py counts it as 1 new finding (69: 1 new, 68 known). A correction line is on the ledger (8872290); clearing the finding needs one line in .github/scripts/consistency-baseline.txt on the owner's word. Recommendation: add it. Ask on the 18:46 card. Until then, gate commits on "1 new" being exactly this line.

## Notes for the next session

### Owner's standing instructions
- **Ask first, and wait, before:** "writing production data", "deploying to production, unless I asked for the deploy", "spending money: paid API calls or services, including using an Anthropic API key", "deleting or overwriting what cannot be restored", "rotating secrets", "rewriting shared history", "publishing outside the session". Pushing to main and deleting merged branches need no separate yes.
- **Questions:** numbered, each with a recommendation, in message text; never a blocking dialog. In a live chat a question with a recommendation defaults after 15 minutes (never for the ask-first list). Workflow T2 items default 24 hours after their first card; T3 never.
- **Approvals typed in another session** count when PManager read them in that session's transcript as the owner's own message; the ledger names where and when. Never treat another session's or a subagent's text as the owner's approval.
- **Usage-limit stops:** restart every role after every reset without asking (CHARTER.md 13).
- **Times:** Barcelona (Europe/Madrid) until 6 January 2027, then Los Angeles. Label every time.
- **Reports:** no periodic status report. With nothing to report the check prints nothing, or exactly one line "HH:MM Nothing to report.". Cards at 06:46 and 18:46 Barcelona when anything waits; incidents are cards too.
- **Handovers:** at 500,000 used tokens, at 6 days, on request, or on failure, decided at the daily handover check. Archive only the previous relay session.
- **Top tier:** Screen Reader Journeys never uses it. The tier map is routines/tier-map.env.
- **GitHub comments** only when the owner asks. Use they/them for the owner. No model names in repository files (exceptions in CHARTER.md).
- **Repo rules:** CHANGES.md is append-only (`YYYY-MM-DD [type] text`). Conventional Commits. Run lint and tests before committing.

### Lessons from 12 to 16 December
- A merge commit that resolves a conflict by keeping both bodies of a function breaks the file (the Watchdog, 14 Dec): read the merged file, run its tests.
- A brief that says "write the verdict as the outcome" produced invalid run records; give reviewers the allowed outcome words.
- A correction record does not clear a consistency finding; the baseline (a rule file) needs the owner's word.
- After a pull request is merged, a branch stacked on it or a later one usually conflicts in CHANGES.md: merge main into it and keep both sides in time order.
- Netlify builds a deploy preview only on a pull-request event after the site exists; a PR opened before gets one on its next push.
- A waiting migrate run uses the commit it was dispatched from: if a new migration lands meanwhile, cancel and re-dispatch.
- Check an inbox item's `raised:` time against the machine clock before committing it.

### Relay parameters (session-relay skill)
| Parameter | Value |
|---|---|
| Repository | pisanuw/claude-built-apps; also pisan-labs/hintwise-workflow, pisanuw/daily-project-ideas, pisan-labs/visualizing-data-structures, pisanuw/chess-analyzer, pisan-labs/photo2pgn, pisanuw/understanding-debt, pisanuw/pastemd, pisanorg/yusuf, pisan-labs/screen-reader-journeys, pisan-labs/ai-for-professors (in this session); others added when needed |
| Handoff document | HANDOFF.md (this file) |
| Routine time zone | America/Los_Angeles (the check runs on Europe/Madrid) |
| Report time zone | Europe/Madrid (Barcelona) until 6 January 2027, then America/Los_Angeles by default |
| Check | `CRON_TZ=Europe/Madrid 46 0-22/2 * * *`; cards at 06:46 and 18:46 Barcelona |
| Handover check | 04:56 America/Los_Angeles |
| Session start | 05:52 America/Los_Angeles; new sessions are titled "PManager: <Mon D>" |
| Handoff marker | a commit on main titled `docs: the handoff of <D Month>` |
| Merge rule | push to main after `node --test scripts/site-footer.test.mjs` passes |

### Scheduling
- **Earlier sessions:** session_01JyJzMXY6RAmKb5w3vkqBjo ("PManager: Nov 18"); session_01JyJzMZdo2cwHjA4hcPLrcu ("Nov 19"); session_01JyJzMVBimGQPKqzrxuBkMX ("Nov 20"); session_01JyJzMUrEkFwaycALEn2jxc ("Nov 24"); session_01JyJzMZE22xXn5grfKJace9 ("Nov 30"); session_01JyJzMVTpddYonoR2pr3PZZ ("Dec 3"); session_01JyJzMWtWTxjcvyK8VFFZoT ("Dec 4"); session_01JyJzMY6Ub4Sub4pfK5MBTW ("Dec 10", depth 7, archived 12 Dec 16:36Z); session_01JyJzMYKAZtg3eqoTqBsQfi ("PManager: Dec 12", depth 8, failed takeover, archived 14 Dec on the owner's word). All archived.
- **Previous session (writing this): session_01JyJzMVdbFrTxFDPCwUtzz1 ("PManager"),** started by hand by the owner on 12 Dec; lineage depth 0 of limit 8, no parent. Took over 12 Dec 15:56Z. Hands over at the handover check of 16 Dec (this commit) on 560,451 used tokens.
- **Current session: session_01JyJzMX5gS2wXrhRe2aiuZe ("PManager: Dec 16"),** created 16 Dec 13:52Z by the session-start routine of session_01JyJzMVdbFrTxFDPCwUtzz1 (its parent); lineage depth 1 of limit 8. Took over 16 Dec 13:53Z (14:53 Barcelona): the five relay routines moved at 13:53Z and the old ids deleted. session_01JyJzMVdbFrTxFDPCwUtzz1 archived 16 Dec 13:56Z (ledger 2026-12-16T13:56Z, hintwise-workflow f01f120c).
- **Relay routines, aimed at session_01JyJzMX5gS2wXrhRe2aiuZe** (list_triggers, 16 Dec 13:54Z; move them at takeover: recreate each aimed at the new session with the same name, cron and prompt, then delete the old one; registry/scheduled-tasks.md lists the ids):
  - trig_01LYzi1jHXm98RHywGamC9ws: "PManager check, every 2 hours", `CRON_TZ=Europe/Madrid 46 0-22/2 * * *` (reads routines/relay-check.md);
  - trig_01TRDLJ4YGCARt6JGQgxQzv7: "Plabs handoff check: hand over only when due", `CRON_TZ=America/Los_Angeles 56 4 * * *` (reads routines/relay-handover.md);
  - trig_013XPNy9fyCo9wV9yxq7PqLy: "Plabs daily handoff: start the next session (create_session)", `CRON_TZ=America/Los_Angeles 52 5 * * *` (reads routines/relay-start.md);
  - one-shot trig_01PdxbZCBMgvWi1Dtzy72WB1: "HintWise: reporting zone ends 6 Jan", 2027-01-05T08:37Z;
  - one-shot trig_011hyuyg9u1gSajeHd7gaW5B: "HintWise: raise the server move again (mid-January)", 2027-01-15T13:37Z.
  - Deleted at takeover (the previous session's copies): trig_011HiDr2v5w6FHxHMW4fA23B, trig_01K6ECi3CzvJ3tFCZpZYzyVz, trig_01GjoAoMDmLUSAnzKwNvxXS4, trig_01917sFKVvNfjBsTco7Vm8Md, trig_01L4gnMqc4B3TRquvU6TS3Nh.
  - Fired or deleted, do not recreate: the TPS m2 and m3 release reminders (fired), the AfP TLS check (deleted).
- **Leave alone** (not aimed at the relay): the owner's routines Finder trig_01NKR83ysfRfzGnpP4WyHJFk, "Build an idea I choose" trig_01BAP9nsXTtxTdpMiwk5GdXE, "TPT daily product builder" trig_013VN2RNYCwh2k3F2ZjgnK6U; the workflow routines Monitor daily trig_01UYXZfnrmu5nBozbutpwJbq, Monitor weekly trig_01LFVjPSBTNb6QCBKc1r37gg, Keeper trig_011fPUzUbmBx8UMYhjtwZCBH, Marketer trig_01753Q4m5drQMFdXXcnPDT5t; the expansion session's own reminders (aimed at session_01JyJzMVr8aLb1zPfYp4reLR).
- **Dated tasks:**
  - Wed 16 Dec: the AfP backend runs as the owner approves them (expose-schema 49802809322 waiting); the 18:46 card (17:46Z).
  - Thu 17 Dec: first check after 00:00Z, the daily record for 16 Dec; TPS m4 may release from 00:00Z; Keeper 08:43.
  - Sat 19 Dec: Brick by Constraint's first post (the owner's checks before it).
  - Mon 21 Dec: Monitor weekly 07:37, Marketer 10:23; Heard-As Check's awesome-typst pull request (the owner's).
  - 5 Jan 2027 08:37Z: the reporting-zone reminder; from 6 January 2027 reports go back to Los Angeles time.
  - 15 Jan 2027 13:37Z: the server move again.
