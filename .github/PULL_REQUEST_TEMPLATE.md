## Summary
- What changed?
- Why was it needed?
- User impact (especially mobile/offline behavior)

## Related issues
- Resolves: #
- Related: #
- Working on: #
- Follow-up: #

## Type of change
- [ ] Bugfix
- [ ] Feature
- [ ] Refactor
- [ ] Tests
- [ ] Docs/Chore

## Scope
- [ ] Frontend/UI
- [ ] Backend/API
- [ ] Data/Sync/Storage
- [ ] Cross-cutting (constants/types/perf)

## Validation
- Unit tests added/updated:
- Manual verification completed:
- Screenshots/video attached for UI changes (if applicable):

## Test commands run
```bash
npm test -- --watch=false --browsers=ChromeHeadless
```

## Checklist
- [ ] I have added/updated tests where applicable
- [ ] I have run `npm test` locally and the changes pass
- [ ] I have linted my code
- [ ] I avoided template-invoked heavy functions (or documented exception)
- [ ] I used shared constants/interfaces instead of introducing magic strings or duplicate types
- [ ] I preserved zoneless runtime assumptions (or documented exceptions) and ran `npm run check:zoneless-runtime`

## Reviews

Neither model review may be by the model that wrote the code; see `.claude/skills/pr-review`.
Tick each box when it is done, and fill in the model and the commit it reviewed.

Written by: ___ (the model that wrote the code; it decides which models review it)

- [ ] **First review**, before the PR opened. Model: ___ · commit: ___ (and again at ___ if the code changed a lot after it)
- [ ] **Copilot**, requested at open. Result: reviewed / quota exhausted / never registered
- [ ] **Final review** of the finished PR, before merge. Model: ___ · commit: ___
- [ ] Every finding fixed with a test, or written down in this description with why not

## Risk and rollback
- Risk level: [ ] Low [ ] Medium [ ] High
- Primary risk areas:
- Rollback approach:

## Notes for reviewers
- Key files/areas to focus on:
- Non-obvious decisions and tradeoffs:
- Known limitations / deferred work:
