# Handoff: get users, get noticed (PManager relay)

This is the rolling handoff for the PManager relay (the session-relay skill). Each handover rewrites it; the last section holds the owner's standing instructions, the relay parameters and Scheduling.

- **Written:** 4 December 2026, drafted from the repositories at 12:50 to 13:00 Barcelona time (11:50 to 12:00 UTC), then fact-checked by a subagent.
- **By:** session_01JyJzMVTpddYonoR2pr3PZZ ("PManager: Dec 3"), for the handover check of 4 December (12:56Z). Condition (1) holds: 537,472 used tokens of 700,000 at 11:50Z (get_session), over the owner's 500,000 mark. The session is under a day old (created 2026-12-03T15:47:26Z), lineage depth 5 of limit 8, so the next session is depth 6.
- **The session-start routine** (trig_01UcmjZZBoDVP9TfcUt7CkHv, 05:52 Los Angeles, 14:52 Barcelona, 13:52Z) starts the next session once the commit `docs: the handoff of 4 December` is on main. The new session moves the six routines aimed at this one (Scheduling) and then archives it.

## 1. Goal

The owner's words, 2 November 2026: "Get people using these projects, advertise these projects to get customers that may want me to build similar projects for them." "One way to be noticed is for github repos to be noticed, forked and get stars."
- Customers, in order: small businesses, startups, edtech, universities (a strong preference, not absolute). Since 1 December the small-business target is at least a third of new projects, and fun projects are welcome again (section 5).
- Every app lives at `<app>.hintwise.org`.

The owner's words, 18 November 2026: "I want a more structured approach to my web app development ... help me structure it, choose what models should be used for each entity, define their boundaries and write their instructions."
- The result is the HintWise workflow in **pisan-labs/hintwise-workflow** (private), and this session is its **PManager**: roles/pmanager/ROLE.md.

## 2. Status

Times are Barcelona time (UTC+1), with UTC where a record uses it. The ledger is hintwise-workflow decisions/2026-12.md; the open questions are in its inbox/ and on the cards in inbox/cards/ (the newest sent card is inbox/cards/2026-12-04T0547Z.md, "Needs you (Fri 4 Dec, 06:47 Barcelona)"; its email run 47276467251 passed).

