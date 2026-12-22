# Handoff: get users, get noticed (PManager relay)

This is the rolling handoff for the PManager relay (the session-relay skill). Each handover rewrites it; the last section holds the owner's standing instructions, the relay parameters and Scheduling.

- **Written:** 22 December 2026, from the repositories at about 12:55 to 13:03 UTC (13:55 to 14:03 Barcelona); corrected after a fact-check at about 13:05Z.
- **By:** session_01JyJzMXWH2kozTuLTSMz4uW ("PManager: Dec 21"), for the handover check of 22 December (fired 12:56Z). Condition (1) holds: 609,609 used tokens (get_session, 12:56Z), over the owner's 500,000 mark. Lineage depth 3 of limit 8.
- **The session start:** its routine (trig_01N96BBYaXEiVypsSsuYoEeo) fires at 13:52Z and creates the next session because this commit exists.

## 1. Goal

The owner's words, 2 November 2026: "Get people using these projects, advertise these projects to get customers that may want me to build similar projects for them." "One way to be noticed is for github repos to be noticed, forked and get stars."
- Customers, in order: small businesses, startups, edtech, universities (a strong preference, not absolute). Since 1 December the small-business target is at least a third of new projects, and fun projects are welcome again.
- Every app lives at `<app>.hintwise.org`. The ideas site (Studio) is https://hintwise.org (79 apps).

The owner's words, 18 November 2026: "I want a more structured approach to my web app development ... help me structure it, choose what models should be used for each entity, define their boundaries and write their instructions."
- The result is the HintWise workflow in **pisan-labs/hintwise-workflow** (private), and this session is its **PManager**: roles/pmanager/ROLE.md.

## 2. Status

Times are UTC unless marked Barcelona. The ledger is hintwise-workflow decisions/2026-12.md; the newest card is inbox/cards/2026-12-22T0548Z.md (06:46 Barcelona). The daily record for 21 Dec is runs/2026/12/2026-12-22T0147Z-pmanager.json.

