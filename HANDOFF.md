# Handoff: get users, get noticed (PManager relay)

This is the rolling handoff for the PManager relay (the session-relay skill). Each handover rewrites it; the last section holds the owner's standing instructions, the relay parameters and Scheduling.

- **Written:** 21 December 2026, from the repositories at about 15:50 to 16:20 UTC (16:50 to 17:20 Barcelona).
- **By:** session_01JyJzMWf3MdPbwQMRQtmW28 ("PManager: Dec 20"), for the handover check of 21 December. That check fired at 12:56Z but ran late, at 15:46Z, because the session was stopped by the 5-hour usage limit from about 12:00Z to 14:40Z. Condition (1) holds: 600,754 used tokens (get_session, 15:46Z), over the owner's 500,000 mark. Lineage depth 2 of limit 8.
- **The session start:** its routine (trig_016hQsmHv4bh7bBSkFmfwT8H) also fired during the stop (13:52Z). This session runs its procedure by hand right after this commit, so the next session starts this afternoon.

## 1. Goal

The owner's words, 2 November 2026: "Get people using these projects, advertise these projects to get customers that may want me to build similar projects for them." "One way to be noticed is for github repos to be noticed, forked and get stars."
- Customers, in order: small businesses, startups, edtech, universities (a strong preference, not absolute). Since 1 December the small-business target is at least a third of new projects, and fun projects are welcome again.
- Every app lives at `<app>.hintwise.org`. The ideas site (Studio) is https://hintwise.org (79 apps).

The owner's words, 18 November 2026: "I want a more structured approach to my web app development ... help me structure it, choose what models should be used for each entity, define their boundaries and write their instructions."
- The result is the HintWise workflow in **pisan-labs/hintwise-workflow** (private), and this session is its **PManager**: roles/pmanager/ROLE.md.

## 2. Status

Times are UTC unless marked Barcelona. The ledger is hintwise-workflow decisions/2026-12.md; the newest card is inbox/cards/2026-12-21T0546Z.md (06:46 Barcelona; email success). The daily record for 20 Dec is runs/2026/12/2026-12-21T0150Z-pmanager.json.

