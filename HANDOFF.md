# Handoff: get users, get noticed (PManager relay)

This is the rolling handoff for the PManager relay (the session-relay skill). Each handover rewrites it; the last section holds the owner's standing instructions, the relay parameters and Scheduling.

- **Written:** 25 December 2026, from the repositories at about 13:00 UTC (14:00 Barcelona).
- **By:** session_01JyJzMZZuMrZvg8B9uVaLdq ("PManager: Dec 23"), for the handover check of 25 December (fired 12:56Z). Condition (1) holds: 509,813 used tokens (get_session, 12:56Z), over the owner's 500,000 mark. Lineage depth 5 of limit 8, so the next session is depth 6: from depth 6 every card carries a line saying so (roles/pmanager/ROLE.md, The relay's depth).
- **The session start:** its routine (trig_014XgkABAreuViERdCmV9aD8) fires at 13:52Z and creates the next session because this commit exists.

## 1. Goal

The owner's words, 2 November 2026: "Get people using these projects, advertise these projects to get customers that may want me to build similar projects for them." "One way to be noticed is for github repos to be noticed, forked and get stars."
- Customers, in order: small businesses, startups, edtech, universities (a strong preference, not absolute). Since 1 December the small-business target is at least a third of new projects, and fun projects are welcome again.
- Every app lives at `<app>.hintwise.org` (MyUni at myuni.top). The ideas site (Studio) is https://hintwise.org.

The owner's words, 18 November 2026: "I want a more structured approach to my web app development ... help me structure it, choose what models should be used for each entity, define their boundaries and write their instructions."
- The result is the HintWise workflow in **pisan-labs/hintwise-workflow** (private), and this session is its **PManager**: roles/pmanager/ROLE.md.

## 2. Status

Times are UTC unless marked Barcelona. The ledger is hintwise-workflow decisions/2026-12.md. The newest card is inbox/cards/2026-12-25T0550Z.md (06:50 Barcelona; actions only, no decisions). The last card with decisions, inbox/cards/2026-12-24T1752Z.md, was answered "24dec18:52 yes all" at about 18:57Z. The daily record for 24 Dec is runs/2026/12/2026-12-25T0147Z-pmanager.json.

