# Budget tracker

Local-first, UK-first "safe to spend" budget app for [All the Boring Stuff](https://alltheboringstuff.co.uk).

- Plan: [docs/PLAN.md](docs/PLAN.md)
- Market research: [docs/research.md](docs/research.md)
- Instructions for Claude Code: [CLAUDE.md](CLAUDE.md)

Status: Phases 0–5 built (scaffold, domain engine, storage, screens, installable web app and publishing). Next is Phase 6, sync. `npm run dev` opens the app; `npm run harness` opens the storage test page.

## Publishing

A push to `main` runs `.github/workflows/publish.yml`, which opens or updates a pull request on `decision-tools`. It needs the `DECISION_TOOLS_TOKEN` secret. To try it by hand: `npm run build && node scripts/publish-to-site.mjs <path-to-a-decision-tools-checkout>`.