**Since the last handoff (20 Dec 13:00Z)**
- **About pages, question 35: done, 17 of 17 live.** Batches a, b, c (#108, #110, #109) deployed and checked; MyChessMaster (chess-analyzer #21, 824aa26d, after review r4 CHANGES, PManager's T1 ruling for the Reviewer, a fix and a diff check) live at mychessmaster.net/#/about after the owner's halflife publish; Research Map (research-map #3, 4b32f74c) deployed by the owner from the Mac on 21 Dec (/about and sitemap.xml with 8 URLs live).
- **Let Me Claude That launched** (owner "lmct 1", 20 Dec, after the launch review's trademark point: Anthropic's guidelines allow the name only as specifically permitted; the owner accepted the risk). Catalog 06bc3188 (79 apps), Studio daily-project-ideas 5d6e684, portfolio pisanorg/yusuf #9 (2f74c292), Marketer's four drafts emailed. Link card, 404 disclaimer and README live line: let-me-claude-that-for-you #4 merged c1b4d036 on 21 Dec 01:4xZ, live checked. projects/letmeclaudethat/releases/launch.md, link-card.md.
- **Term Puzzle Season:** top-tier recheck of m5 and m6 CONFIRMED (build/review-m5-m6-toprecheck.md); the privacy and About text made true of purge_expired and the export (#112, squash e7938e85, Deploy 50735695472, live; releases/privacy-text.md). The owner kept per-group deletion (06:46 card, decision 2).
- **Share-a-Deck m1 released**: top-tier recheck CONFIRMED with conditions (DECISIONS D-33 to D-35; authenticated statement_timeout 8 s read in Supabase admin run 50727831647); PManager's merge commit 7527f425 of b376089 (CHANGES.md the only conflict); first deploy 50793799995 success; live at https://share-a-deck.hintwise.org (releases/m1.md). sign-in-link redeployed (run 50794101780, success); **delete-account run 50794121767 was cancelled**, so "Delete my account" is still refused there and for autocomplete-mess: dispatch it again (next step 1). m2 is #113 (retargeted to main; review r1 CHANGES, build/review-m2-r1.md, the conductor's).
- **Platform:** #98 (supabase/setup-cli v3) top-tier CONFIRMED and squash-merged 642e1431; its first gated run (sign-in-link) resolved CLI 3.7.0 and passed (condition 2 met). #114 (autocomplete-mess in EXTERNAL_APP_LABELS) merged by the owner 845ee23a; post-merge review APPROVE.
- **autocomplete-mess** (pisan-labs/autocomplete-mess, built by the owner's session "auto-mess", session_01JyJzMYv9kjjoHyHt9xLRFZ, outside the roles): merged and deployed on the owner's word ("deploy now", "reviewer can send fixes later"); live at https://autocomplete-mess.hintwise.org (Attach custom domain run 50784593319 created the CNAME and set the domain; it ended "failure" only because the site had no deploy yet; the certificate is Netlify's retry); live check of DEPLOY.md passed 21 Dec; analytics-register run 50794012182 success; the owner turned on Netlify analytics. Content release #3 (1,949 sentences, no repeats) deployed by that session on the owner's word (inbox 2026-12-21-autocomplete-mess-release-content). **The post-merge top-tier review is not done** (it stopped on the usage limit): next step 2.
- **MyChessMaster privacy notice and FAQ** (pisanuw/chess-analyzer #22, the owner's to merge): rounds 1 to 3 reviewed (reports/mcm-privacy-review-r1.md to -r3.md); r3 APPROVE at 9f859db6 with the owner's four choices in. A Builder's round 4 (RMP.8 to RMP.10, and the owner's "use builder@hintwise.org, not pisan@uw.edu") **stopped on the usage limit; nothing of it was pushed** (head still 9f859db6): next step 3.
- **The owner's answers:** "20dec18:47 yes all", "lmct 1", "21dec06:46 yes all", "4-13 completed", "1-3 yes" (autocomplete-mess), "1 yes 2 yes" (its domain), "use builder@hintwise.org, not pisan@uw.edu". All in the ledger.

## 3. Current state

- **Commits (about 15:50Z):** claude-built-apps origin/main 642e1431 or later; hintwise-workflow origin/main 1e36377 or later (consistency: 59 findings, 0 new, 59 known, in this session's shallow clone; a full clone shows 69); chess-analyzer #22 head 9f859db6; let-me-claude-that-for-you main c1b4d036; autocomplete-mess main b2e638e or later.
- **Open pull requests:** claude-built-apps #113 (Share-a-Deck m2, the conductor's), #72 (cron-cartographer, Keeper Thu 24 Dec), #37 (draft, HOLD); chess-analyzer #22 (the owner merges).
- **Sessions:** the relay (this one, until the takeover); the owner's "auto-mess" session (session_01JyJzMYv9kjjoHyHt9xLRFZ: do not archive); Share-a-Deck's conductor (the daily routine); the AfP expansion session session_01JyJzMVr8aLb1zPfYp4reLR; the Paddle session session_01JyJzMVmMLCD5P562RRmj9g (delegated, do not archive).

## 4. Next step

**First:** the takeover prompt's steps (move the relay routines, record the takeover, archive session_01JyJzMWf3MdPbwQMRQtmW28 once you have started work). Re-check each item against git before starting it. Restart the usage-limit stops below under standing authorization 13, and list them on the next card.

1. **delete-account redeploy:** dispatch Supabase admin `deploy-function delete-account` again (`gh api -X POST repos/pisanuw/claude-built-apps/actions/workflows/supabase-admin.yml/dispatches -f ref=main -f "inputs[command]=deploy-function" -f "inputs[arg]=delete-account"`), send the owner the run link (it waits at the owner-approval gate), and check it passed. Run 50794121767 was cancelled at 12:05:26Z after the owner had approved it at the gate but before any step ran, so the new run needs the owner's approval again. Then the autocomplete-mess session (or a Builder) switches its sign-in on (`SIGN_IN_ENABLED = true`, a one-line PR there).
2. **autocomplete-mess post-merge review** (the owner: "reviewer can send fixes later"): a fresh Reviewer of main (b2e638e or later, including #3), top tier because it touches sign-in, a person's data and the database (projects/autocomplete-mess/README.md; ledger 2026-12-21T11:34Z); write the report to projects/autocomplete-mess/build/review-main-r1.md (the folder does not exist yet). The earlier attempt stopped on the usage limit and left no brief or file. Send the findings to session_01JyJzMYv9kjjoHyHt9xLRFZ (send_message) for fixes as pull requests. Then a Manager launch review on the live site, the launch steps (Studio, catalog, portfolio, Marketer) on the owner's go, the registry row and footer-audit list (DEPLOY.md step 8). Inbox items 2026-12-21-autocomplete-mess-handoff, -release-first and -release-content are open: answer and close them.
3. **chess-analyzer #22 round 4:** a fresh Builder for RMP.8 to RMP.10 (reports/mcm-privacy-review-r3.md) and builder@hintwise.org in every visitor-facing text; then a diff check. Owner questions still open (asked in the session 21 Dec, not yet on a card): 1 Anthropic's plan and training setting; 2 cookies for measurement (recommend storing nothing: drop the anon cookie, tab ids in memory, A/B by id); 3 narrow the deletion promise and add a runbook; 4 remove visitor-seed; 6 a transfers line and drop "withdraw consent"; 7 signins-*.json in data/.gitignore. Put them on the 18:46 card in full.
4. **The 18:46 Barcelona card** (17:46Z): the #22 questions above; Monitor's five proposal PRs (hintwise-workflow #34 to #38) for the owner; AI for Professors post 4 (MERLOT, Fri 15 Jan; needs a MERLOT account and an author email); the delete-account run link; the restarts after the usage-limit stop; the session handover.
5. **Keeper's list (Thu 24 Dec):** the flaky chess-analyzer admin.test.js engine-queue race (review r3, commit 462ea2c4); the flaky TPS timing test (upload.test.ts); TR-scv3-1 to -3 (pin setup-cli 3.7.0 and the action by sha; persist-credentials false); the HintWise footer on separate about.html and /about pages in the next runner change that redeploys anyway (owner's yes, 20 Dec); SPEC AC-50 in Term Puzzle Season ("organisers' emails and nicknames").
6. **The daily record for 21 Dec** at the first check after 00:00Z; Monday visit counts cannot run here (no Supabase database credential).
7. **Backlog, in order:** admin panels (projects/platform/maintenance/2026-11-28-admin-panels.md); AI for Professors' footer and analytics; the Netlify env tool; MeetMe CI and registry; light and dark for the remaining apps; chessprep root cause.

## 5. Decisions and why

- **Workflow** (owner, 18 Nov; the detail is in hintwise-workflow): roles are separate from vehicles; rules change only by the owner's instruction or a pull request the owner merges; repository files name tiers, never models (the map is routines/tier-map.env); T2 decisions default to the recommendation 24 hours after their first card, T3 never; only PManager merges into deploying branches and runs production workflows.
- **Usage-limit stops** (owner, 8 Dec; CHARTER.md 13): every role's stop is restarted after every reset by whoever started it, without asking; the next card lists the restarts.
- **Release criteria** (PIPELINE.md): APPROVE and ACCEPT on the head, CI green, at most one production deploy per app per UTC day unless the owner says yes, squash with the full sha pinned. A backend-hub redeploy is T3 (so a mult-streak change is kept out of about-page batches).
- **Top-tier trial:** the top tier is rationed for reviews; work touching a person's data gets a top-tier review before release. It came back at 2026-12-21T03:00Z; the trial's second week is Monitor's proposal (hintwise-workflow #34).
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
- **Owner's routines:** Finder 10:51 (01:51 LA); "Build an idea I choose" 11:49 (02:49 LA; Share-a-Deck, day 2 of 7 on 21 Dec); TPT 06:37.
- **Workflow routines:** Monitor daily 08:13; Monitor weekly Mondays 07:37; Keeper Thursdays 08:43 (next 24 Dec); Marketer Mondays 10:23.
- **Workflow Actions (hintwise-workflow):** Watchdog 12:17Z and 21:17Z slots (13:17 and 22:17 Barcelona; they run late); Rules guard; Needs-you email; Marketing email; Weekly email; Checks.
- **Subagents of this session** (end with it; none left running at the handover): the chess-analyzer #22 round 4 Builder and the autocomplete-mess top-tier Reviewer both stopped on the usage limit at about 12:00Z with nothing pushed; run them fresh (next steps 2 and 3).

## 11. Open questions

Waiting on the owner. The newest card is inbox/cards/2026-12-21T0546Z.md.
1. **MyChessMaster privacy (#22):** questions 1 to 4, 6 and 7 of review r3 (next step 3); the owner merges #22 when content.
2. **Monitor's proposals:** hintwise-workflow #34 to #38 (opened 21 Dec 07:11Z), for the owner to merge or close.
3. **AI for Professors post 4** (inbox 2026-12-21-ai-for-professors-posts-ready, answered T1: to the owner's card).
4. **Let Me Claude That posts** (owner, "21dec06:46 yes all"): the owner makes the example link; Product Hunt only with an existing account; Show HN skipped; caps left.
5. **Owner actions still open:** Term Puzzle Season posts (a) to (e) are the owner's to post (LinkedIn post 1 Mon 4 Jan); LinkedIn post about AI for Professors Tue 5 Jan 17:00; MyUni Search Console about 31 Dec; optional `SUPABASE_DB_URL` for a read-only role (Monday visit counts). Actions 4 to 13 of the 06:46 card were reported done by the owner on 21 Dec ("4-13 completed"); 7 (Research Map) was redone and checked live.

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
- **Earlier sessions:** session_01JyJzMXY6RAmKb5w3vkqBjo ("PManager: Nov 18"); session_01JyJzMZdo2cwHjA4hcPLrcu ("Nov 19"); session_01JyJzMVBimGQPKqzrxuBkMX ("Nov 20"); session_01JyJzMUrEkFwaycALEn2jxc ("Nov 24"); session_01JyJzMZE22xXn5grfKJace9 ("Nov 30"); session_01JyJzMVTpddYonoR2pr3PZZ ("Dec 3"); session_01JyJzMWtWTxjcvyK8VFFZoT ("Dec 4"); session_01JyJzMY6Ub4Sub4pfK5MBTW ("Dec 10"); session_01JyJzMYKAZtg3eqoTqBsQfi ("PManager: Dec 12"); session_01JyJzMVdbFrTxFDPCwUtzz1 ("PManager", depth 0, archived 16 Dec 13:56Z); session_01JyJzMX5gS2wXrhRe2aiuZe ("PManager: Dec 16", depth 1, archived 20 Dec 13:56Z). All archived.
- **Previous session (writing this): session_01JyJzMWf3MdPbwQMRQtmW28 ("PManager: Dec 20"),** created 20 Dec 13:52Z by the session-start routine of session_01JyJzMX5gS2wXrhRe2aiuZe (its parent); lineage depth 2 of limit 8, so the next session is depth 3. Took over 20 Dec 13:53Z. Hands over at the handover check of 21 Dec (run late at 15:46Z after the usage-limit stop) on 600,754 used tokens.
- **Current session: session_01JyJzMXWH2kozTuLTSMz4uW ("PManager: Dec 21"),** created 21 Dec 15:54Z by session_01JyJzMWf3MdPbwQMRQtmW28 (its parent, the session start run by hand); lineage depth 3 of limit 8. Took over 21 Dec 15:55Z (16:55 Barcelona): the five relay routines below moved to it at 15:55Z as trig_01QAHBo2uwMhjiGPBefcizi1 (check), trig_0141z9CFAyd8WxnX2jaAioVF (handover check), trig_01N96BBYaXEiVypsSsuYoEeo (session start), trig_01Gb3KbYruekgYzStR9xFVRH (reporting zone, 2027-01-05T08:37Z) and trig_01412JVCNVXpTKScWvF48zuG (server move, 2027-01-15T13:37Z); the old ids were deleted. Previous session session_01JyJzMWf3MdPbwQMRQtmW28 archived 21 Dec 15:58Z (16:58 Barcelona; status_bucket completed, no owner message after the handoff).
- **Relay routines as written at the handover, aimed at session_01JyJzMWf3MdPbwQMRQtmW28 (moved and deleted 21 Dec 15:55Z)** (list_triggers, 21 Dec 15:5xZ; move them at takeover: recreate each aimed at the new session with the same name, cron and prompt, then delete the old one; registry/scheduled-tasks.md lists the ids):
  - trig_01UKBPuouqW4VAhryJvk7gy9: "PManager check, every 2 hours", `CRON_TZ=Europe/Madrid 46 0-22/2 * * *` (reads routines/relay-check.md);
  - trig_01Vh7giDhrw97VFBy8P4zWgG: "Plabs handoff check: hand over only when due", `CRON_TZ=America/Los_Angeles 56 4 * * *` (reads routines/relay-handover.md);
  - trig_016hQsmHv4bh7bBSkFmfwT8H: "Plabs daily handoff: start the next session (create_session)", `CRON_TZ=America/Los_Angeles 52 5 * * *` (reads routines/relay-start.md);
  - one-shot trig_01PQdJN5JYsq2bSFKkrQRMLM: "HintWise: reporting zone ends 6 Jan", 2027-01-05T08:37Z;
  - one-shot trig_01R8NbqMxRcuGwhSzNVGGJ2G: "HintWise: raise the server move again (mid-January)", 2027-01-15T13:37Z.
- **Leave alone** (not aimed at the relay): the owner's routines Finder trig_01NKR83ysfRfzGnpP4WyHJFk, "Build an idea I choose" trig_01BAP9nsXTtxTdpMiwk5GdXE, "TPT daily product builder" trig_013VN2RNYCwh2k3F2ZjgnK6U; the workflow routines Monitor daily trig_01UYXZfnrmu5nBozbutpwJbq, Monitor weekly trig_01LFVjPSBTNb6QCBKc1r37gg, Keeper trig_011fPUzUbmBx8UMYhjtwZCBH, Marketer trig_01753Q4m5drQMFdXXcnPDT5t. Switched-off relay routines of older sessions (cannot fire): "Elf basins" trig_017ABSBTUqGHbFPAenba6wyR and trig_01WBBWcJbyN5cvb2pDCLG3eN; "Chess TD takeover watch" trig_01S3XupgMqeYd1SyUZE1fTyN.
- **Dated tasks:**
  - Mon 21 Dec: the 18:46 card (17:46Z); the delete-account redeploy; the autocomplete-mess review; #22 round 4.
  - Tue 22 Dec: the daily record for 21 Dec at the first check after 00:00Z.
  - Thu 24 Dec: Keeper 08:43 (#72; the list in next step 5).
  - About 31 Dec: MyUni Search Console recheck (the owner's).
  - Sun 3 Jan: TPS warm-up group (the owner reported it done 21 Dec).
  - 5 Jan 2027 08:37Z: the reporting-zone reminder; Tue 5 Jan 17:00 the LinkedIn post (the owner's).
  - 15 Jan 2027 13:37Z: the server move again; Fri 15 Jan AI for Professors' MERLOT listing (the owner's).