**Since the last handoff (commit 'docs: the handoff of 23 December' 3fa66d14, 23 Dec about 13:00Z)**
- **Takeover:** this session took over at 23 Dec 13:54Z, moved five relay routines, archived session_01JyJzMWbghNE2UZT6hoa2LB at 14:00Z (its transcript read afterwards: no owner message after the handoff).
- **Released 23 Dec:** chess-analyzer #24 (self-joined members off the public Players list and off Compare and player pages for other readers; RMP.30): merge commit f0d522e9 at 20:43Z with f0f43c66 pinned, on the owner's "merge chess-analyzer #24". **No deploy from the merge: the mirror changes only when the owner runs publish-web**; live check waits for that.
- **Released 24 Dec (every live check passed):** autocomplete-mess #8 decoy words (merge 897e3c85, 01:47Z; four strong-tier rounds; AM.88 carried); Share-a-Deck m4 (#117 squash 45ca2bd1, Deploy 51485580169; T1 option 1, recheck carried) and its ops file (Supabase admin 51486305604, the owner approved; making from a topic on the owner's key is on with the caps of 20 Dec); myuni #13 (squash 4e76ef31: the owner's rebuild commit fb5cd302 had put the ten 301s after the SPA catch-all, so the merged professors' old addresses answered 404; the owner allowed the merge call after the classifier refused it twice); Term Puzzle Season #120 (test-only, squash 63ad6a64, no deploy); PasteMD #12 mammoth fix (squash 3bd13670 at 18:58Z; message written by hand with no sizes; the owner's .docx upload completed the live check: "paste-md docx upload works"); Misrepresentation Preflight #118 and Student Journey Check #119 (squashes 1bc09921 and 2637782b; one dispatched Deploy run 51648519051; both live checks passed).
- **chess-analyzer #22** (MyChessMaster privacy): round 9 (RMP.31 to RMP.33, RMP.36) approved at 9ff0c81e (r9: RMP.38 to RMP.41 carried). The owner accepted RMP.32's new words ("23dec18:50 yes all"). It waits for the owner's (a) and (h), then the owner merges and publishes.
- **Owner decisions recorded:** "23dec18:50 yes all" (#22 words; #24 merge now on the strong-tier approval with a top-tier recheck after 28 Dec; the 17 hand-written slips stay); "24dec18:52 yes all" (PasteMD #12 and #118/#119 released; Keeper drafts a private mammoth report for the owner on 31 Dec; Accessibility Lens parse5 accepted as not reachable (option 3); Cron Cartographer #72 option 1 with its stop rule on 31 Dec). The owner's Accessibility Lens test: "30 200, 10 429" (the per-address limit holds; item closed). LMCT example link https://letmeclaudethat.hintwise.org/c/wDzTQ4CC is in posts 1 and 3. TPS Netlify analytics "is on".
- **T1 by PManager:** Share-a-Deck m4 release option 1 (23 Dec); #24 PL.1 in scope; Keeper's AC-41 flaky test fix (31 Dec); #118/#119 page limits and their carried minors (31 Dec); Accessibility Lens limit option 1; TPS #120; **Share-a-Deck m5a held (#121) to be released together with m5b in one deploy**.
- **Defaults taken:** none since 23 Dec 05:48Z.

## 3. Current state

- **Commits (about 13:00Z 25 Dec):** claude-built-apps origin/main 2637782 (this handoff on top); hintwise-workflow origin/main 342609f9 or later; chess-analyzer main 5d5dceaa (the owner's home-machine commits a7b5222c "sync with origin/main" at 24 Dec 19:00Z and 5d5dceaa "dec 24 -2" at 21:07Z on top of the #24 merge f0d522e9: the home machine pulled #24, so the mirror publish may already be done; check live before asking again); autocomplete-mess main 897e3c85; myuni main 4e76ef31; pastemd main 3bd13670.
- **Open pull requests:** claude-built-apps #122 (Share-a-Deck m5b, build/share-a-deck-m5b, stacked on #121; head 4de42d31 claimed round-1 fix; review r1 CHANGES, Manager REJECT on AC-61 and AC-68, fix commit 4de42d31 at 12:42Z, recorded 12:54Z; the conductor of build day 6 is working on it), #121 (m5a, head 5b2cd6f, APPROVE and ACCEPT, held for 5b), #72 (cron-cartographer, Keeper 31 Dec), #37 (draft, HOLD); chess-analyzer #22 (the owner's); autocomplete-mess #7 (APPROVE at 3fccc79, waits for the top-tier recheck); pastemd #7 (feat/theme-switch, old, not this relay's work).
- **Sessions:** the relay (this one, until the takeover); "auto-mess" session_01JyJzMYv9kjjoHyHt9xLRFZ (do not archive; holds #7 at 3fccc79 and claude/after7-followups d43a40b, which it rebuilds on main after #7, dropping its copy of the decoy commit); the Share-a-Deck conductor of build day 6; the AfP expansion session session_01JyJzMVr8aLb1zPfYp4reLR; the Paddle session session_01JyJzMVmMLCD5P562RRmj9g (delegated, do not archive).
- **Subagents at the handover:** none running.

## 4. Next step

**First:** the takeover prompt's steps (move the relay routines, record the takeover, archive session_01JyJzMZZuMrZvg8B9uVaLdq once you have started work). Re-check each item against git before starting it.

1. **Share-a-Deck m5b (#122) and m5a (#121):** the conductor of build day 6 runs the round-2 check and Manager's re-check. When the conductor files m5b's release item: release 5a and 5b together in one deploy (inbox 2026-12-24-share-a-deck-release-m5a, answered option 1): merge #121 then #122 retargeted to main, or as the item says; one Deploy run; live check; Manager's live acceptance next build day. Both touch sign-in and people's data, so the W50 trial asks for one top-tier recheck of the combined head after 2026-12-28T03:00Z; if 5b is ready before then, put the choice (release with recheck carried, as m4, or wait) on the card unless the owner's earlier answers cover it.
2. **The owner's open actions** (carry on every card until done): chess-analyzer #22 (a) which Claude plan and whether training is off, (h) ADMIN_EMAIL; then the owner merges and publishes #22. MyChessMaster mirror publish for #24 (`git pull`, `npm run publish-web`, restart the server on the home machine; the home machine pulled #24 on 24 Dec, so first check live whether it is already published); then PManager's live check: the anonymous /api/players and the Players page list no self-joined member, Compare shows the library's spelling.
3. **Mon 28 Dec 03:00Z, the top tier returns:** top-tier rechecks of autocomplete-mess #7 (3fccc79; then merge with it pinned and live check; then the auto-mess session rebuilds claude/after7-followups on main and PManager opens its PR), #6's merged code (39037ef9), Share-a-Deck m4 (9976e35) and 5a with 5b, chess-analyzer #24 (f0d522e9). Pace them (usage limits).
4. **Thu 31 Dec, Keeper:** the mammoth private report draft (for the owner), Cron Cartographer #72 option 1 with its stop rule, #118's carried minors (R1.3-1 to R1.3-5), the AC-41 flaky test, TR-scv3, the footer on separate about pages, SPEC AC-50 in TPS, DC.2.
5. **Follow-ups:** PD.3 (nine apps' account.ts copies still carry the old deletion text); forget endpoints for UpvoteMe, PasteMD and YPai; MU.14 and MU.15; AM.76 (the platform signs its forget call; details off public PRs); Share-a-Deck: one real signed-in generation (D-83's numbers) when Manager or the owner can sign in.
6. **The daily record for 25 Dec** at the first check after 00:00Z 26 Dec.
7. **Backlog, in order:** admin panels (projects/platform/maintenance/2026-11-28-admin-panels.md); AI for Professors' footer and analytics; the Netlify env tool; MeetMe CI and registry; light and dark for the remaining apps; chessprep root cause.

## 5. Decisions and why

- **Workflow** (owner, 18 Nov; the detail is in hintwise-workflow): roles are separate from vehicles; rules change only by the owner's instruction or a pull request the owner merges; repository files name tiers, never models (the map is routines/tier-map.env); T2 decisions default to the recommendation 24 hours after their first card, T3 never; only PManager merges into deploying branches and runs production workflows.
- **Usage-limit stops** (owner, 8 Dec; CHARTER.md 13): every role's stop is restarted after every reset by whoever started it, without asking; the next card lists the restarts.
- **Release criteria** (PIPELINE.md): APPROVE and ACCEPT on the head, CI green, at most one production deploy per app per UTC day unless the owner says yes, merge with the head pinned (claude-built-apps, myuni and pastemd releases are squashed; autocomplete-mess and chess-analyzer use merge commits). A backend-hub redeploy is T3.
- **Top-tier trial (W50, second week merged as #34 on 23 Dec):** round 1 on the top tier, later rounds and diff checks on the strong tier, and one top-tier recheck of the approved head before release when the work touches sign-in, a person's data, money, a quota or the hub. The top tier's weekly limit ran out 22 Dec 18:31Z and resets 2026-12-28T03:00Z; since then releases have gone out on strong-tier approvals with the recheck carried, on the owner's word (#6, m3, #24) or PManager's T1 (m4).
- **Reporting zone** (owner): Barcelona until 6 January 2027, then Los Angeles.
- **Cards by email** (owner, 2 Dec): cards at 06:46 and 18:46 Barcelona, pushed to inbox/cards/ (emailed to builder@hintwise.org) and sent with SendUserFile; each ends with "Reply `<D><mon><HH:MM> yes all` to take every recommendation on this card".
- **About pages** (owner, 20 Dec): every app the audit found thin or missing gets a short introduction on its main page and a detailed About page; Data Structures (DSA) is fine as it is.
- **Share-a-Deck** (owner, 20 Dec): "with lots of bells and whistles"; the owner's key only through the gateway with the caps of 20 Dec (now on).
- **Finder** (owner, 20 Dec): Reddit through the archives with forum_search.py; Finder runs are fired only when no Finder session is running.
- **Term Puzzle Season:** "tps limit 3"; launched.
- **Secrets:** the 9 Nov JWT exposure is accepted: do not raise rotation again. Never rotate EMAIL_OPTOUT_SECRET or SIGN_IN_HASH_KEY. Never replace DELIVERY_CANARY_KEY.
- **Analytics:** first-party and cookieless. The Monday visit counts stay private.
- **The server move** (owner, 29 Nov): raise it again mid-January 2027 (one-shot routine).
- **Autocomplete Mess** (owner, 22 Dec): sign-in live; "12 months retention; keep level first order"; the decoy words leave out grim words (default 23 Dec); the 17 hand-written slips stay (24 Dec).
- **MyChessMaster** (owner, 23 Dec): decision 2 (b) to (f) built; RMP.32's words accepted; self-joined members off the public list (decision 3 (i), #24 merged).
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
- **hintwise-workflow commits:** run `python3 .github/scripts/consistency.py`; since 25 Dec 13:05Z its last line says " 3 new": the known Share-a-Deck record 2026-12-21T1832Z-junior.json, and the conductor's two upper-case outcomes in projects/share-a-deck/runs/2026-12-25T1205Z-manager.json and -reviewer.json (correction records filed beside them, d5742900; the check does not read corrections, so put them on the next card as a baseline question). At 13:46Z two more joined (2026-12-25T1255Z-manager.json 'ACCEPT', -reviewer.json 'APPROVE', corrected beside them): the Share-a-Deck conductor writes upper-case outcomes, so expect more. Before each push, list the `::error` lines and push only if every one beyond the 1832Z record is a Share-a-Deck run record's upper-case outcome. A rule-file change needs its pipe-format ledger line in the same push. Ledger, inbox and card times must not be after their commit: take them from `date -u` and wait for the minute if a card's file name is ahead. On a rejected push, `git fetch` and `git rebase origin/main` (append-only files), then push.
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
- **Relay routines** (aimed at this session; move them at takeover): the PManager check every two hours at :46 past the even Barcelona hours (cards at 06:46 and 18:46); the handover check 13:56 (04:56 LA); the session start 14:52 (05:52 LA); one-shots: reporting zone ends (2027-01-05T08:37Z), the server move again (2027-01-15T13:37Z).
- **Owner's routines:** Finder 10:51 (01:51 LA); "Build an idea I choose" 11:49 (02:49 LA; Share-a-Deck, day 6 of 7 on 25 Dec, m5b #122); TPT 06:37.
- **Workflow routines:** Monitor daily 08:13; Monitor weekly Mondays 07:37; Keeper Thursdays 08:43 (next 31 Dec); Marketer Mondays 10:23.
- **Subagents of this session:** none running.

## 11. Open questions

Waiting on the owner (the newest card, inbox/cards/2026-12-25T0550Z.md, lists them):
1. **MyChessMaster (a):** which Claude plan runs the `claude` command and whether model training is off.
2. **MyChessMaster (h):** set `ADMIN_EMAIL=builder@hintwise.org` on the host, or say it may stay.
3. **chess-analyzer #22:** the owner merges and publishes after (a).
4. **MyChessMaster mirror publish** for #24 (maybe done: the home machine pulled #24 on 24 Dec; check live first).
5. **Owner actions later:** Term Puzzle Season LinkedIn post 1 (Mon 4 Jan); AI for Professors LinkedIn post Tue 5 Jan 17:00; MyUni Search Console about 31 Dec; AI for Professors post 4 (MERLOT, planned Fri 15 Jan); optional `SUPABASE_DB_URL` for a read-only role; the mammoth report Keeper drafts on 31 Dec (the owner sends it or not).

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

### Lessons from 23 to 25 December
- A word-list review loop never ends while a README promises completeness (autocomplete-mess #8 took four rounds); reword the claim so it cannot be broken, and tell the Reviewer not to hunt beyond what is on screen.
- A ninth privacy round converged once the Reviewer was told to mark "fix" only what makes a sentence false today; give that brief from round 5.
- The owner's own data commits can break a release rule (MyUni's 301s after the catch-all); check the live result of an owner's "deployed", not only the words.
- Ledger, inbox and card times written before the commit minute are findings; wait for the minute before committing a card whose name carries it.
- A push to hintwise-workflow can be rejected by another writer's push; fetch, rebase and push again.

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
- **Previous session (writing this): session_01JyJzMZZuMrZvg8B9uVaLdq ("PManager: Dec 23"),** created 23 Dec 13:52Z by session_01JyJzMWbghNE2UZT6hoa2LB (the session start routine); lineage depth 5 of limit 8, so the next session is depth 6. Took over 23 Dec 13:54Z. Hands over at the handover check of 25 Dec (12:56Z) on 509,813 used tokens.
- **Current session: session_01JyJzMVEN1iTTZPEAsKjVzj ("PManager: Dec 25"),** created 25 Dec 13:52Z by session_01JyJzMZZuMrZvg8B9uVaLdq (the session start routine); lineage depth 6 of limit 8 (get_session), so the next session is depth 7 and every card carries the depth line. Took over 25 Dec 13:54Z (14:54 Barcelona). Relay routines now aimed at it: check trig_01NPqes445HWvBxWGEtUCwFn; handover check trig_011JRS2Y8kj3vMy2HbDSZMzm; session start trig_01TE4ygxHtWxMMc7FNdMaV3W; one-shots reporting zone trig_01MHcY7Ys6CXcUV2z6sGbBRF (2027-01-05T08:37Z) and server move trig_01MCvzkAkfAysbULq8sgB2LS (2027-01-15T13:37Z). The five old ids above are deleted. One-shot trig_015Kx6tcdnyNFjKJT75YqHfA (2026-12-28T03:07Z) starts the top-tier rechecks and the Share-a-Deck 5a+5b release (held for it, T1 of 25 Dec 15:47Z). The previous session was archived at 13:55Z (25 Dec, 14:55 Barcelona; status completed, no unpushed work, its transcript read from 13:00Z: no owner message after the handoff).
- **Relay routines as written at the handover, aimed at session_01JyJzMZZuMrZvg8B9uVaLdq** (move them at takeover: recreate each aimed at the new session with the same name, cron and prompt, then delete the old one; registry/scheduled-tasks.md lists the ids):
  - trig_01U41wQdchgtQ3L4n67nNJ6T: "PManager check, every 2 hours", `CRON_TZ=Europe/Madrid 46 0-22/2 * * *` (reads routines/relay-check.md);
  - trig_01GHXVeLJYTUaYqGrzprVLpw: "Plabs handoff check: hand over only when due", `CRON_TZ=America/Los_Angeles 56 4 * * *` (reads routines/relay-handover.md);
  - trig_014XgkABAreuViERdCmV9aD8: "Plabs daily handoff: start the next session (create_session)", `CRON_TZ=America/Los_Angeles 52 5 * * *` (reads routines/relay-start.md);
  - one-shot trig_0111ee2gTD8qW58xiEnStw8e: "HintWise: reporting zone ends 6 Jan", 2027-01-05T08:37Z;
  - one-shot trig_01E4QdTmavuRoTVApSN1b37Q: "HintWise: raise the server move again (mid-January)", 2027-01-15T13:37Z.
- **Leave alone** (not aimed at the relay): the owner's routines Finder trig_01NKR83ysfRfzGnpP4WyHJFk, "Build an idea I choose" trig_01BAP9nsXTtxTdpMiwk5GdXE, "TPT daily product builder" trig_013VN2RNYCwh2k3F2ZjgnK6U; the workflow routines Monitor daily trig_01UYXZfnrmu5nBozbutpwJbq, Monitor weekly trig_01LFVjPSBTNb6QCBKc1r37gg, Keeper trig_011fPUzUbmBx8UMYhjtwZCBH, Marketer trig_01753Q4m5drQMFdXXcnPDT5t. Switched-off relay routines of older sessions (cannot fire): "Elf basins" trig_017ABSBTUqGHbFPAenba6wyR and trig_01WBBWcJbyN5cvb2pDCLG3eN; "Chess TD takeover watch" trig_01S3XupgMqeYd1SyUZE1fTyN.
- **Dated tasks:**
  - Fri 25 Dec: the 18:46 card (17:46Z); Share-a-Deck build day 6 (m5b) running.
  - Sat 26 Dec: the daily record for 25 Dec at the first check after 00:00Z; build day 7 at 11:49 (polish by day 7 at the latest).
  - Mon 28 Dec 03:00Z: the top tier resets: rechecks of autocomplete-mess #7 (3fccc79), #6's merged code (39037ef9), Share-a-Deck m4 and 5a with 5b, chess-analyzer #24 (f0d522e9); then #7's release.
  - Tue 29 Dec: nothing dated left (the LMCT example link is done).
  - Thu 31 Dec: Keeper (mammoth report draft, Cron Cartographer #72, #118 minors, AC-41); about 31 Dec MyUni Search Console (the owner's).
  - Mon 4 Jan: TPS LinkedIn post 1 (the owner's).
  - 5 Jan 2027 08:37Z: the reporting-zone reminder; Tue 5 Jan 17:00 the LinkedIn post (the owner's).
  - 15 Jan 2027 13:37Z: the server move again; Fri 15 Jan AI for Professors' MERLOT listing (the owner's).
