# Handoff: get users, get noticed (PManager relay)

This is the rolling handoff for the PManager relay (the session-relay skill). Each handover rewrites it; the last section holds the owner's standing instructions, the relay parameters and Scheduling.

- **Written:** 20 December 2026, drafted from the repositories at 13:58 to 14:30 Barcelona time (12:58 to 13:30 UTC).
- **By:** session_01JyJzMX5gS2wXrhRe2aiuZe ("PManager: Dec 16"), for the handover check of 20 December (12:56Z). Condition (1) holds: 533,508 used tokens at 12:56Z (get_session), over the owner's 500,000 mark. Lineage depth 1 of limit 8, so the next session is depth 2 and routine handovers keep working.
- **The session-start routine** (trig_013XPNy9fyCo9wV9yxq7PqLy, 05:52 Los Angeles, 14:52 Barcelona, 13:52Z) starts the next session once the commit `docs: the handoff of 20 December` is on main. The new session moves the relay routines aimed at this one (Scheduling) and then archives it.

## 1. Goal

The owner's words, 2 November 2026: "Get people using these projects, advertise these projects to get customers that may want me to build similar projects for them." "One way to be noticed is for github repos to be noticed, forked and get stars."
- Customers, in order: small businesses, startups, edtech, universities (a strong preference, not absolute). Since 1 December the small-business target is at least a third of new projects, and fun projects are welcome again.
- Every app lives at `<app>.hintwise.org`. The ideas site (Studio) is https://hintwise.org; studio.hintwise.org 301s there.

The owner's words, 18 November 2026: "I want a more structured approach to my web app development ... help me structure it, choose what models should be used for each entity, define their boundaries and write their instructions."
- The result is the HintWise workflow in **pisan-labs/hintwise-workflow** (private), and this session is its **PManager**: roles/pmanager/ROLE.md.

## 2. Status

Times are Barcelona time (UTC+1), with UTC where a record uses it. The ledger is hintwise-workflow decisions/2026-12.md; open questions are in its inbox/ and on the cards in inbox/cards/ (the newest sent card is inbox/cards/2026-12-20T0547Z.md, 06:46 Sun 20 Dec; email run success). The daily record for 19 Dec is runs/2026/12/2026-12-20T0146Z-pmanager.json.

