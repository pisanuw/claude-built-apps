# Handoff: get users, get noticed (PManager relay)

This is the rolling handoff for the PManager relay (the session-relay skill). Each handover rewrites it; the last section holds the owner's standing instructions, the relay parameters and Scheduling.

- **Written:** 23 December 2026, from the repositories at about 12:57 UTC (13:57 Barcelona); corrected after a fact-check at about 13:02Z.
- **By:** session_01JyJzMWbghNE2UZT6hoa2LB ("PManager: Dec 22"), for the handover check of 23 December (fired 12:56Z). Condition (1) holds: 533,105 used tokens (get_session, 12:56Z), over the owner's 500,000 mark. Lineage depth 4 of limit 8.
- **The session start:** its routine (trig_01D9aYDEZbmbebLLD6fZsqzG) fires at 13:52Z and creates the next session because this commit exists.

## 1. Goal

The owner's words, 2 November 2026: "Get people using these projects, advertise these projects to get customers that may want me to build similar projects for them." "One way to be noticed is for github repos to be noticed, forked and get stars."
- Customers, in order: small businesses, startups, edtech, universities (a strong preference, not absolute). Since 1 December the small-business target is at least a third of new projects, and fun projects are welcome again.
- Every app lives at `<app>.hintwise.org`. The ideas site (Studio) is https://hintwise.org (79 apps).

The owner's words, 18 November 2026: "I want a more structured approach to my web app development ... help me structure it, choose what models should be used for each entity, define their boundaries and write their instructions."
- The result is the HintWise workflow in **pisan-labs/hintwise-workflow** (private), and this session is its **PManager**: roles/pmanager/ROLE.md.

## 2. Status

Times are UTC unless marked Barcelona. The ledger is hintwise-workflow decisions/2026-12.md; the newest card is inbox/cards/2026-12-23T0548Z.md (06:48 Barcelona), answered by the owner in this session at about 10:39Z: "23dec06:48 yes a", then (asked whether that meant yes all) "Yes all". The daily record for 22 Dec is runs/2026/12/2026-12-23T0146Z-pmanager.json.

