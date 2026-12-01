---
name: pr-review
description: How a pull request in this repository (khanjal/gig-logger, a zoneless Angular PWA) gets reviewed before it merges — a model review before it opens and another of the finished PR before it merges, never by the model that wrote the code (usually Sonnet, then Fable); Copilot once at open if it is wired up here yet; all three comment surfaces; and the CI workflows, including the zoneless runtime guard and the lint job that fails on things the test run never sees. Use this whenever opening a PR here, whenever about to merge one, and whenever asked to check, triage or review the open PRs — including from a cloud session, which has no local memory of any of this.
---

# Reviewing a pull request before it merges

Every PR here should be reviewed twice by a model before it merges: once before it opens, once on
the finished PR just before merge. Neither review is ever by the model that wrote the code: when
Opus wrote it, the usual case here, that is Sonnet then Fable; the table in step 1 has the rest.

Green CI replaces neither of them. This is a PWA people use one-handed, offline, in a car, on a
cheap tablet — and none of the CI workflows exercises any of that. The unit and Playwright suites
run in headless Chrome on a fast Linux runner with a network. What breaks for a driver on an Amazon Fire
tablet mid-shift (issue #474) is exactly what a green build cannot see.

## The checklist in every PR description

Every PR description carries the **Reviews** section from `.github/PULL_REQUEST_TEMPLATE.md`:
who wrote the code, the first review, Copilot, the final review, findings handled. "Written by"
is what step 1's table is read off, so a session picking up somebody else's PR does not have to
guess — if it is blank, read the commits' `Co-authored-by` trailers. Tick each box as it is done,
with the model and the commit it reviewed. A PR is not ready to merge with a box unticked.

`gh pr create --body` does **not** apply the template — GitHub only uses it for PRs opened in the
web UI — so paste the checklist into the body yourself, and add it to any open PR that lacks it.
Update the ticks by editing the body:

```bash
gh api repos/khanjal/gig-logger/pulls/<n> --jq .body > body.md   # edit, then:
gh api repos/khanjal/gig-logger/pulls/<n> -X PATCH -F body=@body.md
```

This repo has a single remote, so `gh pr` and `gh issue` resolve it without `-R`. `gh api` does
not take `-R` at all — it fails with "unknown shorthand flag" — and does not need it, because its
paths name the repo.

Note that active work here lands on the long-lived `test` branch, which runs well ahead of `main`.
Check what a PR actually targets before reviewing a diff against the wrong base.

## 1. Before the PR opens: a review by a different model

Always. The model that wrote the code shares its own wrong assumptions, so a review by the same
model misses exactly the bugs that matter most. Run the review as a sub-agent with a model
override — the Agent tool's `model` parameter — not as `/code-review` in the session that wrote
the code.

- **`sonnet` (Sonnet 5), before the PR opens.** The quick first pass.
- **`fable` (Fable 5.1), before merging — step 6.** It goes last so it reviews everything, fixes
  included: a fix for one review's finding is new code nobody has reviewed yet.

**Neither review is ever by the model that wrote the code.** The pairing above assumes Opus wrote
it, the usual case. If it was written with a different model, swap in Opus for whichever reviewer
matches it:

| Written by | First review (step 1) | Final review (step 6) |
|---|---|---|
| Opus | Sonnet | Fable |
| Sonnet | Opus | Fable |
| Fable | Sonnet | Opus |
| Haiku, or anything else | Sonnet | Fable |

Give it: the repo path; the diff range as `origin/<base>...<commit>` after a `git fetch`, with the
base the PR actually targets, never a bare `main...`, which in a stale checkout pulls in commits
already merged; that it is read-only (no edits, commits or GitHub posts); what the change is meant
to do; and to hunt for bugs with a concrete failure scenario each, including in unchanged code
whose assumptions the change broke. Ask for at most 15 findings with file:line and a confidence,
and for it to say plainly if it finds nothing.

Five things in this codebase are worth naming in the brief, because they are where the bugs have
actually been:

- **Anything called from a template.** A function invoked in a binding re-runs on every change
  detection pass; this has already cost real performance (issue #427), and the PR checklist calls
  it out. Prefer a computed signal or a precomputed field.
- **Anything that manages state by hand.** The app is zoneless. An ad hoc boolean toggle or a
  manual subscription that used to work because Zone.js re-rendered anyway will now simply not
  update the view (issues #458, #457). `npm run check:zoneless-runtime` catches the import-level
  regressions, not the logical ones.
- **Anything on the load, sync or link path.** Trips loading but linking hanging on a slow device
  (issue #474) is the kind of failure that never reproduces on a runner. Ask what happens when a
  step takes thirty seconds, or never returns.
- **Anything that crosses the form-to-domain boundary**, especially dates and numbers (issue
  #459). A string that looks like a number and a date parsed in the wrong timezone both survive
  the type checker.
- **Anything offline.** State that only reconciles when the network comes back is where a driver
  loses a shift's data, and there is no test that simulates it.

Run it in the background and do the lint and test run meanwhile. When it returns:

- check each finding against the code before acting on it — a reviewer can be right about a
  problem and wrong about its cause
- fix the real ones on the branch with a test
- write down the ones not fixed, with why, in the PR description as possibilities to check
- say in the PR description which model reviewed it and what became of each finding

If the code then changes well beyond fixes to those findings — a new approach, a new area — run
step 1 again on the new commits, and add that run to the checklist's first-review line.

## 2. When the PR opens: request Copilot, once

Request it once, at open. Never again after follow-up commits: each review spends from a monthly
allowance, and once that is gone a request gets nothing at all.

**Copilot has not been seen reviewing a PR in this repo.** Recent PRs here show no reviewers at
all. The Copilot *coding agent* (`copilot-swe-agent`) has co-authored commits, which is a
different thing and is not a review. So expect step 4 to be the normal case until the reviewer is
actually wired up, and do not write "Copilot: reviewed" on a checklist because the request
returned success.

```bash
gh api repos/khanjal/gig-logger/pulls/<n> --jq .node_id
gh api graphql -f query='mutation{requestReviews(input:{pullRequestId:"<node id>",botIds:["BOT_kgDOCnlnWA"],union:true}){pullRequest{number}}}'
```

`BOT_kgDOCnlnWA` is `copilot-pull-request-reviewer`. `suggestedActors` lists only
`copilot-swe-agent`, which is the coding agent: requesting it returns success and nothing ever
arrives. The mutation's return value proves nothing either way. Check the timeline:

```bash
gh api repos/khanjal/gig-logger/issues/<n>/timeline --jq '.[] | select(.event=="review_requested") | .requested_reviewer.login'
```

Empty means no request landed. If it will not register, ask the user to add Copilot from the
GitHub UI.

Copilot still matters after step 1: every model in step 1 comes from the same vendor, and Copilot
does not. It is the one reviewer whose blind spots are not correlated with the author's.

## 3. Before merging: read what came back

The review lags CI, so read it at the moment of merging, not when CI goes green. There are three
surfaces, and reading two of them is the usual miss:

```bash
gh api repos/khanjal/gig-logger/pulls/<n>/reviews    # review bodies
gh api repos/khanjal/gig-logger/pulls/<n>/comments   # inline comments
gh api repos/khanjal/gig-logger/issues/<n>/comments  # issue-level: codecov, dependabot, humans
```

**A quota-exhausted review looks like a clean one.** Its state is `COMMENTED`, it has no inline
comments, and its whole body reads "Copilot was unable to review this pull request because the
user who requested the review has reached their quota limit." Read the body before calling a PR
reviewed.

Treat Copilot's findings as informed, not authoritative. Check each against the current code.

## 4. When Copilot could not review: steps 1 and 6 are the review of record

If the quota is gone, or the request would not register at all — the normal case here today — the
two model reviews are what the PR merges on. A review that was requested and has not come back is
neither: wait for it, and treat it as gone only an hour after the request. Do not wait for the
allowance to reset. Say so on the PR, rather than calling it reviewed as if Copilot had done it.

## 5. The CI checks, and what each one actually proves

Three workflows run on every PR: lint, test and build. Two more, `lambda-lint.yml` and
`lambda-test.yml`, run only when the PR touches the Lambda. They fail for different reasons, and
passing one says nothing about another.

```bash
npm ci
npm run lint                                              # lint.yml
npm test -- --watch=false --browsers=ChromeHeadless       # test.yml (CI adds --code-coverage)
npm run check:zoneless-runtime && npm run build           # build.yml, in that order
```

- **`lint.yml` fails on things the tests never see.** The most common one here is
  `@typescript-eslint/consistent-type-imports` — an import used only as a type, which compiles and
  tests green and fails lint. Almost everything it reports is auto-fixable; run `npx ng lint --fix`
  before pushing rather than after CI says so.
- **`test.yml` runs the whole Karma suite, then the Playwright e2e suite** (`npx tsc -p e2e`,
  `npm run e2e`). Report the actual pass count, not "tests pass" — and
  read the skip count, because a skipped test is not a failure and a suite that quietly stopped
  running a describe block looks identical to a clean run.
- **`build.yml` runs the zoneless runtime guard before the build.** The guard is the cheap
  structural check; it does not catch a component that simply fails to re-render.
- **`lambda-lint.yml` and `lambda-test.yml`** cover the .NET Lambda under
  `amplify/backend/function/GigRaptorService/` (`dotnet format --verify-no-changes`, `dotnet build`,
  `dotnet test` on `GigRaptorService.sln`) and run only for PRs that touch that folder. A change
  under `src/` does not touch them, and a change to the Lambda does not touch the frontend suite.

If a run is happening in a container as root, Chrome needs `--no-sandbox`; add a custom launcher
rather than editing `karma.conf.js` in the commit.

There is no SonarCloud here. Coverage goes to Codecov with `fail_ci_if_error: false`, so a
coverage upload failure is silent and a coverage drop does not block anything. If coverage matters
for a change, read the Codecov comment rather than assuming the green tick covered it.

## 6. Last, on every PR: the final review of the finished PR

When everything else is done — findings fixed, every check that ran green, any manual verification done
— run the final reviewer from step 1's table (`fable` when Opus wrote the code) as a sub-agent on
the whole PR as it now stands (`origin/<base>...` the branch head, fetched), with the same brief
as step 1. Tell it what the earlier reviews found and what became of each, so it spends its time
on what they missed rather than confirming what is already fixed.

Handle its findings the way step 1 says. A fix it prompts is small by then and does not need a
further final review unless it changes behaviour well beyond the finding.

## 7. Merge

- Every box in the PR's Reviews checklist is ticked.
- Any review that came back has been read on all three surfaces (step 3) and each finding fixed or
  answered.
- The final review in step 6 has run on the latest commit, or on one the later commits only fixed
  its findings in.
- Every check that ran is green on the latest commit, not an earlier one: lint, test and build
  always, plus the two Lambda checks when the PR touches the Lambda. A failure that is npm refusing a
  download is infrastructure: re-run the failed job.
- A UI change has been looked at on a narrow viewport, and the PR says so. The template asks for a
  screenshot or video; a PR that changes what the user sees and shows nothing is not finished.
- Squash merge, which is what the history uses.
- Never enable auto-merge unless the user asked.