**Since the last handoff (commit 675415f5, 21 Dec 15:54Z)**
- **delete-account redeploy (the earlier one):** run 50839962838, approved by the owner, success; "Delete my account" works again in Share-a-Deck.
- **MyChessMaster members exposure (incident, closed):** cards 2026-12-21T1753Z-incident.md and 2106Z-incident.md. chess-analyzer #23 (members list admin only; no member ids or emails to anyone but the owner) squash 594d52c3 after three top-tier rounds; the owner published from halflife; live check 22 Dec 05:48Z passed (memberGame flag only, /api/members 403, no "@" in the Players list).
- **MyChessMaster privacy notice (chess-analyzer #22):** rounds 4 to 6 done; APPROVE at 19d1a7cc. It now conflicts with main (almost certainly only CHANGES.md); the owner's answers to the 06:46 card decision 1 ((a) to (h), T3) go into one more round, then a review, then the owner merges.
- **Share-a-Deck m2 (#113):** squash aafd94bd after the owner allowed the exact merge call the classifier had refused; Deploy 51015452055 success; live check passed (round options, tilt, teams; no errors). projects/share-a-deck/releases/m2.md. Build day 3 (routine trig_01BAP9nsXTtxTdpMiwk5GdXE) fired 22 Dec 10:49Z in session_01JyJzMZUC5AMDQYQ9exx9z7 and failed at 10:50Z on the usage limit; PManager restarted it by send_message at 13:05Z.
- **Autocomplete Mess** (pisan-labs/autocomplete-mess, the owner's session "auto-mess", session_01JyJzMYv9kjjoHyHt9xLRFZ): post-merge top-tier review done (build/review-main-r1.md, review-fixes-r2/-r3, review-signin-r1.md). #4 (review fixes) merged by that session on the owner's word. The owner: "I donts see the Google login", then "Deploy asap with login / Do the full fix afterwards". **#5 (sign-in on)** merged by PManager as merge commit 4b90817d (head 97af582 pinned) after a top-tier diff check APPROVE; live check passed (Google and Email code buttons, Google reaches accounts.google.com with a client id; no errors). releases/signin.md. Decision 3 of the 06:46 card is therefore settled: the "deletion from another app does not reach this game" text now (option ii), and the platform fix (option i) built as #115.
- **Platform #115** (delete-account asks outside apps to forget the person first; Autocomplete Mess's /api/forget the first): review r1 CHANGES (PD.1 to PD.8), round 2, diff check 1 APPROVE at 225b7de, diff check 2 APPROVE at d1d31ac (projects/platform/build/review-pr115-r1.md); CI green; squash-merged by PManager as **64a26e7d**. **The delete-account redeploy run 51063323914 waits at the owner-approval gate** (link sent): https://github.com/pisanuw/claude-built-apps/actions/runs/51063323914
- **MyUni** (pisanuw/myuni, Netlify from main): the owner asked to check myuni.top/sitemap-uwb.xml. Findings: well-formed, 1,502 URLs, all 200; the run-together text was the browser's display of raw XML; unknown ids answer 404 from the server but the SPA rendered an empty page; three same-person duplicate professor pages. The owner: "Yes to all" (an XSL stylesheet for the sitemaps, merging the duplicates, a not-found view). The fix is **myuni #12**, three rounds, **APPROVE at 557d5f9** (MU.14 minor carried; MU.6 the owner's). Merging deploys MyUni, so it waits for the owner's yes.
- **Usage-limit stops** 21 Dec 12:00 to 14:40Z and 18:07 to 19:40Z, and 22 Dec about 10:45 to 12:10Z: on 21 Dec the subagents and the Share-a-Deck conductor (session_01JyJzMVsi4z6BtMx18qfmHe, twice) were restarted; on 22 Dec the Finder (session_01JyJzMYUnkmLoV3EzPojEuy) and, at 13:05Z, Share-a-Deck build day 3 (session_01JyJzMZUC5AMDQYQ9exx9z7), under standing authorization 13. List the 22 Dec restarts on the next card and check that build day 3 is moving.

## 3. Current state

- **Commits (about 13:00Z):** claude-built-apps origin/main 64a26e7d or later (this handoff on top); hintwise-workflow origin/main 45ade59 or later (consistency: the gate passes with one known new finding, Share-a-Deck runs/2026-12-21T1832Z-junior.json "ends before it starts"; its conductor filed a correction beside it; the 06:46 card raised it); chess-analyzer #22 head 19d1a7cc; myuni #12 head 557d5f9b; autocomplete-mess main 4b90817d or later, #6 head 8050b6e3.
- **Open pull requests:** claude-built-apps #72 (cron-cartographer, Keeper Thu 24 Dec), #37 (draft, HOLD); chess-analyzer #22 (the owner merges); myuni #12 (PManager merges on the owner's yes); autocomplete-mess #6 (sign-in follow-ups AM.39 to AM.44; a top-tier review was running in this session at the handover); hintwise-workflow #34 to #38 (Monitor's proposals, the owner's; #34's trial week ended 22 Dec 15:06Z unless merged).
- **Sessions:** the relay (this one, until the takeover); "auto-mess" session_01JyJzMYv9kjjoHyHt9xLRFZ (do not archive); the Share-a-Deck conductor; the Finder; the AfP expansion session session_01JyJzMVr8aLb1zPfYp4reLR; the Paddle session session_01JyJzMVmMLCD5P562RRmj9g (delegated, do not archive).

## 4. Next step

**First:** the takeover prompt's steps (move the relay routines, record the takeover, archive session_01JyJzMXWH2kozTuLTSMz4uW once you have started work). Re-check each item against git before starting it.

1. **delete-account run 51063323914:** when the owner approves it, check it passed, then the live check (a test deletion is production data: do not delete a real account; read the function's version and its log counts only). Then tell session_01JyJzMYv9kjjoHyHt9xLRFZ (send_message) to replace Autocomplete Mess's "deletion from another app does not reach this game" text, as a pull request, reviewed before the merge.
2. **autocomplete-mess #6** (AM.39 to AM.44): the top-tier review of 8050b6e3 is done: **CHANGES**, AM.45 major, AM.46 to AM.49 minor (build/review-followups-r1.md, hintwise-workflow 78e78d3). The findings went to session_01JyJzMYv9kjjoHyHt9xLRFZ at about 13:31Z; **round 2 is pushed: head 1156641, 13:41:39Z** (one commit on 8050b6e; AM.45 to AM.49 addressed; CI 51072314939 green; the Netlify preview, Redirect rules and Header rules pass). Run the top-tier diff check of 8050b6e..1156641 next; that session holds the branch until then. Its explanation of the earlier Netlify failures: the previews of e9eabc5 and 8050b6e failed within seconds of each PR opening, before any clone, and the next push built fine (deploy logs 6b2a4fc96c60a0754f56b71c and 6b2a4090c9e095feab539db2, not readable here). On 8050b6e3 the Netlify deploy preview and the Redirect rules and Header rules checks failed (green on #5's head 97af582); only the "check" job passed: find out why before any merge. APPROVE and CI green: merge with the head pinned (one deploy per app per UTC day) and run the live check. Follow-up there: count accepted bearers per account in the rate limit.
3. **myuni #12:** ask the owner for the yes (merging deploys MyUni). After the merge: the live check (sitemap stylesheet, not-found view for an unknown id; the PR keeps the three old duplicate pages and their index, search and sitemap entries and adds no 301s, per the MU.3 ruling, ledger 22 Dec 10:04Z). The fold happens only at the owner's data rebuild on the Mac, with the six 301 lines. Owner questions open: fold Imaizumi under `Imaizumi,Takato` (recommend yes); keep the sitemap stylesheet although Chrome 155+ drops XSLT (recommend keep: the XML stays valid and other browsers show it styled). MU.14 a follow-up.
4. **chess-analyzer #22:** when the owner answers decision 1 ((a) to (h)) on the 06:46 card, a fresh Builder applies the answers, resolves the CHANGES.md conflict and makes the metadb.cc and federation wording fix; then a review; then the owner merges and publishes.
5. **The 18:46 Barcelona card** (17:46Z): delete-account run 51063323914 if still waiting; myuni #12 and its two questions; decisions 1 and 2 of the 06:46 card (T3); decision 4 (decoy words, T2) defaults Wed 23 Dec 05:48Z to the recommendation; Monitor's #34 to #38; the Let Me Claude That example link (before Tue 29 Dec); the 22 Dec restarts; this handover.
6. **Follow-ups:** PD.3 (nine apps' account.ts copies still carry the old deletion text); DC.2 (whether other apps keep data outside the shared database, for Keeper); forget endpoints for UpvoteMe, PasteMD and YPai (each label also on the sign-in allow-list); MU.14.
7. **Keeper's list (Thu 24 Dec):** the flaky chess-analyzer admin.test.js engine-queue race (462ea2c4); the flaky TPS timing test (upload.test.ts); TR-scv3-1 to -3 (pin setup-cli 3.7.0 and the action by sha; persist-credentials false); the HintWise footer on separate about.html and /about pages in the next runner change that redeploys anyway; SPEC AC-50 in Term Puzzle Season; DC.2.
8. **The daily record for 22 Dec** at the first check after 00:00Z.
9. **Backlog, in order:** admin panels (projects/platform/maintenance/2026-11-28-admin-panels.md); AI for Professors' footer and analytics; the Netlify env tool; MeetMe CI and registry; light and dark for the remaining apps; chessprep root cause.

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
- **Autocomplete Mess sign-in** (owner, 22 Dec): "Deploy asap with login / Do the full fix afterwards": sign-in went live with the honest text about outside deletions; the platform's forget call (#115) is the full fix.
- **MyUni sitemap** (owner, 22 Dec): "Yes to all": an XSL stylesheet, merging three same-person duplicate professor pages, a not-found view for unknown ids (myuni #12).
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
- **Owner's routines:** Finder 10:51 (01:51 LA); "Build an idea I choose" 11:49 (02:49 LA; Share-a-Deck, day 3 of 7 on 22 Dec in session_01JyJzMZUC5AMDQYQ9exx9z7, restarted after the limit); TPT 06:37.
- **Workflow routines:** Monitor daily 08:13; Monitor weekly Mondays 07:37; Keeper Thursdays 08:43 (next 24 Dec); Marketer Mondays 10:23.
- **Workflow Actions (hintwise-workflow):** Watchdog 12:17Z and 21:17Z slots (they run late); Rules guard; Needs-you email; Marketing email; Weekly email; Checks.
- **Gated run waiting:** Supabase admin deploy-function delete-account, run 51063323914 (the owner approves in GitHub).
- **Subagents of this session:** none left running (the #6 review finished 13:29Z).

## 11. Open questions

Waiting on the owner. The newest card is inbox/cards/2026-12-22T0548Z.md (06:46 Barcelona, 22 Dec).
1. **Approve** delete-account run 51063323914.
2. **MyUni #12:** the yes to merge (it deploys); fold Imaizumi under `Imaizumi,Takato` (recommend yes); keep the sitemap stylesheet despite Chrome 155+ (recommend keep). Raised in this session 22 Dec, not yet on a card.
3. **06:46 card decision 1:** MyChessMaster privacy choices (a) to (h), T3 (inbox 2026-12-20-mcm-privacy-owner-choices).
4. **06:46 card decision 2:** members on the public Players list, T3, recommend no self-service listing (inbox 2026-12-22-mcm-players-list-members).
5. **06:46 card decision 4:** grim decoy words in Pick it, T2, defaults to the recommendation Wed 23 Dec 05:48Z (inbox 2026-12-22-autocomplete-mess-decoy-words).
6. **Monitor's proposals** hintwise-workflow #34 to #38 (recommend merge all, #34 first).
7. **Let Me Claude That example link** (06:46 card action 6, before Tue 29 Dec).
8. **Owner actions still open:** Term Puzzle Season posts (LinkedIn post 1 Mon 4 Jan); AI for Professors LinkedIn post Tue 5 Jan 17:00; MyUni Search Console about 31 Dec; the MyUni data rebuild and six 301 lines after #12; AI for Professors post 4 (MERLOT, planned Fri 15 Jan: a MERLOT account and an author email); optional `SUPABASE_DB_URL` for a read-only role.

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

### Relay parameters (session-relay skill)
| Parameter | Value |
|---|---|
| Repository | pisanuw/claude-built-apps; also pisan-labs/hintwise-workflow, pisanuw/daily-project-ideas, pisanorg/yusuf, pisan-labs/let-me-claude-that-for-you, pisan-labs/research-map, pisanuw/chess-analyzer, pisanuw/myuni, pisan-labs/autocomplete-mess (in this session); others added when needed |
| Handoff document | HANDOFF.md (this file) |
| Routine time zone | America/Los_Angeles (the check runs on Europe/Madrid) |
| Report time zone | Europe/Madrid (Barcelona) until 6 January 2027, then America/Los_Angeles by default |
| Check | `CRON_TZ=Europe/Madrid 46 0-22/2 * * *`; cards at 06:46 and 18:46 Barcelona |
| Handover check | 04:56 America/Los_Angeles |
| Session start | 05:52 America/Los_Angeles; new sessions are titled "PManager: <Mon D>" |
| Handoff marker | a commit on main titled `docs: the handoff of <D Month>` |
| Merge rule | push to main after `node --test scripts/site-footer.test.mjs` passes |

### Scheduling
- **Earlier sessions:** session_01JyJzMXY6RAmKb5w3vkqBjo ("PManager: Nov 18"); session_01JyJzMZdo2cwHjA4hcPLrcu ("Nov 19"); session_01JyJzMVBimGQPKqzrxuBkMX ("Nov 20"); session_01JyJzMUrEkFwaycALEn2jxc ("Nov 24"); session_01JyJzMZE22xXn5grfKJace9 ("Nov 30"); session_01JyJzMVTpddYonoR2pr3PZZ ("Dec 3"); session_01JyJzMWtWTxjcvyK8VFFZoT ("Dec 4"); session_01JyJzMY6Ub4Sub4pfK5MBTW ("Dec 10"); session_01JyJzMYKAZtg3eqoTqBsQfi ("PManager: Dec 12"); session_01JyJzMVdbFrTxFDPCwUtzz1 ("PManager", depth 0, archived 16 Dec 13:56Z); session_01JyJzMX5gS2wXrhRe2aiuZe ("PManager: Dec 16", depth 1, archived 20 Dec 13:56Z); session_01JyJzMWf3MdPbwQMRQtmW28 ("PManager: Dec 20", depth 2, archived 21 Dec 15:58Z). All archived.
- **Previous session (writing this): session_01JyJzMXWH2kozTuLTSMz4uW ("PManager: Dec 21"),** created 21 Dec 15:54Z by session_01JyJzMWf3MdPbwQMRQtmW28 (its parent, the session start run by hand); lineage depth 3 of limit 8, so the next session is depth 4. Took over 21 Dec 15:55Z. Hands over at the handover check of 22 Dec (12:56Z) on 609,609 used tokens.
- **Current session: session_01JyJzMWbghNE2UZT6hoa2LB ("PManager: Dec 22"),** created 22 Dec 13:53Z by session_01JyJzMXWH2kozTuLTSMz4uW (its parent, the session start routine); lineage depth 4 of limit 8, so the next session is depth 5. Took over 22 Dec 13:54Z (14:54 Barcelona). The five relay routines were recreated aimed at it at 13:54Z and the old ones deleted: check trig_01Up8943GYQGBSpok6f9ybCR; handover check trig_015kz1FCmQdiFU6uhTTn2oz4; session start trig_01D9aYDEZbmbebLLD6fZsqzG; one-shots reporting zone trig_01JQTaYiWLHy1D6qN9G6YMpq (2027-01-05T08:37Z) and server move trig_017J73piqg1hEPnE3pLJ52oS (2027-01-15T13:37Z). Previous session session_01JyJzMXWH2kozTuLTSMz4uW archived 22 Dec 13:58Z (status idle, no unpushed work, no owner message after the handoff).
- **Relay routines as written at the handover (all deleted at the takeover, 13:54Z), aimed at session_01JyJzMXWH2kozTuLTSMz4uW** (move them at takeover: recreate each aimed at the new session with the same name, cron and prompt, then delete the old one; registry/scheduled-tasks.md lists the ids):
  - trig_01QAHBo2uwMhjiGPBefcizi1: "PManager check, every 2 hours", `CRON_TZ=Europe/Madrid 46 0-22/2 * * *` (reads routines/relay-check.md);
  - trig_0141z9CFAyd8WxnX2jaAioVF: "Plabs handoff check: hand over only when due", `CRON_TZ=America/Los_Angeles 56 4 * * *` (reads routines/relay-handover.md);
  - trig_01N96BBYaXEiVypsSsuYoEeo: "Plabs daily handoff: start the next session (create_session)", `CRON_TZ=America/Los_Angeles 52 5 * * *` (reads routines/relay-start.md);
  - one-shot trig_01Gb3KbYruekgYzStR9xFVRH: "HintWise: reporting zone ends 6 Jan", 2027-01-05T08:37Z;
  - one-shot trig_01412JVCNVXpTKScWvF48zuG: "HintWise: raise the server move again (mid-January)", 2027-01-15T13:37Z.
- **Leave alone** (not aimed at the relay): the owner's routines Finder trig_01NKR83ysfRfzGnpP4WyHJFk, "Build an idea I choose" trig_01BAP9nsXTtxTdpMiwk5GdXE, "TPT daily product builder" trig_013VN2RNYCwh2k3F2ZjgnK6U; the workflow routines Monitor daily trig_01UYXZfnrmu5nBozbutpwJbq, Monitor weekly trig_01LFVjPSBTNb6QCBKc1r37gg, Keeper trig_011fPUzUbmBx8UMYhjtwZCBH, Marketer trig_01753Q4m5drQMFdXXcnPDT5t. Switched-off relay routines of older sessions (cannot fire): "Elf basins" trig_017ABSBTUqGHbFPAenba6wyR and trig_01WBBWcJbyN5cvb2pDCLG3eN; "Chess TD takeover watch" trig_01S3XupgMqeYd1SyUZE1fTyN.
- **Dated tasks:**
  - Tue 22 Dec: the 18:46 card (17:46Z).
  - Wed 23 Dec 05:48Z: decision 4 (decoy words, T2) defaults; the daily record for 22 Dec at the first check after 00:00Z.
  - Thu 24 Dec: Keeper 08:43 (#72; the list in next step 7).
  - Tue 29 Dec: the Let Me Claude That example link (the owner's).
  - About 31 Dec: MyUni Search Console recheck (the owner's).
  - Mon 4 Jan: TPS LinkedIn post 1 (the owner's).
  - 5 Jan 2027 08:37Z: the reporting-zone reminder; Tue 5 Jan 17:00 the LinkedIn post (the owner's).
  - 15 Jan 2027 13:37Z: the server move again; Fri 15 Jan AI for Professors' MERLOT listing (the owner's).
