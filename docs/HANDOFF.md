# Handoff: after Phase 5

Written 2026-12-30.

## Where things stand

- Phases 0–5 are merged and the planner is live at alltheboringstuff.co.uk/budget-planner/. Phase 6 is on `phase-6-sync`; check `gh pr list`.
- Phase 6 isn't done until sync passes against real Drive and Dropbox test accounts (see README).
- Next is Phase 7 (licensing): the Worker must serve `premium.js` only with a valid token. Until then it returns 501 and sync is hidden.

## How the user works

- One phase per PR. Use `gh`, squash-merge with `--delete-branch`, and never merge without the user saying so.
- Write the phase's acceptance tests first. A phase isn't done until CI is green on all three engines.
- Before a PR: `npm run lint`, `npm run typecheck`, `npm run coverage`, `npm run build`, `npm run e2e`.
- Report in plain English.

## Waiting on the user

- Google and Dropbox developer apps (public client ids) and test accounts.
- Real Android and iPhone install and offline check.
- The disclaimer page will need to describe sync before it is switched on.

## Planned features with no screen yet

ISA allowance tracker (`isaAllowance` exists in the domain), online refresh of bank holidays, per-payday override.

## Notes

- Google tokens last an hour with no refresh token, so users see "Reconnect Google Drive". Google calls the redirect token flow legacy.
- "Delete my budget" uses `store.wipe()`, which leaves no tombstones. Never clear a budget with tombstones: sync carries them to every device.
- A reconnect only resumes if the account id matches.
- Device names come from each device's own file; there is no separate `manifest.json`.
- On iPhone the Home Screen app's storage is separate from Safari's, and a sign-in redirect may open in Safari. Check on a real phone.
- In e2e tests, block service worker registration rather than the whole API, and wait for the Spend heading before typing.
