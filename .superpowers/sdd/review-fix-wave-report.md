# Review-Fix Wave Report

Branch: `feature/claude-manager`
Range: `2078388..813834f` (8 new commits)
Date: 2026-07-23

All seven fix briefs were implemented exactly as specified. No review Minor
items (M1–M5) were touched. No core/alerts/quota files modified.

## Commit-by-commit breakdown

| # | SHA | Subject | Files | +/-/– | typecheck | tests |
|---|-----|---------|-------|-------|-----------|-------|
| C1 | 3354968 | fix(renderer): point mini.html script at compiled .js, not .ts source | `app/renderer/mini.html` | 1 +/1 – | 0 errors | 55 / 55 |
| C2 | a83566e | fix(main): honor quitting flag in MiniWindow close, dispose timer on quit | `app/src/main/mini-window.ts`, `app/src/main/main.ts` | 7 +/3 – | 0 errors | 55 / 55 |
| I1 | d43af00 | fix(main): prime mini window with cached quota/sessions on switchMode | `app/src/main/main.ts` | 6 +/2 – | 0 errors | 55 / 55 |
| I2 | 7d5b91c | fix(main): isOnAnyDisplay uses window center point, not 1px overlap | `app/src/main/multi-window-state.ts` | 5 +/3 – | 0 errors | 55 / 55 |
| I3 | a47452e | refactor(main): bind pollCursor timer to hidden-side lifecycle | `app/src/main/mini-window.ts` | 12 +/2 – | 0 errors | 55 / 55 |
| I4 | 807cfb6 | fix(renderer): escape session name/cwd via textContent in main UI | `app/renderer/app.ts` | 45 +/12 – | 0 errors | 55 / 55 |
| I5a | 7139759 | refactor(main): extract mini window geometry to pure functions | `app/src/main/mini-window.ts`, `app/src/main/mini-window-geometry.ts` (new), `app/src/main/mini-window-geometry.test.ts` (new) | 119 +/33 – | 0 errors | 64 / 64 |
| I5b | 813834f | test(main): add switchMode mapping tests | `app/src/main/mini-mode-state.ts`, `app/src/main/main.ts`, `app/src/main/switch-mode-mapping.test.ts` (new) | 34 +/4 – | 0 errors | 69 / 69 |

I5 was split into two commits (refactor + tests) per the brief.

## Aggregated diff (`git diff --stat 2078388..HEAD`)

```
 app/renderer/app.ts                       | 57 ++++++++++++++++++++++------
 app/renderer/mini.html                    |  2 +-
 app/src/main/main.ts                      | 19 ++++++----
 app/src/main/mini-mode-state.ts           |  7 ++++
 app/src/main/mini-window-geometry.test.ts | 55 +++++++++++++++++++++++++++
 app/src/main/mini-window-geometry.ts      | 53 ++++++++++++++++++++++++++
 app/src/main/mini-window.ts               | 63 +++++++++++++------------------
 app/src/main/multi-window-state.ts        |  8 ++--
 app/src/main/switch-mode-mapping.test.ts  | 25 ++++++++++++
 9 files changed, 229 insertions(+), 60 deletions(-)
```

## Verification log

- Every commit was followed by `pnpm typecheck` (always 0 errors) and
  `pnpm test` (always green; the original 55 pre-existed and stayed green
  through every step).
- After the final commit: `pnpm test` reports 69 tests in 9 files (the 14
  new tests are from `mini-window-geometry.test.ts` (9) and
  `switch-mode-mapping.test.ts` (5)).
- `git status` is clean at the end; no stray files left in the working
  copy.

## Deviations from the literal brief

- **I1 (mini cached state):** The brief instructs priming on `if
  (p.miniVisible) mini?.show()`. The two `lastQuotas` / `lastViews`
  references were originally declared *inside* `app.whenReady().then(...)`
  (function-scoped), which made them inaccessible to the top-level
  `switchMode`. They were lifted to module scope (next to `quitting` /
  `mode`) so the primer could read them. No other behavior was changed.
- **I5 (geometry refactor):** Added a tiny `sideDistance` private helper
  inside the new module to avoid duplicating the AABB-edge math between
  `nearestSideDistance` and `snapSide`. No change to the public surface
  of `MiniWindow`. The "single pixel vertical overlap" test was kept as
  written and passes; it relies on the new center-point rule still
  rejecting the off-screen vertically window.

## What is still open

None. All 7 fixes (8 commits) landed and stay green.

## Final commit log (`git log --oneline 2078388..HEAD`)

```
813834f test(main): add switchMode mapping tests
7139759 refactor(main): extract mini window geometry to pure functions
807cfb6 fix(renderer): escape session name/cwd via textContent in main UI
a47452e refactor(main): bind pollCursor timer to hidden-side lifecycle
7d5b91c fix(main): isOnAnyDisplay uses window center point, not 1px overlap
d43af00 fix(main): prime mini window with cached quota/sessions on switchMode
a83566e fix(main): honor quitting flag in MiniWindow close, dispose timer on quit
3354968 fix(renderer): point mini.html script at compiled .js, not .ts source
```

Eight commits total (7 fix briefs + 1 extra for the I5 test commit, as
required by the brief's split).
