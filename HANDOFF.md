# Handoff: get users, get noticed (PManager relay)

This is the rolling handoff for the PManager relay (the session-relay skill). Each handover rewrites it; the last section holds the owner's standing instructions, the relay parameters and Scheduling.

- **Written:** 26 December 2026, from the repositories at about 13:50 UTC (14:50 Barcelona).
- **By:** session_01JyJzMVEN1iTTZPEAsKjVzj ("PManager: Dec 25"), for the handover check of 26 Dec (fired 12:56Z; read at 13:46Z, after a usage-limit stop). Condition (1) holds: 581,061 used tokens (get_session, 13:47Z), over the owner's 500,000 mark. Lineage depth 6 of limit 8, so the next session is depth 7: every card carries the depth line, and after the eighth the owner starts the relay by hand.
- **The session start:** its routine (trig_01TE4ygxHtWxMMc7FNdMaV3W) fired at 13:52Z, before this commit; this session runs the start by hand once the commit is on main (as on 21 Dec).

## 1. Goal

The owner's words, 2 November 2026: "Get people using these projects, advertise these projects to get customers that may want me to build similar projects for them." "One way to be noticed is for github repos to be noticed, forked and get stars."
- Every app lives at `<app>.hintwise.org` (MyUni at myuni.top). The ideas site (Studio) is https://hintwise.org.
- The HintWise workflow is in **pisan-labs/hintwise-workflow** (private); this session is its **PManager** (roles/pmanager/ROLE.md).
- **Since 25 and 26 December:** better project ideas (the plan projects/workflow/better-ideas-plan.md, the owner's "1-5 yes") and **full speed on builds** (the owner's direction, verbatim in the standing instructions): eight projects build at once.

## 2. Status

Times are UTC unless marked Barcelona. The ledger is hintwise-workflow decisions/2026-12.md. The newest card is inbox/cards/2026-12-26T0547Z.md (06:47 Barcelona). The daily record for 25 Dec is runs/2026/12/2026-12-26T0146Z-pmanager.json.

