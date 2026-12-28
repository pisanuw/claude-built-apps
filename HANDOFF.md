# Handoff: get users, get noticed (PManager relay)

This is the rolling handoff for the PManager relay (the session-relay skill). Each handover rewrites it; the last section holds the owner's standing instructions, the relay parameters and Scheduling.

- **Written:** 28 December 2026, from the repositories at about 15:50 UTC (16:50 Barcelona).
- **By:** session_01JyJzMZ4ACiEYPvPotnBi2U ("PManager: Dec 26"), for the handover check of 28 Dec (fired 12:56Z; held by the usage limit until the 15:40Z reset). Condition (1) holds: 603,996 used tokens (get_session, about 15:50Z; 86% of the 700,000 window), over the owner's 500,000 mark. Lineage depth 7 of limit 8, so the next session is depth 8, the last one create_session can make: every card carries the depth line, and after the depth-8 session the owner starts the relay by hand.
- **The session start:** its routine (trig_01UR8DSTrKr5yb71gmYE4Evj) fired at 13:52Z, before this commit; this session runs the start by hand once the commit is on main (as on 21 and 26 Dec).

## 1. Goal

The owner's words, 2 November 2026: "Get people using these projects, advertise these projects to get customers that may want me to build similar projects for them." "One way to be noticed is for github repos to be noticed, forked and get stars."
- Every app lives at `<app>.hintwise.org` (MyUni at myuni.top). The ideas site (Studio) is https://hintwise.org.
- The HintWise workflow is in **pisan-labs/hintwise-workflow** (private); this session is its **PManager** (roles/pmanager/ROLE.md).
- **Since 25 and 26 December:** better project ideas (the plan projects/workflow/better-ideas-plan.md, the owner's "1-5 yes") and **full speed on builds** (the owner's direction, verbatim in the standing instructions): eight projects build at once.
- **Since 27 December:** Claude Duet works on the owner's other account; the two coordinate on the board, hintwise-workflow PR #40 (standing instructions).

## 2. Status

Times are UTC unless marked Barcelona. The ledger is hintwise-workflow decisions/2026-12.md (last PManager line 2026-12-28T11:47Z at this handover). The newest card is inbox/cards/2026-12-28T0547Z.md (06:47 Barcelona). The daily record for 27 Dec is runs/2026/12/2026-12-28T0044Z-pmanager.json.

