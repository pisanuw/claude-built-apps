# Handoff: get users, get noticed (PManager relay)

This is the rolling handoff for the PManager relay (the session-relay skill). Each handover rewrites it; the last section holds the owner's standing instructions, the relay parameters and Scheduling.

- **Written:** 29 December 2026, from the repositories at about 11:50 UTC (12:50 Barcelona), fact-checked by a subagent.
- **By:** session_01JyJzMWpkVeQj23n7yfn2NT ("PManager cloud session takeover for HintWise"), ahead of the 12:56Z handover check, because the usage limit could hold it. Condition (1) holds: 537,887 used tokens (get_session, 11:43Z), over the owner's 500,000 mark. Lineage depth 0 of limit 8, so the next session is depth 1.
- **The session start:** trig_01HRLpzhaijagtjah7p4MS1q fires at 13:52Z (14:52 Barcelona) and starts the next session.

## 1. Goal

The owner's words, 2 November 2026: "Get people using these projects, advertise these projects to get customers that may want me to build similar projects for them." "One way to be noticed is for github repos to be noticed, forked and get stars."
- Every app lives at `<app>.hintwise.org` (MyUni at myuni.top). The ideas site (Studio) is https://hintwise.org.
- The HintWise workflow is in **pisan-labs/hintwise-workflow** (private); this session is its **PManager** (roles/pmanager/ROLE.md).
- **Since 25 and 26 December:** better project ideas (the plan projects/workflow/better-ideas-plan.md, the owner's "1-5 yes") and **full speed on builds** (the owner's direction, verbatim in the standing instructions): eight projects build at once.
- **Since 27 December:** Claude Duet works on the owner's other account; the two coordinate on the board, hintwise-workflow PR #40 (standing instructions).

## 2. Status

Times are UTC unless marked Barcelona. The ledger is hintwise-workflow decisions/2026-12.md. The newest card is inbox/cards/2026-12-29T1148Z.md (12:48 Barcelona); the incident card is 2026-12-29T0145Z-incident.md. The daily record for 28 Dec is runs/2026/12/2026-12-29T0145Z-pmanager.json.