**Today (Sun 20 Dec), in flight**
- **About pages and short introductions for 17 apps** (owner, question 35, ledger 2026-12-20T12:01Z: "All 16 apps should have a detailed about page and a shorter introduction on the main page", "DSA is fine", and https://github.com/pisanuw/chess-analyzer, which makes 17). The audit is hintwise-workflow reports/landing-audit-2026-12-20.md (80 addresses: 61 good, 17 thin, 2 missing). The Builders and Reviewers are subagents of this session and **end with it**: the next session runs fresh ones from the pull requests' state. Briefs used: the shared Builder brief (what an introduction and an About page must say; no invented numbers; facts from the app's README and code) and the reviewer brief; the review reports are in hintwise-workflow reports/about-pages-review-<batch>-r1.md.
  - **State at 13:44Z (this supersedes the batch lines below where they differ):**
    - batch c **released**: #109 merged 2fdbddc4, Deploy 50629852297 success, live checked (axe 0 at 1280 and 390 px; ledger 2026-12-20T13:19Z);
    - batch a **released**: #108 merged 50b0c720, deploys 50631443819 and 50631471157 success, live checked 13:44Z (axe 0);
    - batch b **released**: #110 merged 0de18823, Deploy 50632834667 success, live checked 13:46Z (axe 0; #about pages keep the footer);
    - batch d: research-map #3 **merged** 4b32f74c (review r2 APPROVE; the owner deploys it from the Mac); chess-analyzer #21 review r2 **CHANGES** (RAB-d.7, major: the About page leaves out activity-log entries kept with the IP address and some page-view event types; reports/about-pages-review-d-r2.md); round 3: the Builder fixed it (bc0fefde, CI green), review r3 CHANGES at 13:37Z (reports/about-pages-review-d-r3.md: RAB-d.8 major, the email bullet misses prep sheet, plan, trial and campaign-trial emails to the operator; d.9 and d.10 minor); round 4 sent to the batch d Builder at 13:38Z: look for a newer head and a run record, else run a fresh Builder, then a review r4. Merging deploys nothing itself, but halflife's AEP loop publishes main unattended, so merge only on APPROVE;
    - **for the card (T3):** About pages at their own address (about.html, /about) have no HintWise footer, because scripts/site-footer.mjs injects into index.html only; changing it redeploys backend-hub. Recommendation: inject into about.html too in the next planned runner change.
  - **Batch a, claude-built-apps #108** (`chore/about-pages-a`, head c61a03f2 at 13:00Z; summit-navigator, tiny-brains-league, gpu-parallel-puzzler, bombe-bench, shortcut-sprint): review r1 APPROVE at 3b25529f with findings RAB-a.2 to a.6; the fixes and a rebase on main were in progress. Next: a diff check of the fixes, merge, then dispatch Deploy for summit-navigator, tiny-brains-league, gpu-parallel-puzzler and bombe-bench (the merge itself deploys shortcut-sprint, which the deploy workflow watches by path).
  - **Batch b, #110** (`chore/about-pages-b`, head 1b97037c; four-ghosts, leap-second-lab, heap-arena-replay, diagram-layout-engine, heard-as-check): review r1 APPROVE at 1b97037c (reports/about-pages-review-b-r1.md, hintwise-workflow 98f12b27) with two minor wording findings: RAB-b.1 (heap-arena-replay: Play sits above the heap, not under it) and RAB-b.2 (four-ghosts: the scenario menu is below the maze at 390 px). The batch b Builder pushed both fixes at 13:01Z (007ca10c, 2e4d8d97; head 2e4d8d97). Next: a diff check of 1b97037c..2e4d8d97, merge, and a Deploy dispatch naming all five (no target.yml change).
  - **Batch c, #109** (`chore/about-pages-c`, head 528bf95c at 13:00Z; elevator-algorithm-lab, poincare-paint, type-witness, emoji-lingua, mult-streak-edge): review r1 CHANGES (reports/about-pages-review-c-r1.md; Builder replies in about-pages-review-c-r1-replies.md). Round 2 asked: drop the mult-streak commit (a mult-streak change redeploys backend-hub on Render, which is T3), fix c.4 and c.5, rebase. At 528bf95c the mult-streak commit is gone and the branch is rebased; check c.4 and c.5 in a review r2, merge, and a Deploy dispatch for all five (none has a target.yml change).
  - **Batch d:** pisan-labs/research-map #3 (`chore/about-page`, head ab18d3da) and pisanuw/chess-analyzer #21 (`chore/about-page`, head ab2fd611): review r1 CHANGES at a208667f and 73de5ab6 (reports/about-pages-review-d-r1.md). The Builder has since pushed ab18d3da and ab2fd611 ("About page: state in full what is stored and logged", the d.4 fix); check whether d.2, d.3, d.5 and d.6 are done, then a review r2. Round 2 asked: chess-analyzer d.4 (major: the About page must describe the stored data and the page-view and error log), d.5, d.6; research-map d.2, d.3; d.1 waits on question 36. Neither merge deploys: the owner deploys research-map from the Mac; chess-analyzer (MyChessMaster) goes live at halflife's publish loop.
  - **Question 36 (done, defaulted 13:06Z):** research-map #4 merged the 14 Nov page_pubs 30 branch `claude/amazing-hypatia-8bmos9` into main as 433223e5 (a merge commit; CHANGES.md kept both sides; sitemap lastmod regenerated). No deploy. Ledger 2026-12-20T13:07Z (hintwise-workflow d688715a). Undo: `git revert -m 1 433223e5`. The batch d Builder rebased #3 on it (head 45d6c655, 13:09Z; RAB-d.1 fixed; index, About page and sitemap regenerated with write_site_index; numbers match the merged meta.json; pytest 49 and smoke.mjs pass; hintwise-workflow 9addb958). Batch d now needs a review r2 of research-map #3 at 45d6c655 and chess-analyzer #21 at ab2fd611.
  - **For the next card (owner findings from the review of batch d, MyChessMaster):** the FAQ still names PayPal and Apple Pay from before Paddle; the privacy notice omits the page-view and error log; the static legal pages have no About link. Research Map's Studio blurb (daily-project-ideas studio.json) is stale: six maps, McCormick 265, UCSB 169, UW CoE 297, UWB 226, UWB STEM 88, UW Tacoma 256.
  - After each batch merges and deploys: live-check each app's introduction and #/about (or about page), Accessibility Lens on each, record it in hintwise-workflow projects/<slug>/releases/about-page.md or a platform note, and a ledger line.
- **Share-a-Deck, day 1 of 7** (conductor routine "Build an idea I choose"; the owner: "build Share-a-Deck with lots of bells and whistles", read as the full feature set). Card hintwise-workflow projects/share-a-deck/README.md, Stage `build m1 (Builder)`; spec approved in round 3 (7b601e7f); milestone 1 Builder done at ea2a978 (12:58Z, CI green), **claude-built-apps #111** (`build/share-a-deck`, "milestone 1, vertical slice and first deploy") open since 12:59Z for the conductor's review; the conductor routine resumes it tomorrow 11:49 Barcelona. Three new inbox items for the 18:46 card: **2026-12-20-share-a-deck-spec-t2** (T2, four spec defaults), **-owner-key** (T3, gateway caps on the owner's key, recommendation 1), **-anon-generation** (T3, signed-out generation on the owner's key, recommendation 1, not now).
- **Let Me Claude That** (pisan-labs/let-me-claude-that-for-you): the Monitor flagged its launch stuck for 8 days; #3 (RLM.2-2, TR-lmct-7, RLM.2-1) reviewed r1 CHANGES, r2 APPROVE at 99b1e00, merged f78ce07b on the owner's allowed call; Netlify deployed and checked live (projects/letmeclaudethat/releases/invisible-characters.md). **The launch itself waits for the owner's go on a card**; the owner's directive of 10 Dec says to read Anthropic's brand guidance before any launch text.
- **Forum search** (owner: "1 builkd it here and push, change the finder rule", "2 yes"): daily-project-ideas 203a6a6 adds scripts/forum_search.py (Reddit through the Arctic Shift archive, PullPush fallback, Hacker News Algolia, Stack Exchange; paced, generic user agent, no author names) with 8 tests (scripts/test_forum_search.py); sources.json A7, A8, B4 ok-curl. hintwise-workflow 01b18d4d: roles/finder/ROUTINE.md "Reddit through the archives" (archive hits are leads; an idea needs one live or independent voice, else the watchlist; cite reddit.com links). Live on 20 Dec: Arctic Shift works, PullPush 429, reddit.com 403. Option 2 (Claude in Chrome) the owner said yes to: nothing built; it needs the owner's browser.

**Since the last handoff (16 Dec)**
- **Term Puzzle Season** m4 (#91), m5 (#101, 736826db, 18 Dec) and m6 (#106, e470b9c9, 19 Dec 08:46Z on the owner's allowed merge; Deploy 50466988129; a fresh Manager accepted it live, runs/2026-12-19T0849Z-manager.json) released. **Launched** on the owner's "launch term puzzle season once it's live": daily-project-ideas 34c8735 (implemented.json, studio.json, image), pisanorg/yusuf #7 and #8 (portfolio entry; #8 fixed the claim that the December event gives everyone the same input), Marketer posts ready (inbox 2026-12-19-term-puzzle-season-posts-ready). hintwise.org shows 78 apps.
- **Term Puzzle Season introduction and About page** (owner: "Not enough detail on https://term-puzzle-season.hintwise.org/ ... Provide a proper introduction ... Checkk all other hintwise sites for similar problems"): #107 merged 28546875; Deploy dispatched 50625943962 (success); live and Accessibility Lens 100 (releases/about-page.md). The site check became question 35 above.
- **Question 26:** "Keep the app-count rule in PIPELINE.md".
- **Finder:** the artist run (cca3a35; 2 weak ideas kept) and the daily runs; c105b59 added 5 ideas. The Picker re-ran (104 eligible, Open Table recommended); the owner chose Share-a-Deck instead (pick/ in projects/share-a-deck; inbox 2026-12-18-next-project-c closed).
- **AI for Professors** backend went live after the 16 Dec handoff (see that project's records; nothing open for PManager there).
- **Usage-limit restart:** the TPS conductor's day-7 session stopped 18 Dec 13:21Z and was restarted 21:47Z.

## 3. Current state

- **Commits (13:00Z):** claude-built-apps origin/main 28546875; hintwise-workflow origin/main 98f12b27 (consistency: 69 findings, 0 new, 69 known); daily-project-ideas 203a6a6 or later; research-map main 433223e5 (13:07Z); let-me-claude-that main f78ce07b.
- **Open pull requests:** claude-built-apps #108, #109, #110 (about pages, above), #98 (Keeper: supabase/setup-cli v3, held for the top-tier recheck after 2026-12-21T03:00Z, inbox 2026-12-17-platform-fix-setup-cli-v3), #72 (cron-cartographer, Keeper takes it Thu 24 Dec, inbox 2026-12-17-cron-cartographer-diffcheck-changes), #37 (draft, HOLD); #111 (Share-a-Deck m1, the conductor's); research-map #3; chess-analyzer #21. Unmerged branch with no pull request: research-map `claude/amazing-hypatia-8bmos9` (question 36).
- **Review records:** all four batches' review reports and Reviewer run records are on hintwise-workflow main (98f12b27).
- **Sessions:** the relay (this one); Share-a-Deck's conductor (the daily routine; session id in its newest run record); the AfP expansion session session_01JyJzMVr8aLb1zPfYp4reLR; the Paddle session session_01JyJzMVmMLCD5P562RRmj9g (delegated, do not archive).

## 4. Next step

**First:** the takeover prompt's steps (move the relay routines, record the takeover, archive session_01JyJzMX5gS2wXrhRe2aiuZe once you have started work). Re-check each item against git and the session records before starting it.

1. **About pages** (see "State at 13:44Z" in section 2): 15 of 17 are live; Research Map waits for the owner's Mac deploy; chess-analyzer #21 round 3. For each batch read the pull request's head and its latest review report, then run a fresh Builder (fixes still asked) or a fresh Reviewer (a review or diff check due), with the outcome words in the brief. Merge on APPROVE with CI green; dispatch Deploy for apps with no target.yml change: `gh api -X POST repos/pisanuw/claude-built-apps/actions/workflows/deploy.yml/dispatches -f ref=main -f inputs[targets]="<folders>"` (one production deploy per app per UTC day). Live-check and record each.
2. **Batch d review r2:** research-map #3 at 45d6c655 (rebased on 433223e5) and chess-analyzer #21 at ab2fd611.
3. **The 18:46 Barcelona card** (17:46Z): Share-a-Deck's three items; the Let Me Claude That launch go; the MyChessMaster findings and the Research Map blurb; the flaky TPS timing test (upload.test.ts, 10.15 against 10) for Keeper; the owner's actions (section 11).
4. **Top-tier rechecks after 2026-12-21T03:00Z:** TPS m5 (#101) and m6 (#106), and #98 (then merge it with the next gated deploy-gateway or deploy-function run).
   - **Share-a-Deck m1 (#111)** too (added 20 Dec 15:5xZ): inbox 2026-12-20-share-a-deck-release-m1; a top-tier recheck of the approved head 9fba060, then release (CHANGES.md-only merge commit, Deploy, deploy-function sign-in-link and the delete-account redeploy, both waiting for the owner's approval in GitHub).
5c. **Evening of 20 Dec (owner "20dec18:47 yes all", then "lmct 1"):** Let Me Claude That **launched** (catalog 06bc3188, Studio 5d6e684, portfolio pisanorg/yusuf #9; Marketer fired; hintwise-workflow projects/letmeclaudethat/releases/launch.md); close Marketer's "Posts ready" item when it lands. Research Map blurb: daily-project-ideas #17, for the owner to merge. MyChessMaster privacy notice and FAQ draft: pisanuw/chess-analyzer #22 at b4174809, review r2 APPROVE (RMP.6, RMP.7 minor open), waiting on the owner's four choices (inbox 2026-12-20-mcm-privacy-owner-choices, card 2026-12-20T1903Z); apply the choices (and RMP.7) with a Builder, one diff check, then the owner merges. The footer on separate About pages goes into the next runner change that redeploys anyway.
5d. **21 Dec:** Research Map's About page live (question 35 done, 17 of 17). Let Me Claude That link card live (#4). Term Puzzle Season privacy text live (#112). Top-tier rechecks CONFIRMED: TPS m5/m6, #98, Share-a-Deck m1 (release after the conductor's DECISIONS lines for TR-sad-2, 3, 6; authenticated statement_timeout 8 s). MyChessMaster #22: the owner's four privacy choices with a Builder, then a review, then the owner merges. **autocomplete-mess** (pisan-labs/autocomplete-mess, built by the owner's session "auto-mess", session_01JyJzMYv9kjjoHyHt9xLRFZ): look for a HANDOFF.md in the repository at each check; then review, launch review, launch (card projects/autocomplete-mess).
5b. **chess-analyzer #21 merged 824aa26d (14:5xZ):** live check once halflife publishes (MyChessMaster's #/about and the Today introduction).
5. **The daily record for 20 Dec** at the first check after 00:00Z.
6. **Mon 21 Dec:** Monitor weekly 07:37, Marketer 10:23 (check both ran).
7. **Backlog, in order:** admin panels (projects/platform/maintenance/2026-11-28-admin-panels.md); AI for Professors' footer and analytics; the Netlify env tool; MeetMe CI and registry; light and dark for the remaining apps; chessprep root cause.

## 5. Decisions and why

- **Workflow** (owner, 18 Nov; the detail is in hintwise-workflow): roles are separate from vehicles; rules change only by the owner's instruction or a pull request the owner merges; repository files name tiers, never models (the map is routines/tier-map.env); T2 decisions default to the recommendation 24 hours after their first card, T3 never; only PManager merges into deploying branches and runs production workflows.
- **Usage-limit stops** (owner, 8 Dec; CHARTER.md 13): every role's stop is restarted after every reset by whoever started it, without asking; the next card lists the restarts.
- **Release criteria** (PIPELINE.md): APPROVE and ACCEPT on the head, CI green, at most one production deploy per app per UTC day unless the owner says yes, squash with the full sha pinned. A backend-hub redeploy is T3 (so a mult-streak change is kept out of about-page batches).
- **Top-tier trial:** the top tier is rationed for reviews; work touching a person's data gets a top-tier review before release. It is out until 2026-12-21T03:00Z.
- **Reporting zone** (owner): Barcelona until 6 January 2027, then Los Angeles.
- **Cards by email** (owner, 2 Dec): cards at 06:46 and 18:46 Barcelona, pushed to inbox/cards/ (emailed to builder@hintwise.org) and sent with SendUserFile; each ends with "Reply `<D><mon><HH:MM> yes all` to take every recommendation on this card" and names each inbox item's id.
- **About pages** (owner, 20 Dec): every app the audit found thin or missing gets a short introduction on its main page and a detailed About page; Data Structures (DSA) is fine as it is.
- **Share-a-Deck** (owner, 20 Dec): "with lots of bells and whistles"; the owner's key only through the gateway, with caps only on the owner's yes (T3).
- **Finder** (owner, 20 Dec): Reddit through the archives with forum_search.py; Finder runs are fired only when no Finder session is running (PManager's rule since 19 Dec).
- **Term Puzzle Season:** "tps limit 3"; "launch term puzzle season once it's live" (done).
- **Secrets:** the 9 Nov JWT exposure is accepted: do not raise rotation again. Never rotate EMAIL_OPTOUT_SECRET or SIGN_IN_HASH_KEY. Never replace DELIVERY_CANARY_KEY.
- **Analytics:** first-party and cookieless. The Monday visit counts stay private.
- **The server move** (owner, 29 Nov): raise it again mid-January 2027 (one-shot routine).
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
- **hintwise-workflow commits:** run `python3 .github/scripts/consistency.py`; it must say "69 findings: 0 new, 69 known". **Never chain a push after a grep of its output** (a grep succeeds whatever the count; it happened twice, last 726b7a7d): test `[[ "$R" == *" 0 new"* ]]` before pushing. A rule-file change needs its pipe-format ledger line (`time | subject | tier | who/what asked | who | outcome`) in the same push. Ledger and inbox times must not be after their commit; the ledger is append-only. Run records: `project` is a projects/ folder or none/all/next (subagents write "claude-built-apps" or "CHANGES"; fix it), `outcome` lowercase: done, draft, approve, revise, changes, explain, accept, reject, escalated, failed.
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
- **Owner's routines:** Finder 10:51 (01:51 LA); "Build an idea I choose" 11:49 (02:49 LA; Share-a-Deck); TPT 06:37.
- **Workflow routines:** Monitor daily 08:13; Monitor weekly Mondays 07:37; Keeper Thursdays 08:43 (next 24 Dec); Marketer Mondays 10:23.
- **Workflow Actions (hintwise-workflow):** Watchdog 13:17 and 22:17 UTC slots (late); Rules guard; Needs-you email; Marketing email; Weekly email; Checks.
- **Subagents of this session** (end with it): Builders of about-pages batches a, b, c and d.

## 11. Open questions

Waiting on the owner. The newest card is inbox/cards/2026-12-20T0547Z.md.
1. **Question 36** defaulted at 13:06Z (research-map #4 merged); tell the owner on the next card how to undo it.
2. **Share-a-Deck:** inbox 2026-12-20-share-a-deck-spec-t2 (T2), -owner-key (T3), -anon-generation (T3); not yet on a card.
3. **Let Me Claude That launch:** the owner's go; not yet on a card.
4. **Term Puzzle Season posts** (inbox 2026-12-19-term-puzzle-season-posts-ready): the owner's posting choices (a) to (e); the owner's signed-in test run and the warm-up group by Sun 3 Jan.
5. **Owner actions** (nothing defaults): Brick by Constraint's `.ldr` file and signed-in check ("brick ldr ok", "brick signed-in ok"); Heard-As Check checks ("hac checks done"); Research Map deploy from the Mac after a pull (`env -u NETLIFY_SITE_ID npx netlify deploy --prod --dir site --site uw-research-maps --no-build`); AfP repository settings (`gh repo edit pisan-labs/ai-for-professors --homepage https://ai-for-professors.hintwise.org --add-topic ai-literacy --add-topic higher-education --add-topic teaching`); chessprep publish from halflife; Tagging Doctor signed-in run; LinkedIn post Tue 5 Jan 17:00; MyUni Search Console recheck about 31 Dec; TPS Netlify analytics (optional).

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

### Lessons from 16 to 20 December
- A push chained after `grep` of consistency.py's output went out with a new finding twice; test for " 0 new" explicitly.
- Subagent run records keep using a repository name as `project` and uppercase outcomes; check every record before committing it.
- A merge in claude-built-apps deploys nothing unless a target.yml (or a watched path) changed; dispatch Deploy and check the run.
- A watcher's exclusion pattern hid the record it was waiting for (1049Z); match on what you expect, not on what to skip.
- An inbox item's raised time written ahead of its commit is a finding; take it from `date -u`.
- A portfolio claim drawn from memory was wrong (TPS's "same input for everyone"); every launch claim needs a line in the code or README.
- A mult-streak change in a batch redeploys backend-hub on Render (T3); keep such apps out of routine batches.

### Relay parameters (session-relay skill)
| Parameter | Value |
|---|---|
| Repository | pisanuw/claude-built-apps; also pisan-labs/hintwise-workflow, pisanuw/daily-project-ideas, pisanorg/yusuf, pisan-labs/let-me-claude-that-for-you, pisan-labs/research-map, pisanuw/chess-analyzer (in this session); others added when needed |
| Handoff document | HANDOFF.md (this file) |
| Routine time zone | America/Los_Angeles (the check runs on Europe/Madrid) |
| Report time zone | Europe/Madrid (Barcelona) until 6 January 2027, then America/Los_Angeles by default |
| Check | `CRON_TZ=Europe/Madrid 46 0-22/2 * * *`; cards at 06:46 and 18:46 Barcelona |
| Handover check | 04:56 America/Los_Angeles |
| Session start | 05:52 America/Los_Angeles; new sessions are titled "PManager: <Mon D>" |
| Handoff marker | a commit on main titled `docs: the handoff of <D Month>` |
| Merge rule | push to main after `node --test scripts/site-footer.test.mjs` passes |

### Scheduling
- **Earlier sessions:** session_01JyJzMXY6RAmKb5w3vkqBjo ("PManager: Nov 18"); session_01JyJzMZdo2cwHjA4hcPLrcu ("Nov 19"); session_01JyJzMVBimGQPKqzrxuBkMX ("Nov 20"); session_01JyJzMUrEkFwaycALEn2jxc ("Nov 24"); session_01JyJzMZE22xXn5grfKJace9 ("Nov 30"); session_01JyJzMVTpddYonoR2pr3PZZ ("Dec 3"); session_01JyJzMWtWTxjcvyK8VFFZoT ("Dec 4"); session_01JyJzMY6Ub4Sub4pfK5MBTW ("Dec 10"); session_01JyJzMYKAZtg3eqoTqBsQfi ("PManager: Dec 12"); session_01JyJzMVdbFrTxFDPCwUtzz1 ("PManager", depth 0, archived 16 Dec 13:56Z). All archived.
- **Current session: session_01JyJzMWf3MdPbwQMRQtmW28 ("PManager: Dec 20"),** created 20 Dec 13:52Z by the session-start routine of session_01JyJzMX5gS2wXrhRe2aiuZe (its parent); lineage depth 2 of limit 8. Took over 20 Dec 13:53Z (14:53 Barcelona). Relay routines moved to it at 13:53Z (list_triggers; the old ids were deleted):
  - trig_01UKBPuouqW4VAhryJvk7gy9: "PManager check, every 2 hours" (was trig_01LYzi1jHXm98RHywGamC9ws);
  - trig_01Vh7giDhrw97VFBy8P4zWgG: "Plabs handoff check: hand over only when due" (was trig_01TRDLJ4YGCARt6JGQgxQzv7);
  - trig_016hQsmHv4bh7bBSkFmfwT8H: "Plabs daily handoff: start the next session (create_session)" (was trig_013XPNy9fyCo9wV9yxq7PqLy);
  - one-shot trig_01PQdJN5JYsq2bSFKkrQRMLM: "HintWise: reporting zone ends 6 Jan", 2027-01-05T08:37Z (was trig_01PdxbZCBMgvWi1Dtzy72WB1);
  - one-shot trig_01R8NbqMxRcuGwhSzNVGGJ2G: "HintWise: raise the server move again (mid-January)", 2027-01-15T13:37Z (was trig_011hyuyg9u1gSajeHd7gaW5B).
  - Q36 one-shot trig_014iGgK2JxTfym345Bq3aPJe: already gone from list_triggers at takeover (fired).
  - Relay-looking routines aimed at other sessions, left alone (all switched off): "Elf basins" handoff check and start (trig_017ABSBTUqGHbFPAenba6wyR, trig_01WBBWcJbyN5cvb2pDCLG3eN, session_01JyJzMZKgr6GQbDKJdLDZZT); "Chess TD takeover watch" (trig_01S3XupgMqeYd1SyUZE1fTyN).
- **session_01JyJzMX5gS2wXrhRe2aiuZe archived 20 Dec 13:56Z (14:56 Barcelona)** by the current session: status_bucket was completed, no routine left aimed at it. Its "unpushed work" flag was two local AfP branches (afp-0003-progress, claude/afp-migration-0005) not on GitHub; their content is on ai-for-professors main (supabase/migrations 0003_progress.sql, 0005_admin_times.sql), so nothing was lost.
- **Previous session: session_01JyJzMX5gS2wXrhRe2aiuZe ("PManager: Dec 16"),** created 16 Dec 13:52Z by the session-start routine of session_01JyJzMVdbFrTxFDPCwUtzz1 (its parent); lineage depth 1 of limit 8. Took over 16 Dec 13:53Z. Hands over at the handover check of 20 Dec (this commit) on 533,508 used tokens.
- **Relay routines, aimed at session_01JyJzMX5gS2wXrhRe2aiuZe** (list_triggers, 20 Dec 12:58Z; move them at takeover: recreate each aimed at the new session with the same name, cron and prompt, then delete the old one; registry/scheduled-tasks.md lists the ids):
  - trig_01LYzi1jHXm98RHywGamC9ws: "PManager check, every 2 hours", `CRON_TZ=Europe/Madrid 46 0-22/2 * * *` (reads routines/relay-check.md);
  - trig_01TRDLJ4YGCARt6JGQgxQzv7: "Plabs handoff check: hand over only when due", `CRON_TZ=America/Los_Angeles 56 4 * * *` (reads routines/relay-handover.md);
  - trig_013XPNy9fyCo9wV9yxq7PqLy: "Plabs daily handoff: start the next session (create_session)", `CRON_TZ=America/Los_Angeles 52 5 * * *` (reads routines/relay-start.md);
  - one-shot trig_01PdxbZCBMgvWi1Dtzy72WB1: "HintWise: reporting zone ends 6 Jan", 2027-01-05T08:37Z;
  - one-shot trig_011hyuyg9u1gSajeHd7gaW5B: "HintWise: raise the server move again (mid-January)", 2027-01-15T13:37Z.
  - one-shot trig_014iGgK2JxTfym345Bq3aPJe: "Q36 default check", 2026-12-20T13:06Z; it fires before the takeover. Do not recreate it.
- **Leave alone** (not aimed at the relay): the owner's routines Finder trig_01NKR83ysfRfzGnpP4WyHJFk, "Build an idea I choose" trig_01BAP9nsXTtxTdpMiwk5GdXE, "TPT daily product builder" trig_013VN2RNYCwh2k3F2ZjgnK6U; the workflow routines Monitor daily trig_01UYXZfnrmu5nBozbutpwJbq, Monitor weekly trig_01LFVjPSBTNb6QCBKc1r37gg, Keeper trig_011fPUzUbmBx8UMYhjtwZCBH, Marketer trig_01753Q4m5drQMFdXXcnPDT5t.
- **Dated tasks:**
  - Sun 20 Dec: the 18:46 card (17:46Z); the about-page batches.
  - Mon 21 Dec: the daily record for 20 Dec at the first check after 00:00Z; top-tier rechecks from 03:00Z (TPS m5, m6, #98); Monitor weekly 07:37; Marketer 10:23; Heard-As Check's awesome-typst pull request (the owner's).
  - Thu 24 Dec: Keeper 08:43 (#72, the flaky TPS timing test).
  - About 31 Dec: MyUni Search Console recheck (the owner's).
  - Sun 3 Jan: TPS warm-up group (the owner's).
  - 5 Jan 2027 08:37Z: the reporting-zone reminder; Tue 5 Jan 17:00 the LinkedIn post (the owner's).
  - 15 Jan 2027 13:37Z: the server move again.