**Since the last handoff (commit 'docs: the handoff of 22 December' 2b3affd7, 22 Dec 13:03Z; its fact-check correction a2e3e291 13:05Z)**
- **Takeover:** this session took over at 22 Dec 13:54Z, moved five relay routines, archived session_01JyJzMXWH2kozTuLTSMz4uW at 13:58Z.
- **delete-account redeploy** run 51063323914 (head 64a26e7d, platform #115): the owner approved; success 22 Dec 13:50Z. Live check by refusals only (preflight from autocomplete-mess allowed; no token 401; bad token 401). No Supabase access token here, so the function's version and logs were not read.
- **The owner's "12 months retention; keep level first order"** (typed in the auto-mess session 22 Dec 13:49:05Z, event 395cded1; read there by PManager): built as AM.13 on autocomplete-mess #6.
- **autocomplete-mess #6** (sign-in follow-ups AM.39 to AM.49, 12-month retention AM.13, review findings to AM.69): six review rounds (r1 to r3 top tier, r4 to r6 strong after the top tier's weekly limit ran out at 22 Dec 18:31Z; it resets **2026-12-28T03:00Z**); APPROVE at 8dcae42; **merged 23 Dec 10:42Z as merge commit 39037ef9** (head pinned) on the owner's yes all; live check passed (releases/followups.md).
- **Monitor's proposals hintwise-workflow #34 to #38: merged by PManager** 23 Dec about 10:40Z on the owner's yes all, #34 first (the top-tier trial's second week, for every caller); Rules guard success on each. The Checks workflow fails on main for the one known finding (the Share-a-Deck 1832Z record), as since 22 Dec.
- **Share-a-Deck m3** (#116): squash **cc5159df** (f067b93 pinned) 23 Dec 10:47:56Z; Deploy 51313290743 success; live check passed; Manager's live acceptance: no failure. Build day 4 running: m4 is **PR #117** (conductor).
- **MyUni #12**: MU.6 commit ec716adf (all Imaizumi spellings under "Imaizumi,Takato"), diff check APPROVE; **squash 4163a8f8** 23 Dec 11:08:43Z; live check passed (sitemap stylesheet, not-found view 404 with noindex, canonical page). The data rebuild with ten 301 lines stays the owner's.
- **Decoy words (T2)** defaulted 23 Dec 05:48Z to the recommendation (leave out grim words; regenerate Pick it's wrong choices); undo: "decoys leave them".
- **autocomplete-mess #7** (the follow-up: AM.68, AM.70, AM.71, the outside-deletion tests and wording, AM.72 to AM.75, AM.77 and AM.78; AM.76 and AM.73's second window carried): opened by PManager; three rounds on the strong tier; **APPROVE at 3fccc79**. **It merges only after a top-tier recheck** (Reviewer's trial W50: work touching a person's data), so on or after 28 Dec 03:00Z. The auto-mess session holds the branch at 3fccc79 and has the next follow-up ready locally as three commits (AM.79 to AM.81; the decoy words; AM.73's second window with a 15-minute deleted/<account> note; PManager said keep all three).
- **chess-analyzer #22** (MyChessMaster privacy): round 7 (the owner's decision 2 (b) to (f), main merged in) reviewed r7 CHANGES (RMP.23 to RMP.27); **round 8 pushed, head 99c702bb, CI green; its strong-tier diff check was running at the handover** (review file to be projects/mychessmaster/build/mcm-privacy-review-r8.md, not committed by the subagent).
- **Usage-limit stop** 22 Dec 14:42 to 17:50Z: restarted the #6 r3 Reviewer and Share-a-Deck build day 3 (standing authorization 13).

## 3. Current state

- **Commits (about 13:00Z):** claude-built-apps origin/main cc5159d or later (this handoff on top); hintwise-workflow origin/main adcaa9e2 or later (consistency: 70 findings, 1 new, the known Share-a-Deck record); autocomplete-mess main 39037ef9; myuni main 4163a8f8; chess-analyzer #22 head 99c702bb.
- **Open pull requests:** claude-built-apps #117 (Share-a-Deck m4, the conductor's), #72 (cron-cartographer, Keeper Thu 24 Dec), #37 (draft, HOLD); autocomplete-mess #7 (APPROVE at 3fccc79; waits for the top-tier recheck); chess-analyzer #22 (the owner merges and publishes).
- **Sessions:** the relay (this one, until the takeover); "auto-mess" session_01JyJzMYv9kjjoHyHt9xLRFZ (do not archive; holds #7 at 3fccc79); the Share-a-Deck conductor of build day 4; the AfP expansion session session_01JyJzMVr8aLb1zPfYp4reLR; the Paddle session session_01JyJzMVmMLCD5P562RRmj9g (delegated, do not archive).
- **Subagent at the handover:** none left; the #22 round-8 diff check finished (CHANGES, see Next step 1).

## 4. Next step

**First:** the takeover prompt's steps (move the relay routines, record the takeover, archive session_01JyJzMWbghNE2UZT6hoa2LB once you have started work). Re-check each item against git before starting it.

1. **chess-analyzer #22:** the round-8 diff check came back after the handoff commit: **CHANGES at 99c702bb for RMP.31 to RMP.33** (projects/mychessmaster/build/mcm-privacy-review-r8.md; RMP.32 adds words to the deletion sentence that go to the owner; RMP.34 to RMP.37 carried; raise the test:ui cap with a dated note next time). Run a Builder round 9 for RMP.31 to RMP.33, then one diff check. Earlier text kept for the steps after: APPROVE: tell the owner #22 is ready for them to merge and publish, with (a) and (h) still theirs, and the two new clauses quoted (on the next card). CHANGES: a Builder round 9 (strong) on chore/privacy-faq-refresh, then one diff check.
2. **The new clauses for the owner** (they add to wording the owner chose; put both on the 18:46 card in full): the deletion sentence now ends "...and the games of yours that came from tournament game files, metadb.cc, yottachess.com or another player's public game archive, which stay in the library like any player's (see "Players whose games are in the library", where you may object)"; the transfers line reads "GitHub, Anthropic, Resend, Netlify, Supabase and Google are companies in the United States (Supabase keeps our hosted records there), so what they hold or handle for us is transferred outside the EEA and the UK."
3. **MyChessMaster, decision 3 (i) and RMP.30:** one small PR on chess-analyzer (a Builder, strong): the public Players list shows only members the owner added and library players; and fix `moveTrialMember` writing `players` as {id, color} objects (server/trialmembers.js:53; the fix and test in mcm-privacy-review-r7.md, RMP.30). Then a review; the owner merges.
4. **autocomplete-mess #7:** on or after 2026-12-28T03:00Z, a top-tier recheck of 3fccc79 (and a top-tier recheck of #6's merged code, 39037ef9, promised on the card). APPROVE and CI green: merge with 3fccc79 pinned, live check. Then the auto-mess session pushes its three-commit follow-up (restart branch from main, cherry-pick); PManager opens the PR and calls the Reviewer.
5. **The 18:46 card** (17:46Z): #22's state and the two clauses; (a) and (h) for the owner; the 17 hand-written messes with grim slips (recommend leave them; the auto-mess session's HANDOFF §21); AM.76 (minor security, the platform's: sign the platform's forget call) as a platform follow-up, details kept off public PRs; the optional items; the Let Me Claude That example link (before Tue 29 Dec).
6. **Follow-ups:** PD.3 (nine apps' account.ts copies still carry the old deletion text); DC.2 (other apps' data outside the shared database, for Keeper); forget endpoints for UpvoteMe, PasteMD and YPai; MU.14 and MU.15 (MyUni nits); AM.76 (platform signs its forget call).
7. **Keeper's list (Thu 24 Dec 08:43 Barcelona):** the flaky chess-analyzer admin.test.js engine-queue race; the flaky TPS timing test; TR-scv3-1 to -3; the HintWise footer on separate about.html and /about pages in the next runner change; SPEC AC-50 in Term Puzzle Season; DC.2.
7a. **Share-a-Deck m4 release** (inbox 2026-12-23-share-a-deck-release-m4, T1; #117, head 9976e35, CI green, Manager ACCEPT): not before 2026-12-24T00:00Z (m3 was the app's deploy of 23 Dec). Its question is release with the top-tier recheck carried (recommended, as with autocomplete-mess #6) or hold to 28 Dec. After a release, run platform/supabase/ops/share-a-deck-llm-app.sql through Supabase admin `sql` (the owner approves in GitHub; the owner's yes of 20 Dec covers it).
8. **The daily record for 23 Dec** at the first check after 00:00Z.
9. **Backlog, in order:** admin panels (projects/platform/maintenance/2026-11-28-admin-panels.md); AI for Professors' footer and analytics; the Netlify env tool; MeetMe CI and registry; light and dark for the remaining apps; chessprep root cause.

## 5. Decisions and why

- **Workflow** (owner, 18 Nov; the detail is in hintwise-workflow): roles are separate from vehicles; rules change only by the owner's instruction or a pull request the owner merges; repository files name tiers, never models (the map is routines/tier-map.env); T2 decisions default to the recommendation 24 hours after their first card, T3 never; only PManager merges into deploying branches and runs production workflows.
- **Usage-limit stops** (owner, 8 Dec; CHARTER.md 13): every role's stop is restarted after every reset by whoever started it, without asking; the next card lists the restarts.
- **Release criteria** (PIPELINE.md): APPROVE and ACCEPT on the head, CI green, at most one production deploy per app per UTC day unless the owner says yes, squash with the full sha pinned. A backend-hub redeploy is T3 (so a mult-streak change is kept out of about-page batches).
- **Top-tier trial (W50):** round 1 on the top tier, rounds after it and diff checks on the strong tier, and one top-tier recheck of the approved head before release when the work touches sign-in, a person's data, money, a quota or the hub. Its second week is #34, merged 23 Dec on the owner's yes all. The top tier's weekly limit ran out 22 Dec 18:31Z and resets 2026-12-28T03:00Z.
- **Reporting zone** (owner): Barcelona until 6 January 2027, then Los Angeles.
- **Cards by email** (owner, 2 Dec): cards at 06:46 and 18:46 Barcelona, pushed to inbox/cards/ (emailed to builder@hintwise.org) and sent with SendUserFile; each ends with "Reply `<D><mon><HH:MM> yes all` to take every recommendation on this card" and names each inbox item's id.
- **About pages** (owner, 20 Dec): every app the audit found thin or missing gets a short introduction on its main page and a detailed About page; Data Structures (DSA) is fine as it is.
- **Share-a-Deck** (owner, 20 Dec): "with lots of bells and whistles"; the owner's key only through the gateway, with caps only on the owner's yes (T3).
- **Finder** (owner, 20 Dec): Reddit through the archives with forum_search.py; Finder runs are fired only when no Finder session is running (PManager's rule since 19 Dec).
- **Term Puzzle Season:** "tps limit 3"; "launch term puzzle season once it's live" (done).
- **Secrets:** the 9 Nov JWT exposure is accepted: do not raise rotation again. Never rotate EMAIL_OPTOUT_SECRET or SIGN_IN_HASH_KEY. Never replace DELIVERY_CANARY_KEY.
- **Analytics:** first-party and cookieless. The Monday visit counts stay private.
- **The server move** (owner, 29 Nov): raise it again mid-January 2027 (one-shot routine).
- **Autocomplete Mess sign-in** (owner, 22 Dec): "Deploy asap with login / Do the full fix afterwards": sign-in went live with the honest text about outside deletions; the platform's forget call (#115) is the full fix.
- **MyUni sitemap** (owner, 22 Dec): "Yes to all": an XSL stylesheet, merging three same-person duplicate professor pages, a not-found view for unknown ids (myuni #12).
- **Merging on a strong-tier APPROVE** (owner, 23 Dec, "yes all" to decision 1 option 3 of card 2026-12-23T0548Z): #6 and Share-a-Deck m3 were released on strong-tier approvals after #34 merged; #6 gets a top-tier recheck of its merged code after 28 Dec.
- **Autocomplete Mess retention** (owner, 22 Dec, in the auto-mess session): "12 months retention; keep level first order".
- **NVDA:** "No work on n da or windows machine" (owner, 4 Dec). Do not raise it again.

## 6. Tried and rejected

- Redeploying every app on a runner edit: it ran Netlify out of credits on 2 Nov.
- Pushing or merging to pisanuw/daily-project-ideas main from the relay for others' work: the owner merges pull requests there (the Finder and launch commits are pushed directly under their routines).
- Deleting a branch from the relay: refused through the proxy.
- A `claude -p` child run with only --system-prompt and --safe-mode as a "clean" run: it inherits the cloud session's context (16 Dec).
- reddit.com and PullPush from this container: 403 and 429 (20 Dec); Arctic Shift works.
- Playwright `networkidle` on Let Me Claude That: never settles (Turnstile); use `load` and a short wait.

## 7. Constraints and gotchas

- **Commits:** Conventional Commits (`git config core.hooksPath .git-hooks`); fetch before work and before every push; never force-push main.
- **hintwise-workflow commits:** run `python3 .github/scripts/consistency.py`; its last line must contain " 0 new" (the gate script used on 22 Dec tolerated only the known Share-a-Deck record 2026-12-21T1832Z-junior.json). **Never chain a push after a grep of its output** (a grep succeeds whatever the count; it happened twice, last 726b7a7d): test `[[ "$R" == *" 0 new"* ]]` before pushing. A rule-file change needs its pipe-format ledger line (`time | subject | tier | who/what asked | who | outcome`) in the same push. Ledger and inbox times must not be after their commit; the ledger is append-only. Run records: `project` is a projects/ folder or none/all/next (subagents write "claude-built-apps" or "CHANGES"; fix it), `outcome` lowercase: done, draft, approve, revise, changes, explain, accept, reject, escalated, failed.
- **Merges into production:** the session's safety classifier refuses `gh api -X PUT .../merge` for a production branch; the owner then allows that exact call. Record the refusal, retry once as the turn's last call, and end with "What's left is to ...".
- **Deploys:** claude-built-apps' Deploy workflow runs on a push only when a `**/deploy/target.yml` (or shortcut-sprint/**, code-analogy-forge/**) changes; otherwise dispatch it.
- **GitHub:** `gh api` (REST) only; repository-settings writes and branch deletes are refused.
- **The approval gate:** gated runs show "waiting" until the owner approves them in GitHub; send the run link.
- **Supabase admin:** its logs are public, so print counts only.
- **Never print secrets or put them in workflow inputs. Never ask the owner to paste a key.** No Netlify or Render token here.
- **This session's HTTPS goes through a proxy that re-signs certificates:** a 200 here does not prove a site's certificate.
- **Playwright here:** `require('playwright')`; collect `securitypolicyviolation` events; the HintWise footer is a `site-footer` element with a shadow root.
- **The Watchdog workflow** starts late on GitHub's scheduler; the two-hourly check runs watchdog.py and consistency.py itself at the first checks after 12:17Z and 21:17Z.

## 8. How to run and verify

- **App** (its folder): `npm ci && npm run lint && npm run typecheck && npm run coverage && npm run build`.
- **Before pushing to claude-built-apps main:** `node --test scripts/site-footer.test.mjs` (and scripts/readme-app-count.test.mjs when the README changes).
- **forum_search:** `python3 scripts/test_forum_search.py` in daily-project-ideas; `python3 scripts/forum_search.py --help`.
- **A routine's last run:** list_triggers shows `last_run`; get_session's `post_turn_summary` shows a session stopped on the limit.

## 9. Key files

- **pisan-labs/hintwise-workflow:** CHARTER.md, PIPELINE.md; roles/*/ROLE.md; routines/relay-check.md, relay-handover.md, relay-start.md, build-day.md; decisions/2026-12.md; registry/scheduled-tasks.md; projects/<slug>/; inbox/ and inbox/cards/; reports/ (landing-audit-2026-12-20.md, about-pages-review-*.md); roles/pmanager/KNOWLEDGE.md; roles/finder/ROUTINE.md.
- **claude-built-apps:** BUILD_ROUTINE.md; docs/platform.md and docs/new-app-guide.md; accessibility-lens/deploy/ (the deploy runner); platform/supabase-admin.mjs; CHANGES.md.
- **pisanuw/daily-project-ideas:** scripts/forum_search.py, sources.json, implemented.json, studio.json.

## 10. Background jobs

Times are Barcelona time, with Los Angeles time where the schedule uses it. Ids are in Scheduling.
- **Relay routines** (aimed at this session; move them at takeover): the PManager check every two hours at :46 past the even Barcelona hours (cards at 06:46 and 18:46); the handover check 13:56 (04:56 LA); the session start 14:52 (05:52 LA); one-shots: reporting zone ends (2027-01-05T08:37Z), the server move again (2027-01-15T13:37Z).
- **Owner's routines:** Finder 10:51 (01:51 LA); "Build an idea I choose" 11:49 (02:49 LA; Share-a-Deck, day 4 of 7 on 23 Dec, m4 PR #117); TPT 06:37.
- **Workflow routines:** Monitor daily 08:13; Monitor weekly Mondays 07:37; Keeper Thursdays 08:43 (next 24 Dec); Marketer Mondays 10:23.
- **Workflow Actions (hintwise-workflow):** Watchdog 12:17Z and 21:17Z slots (they run late; the check runs watchdog.py itself); Rules guard; Needs-you email; Marketing email; Weekly email; Checks (failing on the known Share-a-Deck record).
- **Subagents of this session:** none left running.

## 11. Open questions

Waiting on the owner. The newest card is inbox/cards/2026-12-23T0548Z.md (answered "yes all").
1. **MyChessMaster (a):** which Claude plan runs the `claude` command and whether model training is off (the notice's Anthropic sentence depends on it).
2. **MyChessMaster (h):** set `ADMIN_EMAIL=builder@hintwise.org` on the host, or say it may stay.
3. **chess-analyzer #22:** the owner merges and publishes once the review approves (and after (a)).
4. **Let Me Claude That example link** (before Tue 29 Dec).
5. **Answered (auto-mess branches):** the owner told the auto-mess session to push; it reported at 13:15Z that `claude/decoy-words` (7f3b0d4, one commit on main 39037ef, gates and CI green) and `claude/after7-followups` (d43a40b, holding branch on 3fccc79) are pushed, no PRs; #7 unchanged at 3fccc79 (checked by gh api 13:16Z). Next session decides: open a PR from `claude/decoy-words` now (gets the grim wrong choices off the live game sooner; strong-tier review is enough, it touches no sign-in or data) or wait for #7. If it merges first, #7 gets append-only conflicts in CHANGES.md and HANDOFF.md; the auto-mess session merges main into #7 only when asked, and the 28 Dec top-tier recheck then reviews that new head. Recommendation: open the decoy PR now. Both branches may be deleted once merged.
6. **MyUni data rebuild** on the Mac with the ten 301 lines in #12's description.
7. **Owner actions still open:** Term Puzzle Season LinkedIn post 1 (Mon 4 Jan); AI for Professors LinkedIn post Tue 5 Jan 17:00; MyUni Search Console about 31 Dec; AI for Professors post 4 (MERLOT, planned Fri 15 Jan); optional `SUPABASE_DB_URL` for a read-only role.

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

### Relay parameters (session-relay skill)
| Parameter | Value |
|---|---|
| Repository | pisanuw/claude-built-apps; also pisan-labs/hintwise-workflow, pisanuw/daily-project-ideas, pisanorg/yusuf, pisan-labs/let-me-claude-that-for-you, pisan-labs/research-map, pisanuw/chess-analyzer, pisanuw/myuni, pisan-labs/autocomplete-mess, pisanuw/chess-analyzer (push) (in this session); others added when needed |
| Handoff document | HANDOFF.md (this file) |
| Routine time zone | America/Los_Angeles (the check runs on Europe/Madrid) |
| Report time zone | Europe/Madrid (Barcelona) until 6 January 2027, then America/Los_Angeles by default |
| Check | `CRON_TZ=Europe/Madrid 46 0-22/2 * * *`; cards at 06:46 and 18:46 Barcelona |
| Handover check | 04:56 America/Los_Angeles |
| Session start | 05:52 America/Los_Angeles; new sessions are titled "PManager: <Mon D>" |
| Handoff marker | a commit on main titled `docs: the handoff of <D Month>` |
| Merge rule | push to main after `node --test scripts/site-footer.test.mjs` passes |

### Scheduling
- **Earlier sessions:** session_01JyJzMXY6RAmKb5w3vkqBjo ("PManager: Nov 18"); session_01JyJzMZdo2cwHjA4hcPLrcu ("Nov 19"); session_01JyJzMVBimGQPKqzrxuBkMX ("Nov 20"); session_01JyJzMUrEkFwaycALEn2jxc ("Nov 24"); session_01JyJzMZE22xXn5grfKJace9 ("Nov 30"); session_01JyJzMVTpddYonoR2pr3PZZ ("Dec 3"); session_01JyJzMWtWTxjcvyK8VFFZoT ("Dec 4"); session_01JyJzMY6Ub4Sub4pfK5MBTW ("Dec 10"); session_01JyJzMYKAZtg3eqoTqBsQfi ("PManager: Dec 12"); session_01JyJzMVdbFrTxFDPCwUtzz1 ("PManager", depth 0, archived 16 Dec 13:56Z); session_01JyJzMX5gS2wXrhRe2aiuZe ("PManager: Dec 16", depth 1, archived 20 Dec 13:56Z); session_01JyJzMWf3MdPbwQMRQtmW28 ("PManager: Dec 20", depth 2, archived 21 Dec 15:58Z); session_01JyJzMXWH2kozTuLTSMz4uW ("PManager: Dec 21", depth 3, archived 22 Dec 13:58Z). All archived.
- **Previous session (writing this): session_01JyJzMWbghNE2UZT6hoa2LB ("PManager: Dec 22"),** created 22 Dec 13:53Z by session_01JyJzMXWH2kozTuLTSMz4uW (the session start routine); lineage depth 4 of limit 8, so the next session is depth 5. Took over 22 Dec 13:54Z. Hands over at the handover check of 23 Dec (12:56Z) on 533,105 used tokens.
- **Current session: session_01JyJzMZZuMrZvg8B9uVaLdq ("PManager: Dec 23"),** created 23 Dec 13:52Z by session_01JyJzMWbghNE2UZT6hoa2LB (the session start routine); lineage depth 5 of limit 8, so the next session is depth 6. Took over 23 Dec 13:54Z (14:54 Barcelona) and moved the five relay routines to itself: check trig_01U41wQdchgtQ3L4n67nNJ6T; handover check trig_01GHXVeLJYTUaYqGrzprVLpw; session start trig_014XgkABAreuViERdCmV9aD8; one-shots reporting zone trig_0111ee2gTD8qW58xiEnStw8e and server move trig_01E4QdTmavuRoTVApSN1b37Q. The five old ids below are deleted. Archived session_01JyJzMWbghNE2UZT6hoa2LB at 23 Dec 14:00Z (15:00 Barcelona; it was idle, no unpushed work).
- **Relay routines as written at the handover, aimed at session_01JyJzMWbghNE2UZT6hoa2LB** (moved and deleted at the 23 Dec takeover) (move them at takeover: recreate each aimed at the new session with the same name, cron and prompt, then delete the old one; registry/scheduled-tasks.md lists the ids):
  - trig_01Up8943GYQGBSpok6f9ybCR: "PManager check, every 2 hours", `CRON_TZ=Europe/Madrid 46 0-22/2 * * *` (reads routines/relay-check.md);
  - trig_015kz1FCmQdiFU6uhTTn2oz4: "Plabs handoff check: hand over only when due", `CRON_TZ=America/Los_Angeles 56 4 * * *` (reads routines/relay-handover.md);
  - trig_01D9aYDEZbmbebLLD6fZsqzG: "Plabs daily handoff: start the next session (create_session)", `CRON_TZ=America/Los_Angeles 52 5 * * *` (reads routines/relay-start.md);
  - one-shot trig_01JQTaYiWLHy1D6qN9G6YMpq: "HintWise: reporting zone ends 6 Jan", 2027-01-05T08:37Z;
  - one-shot trig_017J73piqg1hEPnE3pLJ52oS: "HintWise: raise the server move again (mid-January)", 2027-01-15T13:37Z.
- **Leave alone** (not aimed at the relay): the owner's routines Finder trig_01NKR83ysfRfzGnpP4WyHJFk, "Build an idea I choose" trig_01BAP9nsXTtxTdpMiwk5GdXE, "TPT daily product builder" trig_013VN2RNYCwh2k3F2ZjgnK6U; the workflow routines Monitor daily trig_01UYXZfnrmu5nBozbutpwJbq, Monitor weekly trig_01LFVjPSBTNb6QCBKc1r37gg, Keeper trig_011fPUzUbmBx8UMYhjtwZCBH, Marketer trig_01753Q4m5drQMFdXXcnPDT5t. Switched-off relay routines of older sessions (cannot fire): "Elf basins" trig_017ABSBTUqGHbFPAenba6wyR and trig_01WBBWcJbyN5cvb2pDCLG3eN; "Chess TD takeover watch" trig_01S3XupgMqeYd1SyUZE1fTyN.
- **Dated tasks:**
  - Wed 23 Dec: the 18:46 card (17:46Z).
  - Thu 24 Dec: Keeper 08:43 (#72; the list in next step 7); the daily record for 23 Dec at the first check after 00:00Z.
  - Mon 28 Dec 03:00Z: the top tier resets: top-tier rechecks of autocomplete-mess #7 (3fccc79) and #6's merged code (39037ef9), then #7's release.
  - Tue 29 Dec: the Let Me Claude That example link (the owner's).
  - About 31 Dec: MyUni Search Console recheck (the owner's).
  - Mon 4 Jan: TPS LinkedIn post 1 (the owner's).
  - 5 Jan 2027 08:37Z: the reporting-zone reminder; Tue 5 Jan 17:00 the LinkedIn post (the owner's).
  - 15 Jan 2027 13:37Z: the server move again; Fri 15 Jan AI for Professors' MERLOT listing (the owner's).