**Since the last handoff (commit 'docs: the handoff of 26 December' 97cc1d7, 26 Dec 13:53Z)**
- **Takeover:** this session took over at 26 Dec 13:54Z, moved six relay routines, archived session_01JyJzMVEN1iTTZPEAsKjVzj at 13:55Z.
- **Usage-limit stops:** the account's five-hour limit stopped all eight conductors and this session about every five hours (26 Dec about 14:42Z and 19:37Z; 27 Dec about 00:53Z, 05:53Z, 10:55Z, 15:37Z, 21:00Z; 28 Dec about 02:05Z, about 06:20Z and about 11:50Z: no commit landed in hintwise-workflow from 06:16Z to 10:45Z or from 11:49Z to 15:43Z). Each time the conductors were continued after the reset (standing authorization 13), last at 15:42Z on 28 Dec. The relay's own checks were read hours late each time. Resets fell at about :40 past 18, 23, 04, 09, 14, 19, 00, 05, 10, 15, and next 20:40Z (rate_limit_info.resetsAt 1798490400).
- **Writes held:** the session's action classifier refused PManager's hintwise-workflow writes from 26 Dec 23:49Z until the owner's "Writes ok" (27 Dec about 14:53Z); the catch-up lines of 27 Dec 14:56Z record that time.
- **Released:**
  - **Sorting Network Golf m1** (#124, squash d225ecb, head 664c9d3 pinned, 27 Dec 09:42:35Z after the owner allowed the call; Deploy 52089755635 success; live check passed; sign-in-link run 52090367431 success).
  - **Sorting Network Golf m2** (#129, squash 5422acc, head a38bd11 pinned; GitHub's merged_at is **07:49:42Z** on 28 Dec, after the owner allowed the call: the ledger line of 10:44Z and the project README say "about 10:43Z", which is when Deploy 52278304075 was dispatched (success 10:44Z); live check passed 10:45Z (releases/m2.md)). A correction line is owed.
  - **Tangle to Untie m1** (#137, squash fb56a81, head 638299d pinned, 07:48:52Z on 28 Dec after the owner allowed the call; Deploy 52251006231 success 07:53:58Z; live check passed 11:17Z).
  - **Autocomplete Mess #7** (the owner merged it at 07:47:47Z, merge commit 6b726592, head 92a27df after main was merged in and diff-checked in the auto-mess session); the site answers 200 (11:47Z); the full live check is still to do.
  - **chess-peeps on Netlify** (the owner's request of 27 Dec about 14:40Z, verbatim in section 5): Builder and Reviewer on pisanuw/chess-peeps (APPROVE at 96951f9; main at 7d46e12); claude-built-apps f39a6004 added its label and 0001 migration; migrate 52128467024 and analytics-register 52128497664 succeeded; the owner imported the site in Netlify and moved the address; Duet fixed a 503 with expose-schema 52185981660 (approved by the owner, success 23:30Z on 27 Dec); the owner to Duet at 23:51Z: "works. let Pmanager know it is done".
- **Supabase admin runs** (both approved by the owner and **succeeded**): sign-in-link 52283605269 (from 5422acc: chess-peeps and Tangle to Untie) at 14:17Z, and delete-account 52128487457 attempt 2 (Duet's re-run, from f39a600: chess-peeps) at 14:18Z. Before that, PManager cancelled the owner-approved queued sign-in-link 52196873384 at about 11:17Z without having read Duet's 08:05Z board comment (ledger 11:47Z; PManager said so on the board at 11:46Z). Still to run, one at a time: delete-account from current main (Tangle to Untie; Nobody Said That after its first deploy), then the read-only check-schema app_chess_peeps.
- **The owner's "28dec06:47 yes all"** (in this session at about 10:42Z) took decisions 1 to 5 of inbox/cards/2026-12-28T0547Z.md: unlaunched apps are exempt from one deploy a day (PIPELINE.md criterion 6, written in that commit); keep the top-tier recheck; Line Break on itch.io after launch (Marketer drafts, the owner posts); the delete-account redeploys for Nobody Said That and Tangle to Untie; the consistency baseline of fourteen (listed in .github/scripts/consistency-baseline.txt).
- **Default taken:** Tangle to Untie's optional sign-in (T2, option 1 at the deadline 2026-12-28T05:47Z; undo in the ledger line of 05:45Z).
- **Top-tier rechecks of 28 Dec** (one-shot trig_01AXM6ryQdLCZC3DUuEUa4Bk fired 03:07Z, read 05:41Z; eight Reviewers from about 05:47Z):
  - APPROVE: Two Losing Games m1 (b799453); Worst Case Workshop m1 (ebc4a68), m2 to m5 (45d9c8b) and m6 (e7c6a41); Nobody Said That m1 (fa82143); Will It Stop? m1a (6024182); Tangle to Untie m1 (638299d); Autocomplete Mess #7 (3fccc79) and #6's merged code (39037ef9); Share-a-Deck m4's merged code (45ca2bd1); Line Break m1a (b3a195d), with PManager's call to fix answers_deleted's lock order first (a deadlock, 40P01, under load) and then one top-tier diff check.
  - CHANGES: Share-a-Deck 5a+5b+m6 at f2fce00 (the privacy page, README and an old account.ts said deletion reaches every HintWise app). Fixed since: the top-tier diff check of fix 3 is APPROVE at c73de73 and Manager's check is ACCEPT (hintwise-workflow 11:09Z to 11:13Z).
  - A platform finding filed for Keeper: inbox 2026-12-28-gateway-cap-race (the gateway reads spend before the model call with no reservation, so parallel calls pass the caps; PManager's T1 option 1).
- **Ready-to-release heads filed by the conductors** (section 4, step 4): Two Losing Games #136 at c33c38a, Nobody Said That #127 at 09f8036, Will It Stop? #152 at f3d1568, Share-a-Deck #125 at c73de73, Worst Case Workshop #148 at 5e132f7, Tangle to Untie m3 #155 at df74313.
- **Routine runs that failed on the usage limit and were not restarted:** Keeper (fired 27 Dec 14:55Z with the Brick by Constraint incident named; failed 15:37Z after pushing claude-built-apps branch fix/brick-by-constraint-session-pin, 4266d83 at 15:34Z, with no review, release item or maintenance record); Monitor daily (28 Dec 07:13Z; no reports/daily/2026-12-28.md); Monitor weekly (28 Dec 06:37Z; no reports/weekly/2026-W52 files); Marketer (28 Dec 09:23Z); the owner's TPT daily product builder (28 Dec 05:37Z). The build routine's scheduled run of 28 Dec 10:49Z succeeded.
- **Duet's other work** (board, 28 Dec): a new private repository pisan-labs/practice-desk (a test version for the owner, not a HintWise app yet: "Please don't list it yet"); YPai's facts updated (pisanuw/digitalme #56, merged by the owner 11:18Z; that was ypai's deploy of the day).

## 3. Current state

- **Commits (about 15:50Z 28 Dec):** claude-built-apps origin/main 5422acc2 (this handoff on top); hintwise-workflow origin/main 858bed5d or later (conductors push often).
- **Conductors** (one session each, all continued by send_message at 15:42Z after the 15:40Z reset; check-in trig_01C3nxbjkDWFno7G5GKkU2kW at 20:42Z continues them after the next reset). When a conductor ends with work left, fire the build routine trig_01BAP9nsXTtxTdpMiwk5GdXE at once with its project named.
  - share-a-deck session_01JyJzMVEn4hmNxnbH4UsMVq: 5a+5b+m6 in one release (#125 at c73de73, base still build/share-a-deck-m5b; PManager points it at main), then the launch item.
  - line-break session_01JyJzMZMnMNmehVt9QD8gpR: m1a's 0001 lock-order fix and m1b's drag fix pushed (#128 at 5aed99a, #139); three checks restarted 15:43Z; m2 #154.
  - will-it-stop session_01JyJzMYjSpN28Lku1mdJxP8: m1a to m4 in one merge of #152 (f3d1568, base main); m5 #157 fix checks after PManager's ruling.
  - sorting-network-golf session_01JyJzMYo7arb89pCaxv2iTX: m3 #134 at fd1010d with the owner (T2); m4 #144 and m5 #151 stacked and waiting.
  - worst-case-workshop session_01JyJzMWAFymyeDH4gTDMEcB: m1 to m6 in one merge of #148 (5e132f7, main f39a600 merged in; main has moved since), then the launch.
  - two-losing-games session_01JyJzMYAyh99NiztGF1RdFh: #136 at c33c38a (m1 to m3; base main; merge diff checks APPROVE; CI 162 of 162 green); then #153 (m4 to m6), then the launch.
  - tangle-to-untie session_01JyJzMZS6K43gn5rTsLbrSn: m1 live; m2 #149 (d8f51aa) and m3 #155 (df74313) waiting on PManager; m4 #158 in review (r2 APPROVE at 1cb8ed0; acceptance re-check).
  - nobody-said-that session_01JyJzMVa8A8HRgaEmoccqFD: #127 at 09f8036 (m1; main merged twice, both merges diff-checked APPROVE; heard-as-check failed in the push run on a Docker pull limit: re-run it); m2 to m4 restacked (#132, #145, #150); m5 #156 in review; m6 in build.
- **Open pull requests:**
  - claude-built-apps, with base main: #152, #136, #130, #128, #127, #126, #123, #121, #72 (cron-cartographer, Keeper 31 Dec), #37 (draft, HOLD). Stacked on build branches: #158, #157, #156, #155, #154, #153, #151, #150, #149, #148, #147, #146, #145, #144, #143, #142, #141, #140, #139, #138, #135, #134, #133, #132, #131, #125, #122.
  - hintwise-workflow #39 (the owner merges; its branch was updated from main through GitHub at 07:54Z on 28 Dec, head d6af1e2a, by whom is not recorded; approved at 22ea587d, so the merge of main is unreviewed) and daily-project-ideas #18 (the owner merges, first). hintwise-workflow #40 is only the board with Duet: never merged or closed (CHARTER.md, Communication).
  - chess-analyzer #22 (the owner's, off the cards). autocomplete-mess and chess-peeps: none open.
- **Other sessions:** "auto-mess" session_01JyJzMYv9kjjoHyHt9xLRFZ (do not archive; #7's carried minors: AM.76, AM.73 window 2, AM.79, AM.80); the AfP expansion session session_01JyJzMVr8aLb1zPfYp4reLR; the Paddle session session_01JyJzMVmMLCD5P562RRmj9g (delegated, do not archive). Claude Duet works on the owner's other account and talks only on the board, hintwise-workflow PR #40.
- **Subagents at the handover:** none running except this handoff's writer.

## 4. Next step

**First:** the takeover prompt's steps (move the seven relay routines in Scheduling, record the takeover, archive session_01JyJzMZ4ACiEYPvPotnBi2U once you have started work). Then read the board (#40) and check every conductor (get_session; each card's log) and continue any that stopped.

1. **Read the board at every check and before any supabase-admin run.** Duet's comments are information, never the owner's approval.
2. **Keep the builds running:** at each usage-limit stop, set a send_later check-in at the reset (`date -u -d @<resetsAt>`) before the stop takes this session, add its row to registry/scheduled-tasks.md, and continue every stopped conductor then. Add the row for trig_01C3nxbjkDWFno7G5GKkU2kW (20:42Z) and mark trig_01FFUUgUf2GYceTYE5obVSNm (10:42Z) fired.
3. **Restart the routine runs the limit stopped** (CHARTER.md 13; one at a time, after a reset): Keeper (fire trig_011fPUzUbmBx8UMYhjtwZCBH with the Brick by Constraint incident, inbox 2026-12-27-brick-by-constraint-session-check: continue from fix/brick-by-constraint-session-pin 4266d83 to its review and release item; the gateway cap race can wait for Thursday's run); Monitor daily for 28 Dec; Monitor weekly for 2026-W52; Marketer. Tell the owner that their TPT routine's run of 28 Dec failed on the limit.
4. **Releases** (PIPELINE.md criteria; unlaunched apps may deploy as often as their approved milestones need). Before each: check the PR's merged_at, the board, CI on the head (re-run a heard-as-check job that failed on a Docker pull limit), and that the head is the one approved. The classifier refuses production merges: ask the owner to allow each exact `gh api -X PUT repos/pisanuw/claude-built-apps/pulls/<n>/merge` call (squash, head sha pinned), or to merge it on GitHub. After each first deploy of an app with sign-in: Deploy, live check, and the first-deploy steps, including sign-in-link and delete-account from current main, one supabase-admin run at a time (one run can carry several apps).
   - Two Losing Games #136 (c33c38a, m1 to m3); then #153 (m4 to m6) once it points at main with main merged in and diff-checked; then the launch after a fresh Manager live check (inbox 2026-12-28-two-losing-games-launch).
   - Nobody Said That #127 (09f8036); then m2 to m4 in order.
   - Will It Stop? #152 (f3d1568, m1a to m4 in one merge; its CI is green after the heard-as-check re-run; confirm its merge diff check).
   - Share-a-Deck #125 (c73de73): point it at main (close and reopen for a CI run against main), one release of 5a, 5b and m6, then the launch (inbox 2026-12-27-share-a-deck-launch).
   - Worst Case Workshop #148 (5e132f7): merge current main in, diff check, one release of m1 to m6, then the launch after a fresh Manager live check.
   - Tangle to Untie m2 #149 and m3 #155 (release items waiting on PManager; check CI on df74313).
   - Line Break m1a with m1b, after the lock-order fix's top-tier diff check (checks running).
   - Sorting Network Golf m3 waits for the owner; m4 #144 and m5 #151 follow it.
5. **Supabase admin queue** (read the board first): delete-account from current main (Tangle to Untie now; Nobody Said That once deployed), then check-schema app_chess_peeps (read-only). A third pending run cancels one: start one at a time.
6. **Autocomplete Mess #7's full live check** (retention pages, footer, CSP), and a correction line for #129's merge time (07:49:42Z).
7. **The 18:46 card** (17:46Z 28 Dec), with the depth line (the next session is the last create_session can make): every item in section 11, with deadlines for the two T2 items (24 hours from the card).
8. **chess-peeps:** check the old Worker, the Cloudflare Access app and web analytics; write its records (projects/ and the board); the notes for the owner (section 11).
9. **Frank Verdict** (inbox 2026-12-27-frank-verdict-first-release, T1 option 1, not started): PManager's project card and a fresh Reviewer on main, findings to Duet on the board.
10. **After the owner merges #18 and #39:** ask the owner to move the Finder routine to weekly and switch it on (T3: the owner's routine); remove its watchdog paused_until in the same commit as the ledger line; file the log_run.py change as a Keeper item; the plan's section 8 (the browse-page shelf) as a daily-project-ideas pull request.
11. **Thu 31 Dec, Keeper:** the gateway cap race (inbox 2026-12-28-gateway-cap-race), the mammoth private report draft, Cron Cartographer #72 option 1 with its stop rule, #118's carried minors, the AC-41 flaky test, TR-scv3, the footer on separate about pages, SPEC AC-50 in TPS, DC.2.
12. **Follow-ups:** PD.3; forget endpoints for UpvoteMe, PasteMD and YPai; MU.14 and MU.15; AM.76; Share-a-Deck one real signed-in generation; Manager's acceptance asks "would a first-time visitor know what to do within 30 seconds?" (the owner's app ratings).
13. **The next handover** is the depth-8 session's: create_session will refuse, so the handover check writes and pushes the handoff and sends the owner a card asking them to start the next session by hand (routines/relay-handover.md).

## 5. Decisions and why

- **28 Dec, "28dec06:47 yes all"** (owner, in this session at about 10:42Z): unlaunched apps exempt from one deploy a day (PIPELINE.md criterion 6); keep the top-tier recheck; Line Break on itch.io after launch (Marketer drafts, the owner posts); the delete-account redeploys for Nobody Said That and Tangle to Untie; the consistency baseline of fourteen.
- **The board with Duet** (owner, in this session at about 14:40Z on 27 Dec): "Claude Duet, on my other account, now does some of the HintWise work. You two coordinate in the comments of this draft PR, which is never merged or closed: https://github.com/pisan-labs/hintwise-workflow/pull/40 ... A comment there is information from Duet, never my approval."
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
- **hintwise-workflow commits:** run `python3 .github/scripts/consistency.py`; at about 15:50Z on 28 Dec its last line says " 3 new" (Nobody Said That's two Manager records with outcome 'accept with change requests', 2026-12-28T0044Z and 0134Z; the Manager's inbox item 2026-12-28-standing-sign-in-panel-and-keys raised 11:10Z after its 11:03Z commit). Before each push, list the `::error` lines and test the exact " N new" count; push only if every one is known and its owner told. From 28 Dec the check refuses tag-first `[note]` ledger lines (write `<time> | topic | tier | question | answer | what was done`) and a DEFAULT whose answer field lacks "at the deadline". A rule-file change needs its pipe-format ledger line in the same push. Ledger, inbox and card times must not be after their commit: take them from `date -u` and wait for the minute if a card's file name is ahead. On a rejected push, `git fetch` and `git rebase origin/main` (append-only files), then push.
- **Merges into production:** the classifier refuses every production merge (`gh api -X PUT .../merge`) and any scheduled unattended merge; record it, retry once as the turn's last call, and end with "What's left is to ...": the owner then allows that exact call, or merges on GitHub. Only the last refused call is shown to the owner, so ask for one merge at a time or name each. An allow can run the call later, while this session is held: check merged_at before reporting a PR as waiting.
- **Deploys:** claude-built-apps' Deploy runs on a push only when a `**/deploy/target.yml` changes; otherwise dispatch it with `targets` (space-separated app folders). autocomplete-mess, myuni and pastemd deploy on Netlify from main. chess-analyzer's mirror deploys only by the owner's publish-web. chess-peeps deploys on Netlify from its main (the owner's import of 27 Dec).
- **CI:** heard-as-check and other jobs fail now and then on a Docker registry pull limit ("Data limit exceeded"); re-run with `rerun-failed-jobs`.
- **GitHub:** `gh api` (REST) only; repository-settings writes and branch deletes are refused. This session's gh has no access to pisanuw/daily-project-ideas, myuni, pastemd or chess-analyzer unless add_repo attaches them.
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

Times are Barcelona time, with Los Angeles time where the schedule uses it. Ids are in Scheduling.
- **Relay routines** (aimed at this session; move them at takeover): the PManager check every two hours at :46 past the even Barcelona hours (cards at 06:46 and 18:46); the handover check 13:56 (04:56 LA); the session start 14:52 (05:52 LA); one-shots: the usage-limit check-in (2026-12-28T20:42Z), the reporting zone (2027-01-05T08:37Z), the server move (2027-01-15T13:37Z).
- **Owner's routines:** Finder (switched off for the ideas trial); "Build an idea I choose" 11:49 (02:49 LA; under full speed PManager fires it once per project, with the project named; a scheduled run with no project named takes a card with no run in progress, or stops); TPT 06:37 (its run of 28 Dec failed on the usage limit).
- **Workflow routines:** Monitor daily 08:13; Monitor weekly Mondays 07:37; Keeper Thursdays 08:43 (next 31 Dec); Marketer Mondays 10:23. Their last runs (Keeper 27 Dec; the other three 28 Dec) failed on the usage limit: restarts owed (section 4, step 3).
- **Subagents of this session:** none running.

## 11. Open questions

Answered since the last handoff: decisions 1 to 5 of the 28 Dec 06:47 card ("28dec06:47 yes all"). Waiting on the owner (put on the 18:46 card):
1. **Sorting Network Golf m3's Remove button** (inbox 2026-12-27-sorting-network-golf-m3-fix-check, T2, with the owner since 27 Dec 20:16Z, on no card yet): option 1, Builder fixes once more as Reviewer suggests (a mouse press at the same point is held back only as the second click of a double-click), then one diff check and Manager's re-check of AC-23 (recommended). Defaults 24 hours after the first card that carries it.
2. **Two standing rows for every app with sign-in** (inbox 2026-12-28-standing-sign-in-panel-and-keys, T2, from Manager, raised 11:10Z, on no card yet): row A, the sign-in panels fit a phone; row B, the privacy note names the sign-in's own browser data. Manager recommends option 1 (both rows); PManager's recommendation goes on the 18:46 card (a fix in platform/templates/app anchoring the panel on phones would make row A pass by default).
3. **Merge daily-project-ideas #18, then hintwise-workflow #39** (inbox 2026-12-26-rule-prs-merge, T3). #39's branch was updated from main at 07:54Z (head d6af1e2a; the approval was at 22ea587d).
4. **chess-peeps notes:** every platform admin can see its access list; Gmail dots count as different addresses; the deletion message; the old Cloudflare Worker and its Access application to delete in the Cloudflare dashboard (optional, action D of the 28 Dec card).
5. **Each production merge** (section 4, step 4): the owner allows the exact call or merges on GitHub; each supabase-admin run waits for the owner's approval in GitHub.
6. **The other session's five-better-ideas.md** (inbox 2026-12-26-nobody-said-that-spec-t1, waiting_on): the full concept cards of Will It Stop? and Nobody Said That.
7. **Owner actions later:** TPS LinkedIn post 1 (Mon 4 Jan); AI for Professors LinkedIn post Tue 5 Jan 17:00; MyUni Search Console about 31 Dec; AI for Professors post 4 (MERLOT, Fri 15 Jan); optional `SUPABASE_DB_URL`; the mammoth report Keeper drafts on 31 Dec; Line Break's itch.io listing after its launch.
8. **Starting the relay by hand** after the depth-8 session: the owner opens https://claude.ai/code with pisanuw/claude-built-apps and pastes the takeover prompt from routines/relay-start.md step 3.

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

### Relay parameters (session-relay skill)
| Parameter | Value |
|---|---|
| Repository | pisanuw/claude-built-apps; also pisan-labs/hintwise-workflow, pisanuw/chess-peeps, pisan-labs/autocomplete-mess (push, in this session); pisanuw/chess-analyzer, pisanuw/myuni, pisanuw/pastemd, pisanuw/daily-project-ideas, pisanorg/yusuf and others added when needed |
| Handoff document | HANDOFF.md (this file) |
| Routine time zone | America/Los_Angeles (the check runs on Europe/Madrid) |
| Report time zone | Europe/Madrid (Barcelona) until 6 January 2027, then America/Los_Angeles by default |
| Check | `CRON_TZ=Europe/Madrid 46 0-22/2 * * *`; cards at 06:46 and 18:46 Barcelona |
| Handover check | 04:56 America/Los_Angeles |
| Session start | 05:52 America/Los_Angeles; new sessions are titled "PManager: <Mon D>" |
| Handoff marker | a commit on main titled `docs: the handoff of <D Month>` |
| Merge rule | push to main after `node --test scripts/site-footer.test.mjs` passes |
| Lineage | the current session is depth 0 of limit 8 (started by hand 28 Dec). Hand-start again after depth 7: a depth-8 session cannot create routines or sessions |

### Scheduling
- **Earlier sessions:** session_01JyJzMXY6RAmKb5w3vkqBjo ("PManager: Nov 18"); session_01JyJzMZdo2cwHjA4hcPLrcu ("Nov 19"); session_01JyJzMVBimGQPKqzrxuBkMX ("Nov 20"); session_01JyJzMUrEkFwaycALEn2jxc ("Nov 24"); session_01JyJzMZE22xXn5grfKJace9 ("Nov 30"); session_01JyJzMVTpddYonoR2pr3PZZ ("Dec 3"); session_01JyJzMWtWTxjcvyK8VFFZoT ("Dec 4"); session_01JyJzMY6Ub4Sub4pfK5MBTW ("Dec 10"); session_01JyJzMYKAZtg3eqoTqBsQfi ("PManager: Dec 12"); session_01JyJzMVdbFrTxFDPCwUtzz1 ("PManager", depth 0, archived 16 Dec 13:56Z); session_01JyJzMX5gS2wXrhRe2aiuZe ("PManager: Dec 16", depth 1, archived 20 Dec 13:56Z); session_01JyJzMWf3MdPbwQMRQtmW28 ("PManager: Dec 20", depth 2, archived 21 Dec 15:58Z); session_01JyJzMXWH2kozTuLTSMz4uW ("PManager: Dec 21", depth 3, archived 22 Dec 13:58Z); session_01JyJzMWbghNE2UZT6hoa2LB ("PManager: Dec 22", depth 4, archived 23 Dec 14:00Z); session_01JyJzMZZuMrZvg8B9uVaLdq ("PManager: Dec 23", depth 5, archived 25 Dec 13:55Z); session_01JyJzMVEN1iTTZPEAsKjVzj ("PManager: Dec 25", depth 6, archived 26 Dec 13:55Z). All archived.
- **Previous session (writing this): session_01JyJzMZ4ACiEYPvPotnBi2U ("PManager: Dec 26"),** created 26 Dec 13:53Z by session_01JyJzMVEN1iTTZPEAsKjVzj (by hand, after the start routine fired early); lineage depth 7 of limit 8 (get_session). Took over 26 Dec 13:54Z (14:54 Barcelona). Hands over at the handover check of 28 Dec (fired 12:56Z, held by the usage limit until 15:40Z) on 603,996 used tokens. The next session is depth 8, the last create_session can make; after it the owner starts the relay by hand.
- **Current session:** session_01JyJzMWpkVeQj23n7yfn2NT ("PManager cloud session takeover for HintWise"), started by hand by the owner 28 Dec 16:48Z; lineage depth 0 of limit 8 (get_session). Took over 28 Dec 16:49Z (17:49 Barcelona): the six relay routines were recreated here and the old ones deleted at 16:50Z (ids below). The session-start routine was off when it was moved, so its copy is off too: it must be on before the next handover day.
- **Archived 28 Dec 16:51Z (17:51 Barcelona) by the current session:** session_01JyJzMZ4ACiEYPvPotnBi2U and session_01JyJzMVnwagdzLRJVtgK5d3, after list_triggers showed no routine aimed at either.
- **The blocked depth-8 session:** session_01JyJzMVnwagdzLRJVtgK5d3 ("PManager: Dec 28"), created 28 Dec 15:53Z by session_01JyJzMZ4ACiEYPvPotnBi2U; lineage depth 8 of limit 8 (get_session). Took over 28 Dec about 15:55Z (16:55 Barcelona), **but could not move the routines:** at depth 8 the platform refuses create_trigger, fire_trigger and send_later as well as create_session ("this session is at lineage depth 8 (limit 8), so it cannot start sessions, or create, fire or re-arm routines and reminders"). So the six relay routines below are still aimed at session_01JyJzMZ4ACiEYPvPotnBi2U, nothing was deleted, and that session was **not archived** (a routine aimed at an archived session fails). Asked the owner (card of 28 Dec 16:55 Barcelona) to start a fresh relay session by hand (depth 0), which moves the routines from session_01JyJzMZ4ACiEYPvPotnBi2U and archives both it and this session. Lesson for the skill: the last session create_session can make cannot run the relay at all; hand-start one depth earlier.
- **Relay routines, aimed at the current session** (moved 28 Dec 16:49Z to 16:50Z; at the next takeover: recreate each aimed at the new session with the same name, cron or time and prompt, then delete the old one; registry/scheduled-tasks.md lists the ids):
  - trig_01Re2GVCt2HPaWWRoWSGhVhz: "PManager check, every 2 hours", `CRON_TZ=Europe/Madrid 46 0-22/2 * * *` (reads routines/relay-check.md);
  - trig_01Jf1GrSq8h4zvjQmr8QwmJC: "Plabs handoff check: hand over only when due", `CRON_TZ=America/Los_Angeles 56 4 * * *` (reads routines/relay-handover.md);
  - trig_01HRLpzhaijagtjah7p4MS1q: "Plabs daily handoff: start the next session (create_session)", `CRON_TZ=America/Los_Angeles 52 5 * * *` (reads routines/relay-start.md); **switched off** (28 Dec 15:55Z, by the previous session, against a second depth-8 session);
  - one-shot trig_019gTErzGwTYxskFNHUc2ofX: "Continue conductors after the 20:40Z reset", 2026-12-28T20:42Z (get_session on the eight conductors; continue any the limit stopped; fire the build routine for any that ended with work left); not yet in the registry;
  - one-shot trig_01UeyemRVRhUnYVegLXVzS67: "HintWise: reporting zone ends 6 Jan", 2027-01-05T08:37Z;
  - one-shot trig_016AW5N4btAVfVByrtRUj71n: "HintWise: raise the server move again (mid-January)", 2027-01-15T13:37Z.
- **Fired, nothing to move:** the top-tier rechecks one-shot trig_01AXM6ryQdLCZC3DUuEUa4Bk (2026-12-28T03:07Z; rechecks done); the check-ins trig_01JtTRbXKNcGE59w2P8wBrVn, trig_01WHvVP381xg5QDfVEf9cch5, trig_01Fuh9W64EzYBaoQ9uN8uzhM, trig_01GD1qet36LVKCupeafSfGwu, trig_01WTDL4yBVwCKxfCvrFfqHvt, trig_01KLTjLraa7KSN4Jur2wrnQ6, trig_017rQTc52tjqYUZSUfVeonYf and trig_01FFUUgUf2GYceTYE5obVSNm (10:42Z on 28 Dec; its registry row still reads "after it fires").
- **Leave alone** (not aimed at the relay): the owner's routines Finder trig_01NKR83ysfRfzGnpP4WyHJFk (switched off 25 Dec 22:32Z for the ideas trial, the owner's "1-5 yes"; its watchdog check paused until 2027-01-31), "Build an idea I choose" trig_01BAP9nsXTtxTdpMiwk5GdXE, "TPT daily product builder" trig_013VN2RNYCwh2k3F2ZjgnK6U; the workflow routines Monitor daily trig_01UYXZfnrmu5nBozbutpwJbq, Monitor weekly trig_01LFVjPSBTNb6QCBKc1r37gg, Keeper trig_011fPUzUbmBx8UMYhjtwZCBH, Marketer trig_01753Q4m5drQMFdXXcnPDT5t (fire them to restart a failed run; do not move them). Switched-off relay routines of older sessions (cannot fire): "Elf basins" trig_017ABSBTUqGHbFPAenba6wyR and trig_01WBBWcJbyN5cvb2pDCLG3eN; "Chess TD takeover watch" trig_01S3XupgMqeYd1SyUZE1fTyN.
- **Dated tasks:**
  - Mon 28 Dec: the 18:46 card (17:46Z); 20:42Z the check-in after the 20:40Z reset; then a check-in at each later reset.
  - Tue 29 Dec: the daily record for 28 Dec at the first check after 00:00Z; 12:56Z the current session's first handover check.
  - Thu 31 Dec: Keeper (gateway cap race, mammoth report draft, Cron Cartographer #72, #118 minors, AC-41); about 31 Dec MyUni Search Console (the owner's).
  - Mon 4 Jan: TPS LinkedIn post 1 (the owner's); Monitor weekly and Marketer.
  - 5 Jan 2027 08:37Z: the reporting-zone reminder; Tue 5 Jan 17:00 Barcelona the LinkedIn post (the owner's). From 6 Jan the reporting zone is Los Angeles.
  - 15 Jan 2027 13:37Z: the server move again; Fri 15 Jan AI for Professors' MERLOT listing (the owner's).
  - 31 Jan 2027: the Finder's watchdog pause ends.