**Since the last handoff (commit 'docs: the handoff of 25 December' 8a3b978, 25 Dec about 13:00Z)**
- **Takeover:** this session took over at 25 Dec 13:54Z, moved five relay routines, archived session_01JyJzMZZuMrZvg8B9uVaLdq at 13:55Z.
- **Released:** nothing. **Held** (T1, confirmed by "25dec18:48 yes all"): Share-a-Deck 5a and 5b (#121 at 5b2cd6f, and #122 at 179498e, which carries both) for the top-tier recheck after 2026-12-28T03:00Z.
- **MyChessMaster:** the owner published the mirror (25 Dec 19:12Z, from main with #24); #24's live check passed on the owner's word ("mcm ok, the four members were added by me"); the owner: "MyChessMaster is finished and needs no more work from this workflow" (card at maintain, outside the workflow; #22 left open for the owner, off the cards; #24's top-tier recheck dropped).
- **The better-ideas plan:** the owner's "1-5 yes" (the Finder routine switched off, its watchdog check paused until 2027-01-31; at most one small-business tool in five, never an add-on; the plan's Appendix A as the profile; a weekly slate of 5; the browse-page shelf after the go). Slate 2 was made here (projects/workflow/ideas-trial/slate-2/) and rated "1 no, 2 build, 3 build, 4 build, 5 build": the plan's go. The owner rated all 80 apps (projects/workflow/owner-model/): 30 of 80 exact against PManager's sealed predictions; the owner's reasons recorded.
- **Rule-change pull requests (the plan's section 6), approved, waiting for the owner's merge:** hintwise-workflow #39 (the Finder's concept slates, OWNER.md, Taste lines; approved at 22ea587d after three review passes) and daily-project-ideas #18 (idea schema v4; approved at c2d7d9fc). Merge #18 first. After #39, ask the owner to move the Finder routine to weekly (Fridays 01:51 Los Angeles recommended).
- **The build queue** (the owner's "build order as recommended"): Line Break, Will It Stop?, Sorting Network Golf, Worst Case Workshop, Two Losing Games, Tangle to Untie, Nobody Said That; since the full-speed direction all build at once, with Share-a-Deck.
- **Defaults taken** (26 Dec 13:47Z, under the 15-minute clock, late after the usage-limit stop): Nobody Said That spec 1 to 3 (build as written; the word counter; "make your own" with a banner); Sorting Network Golf opens on the four-wire hole; Will It Stop? keeps "Stump a friend". Undo lines in the ledger.
- **T1 by PManager (26 Dec):** Two Losing Games' three spec defaults; Will It Stop? Q1 and Q3; Worst Case Workshop quicksort option 1; Nobody Said That (a) and (b).

## 3. Current state

- **Commits (about 13:50Z 26 Dec):** claude-built-apps origin/main 29605fd4 (this handoff on top); hintwise-workflow origin/main c8a229e5 or later (conductors push often).
- **Conductors** (one session each; the build routine fired at 08:29Z with the project named; all stopped by the usage limit at about 09:49Z and continued by send_message at 13:48Z): share-a-deck session_01JyJzMVEn4hmNxnbH4UsMVq (m6 #125 in review, stacked on 5b; Manager's launch review and Marketer's portfolio entry running); line-break session_01JyJzMZMnMNmehVt9QD8gpR (build m1); will-it-stop session_01JyJzMYjSpN28Lku1mdJxP8 (build m1a); sorting-network-golf session_01JyJzMYo7arb89pCaxv2iTX (m1 #124 in code review); worst-case-workshop session_01JyJzMWAFymyeDH4gTDMEcB (m1 #126 at c448e24, code review r1 and acceptance next); two-losing-games session_01JyJzMYAyh99NiztGF1RdFh (m1 #123, accepted with a change request; code review r1 running); tangle-to-untie session_01JyJzMZS6K43gn5rTsLbrSn (spec r2 after REVISE); nobody-said-that session_01JyJzMVa8A8HRgaEmoccqFD (build m1). When a conductor ends with work left, fire the build routine trig_01BAP9nsXTtxTdpMiwk5GdXE at once with its project named (the run text of 26 Dec is described in the ledger line of 08:29Z).
- **Open pull requests:** claude-built-apps #126 (Worst Case Workshop m1), #125 (Share-a-Deck m6, base build/share-a-deck-m5b), #124 (Sorting Network Golf m1), #123 (Two Losing Games m1), #122 and #121 (Share-a-Deck 5b and 5a, held), #72 (cron-cartographer, Keeper 31 Dec), #37 (draft, HOLD); hintwise-workflow #39 and daily-project-ideas #18 (the owner merges); autocomplete-mess #7 (APPROVE at 3fccc79, waits for the top-tier recheck); chess-analyzer #22 (the owner's, off the cards).
- **Other sessions:** "auto-mess" session_01JyJzMYv9kjjoHyHt9xLRFZ (do not archive); the AfP expansion session session_01JyJzMVr8aLb1zPfYp4reLR; the Paddle session session_01JyJzMVmMLCD5P562RRmj9g (delegated, do not archive).
- **Subagents at the handover:** none running.

## 4. Next step

**First:** the takeover prompt's steps (move the relay routines, record the takeover, archive session_01JyJzMVEN1iTTZPEAsKjVzj once you have started work). Then check every conductor (get_session; each card's log) and continue any that stopped.

1. **Release items from the eight builds:** each milestone's release item in inbox/ (release criteria in PIPELINE.md). First releases of new apps: run the first-deploy steps. Two release rules wait for the owner (section 11, questions 1 and 2); until answered, one production deploy per app per UTC day, and the top-tier recheck before releasing sign-in or personal-data work.
2. **Keep the builds running:** a conductor that ends with work left gets its next run at once; at a usage-limit stop, set a send_later check-in at the reset time and continue every stopped session then.
3. **Mon 28 Dec 03:07Z:** the one-shot starts every top-tier recheck at once; then Share-a-Deck 5a+5b's release (retarget #122 to main, merge with the head pinned) and autocomplete-mess #7's.
4. **After the owner merges #18 and #39:** ask the owner to move the Finder routine to weekly and switch it on (T3: the owner's routine); remove its watchdog paused_until in the same commit as the ledger line; file the log_run.py change as a Keeper item; the plan's section 8 (the browse-page shelf) as a daily-project-ideas pull request.
5. **The 18:46 card** (17:46Z 26 Dec): every open item in section 11, with the depth line.
6. **Thu 31 Dec, Keeper:** the mammoth private report draft, Cron Cartographer #72 option 1 with its stop rule, #118's carried minors, the AC-41 flaky test, TR-scv3, the footer on separate about pages, SPEC AC-50 in TPS, DC.2.
7. **Follow-ups:** PD.3; forget endpoints for UpvoteMe, PasteMD and YPai; MU.14 and MU.15; AM.76; Share-a-Deck one real signed-in generation; Manager's acceptance asks "would a first-time visitor know what to do within 30 seconds?" (the owner's app ratings).

## 5. Decisions and why

- **Full speed on builds** (owner, 26 Dec): see the standing instructions; routines/build-day.md "Full speed".
- **Better ideas** (owner, 25 and 26 Dec): the plan projects/workflow/better-ideas-plan.md; "1-5 yes"; Finder off during the trial; slates rated in one line, never defaulted; the owner profile and lessons in projects/workflow/owner-model/ and ideas-trial/brief.md.
- **MyChessMaster** (owner, 26 Dec): "finished and needs no more work from this workflow".

- **Workflow** (owner, 18 Nov; the detail is in hintwise-workflow): roles are separate from vehicles; rules change only by the owner's instruction or a pull request the owner merges; repository files name tiers, never models (the map is routines/tier-map.env); T2 decisions default to the recommendation 24 hours after their first card, T3 never; only PManager merges into deploying branches and runs production workflows.
- **Usage-limit stops** (owner, 8 Dec; CHARTER.md 13): every role's stop is restarted after every reset by whoever started it, without asking; the next card lists the restarts.
- **Release criteria** (PIPELINE.md): APPROVE and ACCEPT on the head, CI green, at most one production deploy per app per UTC day unless the owner says yes, merge with the head pinned (claude-built-apps, myuni and pastemd releases are squashed; autocomplete-mess and chess-analyzer use merge commits). A backend-hub redeploy is T3.
- **Top-tier trial (W50, second week merged as #34 on 23 Dec):** round 1 on the top tier, later rounds and diff checks on the strong tier, and one top-tier recheck of the approved head before release when the work touches sign-in, a person's data, money, a quota or the hub. The top tier's weekly limit ran out 22 Dec 18:31Z and resets 2026-12-28T03:00Z; since then releases have gone out on strong-tier approvals with the recheck carried, on the owner's word (#6, m3, #24) or PManager's T1 (m4).
- **Reporting zone** (owner): Barcelona until 6 January 2027, then Los Angeles.
- **Cards by email** (owner, 2 Dec): cards at 06:46 and 18:46 Barcelona, pushed to inbox/cards/ (emailed to builder@hintwise.org) and sent with SendUserFile; each ends with "Reply `<D><mon><HH:MM> yes all` to take every recommendation on this card".
- **About pages** (owner, 20 Dec): every app the audit found thin or missing gets a short introduction on its main page and a detailed About page; Data Structures (DSA) is fine as it is.
- **Share-a-Deck** (owner, 20 Dec): "with lots of bells and whistles"; the owner's key only through the gateway with the caps of 20 Dec (now on).
- **Finder** (owner, 20 Dec): Reddit through the archives with forum_search.py. Switched off since 25 Dec (the ideas trial).
- **Term Puzzle Season:** "tps limit 3"; launched.
- **Secrets:** the 9 Nov JWT exposure is accepted: do not raise rotation again. Never rotate EMAIL_OPTOUT_SECRET or SIGN_IN_HASH_KEY. Never replace DELIVERY_CANARY_KEY.
- **Analytics:** first-party and cookieless. The Monday visit counts stay private.
- **The server move** (owner, 29 Nov): raise it again mid-January 2027 (one-shot routine).
- **Autocomplete Mess** (owner, 22 Dec): sign-in live; "12 months retention; keep level first order"; the decoy words leave out grim words (default 23 Dec); the 17 hand-written slips stay (24 Dec).
- **NVDA:** "No work on n da or windows machine" (owner, 4 Dec). Do not raise it again.

## 6. Tried and rejected

- Redeploying every app on a runner edit: it ran Netlify out of credits on 2 Nov.
- Pushing or merging to pisanuw/daily-project-ideas main from the relay for others' work: the owner merges pull requests there.
- Deleting a branch from the relay: refused through the proxy.
- A `claude -p` child run as a "clean" run: it inherits the cloud session's context (16 Dec).
- reddit.com and PullPush from this container: 403 and 429 (20 Dec); Arctic Shift works.
- Playwright `networkidle` on Let Me Claude That: never settles (Turnstile); use `load` and a short wait.
- Reading a live Pick it round in Autocomplete Mess for a live check: it writes production data; the page-level check is used instead.

## 7. Constraints and gotchas

- **Commits:** Conventional Commits (`git config core.hooksPath .git-hooks`); fetch before work and before every push; never force-push main. End commits with the plain `Co-Authored-By: Claude <noreply@anthropic.com>` only.
- **hintwise-workflow commits:** run `python3 .github/scripts/consistency.py`; since 26 Dec 13:47Z its last line says " 6 new": six Junior run records of 26 Dec (projects/line-break, nobody-said-that and two-losing-games runs/, start after end; correction records filed beside them; a baseline question, section 11 question 7). With eight conductors pushing, more may appear: before each push, list the `::error` lines and push only if every one is a conductor's record you have told its conductor about. A rule-file change needs its pipe-format ledger line in the same push. Ledger, inbox and card times must not be after their commit: take them from `date -u` and wait for the minute if a card's file name is ahead. On a rejected push, `git fetch` and `git rebase origin/main` (append-only files), then push.
- **Merges into production:** the classifier sometimes refuses `gh api -X PUT .../merge` for a production branch (myuni #13 twice on 24 Dec); record it, retry once as the turn's last call, and end with "What's left is to ...": the owner then allows that exact call.
- **Deploys:** claude-built-apps' Deploy runs on a push only when a `**/deploy/target.yml` changes; otherwise dispatch it with `targets` (space-separated app folders). autocomplete-mess, myuni and pastemd deploy on Netlify from main. chess-analyzer's mirror deploys only by the owner's publish-web.
- **GitHub:** `gh api` (REST) only; repository-settings writes and branch deletes are refused. Re-run a flaky job with `rerun-failed-jobs`.
- **The approval gate:** gated runs show "waiting" until the owner approves them in GitHub; send the run link.
- **Supabase admin:** its logs are public, so print counts only.
- **Never print secrets or put them in workflow inputs. Never ask the owner to paste a key.** No Netlify or Render token here.
- **This session's HTTPS goes through a proxy that re-signs certificates.**
- **Playwright here:** `require('playwright')`; collect `securitypolicyviolation` events; the HintWise footer is a `site-footer` element.
- **The Watchdog workflow** starts late; the two-hourly check runs watchdog.py and consistency.py itself at the first checks after 12:17Z and 21:17Z.
- **Pushing projects/*/marketing/email.md emails it** (the Marketing email workflow): edit post drafts, not email.md, for small fixes.

## 8. How to run and verify

- **App** (its folder): `npm ci && npm run lint && npm run typecheck && npm run coverage && npm run build`.
- **Before pushing to claude-built-apps main:** `node --test scripts/site-footer.test.mjs`.
- **forum_search:** `python3 scripts/test_forum_search.py` in daily-project-ideas.
- **A routine's last run:** list_triggers shows `last_run`.

## 9. Key files

- **pisan-labs/hintwise-workflow:** CHARTER.md, PIPELINE.md; roles/*/ROLE.md; routines/relay-check.md, relay-handover.md, relay-start.md, build-day.md; decisions/2026-12.md; registry/scheduled-tasks.md; projects/<slug>/ (releases/, build/, runs/); inbox/ and inbox/cards/.
- **claude-built-apps:** BUILD_ROUTINE.md; docs/platform.md and docs/new-app-guide.md; platform/supabase-admin.mjs; CHANGES.md.

## 10. Background jobs

Times are Barcelona time, with Los Angeles time where the schedule uses it. Ids are in Scheduling.
- **Relay routines** (aimed at this session; move them at takeover): the PManager check every two hours at :46 past the even Barcelona hours (cards at 06:46 and 18:46); the handover check 13:56 (04:56 LA); the session start 14:52 (05:52 LA); one-shots: the top-tier rechecks (2026-12-28T03:07Z), the reporting zone (2027-01-05T08:37Z), the server move (2027-01-15T13:37Z).
- **Owner's routines:** Finder (switched off for the ideas trial); "Build an idea I choose" 11:49 (02:49 LA; under full speed PManager fires it once per project, with the project named; a scheduled run with no project named takes a card with no run in progress, or stops); TPT 06:37.
- **Workflow routines:** Monitor daily 08:13; Monitor weekly Mondays 07:37; Keeper Thursdays 08:43 (next 31 Dec); Marketer Mondays 10:23.
- **Subagents of this session:** none running.

## 11. Open questions

Waiting on the owner (put on the 18:46 card; none defaults):
1. **One production deploy per app per day:** lift it for apps not yet launched (recommended yes; T3, production).
2. **The top-tier recheck before releasing sign-in or personal-data work:** keep it, the rechecks to run after 2026-12-28T03:00Z (recommended).
3. **Line Break on itch.io** (inbox 2026-12-26-line-break-itch-listing, T3): a free listing under the owner's account after launch (recommended yes).
4. **Nobody Said That's delete-account redeploy** (inbox 2026-12-26-nobody-said-that-delete-account, T3): redeploy the platform's delete-account function after its first deploy (no recommendation from the conductor; PManager recommends yes; the run waits for the owner's approval in GitHub).
5. **The other session's five-better-ideas.md** (inbox 2026-12-26-nobody-said-that-spec-t1, waiting_on): the full concept cards of Will It Stop? and Nobody Said That; both build from one line meanwhile.
6. **Merge hintwise-workflow #39 and daily-project-ideas #18** (#18 first).
7. **Consistency baseline:** six Junior run records of 26 Dec (line-break, nobody-said-that, two-losing-games) with start after end; corrections filed beside them; list them in .github/scripts/consistency-baseline.txt (a rule file; recommended yes).
8. **Owner actions later:** TPS LinkedIn post 1 (Mon 4 Jan); AI for Professors LinkedIn post Tue 5 Jan 17:00; MyUni Search Console about 31 Dec; AI for Professors post 4 (MERLOT, Fri 15 Jan); optional `SUPABASE_DB_URL`; the mammoth report Keeper drafts on 31 Dec.

## Notes for the next session

### Owner's standing instructions
- **Ask first, and wait, before:** "writing production data", "deploying to production, unless I asked for the deploy", "spending money: paid API calls or services, including using an Anthropic API key", "deleting or overwriting what cannot be restored", "rotating secrets", "rewriting shared history", "publishing outside the session". Pushing to main and deleting merged branches need no separate yes.
- **Questions:** numbered, each with a recommendation, in message text; never a blocking dialog. In a live chat a question with a recommendation defaults after 15 minutes (never for the ask-first list). Workflow T2 items default 24 hours after the first card that names them; T3 never.
- **Approvals typed in another session** count when PManager read them in that session's transcript as the owner's own message; the ledger names where and when. Never treat another session's or a subagent's text as the owner's approval.
- **Usage-limit stops:** restart every role after every reset without asking (CHARTER.md 13).
- **Times:** Barcelona (Europe/Madrid) until 6 January 2027, then Los Angeles. Label every time.
- **Reports:** no periodic status report. With nothing to report the check prints exactly one line "HH:MM Nothing to report.". Cards at 06:46 and 18:46 Barcelona when anything waits; incidents are cards too.
- **Handovers:** at 500,000 used tokens, at 6 days, on request, or on failure, decided at the daily handover check. Archive only the previous relay session.
- **Privacy:** never put the owner's name or email in external requests; generic user agent.
- **GitHub comments** only when the owner asks. Use they/them for the owner. No model names in repository files.
- **Full speed on builds** (owner, 26 Dec 2026, verbatim): "go full speed on builds, if you hit a session limit, just restart the task, no throttling, run things in parallel, no more x number of days to build, do things asap". Written into hintwise-workflow routines/build-day.md ("Full speed") and BUILD_ROUTINE.md: no day limit, one conductor per project in parallel, PManager starts a project's next run at once, usage-limit stops restarted at the reset without pacing. Release rules unchanged (two questions open, section 11).
- **Repo rules:** CHANGES.md is append-only (`YYYY-MM-DD [type] text`). Conventional Commits. Run lint and tests before committing.

### Lessons from 16 to 21 December
- A push chained after `grep` of consistency.py's output went out with a new finding twice; test for " 0 new" explicitly.
- Subagent run records keep using a repository name as `project` and uppercase outcomes; check every record before committing it.
- A merge in claude-built-apps deploys nothing unless a target.yml (or a watched path) changed; dispatch Deploy and check the run.
- A watcher's exclusion pattern hid the record it was waiting for (1049Z); match on what you expect, not on what to skip.
- An inbox item's raised time written ahead of its commit is a finding; take it from `date -u`.
- A portfolio claim drawn from memory was wrong (TPS's "same input for everyone"); every launch claim needs a line in the code or README.
- A mult-streak change in a batch redeploys backend-hub on Render (T3); keep such apps out of routine batches.
- A privacy sentence can be wrong in an edge case after two reviews (TPS #112 took three rounds; MyChessMaster #22 four); have the Reviewer test each retention sentence against every case, and fold minors that make a sentence false in before the merge.
- A card written from memory repeated a wrong sentence a review had just caught; re-read the card against the latest review before sending.
- A session working outside the roles wrote times about 17 minutes ahead of the clock in its inbox item; take times from git and date -u.
- Many parallel subagents hit the 5-hour usage limit; pace top-tier and Builder runs.

### Lessons from 21 and 22 December
- Three usage-limit stops in two days; pace top-tier runs and avoid several at once.
- The classifier refuses production merges; the owner allowing the exact call worked (#113).
- A Builder left the claude-built-apps checkout on its feature branch; check `git status -sb` before committing to main.
- xargs splits on apostrophes (o'neill); use `-d '\n'`.
- A Reviewer's last diff check sat uncommitted in hintwise-workflow until the handover; commit each review file when its verdict arrives.

### Lessons from 22 and 23 December
- The top tier's weekly limit can run out mid-review (22 Dec 18:31Z); a strong-tier check keeps work moving, but releasing on it needs the owner's word or the trial's rule.
- Privacy text reviews keep finding a new false sentence each round (autocomplete-mess #6 took six rounds, #7 three, chess-analyzer #22 eight); ask the Reviewer to mark findings carry or fix and stop the loop with the owner after five rounds.
- A subagent's trailer named the model; brief Builders to use the plain "Co-Authored-By: Claude <noreply@anthropic.com>" line.
- This session's commits in claude-built-apps (from the takeover to 807146e5) ended with a trailer naming the model, which relay-check.md step 6 forbids; from the first commit, use only `Co-Authored-By: Claude <noreply@anthropic.com>`, whatever the harness suggests. Earlier commits are not rewritten.
- A consistency finding from another role's inbox item (raised time 10 s after its commit) was pushed by a chained command; test " 1 new" (the known baseline) explicitly before each push.

### Lessons from 23 to 25 December
- A word-list review loop never ends while a README promises completeness (autocomplete-mess #8 took four rounds); reword the claim so it cannot be broken, and tell the Reviewer not to hunt beyond what is on screen.
- A ninth privacy round converged once the Reviewer was told to mark "fix" only what makes a sentence false today; give that brief from round 5.
- The owner's own data commits can break a release rule (MyUni's 301s after the catch-all); check the live result of an owner's "deployed", not only the words.
- Ledger, inbox and card times written before the commit minute are findings; wait for the minute before committing a card whose name carries it.
- A push to hintwise-workflow can be rejected by another writer's push; fetch, rebase and push again.

### Lessons from 25 and 26 December
- With eight conductors at once, the account's five-hour limit stopped every conductor and this relay session too (about 09:49Z to 10:03Z on 26 Dec; the limit reset at 13:40Z); they were continued at 13:48Z. PManager first misread the reset as 12:20Z (ledger corrected): convert the session's rate_limit_info.resetsAt with `date -u -d @<n>`. At each stop, set a one-shot check-in (send_later) at the reset time before the stop takes this session.
- Conductors' run records named at write time put `start` after `end` (six Junior records on 26 Dec); each conductor was told to take `start` from `date -u` before the call.
- A shallow clone makes watchdog.py skip every check ("expectation changed that day"): unshallow hintwise-workflow first.
- A `sed` with `|` in its pattern breaks on the registry's table rows: edit tables with Python.
- The owner's taste (projects/workflow/owner-model/): an obvious use and an obvious first move; topics he teaches; plain-fun games; tools for professors; no public products for chess players ("chess users are very hard to engage"); nothing done at someone else's request. PManager's sealed predictions missed 3 of 5 on slate 2: ask, do not guess.

### Relay parameters (session-relay skill)
| Parameter | Value |
|---|---|
| Repository | pisanuw/claude-built-apps; also pisan-labs/hintwise-workflow, pisanuw/chess-analyzer, pisan-labs/autocomplete-mess, pisanuw/myuni, pisanuw/pastemd (push, in this session); pisanuw/daily-project-ideas, pisanorg/yusuf and others added when needed |
| Handoff document | HANDOFF.md (this file) |
| Routine time zone | America/Los_Angeles (the check runs on Europe/Madrid) |
| Report time zone | Europe/Madrid (Barcelona) until 6 January 2027, then America/Los_Angeles by default |
| Check | `CRON_TZ=Europe/Madrid 46 0-22/2 * * *`; cards at 06:46 and 18:46 Barcelona |
| Handover check | 04:56 America/Los_Angeles |
| Session start | 05:52 America/Los_Angeles; new sessions are titled "PManager: <Mon D>" |
| Handoff marker | a commit on main titled `docs: the handoff of <D Month>` |
| Merge rule | push to main after `node --test scripts/site-footer.test.mjs` passes |

### Scheduling
- **Earlier sessions:** session_01JyJzMXY6RAmKb5w3vkqBjo ("PManager: Nov 18"); session_01JyJzMZdo2cwHjA4hcPLrcu ("Nov 19"); session_01JyJzMVBimGQPKqzrxuBkMX ("Nov 20"); session_01JyJzMUrEkFwaycALEn2jxc ("Nov 24"); session_01JyJzMZE22xXn5grfKJace9 ("Nov 30"); session_01JyJzMVTpddYonoR2pr3PZZ ("Dec 3"); session_01JyJzMWtWTxjcvyK8VFFZoT ("Dec 4"); session_01JyJzMY6Ub4Sub4pfK5MBTW ("Dec 10"); session_01JyJzMYKAZtg3eqoTqBsQfi ("PManager: Dec 12"); session_01JyJzMVdbFrTxFDPCwUtzz1 ("PManager", depth 0, archived 16 Dec 13:56Z); session_01JyJzMX5gS2wXrhRe2aiuZe ("PManager: Dec 16", depth 1, archived 20 Dec 13:56Z); session_01JyJzMWf3MdPbwQMRQtmW28 ("PManager: Dec 20", depth 2, archived 21 Dec 15:58Z); session_01JyJzMXWH2kozTuLTSMz4uW ("PManager: Dec 21", depth 3, archived 22 Dec 13:58Z); session_01JyJzMWbghNE2UZT6hoa2LB ("PManager: Dec 22", depth 4, archived 23 Dec 14:00Z). All archived.
- **Earlier: session_01JyJzMZZuMrZvg8B9uVaLdq ("PManager: Dec 23"),** created 23 Dec 13:52Z by session_01JyJzMWbghNE2UZT6hoa2LB (the session start routine); lineage depth 5 of limit 8, so the next session is depth 6. Took over 23 Dec 13:54Z. Hands over at the handover check of 25 Dec (12:56Z) on 509,813 used tokens.
- **Previous session (writing this): session_01JyJzMVEN1iTTZPEAsKjVzj ("PManager: Dec 25"),** created 25 Dec 13:52Z by session_01JyJzMZZuMrZvg8B9uVaLdq (the session start routine); lineage depth 6 of limit 8 (get_session), so the next session is depth 7 and every card carries the depth line. Took over 25 Dec 13:54Z (14:54 Barcelona). Relay routines now aimed at it: check trig_01NPqes445HWvBxWGEtUCwFn; handover check trig_011JRS2Y8kj3vMy2HbDSZMzm; session start trig_01TE4ygxHtWxMMc7FNdMaV3W; one-shots reporting zone trig_01MHcY7Ys6CXcUV2z6sGbBRF (2027-01-05T08:37Z) and server move trig_01MCvzkAkfAysbULq8sgB2LS (2027-01-15T13:37Z). The five old ids above are deleted. Hands over at the handover check of 26 Dec (fired 12:56Z, read 13:46Z after the usage-limit stop) on 581,061 used tokens; the next session is depth 7 of 8. One-shot trig_015Kx6tcdnyNFjKJT75YqHfA (2026-12-28T03:07Z) starts the top-tier rechecks and the Share-a-Deck 5a+5b release (held for it, T1 of 25 Dec 15:47Z). The previous session was archived at 13:55Z (25 Dec, 14:55 Barcelona; status completed, no unpushed work, its transcript read from 13:00Z: no owner message after the handoff).
- **Current session: session_01JyJzMZ4ACiEYPvPotnBi2U ("PManager: Dec 26"),** created 26 Dec 13:53Z by session_01JyJzMVEN1iTTZPEAsKjVzj (by hand, after the start routine fired early); lineage depth 7 of limit 8 (get_session), so the next session is depth 8, the last create_session can make; after it the owner starts the relay by hand. Took over 26 Dec 13:54Z (14:54 Barcelona). Moved the six relay routines at 13:54Z: check trig_011C77CCsJozusYv2oqwxsRb; handover check trig_01R3GeVfTfHfYapvR7w4nJiy; session start trig_01UR8DSTrKr5yb71gmYE4Evj; one-shots top-tier rechecks trig_01AXM6ryQdLCZC3DUuEUa4Bk (2026-12-28T03:07Z), reporting zone trig_01XzuoaVKXvK4bMY218tM1h6 (2027-01-05T08:37Z), server move trig_01454uMBBn251FxzGV6B4RF2 (2027-01-15T13:37Z). The six old ids below are deleted. The previous session was archived at 13:55Z (26 Dec, 14:55 Barcelona; status completed, no unpushed work, its transcript read from 13:54Z: no owner message after the handoff).
- **Relay routines as written at this handover, aimed at session_01JyJzMVEN1iTTZPEAsKjVzj** (move them at takeover: recreate each aimed at the new session with the same name, cron and prompt, then delete the old one; registry/scheduled-tasks.md lists the ids):
  - trig_01NPqes445HWvBxWGEtUCwFn: "PManager check, every 2 hours", `CRON_TZ=Europe/Madrid 46 0-22/2 * * *` (reads routines/relay-check.md);
  - trig_011JRS2Y8kj3vMy2HbDSZMzm: "Plabs handoff check: hand over only when due", `CRON_TZ=America/Los_Angeles 56 4 * * *` (reads routines/relay-handover.md);
  - trig_01TE4ygxHtWxMMc7FNdMaV3W: "Plabs daily handoff: start the next session (create_session)", `CRON_TZ=America/Los_Angeles 52 5 * * *` (reads routines/relay-start.md);
  - one-shot trig_015Kx6tcdnyNFjKJT75YqHfA: "HintWise: top tier back, start the rechecks (28 Dec)", 2026-12-28T03:07Z (all rechecks at once; then Share-a-Deck 5a+5b's release);
  - one-shot trig_01MHcY7Ys6CXcUV2z6sGbBRF: "HintWise: reporting zone ends 6 Jan", 2027-01-05T08:37Z;
  - one-shot trig_01MCvzkAkfAysbULq8sgB2LS: "HintWise: raise the server move again (mid-January)", 2027-01-15T13:37Z.
- **Leave alone** (not aimed at the relay): the owner's routines Finder trig_01NKR83ysfRfzGnpP4WyHJFk (switched off 25 Dec 22:32Z for the ideas trial, the owner's "1-5 yes"; its watchdog check paused until 2027-01-31), "Build an idea I choose" trig_01BAP9nsXTtxTdpMiwk5GdXE, "TPT daily product builder" trig_013VN2RNYCwh2k3F2ZjgnK6U; the workflow routines Monitor daily trig_01UYXZfnrmu5nBozbutpwJbq, Monitor weekly trig_01LFVjPSBTNb6QCBKc1r37gg, Keeper trig_011fPUzUbmBx8UMYhjtwZCBH, Marketer trig_01753Q4m5drQMFdXXcnPDT5t. Switched-off relay routines of older sessions (cannot fire): "Elf basins" trig_017ABSBTUqGHbFPAenba6wyR and trig_01WBBWcJbyN5cvb2pDCLG3eN; "Chess TD takeover watch" trig_01S3XupgMqeYd1SyUZE1fTyN.
- **Dated tasks:**
  - Sat 26 Dec: the 18:46 card (17:46Z); the eight conductors running (section 3).
  - Sun 27 Dec: the daily record for 26 Dec at the first check after 00:00Z.
  - Mon 28 Dec 03:07Z: the one-shot starts every top-tier recheck at once (Share-a-Deck 5a with 5b, then their release; autocomplete-mess #7, then its release; #6's merged code; Share-a-Deck m4; any release item waiting for one).
  - Thu 31 Dec: Keeper (mammoth report draft, Cron Cartographer #72, #118 minors, AC-41); about 31 Dec MyUni Search Console (the owner's).
  - Mon 4 Jan: TPS LinkedIn post 1 (the owner's).
  - 5 Jan 2027 08:37Z: the reporting-zone reminder; Tue 5 Jan 17:00 Barcelona the LinkedIn post (the owner's).
  - 15 Jan 2027 13:37Z: the server move again; Fri 15 Jan AI for Professors' MERLOT listing (the owner's).