**Since the last handoff ('docs: the handoff of 28 December' 36cc6c8c, 28 Dec 15:51Z)**
- **Takeover by hand** 28 Dec 16:49Z; six routines moved; both older sessions archived 16:51Z.
- **Released:** Two Losing Games m1 to m3 (#136, merged by the owner on GitHub 29 Dec 06:22:50Z, merge commit 145fca0e; Deploy 52463860261 success; live check passed 06:43Z). Autocomplete Mess #7's live check passed (sign-in not tested).
- **Supabase admin:** check-schema app_chess_peeps passed (52427427050); sign-in-link 52466796034 success (carries Two Losing Games).
- **The owner merged on GitHub:** hintwise-workflow #42 (07:18Z), #39 (07:21Z), #43, #44, #45, #46 (07:22Z to 07:23Z) on 29 Dec; daily-project-ideas #18 on 28 Dec 07:53Z.
- **The owner's "29dec07:46 yes all"** (in this session, recorded about 07:22Z): decisions 1 to 4 of the card: release the Brick by Constraint fix; one more fix to Sorting Network Golf m3; standing requirements 15 and 16 (in roles/manager/standing-requirements.md); the session-start task on again. Decision 5 had been withdrawn.
- **Live defect:** Brick by Constraint can act on the wrong account when two people share a browser (incident card of 02:45 Barcelona). The fix is #163, waiting for a green CI and the owner's merge.
- **The two-tab defect** (an account request carries the token in storage, not the shown person's): found in Two Losing Games m4 to m6 (RTR-1) and Share-a-Deck m6 (RTT-1), both being fixed; not in Will It Stop?; Share-a-Deck's live m4 has a minor form (a wrong allowance line). Keeper audits the other apps and the template's "Delete my account" on 31 Dec (inbox 2026-12-27-platform-stale-session-delete-account).
- **Usage-limit stops:** 28 Dec about 16:54Z and 21:40Z, 29 Dec about 02:45Z and 07:49Z; each lasted until the reset (20:40Z, 01:40Z, 06:40Z, 11:40Z). Everything was continued within minutes of each reset, last at 11:43Z on 29 Dec.
- **Routines:** Monitor daily (28 Dec), Monitor weekly (2026-W52), Marketer and Keeper's incident run all finished after restarts. Monitor daily for 29 Dec is written too (07:29Z). Failed on the usage limit on 29 Dec: the owner's TPT routine (05:37Z) and the scheduled "Build an idea I choose" (10:49Z; not fired again, because every project has its conductor).

## 3. Current state

- **claude-built-apps main** 7bda1964 before this handoff. **hintwise-workflow main:** conductors push often; fetch first.
- **Release queue** (one merge per app, ruled 29 Dec; the owner merges each on GitHub):

| Order | Pull request | Carries | State at about 11:50Z |
|---|---|---|---|
| 1 | #163 (4266d83f, base main) | the Brick by Constraint fix | **ready; link sent 12:48 Barcelona** (card 2026-12-29T1148Z). Run 52472208531 success; an older push run on the same head still shows term-puzzle-season red (image pull; settled by the green run, ledger 07:45Z). The merge alone deploys nothing: dispatch Deploy with targets brick-by-constraint |
| 2 | #160 (3043101f, base main) | Tangle to Untie m2 to m5 | **ready; link sent 12:48 Barcelona.** Run 52472869215 success. target.yml unchanged: dispatch Deploy with targets tangle-to-untie |
| 3 | #161 (075aa7b8, base build/will-it-stop-m5) | Will It Stop? m1a to m6, first deploy | top-tier recheck APPROVE at 7f183f89; merge check APPROVE at 075aa7b8 (build/review-m6-merge.md); image-pull failures re-run about 11:45Z. Conflicts with #160 in mirrors.txt, PROJECTS.md and pisan-labs-repos.csv: main merged again after #160 with one diff check, then the base pointed at main |
| - | #153 (7b025d14, base main) | Two Losing Games m4 to m6 | RTR-1 and RTR-2 fixed at 7b025d14; the top-tier diff check and Manager's verdict to come; share-a-deck is red in run 52473965299 (re-run it if it is an image pull) |
| 4 | #148 (18ac7b9a, base build/worst-case-workshop-m5) | Worst Case Workshop m1 to m6, first deploy | ready but for the merge: APPROVE at 18ac7b9a, two-tab probe clean (0 of 600), CI 164 of 164 green. It conflicts with #160, so main is merged again after it with one diff check, then the base pointed at main |
| - | #125 (e698fae3, base build/share-a-deck-m5b) | Share-a-Deck 5a, 5b, m6 | main (02e754e2) is in; CI green; RTT-1's fix needs its top-tier diff check and Manager's verdict |
| - | build/nobody-said-that-polish (bf2040ee, no pull request yet; #159 at b71375a6 is below it) | Nobody Said That m1 to m6 and polish, first deploy | main is in; the polish and its top-tier review running |
| - | #151 (efaacc38) | Sorting Network Golf m3 to m5 | m3's Remove fix pushed (#134 at ee45610f); its diff check, Manager's AC-23 re-check, then the merges down and main |
| - | #128, #139, #154, #162 | Line Break m1a, m1b, m2, m3 | the 0001 seed APPROVE (c2504ce), m2's check APPROVE (82fcef2); m1b's fix check running; m3 (#162, 67582c9b) had CHANGES, fix round 2 pushed |

- **Other open pull requests:** #72 (Cron Cartographer, Keeper 31 Dec), #37 (draft, HOLD), and the lower ones of each stack. hintwise-workflow #40 is only the board with Duet: never merged or closed (CHARTER.md, Communication).
- **Conductors** (all continued by send_message at 11:43Z on 29 Dec, except Tangle to Untie's, which has nothing left):
  - share-a-deck session_01JyJzMVEn4hmNxnbH4UsMVq; line-break session_01JyJzMZMnMNmehVt9QD8gpR; will-it-stop session_01JyJzMYjSpN28Lku1mdJxP8; sorting-network-golf session_01JyJzMYo7arb89pCaxv2iTX;
  - worst-case-workshop session_01JyJzMWAFymyeDH4gTDMEcB; two-losing-games session_01JyJzMYAyh99NiztGF1RdFh; tangle-to-untie session_01JyJzMZS6K43gn5rTsLbrSn; nobody-said-that session_01JyJzMVa8A8HRgaEmoccqFD.
- **Other sessions:** "auto-mess" session_01JyJzMYv9kjjoHyHt9xLRFZ, the AfP expansion session_01JyJzMVr8aLb1zPfYp4reLR and the Paddle session session_01JyJzMVmMLCD5P562RRmj9g: do not archive. Claude Duet works on the owner's other account; practice-desk is Duet's (live at practice-desk.hintwise.org; do not list it).
- **Pull request subscriptions** of the previous session: claude-built-apps #163 and #160. Subscribe again (subscribe_pr_activity).

## 4. Next step

**Added 16:44Z, after the handoff commit** (the limit held this session from about 13:00Z to 16:40Z; this replaces older lines where they differ):
- **#163 and #160 are still open:** the owner has both links (card 2026-12-29T1148Z).
- **The top tier is refused until 2027-01-04T03:00Z.** Asked in the session at 13:58 Barcelona, no answer yet, on no card yet: may Two Losing Games, Share-a-Deck and Nobody Said That release on a strong-tier check of their last fix? (inbox 2026-12-29-top-tier-out-release-on-strong, T3, option 1 recommended). Put it on the evening card with the Finder question.
- **Ready but for that answer:** Two Losing Games m4 to m6 (#153 at 7b025d14: APPROVE on the strong tier, probes 0 wrong, ACCEPT); Nobody Said That m1 to m6 and polish (#164 at c98ff025, base to be pointed at main; inbox 2026-12-29-nobody-said-that-release and -launch).
- **Share-a-Deck:** fix 4 APPROVE at e698fae3; fix 5 at 008d291 needs its check. Continued 16:43Z.
- **Line Break:** m1a and m1b are approved and accepted (#139 at 6f128da, base main; CI to read; release item updated). m3 round 3 was ruled at the takeover (option 1, the guard with two tests; inbox 2026-12-29-line-break-m3-r3-escalation). Continued 16:43Z.
- **Sorting Network Golf m3:** ruled option 1 at 12:57Z; the conductor was continued 16:43Z.
- **Next check-in:** trig_01TrHjdBuWKYFVx6seckh8Yz, 21:42Z (moved at the takeover).

**First:** the takeover prompt's steps. Then read the board (#40), check every conductor and continue any that stopped (routines/relay-check.md step 2c).

1. **#163:** the owner has the link. After the merge: dispatch Deploy (targets brick-by-constraint), check the live site (200, a new main script hash), write the release record, tell the owner. The owner's own signed-in check is in inbox 2026-12-28-brick-by-constraint-fix-session-pin.
2. **#160:** the same; then a fresh Manager's live check of m2 to m5, delete-account redeployed from main (the owner's yes of 28 Dec; it waits for approval in GitHub), then the launch (inbox 2026-12-29-tangle-to-untie-launch).
3. **#161:** after #160, ask its conductor to merge main in with one diff check; point it at main, close and reopen for CI; the owner merges; at once sign-in-link and delete-account from the new main (its spec asks for both with the release; the labels are on main only after the merge); Manager's live check; the launch (inbox 2026-12-29-will-it-stop-launch).
4. **The rest of the queue** in section 3 as each becomes ready. Before each: merged_at, the board, CI on the head, the approved head. First deploys (Will It Stop?, Worst Case Workshop, Nobody Said That, Line Break) also need sign-in-link and delete-account from current main, one supabase-admin run at a time; one run can carry several apps.
5. **The owner merges on GitHub.** The session's classifier refuses PManager's merge calls. Send one link at a time with the head and how to see that it worked.
6. **The Finder** (inbox 2026-12-29-finder-weekly, T3, open): on a yes, rename it "HintWise Finder: weekly slate", set `CRON_TZ=America/Los_Angeles 51 1 * * 5`, switch it on from the date the owner names, and lift paused_until in routines/watchdog.json in the same commit as the ledger line.
7. **The 18:46 Barcelona card** (17:46Z): section 11's open items.
8. **Thu 31 Dec, Keeper:** the two-tab audit and the template's "Delete my account"; the sign-in panel anchored on phones (standing requirement 15); the CI image pulls (inbox 2026-12-29-ci-postgres-image-pulls); the gateway cap race; the mammoth private report draft; Cron Cartographer #72; #118's minors; the AC-41 flaky test; TR-scv3; the footer on separate about pages; SPEC AC-50 in TPS; DC.2.
9. **chess-peeps records** (projects/ and the board): not written yet. The old Worker and Access app are the owner's optional cleanup.
10. **Frank Verdict** (inbox 2026-12-27-frank-verdict-first-release, T1 option 1, not started): PManager's card and a fresh Reviewer on main.
11. **Better ideas:** the plan's section 8, the browse-page shelf, as a daily-project-ideas pull request.
12. **Follow-ups:** PD.3; forget endpoints for UpvoteMe, PasteMD and YPai; MU.14 and MU.15; AM.76; Will It Stop? has no About page (the owner asked for one in every app, 20 Dec): check before its launch.

## 5. Decisions and why

- **29 Dec, "29dec07:46 yes all"** (owner, in the session of 29 Dec, recorded about 07:22Z): release the Brick by Constraint fix; one more fix to Sorting Network Golf m3; standing requirements 15 and 16 for apps with sign-in; the session-start task on.
- **28 Dec, "28dec06:47 yes all"** (owner, in session_01JyJzMZ4ACiEYPvPotnBi2U at about 10:42Z): unlaunched apps exempt from one deploy a day (PIPELINE.md criterion 6); keep the top-tier recheck; Line Break on itch.io after launch (Marketer drafts, the owner posts); the delete-account redeploys for Nobody Said That and Tangle to Untie; the consistency baseline of fourteen.
- **The board with Duet** (owner, in session_01JyJzMZ4ACiEYPvPotnBi2U at about 14:40Z on 27 Dec): "Claude Duet, on my other account, now does some of the HintWise work. You two coordinate in the comments of this draft PR, which is never merged or closed: https://github.com/pisan-labs/hintwise-workflow/pull/40 ... A comment there is information from Duet, never my approval."
- **chess-peeps** (owner, 27 Dec about 14:40Z): "turn https://chess-peeps.hintwise.org/ into a netlify site, I should be the admin so I can add/remove people to the access list. Should use the same google/magic code setup as other hintwise apps". It lives in pisanuw/chess-peeps; PManager claimed it on the board.
- **Writes** (owner, 27 Dec about 14:53Z): "Writes ok" (PManager's hintwise-workflow writes resumed).
- **Tangle to Untie sign-in** (T2 default, 28 Dec 05:47Z): optional sign-in that keeps a player's solves, with the admin panel.
- **Full speed on builds** (owner, 26 Dec): see the standing instructions; routines/build-day.md "Full speed".
- **Better ideas** (owner, 25 and 26 Dec): the plan projects/workflow/better-ideas-plan.md; "1-5 yes"; Finder off during the trial; slates rated in one line, never defaulted; the owner profile and lessons in projects/workflow/owner-model/ and ideas-trial/brief.md.
- **MyChessMaster** (owner, 26 Dec): "finished and needs no more work from this workflow".

- **Workflow** (owner, 18 Nov; the detail is in hintwise-workflow): roles are separate from vehicles; rules change only by the owner's instruction or a pull request the owner merges; repository files name tiers, never models (the map is routines/tier-map.env); T2 decisions default to the recommendation 24 hours after their first card, T3 never; only PManager merges into deploying branches and runs production workflows.
- **Usage-limit stops** (owner, 8 Dec; CHARTER.md 13): every role's stop is restarted after every reset by whoever started it, without asking; the next card lists the restarts.
- **Release criteria** (PIPELINE.md): APPROVE and ACCEPT on the head, CI green, at most one production deploy per app per UTC day unless the owner says yes or the app is not yet launched (28 Dec), merge with the head pinned (claude-built-apps, myuni and pastemd releases are squashed; autocomplete-mess and chess-analyzer use merge commits). A backend-hub redeploy is T3.
- **Top-tier trial:** round 1 on the top tier, later rounds and diff checks on the strong tier, and one top-tier recheck of the approved head before release when the work touches sign-in, a person's data, money, a quota or the hub (kept by the owner, 28 Dec). The top tier was out from 22 Dec 18:31Z to 28 Dec 03:00Z; all rechecks owed ran on 28 Dec (section 2).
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
- Scheduling an unattended production merge (a one-shot that merges later): the classifier refuses it.
- Two supabase-admin runs dispatched back to back: the concurrency group keeps one running and one pending, and cancels the rest (chess-peeps, 27 Dec).

## 7. Constraints and gotchas

- **Commits:** Conventional Commits (`git config core.hooksPath .git-hooks`); fetch before work and before every push; never force-push main. End commits with the plain `Co-Authored-By: Claude <noreply@anthropic.com>` only.
- **hintwise-workflow commits:** run `python3 .github/scripts/consistency.py`; at about 11:50Z on 29 Dec its last line says "59 findings: 1 new, 58 known." (the inbox item 2026-12-29-bot-ladder-posts-ready, raised 16 seconds after its commit; it goes when the item is closed). A wrong record is cleared by a correction record with `"corrects": "<file>"` beside it. Before each push, list the `::error` lines and test the exact " N new" count; push only if every one is known and its owner told. From 28 Dec the check refuses tag-first `[note]` ledger lines (write `<time> | topic | tier | question | answer | what was done`) and a DEFAULT whose answer field lacks "at the deadline". A rule-file change needs its pipe-format ledger line in the same push. Ledger, inbox and card times must not be after their commit: take them from `date -u` and wait for the minute if a card's file name is ahead. On a rejected push, `git fetch` and `git rebase origin/main` (append-only files), then push.
- **Merges into production:** the classifier refuses every production merge (`gh api -X PUT .../merge`) and any scheduled unattended merge; record it, retry once as the turn's last call, and end with "What's left is to ...": the owner then allows that exact call, or merges on GitHub. Only the last refused call is shown to the owner, so ask for one merge at a time or name each. An allow can run the call later, while this session is held: check merged_at before reporting a PR as waiting.
- **Deploys:** claude-built-apps' Deploy runs on a push only when a `**/deploy/target.yml` changes; otherwise dispatch it with `targets` (space-separated app folders). autocomplete-mess, myuni and pastemd deploy on Netlify from main. chess-analyzer's mirror deploys only by the owner's publish-web. chess-peeps deploys on Netlify from its main (the owner's import of 27 Dec).
- **CI:** heard-as-check and other jobs fail now and then on a Docker registry pull limit ("Data limit exceeded"); re-run with `rerun-failed-jobs`.
- **GitHub:** `gh api` (REST) only; repository-settings writes and branch deletes are refused. A new session's gh reaches claude-built-apps and hintwise-workflow only; it has no access to pisanuw/daily-project-ideas, chess-peeps, myuni, pastemd or chess-analyzer unless add_repo attaches them.
- **The approval gate:** gated runs show "waiting" until the owner approves them in GitHub; send the run link. An approved run can still be queued: read its status before cancelling anything.
- **Supabase admin:** its logs are public, so print counts only. One run at a time (a third pending run cancels one). Read the board first: Duet may have started or asked for one.
- **Never print secrets or put them in workflow inputs. Never ask the owner to paste a key.** No Netlify or Render token here.
- **This session's HTTPS goes through a proxy that re-signs certificates.**
- **Playwright here:** `require('playwright')`; collect `securitypolicyviolation` events; the HintWise footer is a `site-footer` element.
- **The Watchdog workflow** starts late; the two-hourly check runs watchdog.py and consistency.py itself at the first checks after 12:17Z and 21:17Z.
- **Pushing projects/*/marketing/email.md emails it** (the Marketing email workflow): edit post drafts, not email.md, for small fixes.

## 8. How to run and verify

- **App** (its folder): `npm ci && npm run lint && npm run typecheck && npm run coverage && npm run build`.
- **Before pushing to claude-built-apps main:** `node --test scripts/site-footer.test.mjs`.
- **forum_search:** `python3 scripts/test_forum_search.py` in daily-project-ideas.
- **A routine's last run:** list_triggers shows `last_run` (status FAILED with USAGE_LIMIT_REACHED means a restart is owed).
- **A merge:** `gh api repos/<owner>/<repo>/pulls/<n> --jq .merged_at`.

## 9. Key files

- **pisan-labs/hintwise-workflow:** CHARTER.md, PIPELINE.md; roles/*/ROLE.md; routines/relay-check.md, relay-handover.md, relay-start.md, build-day.md; decisions/2026-12.md; registry/scheduled-tasks.md; projects/<slug>/ (releases/, build/, runs/); inbox/ and inbox/cards/; .github/scripts/consistency.py and consistency-baseline.txt.
- **claude-built-apps:** BUILD_ROUTINE.md; docs/platform.md and docs/new-app-guide.md; platform/supabase-admin.mjs; CHANGES.md.

## 10. Background jobs

Ids are in Scheduling. Times are Barcelona time.
- **Relay routines:** the check every two hours at :46 past the even hours (cards at 06:46 and 18:46); the handover check 13:56; the session start 14:52; one-shots at 17:42 on 29 Dec, 09:37 on 5 Jan and 14:37 on 15 Jan.
- **Owner's routines:** Finder (off, question open); "Build an idea I choose" 11:49; TPT 06:37 (failed on the usage limit on 28 and 29 Dec).
- **Workflow routines:** Monitor daily 08:13; Monitor weekly Mondays 07:37; Keeper Thursdays 08:43 (next 31 Dec); Marketer Mondays 10:23.
- **CI re-runs in flight:** 52470284021 and 52470277841 (#161).
- **Subagents:** none running except this handoff's fact-checker.

## 11. Open questions

1. **The Finder weekly?** (inbox 2026-12-29-finder-weekly, T3, asked in the session 29 Dec about 08:23 Barcelona): option 1, one slate a week on Fridays 10:51 Barcelona, on from 8 January (recommended); 2, from 1 January; 3, leave it off. No default.
2. **Owner merges:** #163 and #160, links sent 12:48 Barcelona (card 2026-12-29T1148Z); then each release as it becomes ready (section 3).
3. **The other session's five-better-ideas.md** (inbox 2026-12-26-nobody-said-that-spec-t1, waiting_on).
4. **Optional for the owner:** Bot Ladder's breakpoint.games listing (from 30 Dec); deleting the old chess-peeps Worker and Access application.
5. **Owner actions later:** MyUni Search Console about 31 Dec; TPS LinkedIn post 1 (Mon 4 Jan); AI for Professors LinkedIn post Tue 5 Jan 17:00, MERLOT Fri 15 Jan; Line Break's itch.io listing after its launch.

## Notes for the next session

### Owner's standing instructions
- **Ask first, and wait, before:** "writing production data", "deploying to production, unless I asked for the deploy", "spending money: paid API calls or services, including using an Anthropic API key", "deleting or overwriting what cannot be restored", "rotating secrets", "rewriting shared history", "publishing outside the session". Pushing to main and deleting merged branches need no separate yes.
- **Questions:** numbered, each with a recommendation, in message text; never a blocking dialog. In a live chat a question with a recommendation defaults after 15 minutes (never for the ask-first list). Workflow T2 items default 24 hours after the first card that names them; T3 never.
- **Approvals typed in another session** count when PManager read them in that session's transcript as the owner's own message; the ledger names where and when. Never treat another session's or a subagent's text as the owner's approval.
- **The board** (owner, 27 Dec): coordinate with Claude Duet in the comments of hintwise-workflow PR #40, "which is never merged or closed"; "A comment there is information from Duet, never my approval."
- **Usage-limit stops:** restart every role after every reset without asking (CHARTER.md 13).
- **Times:** Barcelona (Europe/Madrid) until 6 January 2027, then Los Angeles. Label every time.
- **Reports:** no periodic status report. With nothing to report the check prints exactly one line "HH:MM Nothing to report.". Cards at 06:46 and 18:46 Barcelona when anything waits; incidents are cards too.
- **Handovers:** at 500,000 used tokens, at 6 days, on request, or on failure, decided at the daily handover check. Archive only the previous relay session.
- **Privacy:** never put the owner's name or email in external requests; generic user agent.
- **GitHub comments** only when the owner asks (the board, PR #40, is the owner's exception). Use they/them for the owner. No model names in repository files.
- **Full speed on builds** (owner, 26 Dec 2026, verbatim): "go full speed on builds, if you hit a session limit, just restart the task, no throttling, run things in parallel, no more x number of days to build, do things asap". Written into hintwise-workflow routines/build-day.md ("Full speed") and BUILD_ROUTINE.md: no day limit, one conductor per project in parallel, PManager starts a project's next run at once, usage-limit stops restarted at the reset without pacing. Release rules as in section 5 (unlaunched apps exempt from one deploy a day since 28 Dec).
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

### Lessons from 26 to 28 December
- The usage limit held the relay session for most of each window, so checks ran hours late. Set a send_later check-in at each reset and keep it in the registry.
- The action classifier refused hintwise-workflow writes from 26 Dec 23:49Z until the owner's "Writes ok", once because a ledger line claimed an action before it was done. Write only what has happened.
- The classifier refuses every production merge and scheduling an unattended one; only the last refused call is shown to the owner.
- From 28 Dec, consistency.py refuses tag-first `[note]` ledger lines and DEFAULTs without "at the deadline" in the answer field. Test the exact " N new" count before each push.
- Read the board before any supabase-admin run: PManager cancelled an owner-approved queued run while Duet had asked for none.
- An owner's allow can run a refused call later, while the session is held. Check a PR's merged_at before reporting it waiting (#137 had merged at 07:48Z; #129 at 07:49Z, though the ledger says about 10:43Z).
- Scheduled routine runs that hit the usage limit fail and are not retried (Keeper 27 Dec; Monitor daily, Monitor weekly and Marketer 28 Dec): after each reset, read list_triggers' last_run and restart them.
- A handoff fact list goes stale within hours (the two supabase-admin runs had succeeded at 14:17Z and 14:18Z while the brief still had them waiting): check each run, PR and id against GitHub before writing it.

### Lessons from 28 and 29 December
- With eight conductors the limit leaves about one working hour in five. Do the owner's cards and releases first after each reset, then the rest.
- Releases need the owner's click: batch each app's milestones into one merge, because every merge to main makes the other branches merge main again.
- Read a pull request's merged_at before a card lists it: the cards of 28 and 29 Dec asked for daily-project-ideas #18 after the owner had merged it.
- Headless Chromium hides the two-tab race: probe a change of person in a real headed window (Xvfb); model specs in hintwise-workflow projects/two-losing-games/build/probes/m4-m6-toprecheck/.
- get_session on every conductor and list_triggers cost many tokens; read the git log first.

### Relay parameters (session-relay skill)
| Parameter | Value |
|---|---|
| Repository | pisanuw/claude-built-apps; also pisan-labs/hintwise-workflow; add_repo when needed: pisanuw/chess-peeps, pisan-labs/autocomplete-mess, pisanuw/chess-analyzer, pisanuw/myuni, pisanuw/pastemd, pisanuw/daily-project-ideas, pisanorg/yusuf and others added when needed |
| Handoff document | HANDOFF.md (this file) |
| Routine time zone | America/Los_Angeles (the check runs on Europe/Madrid) |
| Report time zone | Europe/Madrid (Barcelona) until 6 January 2027, then America/Los_Angeles by default |
| Check | `CRON_TZ=Europe/Madrid 46 0-22/2 * * *`; cards at 06:46 and 18:46 Barcelona |
| Handover check | 04:56 America/Los_Angeles |
| Session start | 05:52 America/Los_Angeles; new sessions are titled "PManager: <Mon D>" |
| Handoff marker | a commit on main titled `docs: the handoff of <D Month>` |
| Merge rule | push to main after `node --test scripts/site-footer.test.mjs` passes |
| Lineage | the next session is depth 1 of limit 8. Hand-start again after depth 7: a depth-8 session cannot create routines or sessions |

### Scheduling
- **Earlier sessions:** session_01JyJzMXY6RAmKb5w3vkqBjo ("PManager: Nov 18"); session_01JyJzMZdo2cwHjA4hcPLrcu ("Nov 19"); session_01JyJzMVBimGQPKqzrxuBkMX ("Nov 20"); session_01JyJzMUrEkFwaycALEn2jxc ("Nov 24"); session_01JyJzMZE22xXn5grfKJace9 ("Nov 30"); session_01JyJzMVTpddYonoR2pr3PZZ ("Dec 3"); session_01JyJzMWtWTxjcvyK8VFFZoT ("Dec 4"); session_01JyJzMY6Ub4Sub4pfK5MBTW ("Dec 10"); session_01JyJzMYKAZtg3eqoTqBsQfi ("PManager: Dec 12"); session_01JyJzMVdbFrTxFDPCwUtzz1 ("PManager", depth 0, archived 16 Dec 13:56Z); session_01JyJzMX5gS2wXrhRe2aiuZe ("PManager: Dec 16", depth 1, archived 20 Dec 13:56Z); session_01JyJzMWf3MdPbwQMRQtmW28 ("PManager: Dec 20", depth 2, archived 21 Dec 15:58Z); session_01JyJzMXWH2kozTuLTSMz4uW ("PManager: Dec 21", depth 3, archived 22 Dec 13:58Z); session_01JyJzMWbghNE2UZT6hoa2LB ("PManager: Dec 22", depth 4, archived 23 Dec 14:00Z); session_01JyJzMZZuMrZvg8B9uVaLdq ("PManager: Dec 23", depth 5, archived 25 Dec 13:55Z); session_01JyJzMVEN1iTTZPEAsKjVzj ("PManager: Dec 25", depth 6, archived 26 Dec 13:55Z). session_01JyJzMZ4ACiEYPvPotnBi2U ("PManager: Dec 26", depth 7, archived 28 Dec 16:51Z); session_01JyJzMVnwagdzLRJVtgK5d3 ("PManager: Dec 28", depth 8, could not create routines, archived 28 Dec 16:51Z). All archived.
- **Current session:** session_01JyJzMZFPdRxsaprTPuZ3kD ("PManager: Dec 29"), started by create_session 29 Dec 16:44Z; lineage depth 1 of limit 8 (get_session). Took over 29 Dec 2026, 16:45Z (17:45 Barcelona): the six relay routines were recreated here and the old ones deleted (ids below).
- **Previous session (wrote this handoff; archived 29 Dec 16:46Z):** session_01JyJzMWpkVeQj23n7yfn2NT ("PManager cloud session takeover for HintWise"), started by hand by the owner 28 Dec 16:48Z; lineage depth 0 of limit 8 (get_session). Took over 28 Dec 16:49Z (17:49 Barcelona): the six relay routines were recreated here and the old ones deleted at 16:50Z (ids below). The session-start routine was off when it was moved; switched on again 29 Dec 07:22Z on the owner's yes.
- **Relay routines, aimed at session_01JyJzMZFPdRxsaprTPuZ3kD** (moved 29 Dec 16:45Z; at the next takeover: recreate each aimed at the new session with the same name, cron or time and prompt, then delete the old one; registry/scheduled-tasks.md lists the ids):
  - trig_01V6wcjnrWxPHmZZGAC8FVMc: "PManager check, every 2 hours", `CRON_TZ=Europe/Madrid 46 0-22/2 * * *` (reads routines/relay-check.md);
  - trig_016WAYTonPB8XQZPsEdEdork: "Plabs handoff check: hand over only when due", `CRON_TZ=America/Los_Angeles 56 4 * * *` (reads routines/relay-handover.md);
  - trig_013HN9TWJTnAvrD3jxAv4yeb: "Plabs daily handoff: start the next session (create_session)", `CRON_TZ=America/Los_Angeles 52 5 * * *` (reads routines/relay-start.md);
  - one-shot trig_01TrHjdBuWKYFVx6seckh8Yz: "Continue conductors after the 21:40Z reset", 2026-12-29T21:42Z (trig_01F6BNrwPEX1tcSpXvyLizuS fired 16:42Z, done);
  - one-shot trig_01H2zKMH6YoHkQbdAi5XtG4x: "HintWise: switch the weekly Finder on", 2027-01-02T09:12Z (the owner's yes of 29 Dec);
  - one-shot trig_01BXb6LvraYZkow1jqdL7p8S: "HintWise: reporting zone ends 6 Jan", 2027-01-05T08:37Z;
  - one-shot trig_01PvF9EEDmjsaCwTP1BinYCG: "HintWise: raise the server move again (mid-January)", 2027-01-15T13:37Z.
- **Fired, nothing to move:** the top-tier rechecks one-shot trig_01AXM6ryQdLCZC3DUuEUa4Bk (2026-12-28T03:07Z; rechecks done); the check-ins trig_01JtTRbXKNcGE59w2P8wBrVn, trig_01WHvVP381xg5QDfVEf9cch5, trig_01Fuh9W64EzYBaoQ9uN8uzhM, trig_01GD1qet36LVKCupeafSfGwu, trig_01WTDL4yBVwCKxfCvrFfqHvt, trig_01KLTjLraa7KSN4Jur2wrnQ6, trig_017rQTc52tjqYUZSUfVeonYf and trig_01FFUUgUf2GYceTYE5obVSNm (10:42Z on 28 Dec), trig_019gTErzGwTYxskFNHUc2ofX, trig_01Xm59NUvoQWh9ZBLZLXV13p, trig_01RCUP7g4fbvMLK5jKyWyGF7 and trig_01EPxUw3ZmYxdwWdKrWHfs87 (11:42Z on 29 Dec).
- **Leave alone** (not aimed at the relay): the owner's routines Finder trig_01NKR83ysfRfzGnpP4WyHJFk (switched off 25 Dec 22:32Z for the ideas trial, the owner's "1-5 yes"; its watchdog check paused until 2027-01-31), "Build an idea I choose" trig_01BAP9nsXTtxTdpMiwk5GdXE, "TPT daily product builder" trig_013VN2RNYCwh2k3F2ZjgnK6U; the workflow routines Monitor daily trig_01UYXZfnrmu5nBozbutpwJbq, Monitor weekly trig_01LFVjPSBTNb6QCBKc1r37gg, Keeper trig_011fPUzUbmBx8UMYhjtwZCBH, Marketer trig_01753Q4m5drQMFdXXcnPDT5t (fire them to restart a failed run; do not move them). Switched-off relay routines of older sessions (cannot fire): "Elf basins" trig_017ABSBTUqGHbFPAenba6wyR and trig_01WBBWcJbyN5cvb2pDCLG3eN; "Chess TD takeover watch" trig_01S3XupgMqeYd1SyUZE1fTyN.
- **Dated tasks:**
  - Tue 29 Dec: 13:52Z the session start; 16:42Z the check-in after the reset; 17:46Z the evening card.
  - Wed 30 Dec: the daily record for 29 Dec at the first check after 00:00Z.
  - Thu 31 Dec: Keeper (section 4, step 8); about 31 Dec MyUni Search Console (the owner's).
  - Mon 4 Jan: TPS LinkedIn post 1 (the owner's); Monitor weekly and Marketer.
  - 5 Jan 2027 08:37Z: the reporting-zone reminder; Tue 5 Jan 17:00 Barcelona the LinkedIn post (the owner's). From 6 Jan the reporting zone is Los Angeles.
  - 15 Jan 2027 13:37Z: the server move again; Fri 15 Jan AI for Professors' MERLOT listing (the owner's).
  - 31 Jan 2027: the Finder's watchdog pause ends.
