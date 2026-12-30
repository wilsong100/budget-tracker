# Handoff: after Phase 5

Written 2026-12-30.

## Where things stand

- Phases 0–4 are squash-merged into `main` (PRs #1–#5). Phase 5 is on `phase-5-installable-web-app`; check `gh pr list` for its state.
- Phase 6 (sync through Google Drive or Dropbox) is next. See `docs/PLAN.md`.

## How the user works

- One phase per PR. Use `gh`, squash-merge with `--delete-branch`, and never merge without the user saying so.
- Write the phase's acceptance tests first. A phase isn't done until CI is green on all three engines.
- Before a PR: `npm run lint`, `npm run typecheck`, `npm run coverage`, `npm run build`, `npm run e2e`.
- Report in plain English.

## Waiting on the user

- Create the `DECISION_TOOLS_TOKEN` secret: a fine-grained token for `wilsong100/decision-tools` with Contents and Pull requests read/write. Until then the publish workflow fails on `main`.
- Commit the uncommitted restyle in `decision-tools` before merging the publish PR, or `site/index.html` will conflict. Don't touch that working tree without being asked.
- The disclaimer page says the free tools set no cookies. The planner sets one (`budget_planner_has_data=1`, the missing-data guard).
- Check offline use and install on a real Android phone and iPhone once the site PR is merged.
- For Phase 6: Google and Dropbox developer apps (public client IDs) and test accounts.

## Planned features with no screen yet

ISA allowance tracker (`isaAllowance` exists in the domain), online refresh of bank holidays, per-payday override. None is named in a later phase.

## Notes for Phase 6

- The service worker (`src/pwa/sw.js`) only serves the files listed at build time. `premium.js` is not among them and must not be cached without thought about licence expiry.
- On iPhone the Home Screen app's storage is separate from Safari's.
- Today and Spend both have a "Log a spend" box. In e2e tests, wait for the Spend heading before typing.