**Today (Fri 4 Dec), in flight**
- **Bot Ladder, day 4 of 7** (projects/bot-ladder/README.md; the conductor started day 4 at 11:51, 10:51Z). **Milestone 2 is released**: PManager merged #46 at 12:47:20 (11:47:20Z, GitHub's merged_at) as fb3e30b from the approved head b5d0122, Deploy 47328338543 passed (the page only), and the live check passed at 12:49 (Save and bot versions shown, a match ran and replayed, 0 console errors) (releases/m2.md). PR #49 (milestone 3a) was retargeted to main at 11:49Z and now conflicts, because #46 went in as a squash: m3a's fix merges main into build/bot-ladder-m3 first. The Stage line is `build m3 (...)`. m3a's fix follows PManager's ruling of 3 Dec 23:47Z (option 3: the four named charges with CR-12, one diff check, a Manager re-check of those rows; Manager files the rest of AC-89's class as a change request). Two new T2 items of today, CR-13 and the schedule, were answered by the owner at 11:59Z, both option 1 (section 11); PManager passed them to the day-4 build session.
- **UpvoteMe's schema move stopped at its pre-check** (11:04Z; run 47288489526, approved by the owner): "8 Data API statement(s) used them" (anon, 8 calls since 2026-09-01); every other row was as the plan expects, and nothing changed in the database. On the owner's "upvote stop now" (ledger 11:37Z), a Builder subagent of this session (strong tier) worked it from 11:37Z and pushed e0d93475c754b53642f723cb625064ef25f239d5 to `fix/upvoteme-app-schema` in pisanuw/upvote at 11:58Z (main merged in first as 9f6a70d; run record projects/upvoteme/runs/2026-12-04T1137Z-builder.json; ledger 11:58Z, 1dd2a86). Who sent the 8 statements stays unknown; none of this workflow's runs did. precheck.sql now gives WARN instead of STOP only for anon or authenticated statements that read 0 pages, returned no row beyond PostgREST's one row a call, and wrote nothing, while RLS is on all eight tables; every other case stays STOP. Its new sha256 is 7ad675fa3d50a994d107810fc0718ed5730b8c518d04347a4b15100eaeb44a33; the other four files are unchanged. A fresh Reviewer (strong tier) approved it at 12:25Z; the new read-only pre-check run 47334184775 waits at the owner-approval gate (section 4, item 1). The item inbox/2026-12-03-upvoteme-fix-app-schema.md holds the STOP output.
- **Releases today (all on the owner's yeses of the morning card, ledger 06:58Z, unless named):**
  - claude-built-apps #47, the analytics path mask: f77ef45 at 07:59 (06:59Z), `[skip netlify] [skip render]`; its server half `deploy-function app-events` run 47285635917 passed (ledger 11:04Z; projects/platform/releases/2026-12-04-analytics-mask-paths.md).
  - PasteMD #8, the limit on sign-in link requests: 8fdb8e6 at 08:01 (07:01Z), live 07:02Z.
  - Understanding Debt #4, the sign-in code box with the privacy sentence (option a, "codebox yes a"): eb05410 at 08:57 (07:57Z), live 07:59Z.
  - photo2pgn #12, the same box and sentence: 5624698 at 09:02 (08:02Z), live 08:03Z.
  - The analytics script copies ("Copies yes"): Chess TD #235 (7a8f6ce), MyUni #9 (9c9c8b0) and YPai #52 (47a06dc) at 08:37 (07:37Z); StepWise #5 into `next` (3acc074) at 10:47 (09:47Z); UpvoteMe #11 (e3962c3) at 12:07 (11:07Z), brought forward because the schema move stopped. Each serves /hw-events.js with sha256 60a5d0f1… (MyUni serves it at /public/hw-events.js).
  - StepWise deploy (the owner's "Stepwise deploy"): main fast-forwarded d83c070 to 3acc074 at 12:36 (11:36Z), live 11:37Z.
  - Bot Ladder milestone 2 (above).
- **A rule change on the owner's instruction** (ledger 11:08Z, 4ee2729): the Needs you email now renders cards as CommonMark (markdown-it-py 3.0.0), because Python-Markdown flattened the cards' 3-space option lists into the main numbered list. Every card now ends with "Reply `<D><mon><HH:MM> yes all` to take every recommendation on this card", using the card's own time from its title. That reply is the owner's yes to every numbered decision on that card at its recommendation, T3 included. It does not cover decisions without a recommendation, owner-only actions, or items added after the card was sent (roles/pmanager/ROLE.md, routines/relay-check.md). No email has gone out with the new renderer yet; the 18:46 card is the first.

**Since the last handoff (3 Dec 13:11 Barcelona)**
- **Takeover** on 3 Dec 16:47 to 16:50 (15:47 to 15:50Z): routines moved, the previous session archived at 15:50Z.
- **Keeper and the Finder stopped a second time on 3 Dec.** On the owner's "esume Keeper and the Finder once more" (16:49Z), they were resumed one at a time: the Finder at 16:49Z, Keeper at 17:15Z. Both finished: the Finder's ideas/2026-12-03.json, and Keeper's record runs/2026/12/2026-12-03T1748Z-keeper.json. The Finder's run of 4 Dec ran (ideas/2026-12-04.json; runs/2026/12/2026-12-04T0952Z-finder.json).
- **December's read-only check-schema runs:** twelve runs, all passed, no error-level finding (runs/2026/12/2026-12-03T1601Z-pmanager-check-schema.md; ledger 16:06Z). Keeper reads it on 10 Dec.
- **The owner's nine answers on the morning card** (ledger 06:58Z): "cr10 1", "cr11 1", "cr12 1", "m2 fix 1", "47 yes", "pastemd yes", "codebox yes a", "Copies yes", "upvote move yes". "GitHub runs approved" (about 11:02Z) approved the gated deploy-function and precheck runs.
- **The Watchdog's email of 3 Dec** was a false alarm (ledger 2026-12-04T01:31Z). A late slot checked 3 Dec before the build day ended at 21:51Z. The conductor's record exists: projects/bot-ladder/runs/2026-12-03T2151Z-conductor.json.
- **The daily record for 3 Dec:** runs/2026/12/2026-12-04T0147Z-pmanager.json.
- **Closed:** the six answered Heard-As items of 26 and 27 Nov (ledger 3 Dec 15:56Z).
- **Footer redeploys:** rows 30 and 31 (leap-second-lab, letter-ledger) ran on 3 Dec, run 47105543812. Rows 32 and 33 (lockstep-lab, migration-diff-narrator) ran today, run 47333916747, both current; next are rows 34 and 35 on 5 Dec (projects/platform/footer-redeploys.md).

## 3. Current state

- **Commits (11:51Z):** claude-built-apps origin/main fb3e30b; hintwise-workflow origin/main 54378ee; daily-project-ideas origin/main 1d858bc.
- **Open pull requests, claude-built-apps:**
  - **#49** Bot Ladder milestone 3a (`build/bot-ladder-m3`, head f081ad0, base main since 11:49Z, mergeable false: conflicts after m2's squash). It is merged with `[skip render]` and not deployed (S3-1).
  - **#37** draft, `feat/theme-switch-held` (HOLD, light and dark for shortcut-sprint and code-analogy-forge; they deploy on any source change).
- **hintwise-workflow:** no open pull requests.
- **Own repositories:** the release branches of today are merged (section 2). Still open from before: light and dark drafts screen-reader-journeys #24, photo2pgn #9 (needs main merged in, its R2-1 fix and a review), pastemd #7 (conflicts with today's #8 in CHANGES.md only), understanding-debt #3 (conflicts with today's #4 in CHANGES.md only); batch B branches `feat/theme-switch` in chess-tournament-director, visualizing-data-structures (on `next`), meetme and myuni; chess-analyzer `chessprep-host`. Not re-checked today. pisanuw/upvote `fix/upvoteme-app-schema` is the Builder's (section 2).
- **Branches not merged, claude-built-apps** (`git ls-remote`, 11:52Z; every branch not in main's history):
  - work: `build/bot-ladder-m3` (f081ad0, #49); `feat/theme-switch-held` (d5d4295, #37); `feat/netlify-env-addresses` (ecb5f15, the Netlify env tool, in progress, not reviewed); `backup-b3-before-rebuild` (585bba5, a superseded copy of light and dark batch 3).
  - released by squash, no work beyond main: `build/bot-ladder-m2` (b5d0122, #46 today); `fix/platform-analytics-mask-paths` (b2dce6d, #47 today); the Heard-As stack `build/heard-as-check`, `-m3` to `-m7`.
  - older branches whose work reached main by squash: `claude/magical-cray-8vo07d`, `feat/account-deletion`, `feat/email-footer-optout`, `fix/platform-gateway-check`, `fix/platform-gateway-streaming`, `feat/platform-theme-switch`.
- **Branches not merged, elsewhere:** as in the handoff of 3 Dec (hintwise-workflow `claude/gifted-cannon-883cr9` and `pmanager/checks-baseline-2026-11-26`; daily-project-ideas' six `claude/*` branches and `studio/paste-md-upvoteme`; pisanorg/yusuf `claude/stoic-darwin-8vo07d`). Not re-checked today.
- **Sessions:** the relay (this one); Bot Ladder's day-4 build session session_01JyJzMYBZg5UJ4q17sUXnyk (from "Build an idea I choose", trig_01BAP9nsXTtxTdpMiwk5GdXE, created 10:49Z); the Paddle session session_01JyJzMVmMLCD5P562RRmj9g (idle since 28 Nov; delegated, do not archive).
- **Stale gated run:** Set Netlify domain #7, run 46309750088, still `waiting` at the owner-approval gate (dispatched 2026-11-29T21:01:17Z). It is on the cards for the owner to reject.

## 4. Next step

**First:** the takeover prompt's steps (move the routines, record the takeover, a short card, archive session_01JyJzMVTpddYonoR2pr3PZZ once you have started work). Re-check each item against git and the session records before starting it.

1. **UpvoteMe's schema move after the STOP** (inbox/2026-12-03-upvoteme-fix-app-schema.md; docs/schema-move.md).
   - Done in the previous session by 12:26Z: Builder's fix e0d9347; Reviewer APPROVE at e0d9347 (projects/upvoteme/build/review-upvoteme-app-schema-stop-fix.md, bdd54a9; minors RSF-1 to RSF-4 to the backlog); precheck.sql copied to claude-built-apps main (98f4d7f, sha256 7ad675fa…); the read-only pre-check run 47334184775 dispatched at 12:25:58Z, waiting at the owner-approval gate (https://github.com/pisanuw/claude-built-apps/actions/runs/47334184775). Run records for both subagents are written.
   - When the owner approves it, read its verdict (counts only). GO: step 3 (migrate) needs the owner's yes per docs/schema-move.md. WARN: the owner accepts it or not, before migrate. STOP: back to Builder. RSF-1 says a filtered or ordered read that got nothing still STOPs, so a second STOP need not mean data was read.
   - Then the owner's approval, in GitHub, of a new precheck run. This is T3, and the owner's "upvote move yes" covers the plan only as far as the STOP.
   - UpvoteMe has had its one production deploy today (#11).
2. **Bot Ladder** (projects/bot-ladder/README.md). Watch the build session (get_session; list_events with kinds assistant and result; the conductor's card log).
   - **Update 14:47 Barcelona (13:47Z):** m3a's fix failed its check (Reviewer CHANGES at 8f44594: R3a.F1-1, R3a.F1-2 major; Manager REJECT on R3a.3-2) and came back to PManager. Second ruling, option 1 (ledger 13:47Z, c1171dd; told the build session): Builder fixes R3a.F1-1 to R3a.F1-3 (about 0.3 day), one fresh diff check, a Manager re-check of R3a.3-2 and R3a.F1-1. If it does not pass, it goes to the owner (T2). m3b is stacked on build/bot-ladder-m3b.
   - m3a's fix merges main into build/bot-ladder-m3 (PR #49 conflicts), then the four named charges with CR-12, one diff check, and a Manager re-check of those rows. Manager files the rest of AC-89's class as a change request for the owner; CR-13 already asks it (section 11).
   - Milestone 4's merge deploys the page and backend-hub once. That is the single hub release the owner approved ("2 yes to a b c"). It restarts the hub's apps and resets mult-streak's stored scores, which cannot be restored.
   - Milestone 5 carries CR-7's migration, so its release is T3. After it come the owner's two clicks, with copy-paste steps in the release item.
   - PLAN.md was re-dated (SCR12-5): M4 and the hub release on day 7; M5 to M7 after day 7, by the owner's yes to the schedule item's option 1 (4 Dec).
   - The diff checks of m2's fix2 and fix3 ran on the strong tier; recheck them on the top tier after 2026-12-07T03:00Z (releases/m2.md).
   - Then brick-by-constraint (its card at `picked`), then term-puzzle-season.
3. **The 18:46 Barcelona card** (17:46Z), if this session has handed over by then. Push it to inbox/cards/<UTC time>.md, check that its Needs-you email run passed, and check the email itself renders each decision's options nested under it (the first CommonMark email). Then SendUserFile. End it with the "yes all" line carrying the card's own time. It carries:
   - the mirror token (T3);
   - the stale Set Netlify run to reject;
   - Tagging Doctor's signed-in run, due today;
   - the Heard-As checks, due before 14 Dec;
   - the UpvoteMe STOP's status;
   - the owner's own submissions.
4. **The daily record for 4 Dec** at the first check after 00:00Z (the 01:46Z check, 02:46 Barcelona, on 5 Dec).
5. **Footer redeploys** at 13:23 Barcelona daily (trig_01GKvbahp1yX9r6mqrxHn7ud): rows 32 and 33 ran on 4 Dec (run 47333916747); next, rows 34 and 35 (misrepresentation-preflight, modulo-bias-microscope) on 5 Dec. Check footer-redeploys.md and that day's Deploy runs first, and skip an app already deployed that day.
6. **Close the answered inbox items** that no Stage line names, after checking each has its answered line. They are 2026-12-03-bot-ladder-cr-10, -cr-11, -cr-12, -m2-fix1, -m2-fix2 and -m3a-escalation (ruled 3 Dec 23:47Z). 2026-11-26-platform-analytics-mask-paths is done only once every copy is released, which they now are, StepWise included.
7. **Monitor's list for PManager** (reports/daily/2026-12-03.md and 2026-12-04.md, section 6):
   - the Rules guard failure of 3 Dec 17:48Z (run 47166612858): 25012b1, the evening card, also added two lines to .github/scripts/consistency-baseline.txt with no pull request or ledger line (2026-12-04.md section 3, item 1; routines/README.md, "A Rules guard email");
   - accounts of the Watchdog emails of 1 Dec (run 46560616967), 2 Dec (46928745847) and 3 Dec 16:07 (47134685569, "Missing: Finder");
   - run records for the 3 Dec handoff draft and fact-check, the Studio and Picker subagent calls (1 Dec), the drill (29 Nov) and the handoff fact-check (30 Nov);
   - save the two 30 Nov cards not saved;
   - the Finder's note that export.arxiv.org answered 403;
   - 2026-11-23-analytics-followups (no answered line; check each of its seven follow-ups);
   - a proposal for Monitor's Monday (7 Dec): the Watchdog's evening slot must not check a build day before it ends (the 3 Dec false alarm).
   - Carried minors to the backlog: R2F, RPML, RUDC and RP2C, from today's reviews.
8. **Admin panels** (owner, 28 Nov; standing requirement 14): plan in projects/platform/maintenance/2026-11-28-admin-panels.md. Nothing moved since 30 Nov. One agent at a time, after the day's build.
9. **Backlog, in order:**
   - the Netlify env tool (feat/netlify-env-addresses), then Bundle B (inbox/2026-11-20-code-review-bundles.md);
   - MeetMe CI and registry (inbox/2026-11-21-meetme-ci-and-registry.md);
   - light and dark for pisan-analytics, RankedVote, UpvoteMe, mult-streak, held #37, photo2pgn #9 and SRJ #24;
   - the night-merge refusals fix proposal;
   - Marketer's next older app, US Duty Price Sheet, after a redeploy that adds analytics (inbox/2026-11-23-marketer-older-apps.md);
   - Studio R4-1 and slice 3.
   - The PIPELINE.md rollback line is on Monitor's proposals for Mon 7 Dec.

## 5. Decisions and why

- **Workflow** (owner, 18 Nov; the detail is in hintwise-workflow): roles are separate from vehicles; rules change only by the owner's instruction or a pull request the owner merges; repository files name tiers, never models (the map is routines/tier-map.env); T2 decisions default to the recommendation 24 hours after their first card, T3 never; only PManager merges into deploying branches and runs production workflows.
- **Release criteria** (PIPELINE.md): APPROVE and ACCEPT on the head, CI green, at most one production deploy per app per UTC day unless the owner says yes, squash with the message written out. A backend-hub redeploy is T3 (it resets mult-streak's file store and is not rolled back under standing authorization 8). Bot Ladder's one hub release has the owner's yes.
- **Rollback** (H13, 29 Nov): in claude-built-apps a revert deploys nothing by itself; a manual Deploy builds main as it is, which can hold merged code that was never live (projects/workflow/h13-rollback-steps.md).
- **Reporting zone** (owner, 18 Nov): Los Angeles by default; Barcelona while the owner travels, until 6 January 2027.
- **Cards by email** (owner, 2 Dec): "PManager should send me an email at 7am and 7pm each day with actions waiting for me (Barcelona time for now). I may continue to monitor the session, but emails will be the main way I will get my info. My responses will still be directly in the session". To undo: "cards back to 9 and 6", "no incident email" or "no card email".
- **Next projects** (owner, 1 Dec): "Bring new project ideas, loosen the commercial demand component, fun projects are ok once again", then "Push ideas, implement 1 and 3". Loosening package A by default: a game or toy is rejected only with no sign anyone wants it; up to 2 fun ideas a run; ranking by score, validation as a tie-break; every shortlist has a fun option; the small-business target is at least a third. Undo phrases: "loosen B", "loosen C", "unloosen"; "both now"; "tps 2", "tps 3", "tps no".
- **Bot Ladder** (owner, 1 and 2 Dec): "Accepting all four" (Q2, Q5, Q6, Q7); "bl 2 yes, 2 yes to a b c," (S3-1 option 1; the hub release a, b and c); "cr7 1" and "cr9 1" (change requests at 1.17 of 1 build day; CR-8 read as within it). "bl rules" option 1 by default (the starter comment fixed in m2; `/docs` in m6); undo "bl rules 2" or "bl rules 3".
- **Rulings for Reviewer** (PManager, T1): m1 on 1 Dec 20:47Z and m2 on 2 Dec 21:48Z: Builder fixes the open major, a fresh Reviewer checks the diff once, then the release item. If that check does not approve, it goes to the owner (T2).
- **Rulings for Reviewer, Bot Ladder m3a** (PManager, 3 Dec 23:47Z, option 3 of inbox 2026-12-03-bot-ladder-m3a-escalation): the four named charges now with CR-12, one diff check, a Manager re-check of those rows; the rest of AC-89's class goes to the owner as a change request (now CR-13).
- **The top tier** is refused until 2026-12-07T03:00Z (a weekly limit). The owner's default of 3 Dec 17:47Z applies: top-tier roles run on the strong tier and each run records it. Approvals given that way that touch security or data get a top-tier recheck after the reset. This relay runs on the strong tier.
- **"yes all"** (owner, 4 Dec): every card ends with "Reply `<D><mon><HH:MM> yes all` to take every recommendation on this card". To undo: "no yes all".
- **StepWise's code box** (PManager, 3 Dec 11:49Z): directed work for Keeper's next run; the shared sign-in email keeps its link for requests without `withCode` until StepWise's box is released.
- **Mirrors:** the monorepo is the source of truth; pisan-labs repositories are subtree mirrors (mirror.yml), so every push to an app folder reaches its public mirror (but the run on 4fc967f, 3 Dec, failed with `Authentication failed` for pisan-labs/tagging-doctor and pisan-labs/heard-as-check; a renewed MIRROR_TOKEN is the owner's, T3, inbox/2026-12-03-pmanager-mirror-token.md; once renewed, re-run run 47099457461's failed jobs).
- **Netlify credits:** a push deploys only targets whose target.yml changed (plus shortcut-sprint and code-analogy-forge source).
- **Addresses:** `<app>.hintwise.org` everywhere; target.yml keeps `customDomain: <app>.pisan.me` and the runner swaps the domain. The "Set Netlify domain" workflow adds a name (DNS-only CNAME, certificate request); it is gated on owner-approval.
- **Secrets:** the 9 Nov JWT exposure is accepted: do not raise rotation again. Never rotate EMAIL_OPTOUT_SECRET or SIGN_IN_HASH_KEY. Never replace DELIVERY_CANARY_KEY.
- **Analytics:** first-party and cookieless. The Monday visit counts stay private (owner, 23 Nov): never in a public repository, a pull request or a workflow log. They stay "not read" (default of 1 Dec 08:49Z) until the owner adds SUPABASE_DB_URL for a read-only role and replies "counts db added".
- **Light and dark switch in every app** (owner, 27 Nov): no deploys of its own; apps here ship it at their next deploy; own-repository apps keep it on a branch until their next release; one batch at a time, after the day's build.
- **Admin panels** (owner, 28 Nov): "3,4,5 all yes": one admin list (platform.admins), no panel for apps without sign-in, panels ride each app's next deploy.
- **Marketer:** nobody tracks which posts went out (owner, 25 Nov).
- **The server move** (owner, 29 Nov): not now; raise it again in mid-January 2027 (one-shot trig_01NSP6TKgc3RCeL9taiqbhYM, 2027-01-15T13:37Z).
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
- **hintwise-workflow commits:** gate each on its consistency check: `out=$(python3 .github/scripts/consistency.py 2>&1 | tail -1); case "$out" in *" 0 new"*) git push;; esac` (36 known findings, 0 new, at 11:50Z on 4 Dec; when a known finding is fixed the check prints a notice: take its line out of .github/scripts/consistency-baseline.txt). Ledger tiers are exactly T0 to T3, with any reason at the start of the question column. Deleting an inbox item that a Stage line names needs the Stage line updated in the same commit. Never write `[skip ci]`-style tags there.
- **Times:** take every time from `date -u`; never estimate. A correction is a new record beside the old one.
- **GitHub:** use `gh api` (REST) only; the GitHub MCP tools were retired here on 30 Nov, and GraphQL and `gh pr`/`gh issue` are refused. Re-run failed jobs with `gh api -X POST repos/{owner}/{repo}/actions/runs/{run_id}/rerun-failed-jobs`; page with `per_page=100&page=N`. A `git fetch origin main` updates only main: use `git ls-remote --heads origin` for the real branch list.
- **GitHub Actions** had an Actions and webhooks outage on 2 Dec (reported 18:13Z). The Watchdog's scheduled slots have started 12 to 23 hours late since 30 Nov, and a late slot checks the wrong day.
- **The approval gate:** gated runs show "waiting" until the owner approves them in GitHub. Ask in the card with the run's link.
- **Supabase admin:** one run at a time; its logs are public, so print counts only.
- **Never print secrets or put them in workflow inputs. Never ask the owner to paste a key.**
- **Playwright here:** `require('playwright')` works; launch Chromium with no options. Headless Playwright sets `navigator.webdriver`, so analytics send nothing. The footer is a `site-footer` element with a shadow root.
- **Render deploys:** confirm "live" from the Deploy log or Render, not from the runner's health check against the old instance. Sleeping Render services (SRJ's worker, the FIDE lookup) take 30 to 90 s to answer.
- **The egress proxy** resets a TLS connection whose SNI differs from the CONNECT host; `dig` is not installed (use `https://dns.google/resolve?name=...&type=A`).
- **StepWise:** main moves only when the owner says "deploy". The refs PATCH (`gh api -X PATCH .../git/refs/heads/main`) was refused through the proxy on 4 Dec; a fast-forward `git push origin origin/next:refs/heads/main` from a clone works. **MyUni:** its `npm test` needs pytest (and `CI=true`); it serves the analytics script at /public/hw-events.js (/hw-events.js returns the app's fallback page).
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
- **Relay routines** (aimed at this session; move them at takeover):
  - the PManager check every two hours at :46 past the even Barcelona hours (cards at the 06:46 and 18:46 checks);
  - the handover check 13:56 (04:56 LA);
  - the session start 14:52 (05:52 LA);
  - footer redeploys 13:23 daily;
  - one-shots: reporting zone ends (2027-01-05T08:37Z), the server move again (2027-01-15T13:37Z).
- **Owner's routines:** Finder 10:51 (01:51 LA); build "Build an idea I choose" 11:49 (02:49 LA; Bot Ladder's days); TPT 06:37.
- **Workflow routines:** Monitor daily 08:13; Monitor weekly Mondays 07:37 (next 7 Dec, with proposals); Keeper Thursdays 08:43 (next 10 Dec); Marketer Mondays 10:23 (next 7 Dec).
- **Workflow Actions (hintwise-workflow):** Watchdog 13:17 and 22:17 (12:17 and 21:17 UTC, often hours late); Rules guard on each push to a rule file; Needs-you email on each new card in inbox/cards/ (CommonMark since 4 Dec); Checks.
- No background process or subagent is running.

## 11. Open questions

Waiting on the owner. The newest card is inbox/cards/2026-12-04T0547Z.md.

Answered today, before any card (the owner's "1 yes 2 yes", 11:59Z; ledger and a directive in projects/bot-ladder/README.md, bc237d9). The conductor writes them into SPEC.md and PLAN.md, and then the two items close:
1. **Bot Ladder CR-13** (inbox/2026-12-04-bot-ladder-cr-13.md; Manager's request for the rest of AC-89's class, filed 10:54Z): AC-89's "every other built-in is charged" becomes "the named built-ins are charged, and the hub's time rule (CR-10, widened to any work) bounds the rest". Answered option 1: go ahead, in milestone 3b before the one hub release (0.4 build day; change requests at 2.52 of 1).
2. **Bot Ladder's schedule** (inbox/2026-12-04-bot-ladder-schedule.md): the ladder will not be live by day 7 (Mon 7 Dec if no run is skipped: README.md and PLAN.md count 1 Dec as day 1; the item says 8 December). Answered option 1: continue up to 4 more build days (days 8 to 11: M5, M6 polish, M7 launch) as `continue bot-ladder`; brick-by-constraint starts after.

New at 13:59 Barcelona (12:59Z), not yet on a card (both T2, launch blockers per Manager, defaulting to recommendation 1 24 hours after their first card):
- **Bot Ladder CR-14** (inbox/2026-12-04-bot-ladder-cr-14.md): AC-99 (d) with the regex lines; go ahead in m3b (0.05 build day). Recommendation 1.
- **Bot Ladder CR-15** (inbox/2026-12-04-bot-ladder-cr-15.md): replace and replaceAll with a text pattern stay within their fuel; go ahead in m3b (0.1 build day; with CR-14, change requests reach 2.67 of 1). Recommendation 1.

On the cards, with no default:
3. **T3, renew MIRROR_TOKEN** in pisanuw/claude-built-apps (inbox/2026-12-03-pmanager-mirror-token.md), so the pisan-labs mirrors update again. Only the owner adds GitHub secrets.
4. **Reject Set Netlify domain run 46309750088** at the gate (https://github.com/pisanuw/claude-built-apps/actions/runs/46309750088), waiting since 29 Nov (inbox/2026-12-03-keeper-set-netlify-domain-waiting.md). Auto mode refused PManager's cancel.
5. **Tagging Doctor:** one signed-in run, due today (Fri 4 Dec), before its first post (inbox/2026-11-26-tagging-doctor-posts-ready.md). Reply "TD run done".
6. **Heard-As Check:** one signed-in check and one CI check before Mon 14 Dec (inbox/2026-11-30-heard-as-check-posts-ready.md). Reply "hac checks done", "hac signed-in only" or "hac neither".

Coming:
- the UpvoteMe pre-check run 47334184775 at the gate (T3, section 4 item 1; on the 18:46 card if not approved by then);
- Bot Ladder milestone 5's release (CR-7's migration, T3) and the owner's two clicks after it.

Closed in chat: the NVDA MCP idea (Mankoff's). The owner, 4 Dec: "No work on n da or windows machine". Do not raise it again.

The owner's own submissions (T1, nothing defaults): Screen Reader Journeys' W3C tools-list submission on Mon 7 Dec (inbox/2026-11-30-screen-reader-journeys-posts-ready.md); Tagging Doctor's on Thu 10 Dec, after the signed-in run (inbox/2026-11-30-tagging-doctor-posts-ready.md).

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

### Lessons from 1 to 4 December
- Take every time from `date -u`; never estimate. On 1 Dec three times were written without reading the clock and had to be corrected.
- Before resuming a stopped build session, read the conductor's card log and the session's transcript, not only get_session's status. A second usage-limit stop of a run in one day goes to the owner. On 2 Dec the relay missed one (ledger correction of 2026-12-03T07:47Z).
- The build hit the five-hour usage limit three times in two days (1 Dec 16:15Z; 2 Dec 12:22Z and about 19:0xZ). On 3 Dec Keeper and the Finder hit it too, and were resumed only at 12:00Z, two to three hours after the stops and 1.5 hours after the 10:30Z reset, because checks delayed by worker restarts did not find them (ledger 2026-12-03T12:00Z). Check list_triggers' `last_run` for every routine at each check, and get_session for each routine's session: Keeper's `last_run` read SUCCEEDED (its first turn ended at 07:56Z) although the session stopped on the limit at 09:16Z.
- GitHub Actions had an outage on 2 Dec; runs went late, and the Watchdog's late slots sent two false alarms.
- This session's worker restarted many times (epoch 38 on 2 Dec 06:43Z, 60 on 3 Dec 11:50Z) and delayed routines by up to 3.5 hours. A fresh session does not fix the container's restarts.
- On 3 Dec a ledger line was dated 16:05Z when it was written at about 15:55Z, so a later line with an earlier time looked out of order. Correction line 15:56Z. Read `date -u` immediately before writing each line.
- Live-check each app at the path it really serves. MyUni's /hw-events.js answers 200 with the app's fallback page; the script is at /public/hw-events.js (correction line 2026-12-04T08:00Z).
- When a PR body cites a review file, open the file first. On 4 Dec the copies' PR bodies named the wrong review and were corrected to review-analytics-copies-r1.md.
- Bound any wait loop below the tool's timeout, and check by hand when it runs out. A loop that waited for StepWise's CI ran out first on 4 Dec.
- Push with `git push origin HEAD:main`, and check `git status -sb` shows `main` before committing. On 4 Dec a subagent detached HEAD in the shared hintwise-workflow clone; two commits went onto the detached HEAD, `git push origin main` reported success while pushing nothing, and they were pushed only after the fact-check noticed.
- A Builder or Reviewer subagent belongs to the session that started it. Before a handover, either let it finish or say in the handoff what it was doing, so the next session can check its push or start it again.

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
- **Earlier sessions:** session_01JyJzMXY6RAmKb5w3vkqBjo ("PManager: Nov 18", depth 0, archived 20 Nov); session_01JyJzMZdo2cwHjA4hcPLrcu ("PManager: Nov 19", depth 1, archived 20 Nov); session_01JyJzMVBimGQPKqzrxuBkMX ("PManager: Nov 20", depth 2, archived 24 Nov 13:59 UTC); session_01JyJzMUrEkFwaycALEn2jxc ("PManager: Nov 24", depth 3, archived 30 Nov 11:29 UTC); session_01JyJzMZE22xXn5grfKJace9 (below).
- **Earlier session: session_01JyJzMZE22xXn5grfKJace9 ("PManager: Nov 30"),** depth 4, archived 3 Dec 15:50 UTC.
- **Previous session (writing this): session_01JyJzMVTpddYonoR2pr3PZZ ("PManager: Dec 3"),** lineage depth 5 of limit 8, parent session_01JyJzMZE22xXn5grfKJace9 (archived). Created 3 Dec 15:47:26 UTC; took over 3 Dec 15:49 UTC. Handed over at the handover check of 4 Dec (this commit), on used tokens over 500,000. The next session should read depth 6 of 8; after it, two more handovers fit before the limit (depth 8), and the one after that needs the owner to start a session by hand.
- **Current session: session_01JyJzMWtWTxjcvyK8VFFZoT ("PManager: Dec 4"),** lineage depth 6 of limit 8, parent session_01JyJzMVTpddYonoR2pr3PZZ. Created 4 Dec 13:52:49 UTC; took over 4 Dec 13:54 UTC (14:54 Barcelona): the six relay routines below moved to it at 13:53 to 13:54 UTC and the old ids deleted. Previous session session_01JyJzMVTpddYonoR2pr3PZZ archived at 4 Dec 13:55 UTC.
- **Relay routines, aimed at the current session since 4 Dec 13:53 UTC** (move them at takeover; recreate each aimed at the new session with the same cron and prompt, then delete the old one; registry/scheduled-tasks.md lists the same ids):
  - trig_01PfgkR8TUoDeFMiEFzWEzru (was trig_011NniuJwj1dUQwFVBX3SJ3g until 4 Dec): "PManager check, every 2 hours", `CRON_TZ=Europe/Madrid 46 0-22/2 * * *` (reads routines/relay-check.md; the 06:46 and 18:46 Barcelona checks write the Needs you card, emailed by pushing it to inbox/cards/);
  - trig_01LXjvqP93nsXhJGKGxeDsQa (was trig_017XzciCfUKnEPSr18UCGY8c until 4 Dec): "Plabs handoff check: hand over only when due", `CRON_TZ=America/Los_Angeles 56 4 * * *` (reads routines/relay-handover.md);
  - trig_0161NyhxLds1crRpKmy9v2mm (was trig_01UcmjZZBoDVP9TfcUt7CkHv until 4 Dec): "Plabs daily handoff: start the next session (create_session)", `CRON_TZ=America/Los_Angeles 52 5 * * *` (reads routines/relay-start.md);
  - trig_01U3DpufniDxDCUeW1Xea6q8 (was trig_01GKvbahp1yX9r6mqrxHn7ud until 4 Dec): "Footer redeploys, two apps a day", `CRON_TZ=Europe/Madrid 23 13 * * *`;
  - one-shot trig_01Pg3D9aY3FDKfHVcD5UwJQf (was trig_017SYnpjbPKqPNQtduQHiwCi until 4 Dec): "HintWise: reporting zone ends 6 Jan", 2027-01-05T08:37Z;
  - one-shot trig_01K5cC8jLAzzzkqfMNfmP565 (was trig_01NSP6TKgc3RCeL9taiqbhYM until 4 Dec): "HintWise: raise the server move again (mid-January)", 2027-01-15T13:37Z.
- **Leave alone** (not aimed at the relay):
  - the owner's routines: Finder trig_01NKR83ysfRfzGnpP4WyHJFk (`CRON_TZ=America/Los_Angeles 51 1 * * *`), "Build an idea I choose" trig_01BAP9nsXTtxTdpMiwk5GdXE (`CRON_TZ=America/Los_Angeles 49 2 * * *`), "TPT daily product builder" trig_013VN2RNYCwh2k3F2ZjgnK6U (`CRON_TZ=Europe/Madrid 37 6 * * *`);
  - the workflow routines: Monitor daily trig_01UYXZfnrmu5nBozbutpwJbq (`CRON_TZ=Europe/Madrid 13 8 * * *`), Monitor weekly trig_01LFVjPSBTNb6QCBKc1r37gg (`CRON_TZ=Europe/Madrid 37 7 * * 1`), Keeper trig_011fPUzUbmBx8UMYhjtwZCBH (`CRON_TZ=Europe/Madrid 43 8 * * 4`), Marketer trig_01753Q4m5drQMFdXXcnPDT5t (`CRON_TZ=Europe/Madrid 23 10 * * 1`);
  - the Elf Calculator and Elf K2-sub relay routines (pisanuw/kaggle-), aimed at their own sessions.
- **Registry:** hintwise-workflow registry/scheduled-tasks.md lists every task; update the relay rows' ids after the move.
- **Dated tasks:**
  - 4 Dec: footer redeploys rows 32 and 33 done (12:26Z); the handover check 13:56 (12:56Z) and the session start 14:52 (13:52Z); Tagging Doctor's signed-in run is due (the owner's); the 18:46 card (17:46Z), the first emailed with CommonMark;
  - 5 Dec 01:46Z check: the daily record for 4 Dec;
  - Mon 7 Dec: the top tier's reset at 03:00Z, then the top-tier rechecks (Bot Ladder m2's fix2 and fix3 diff checks, and any approval given on the strong tier that touches security or data); Screen Reader Journeys' W3C submission and Qualified Overtime Checker's first post (the owner's); Monitor weekly 07:37 with its proposals; the Monday counts at the 07:46Z check ("not read" unless the owner added the credential); Marketer 10:23; Bot Ladder day 7 at 11:49 (10:49Z) if no run is skipped (day 1 was 1 Dec; the schedule item says 8 December);
  - Thu 10 Dec: Tagging Doctor's W3C submission (the owner's); Keeper 08:43, which reads the check-schema record;
  - Mon 14 Dec: Heard-As Check's signed-in and CI checks are due before then; its W3C submission and post 1;
  - early January 2027: Term Puzzle Season's warm-up season, its validation test;
  - 5 Jan 2027 08:37Z: the reporting-zone reminder; from 6 January 2027 reports go back to Los Angeles time;
  - 15 Jan 2027 13:37Z: the server move again.
