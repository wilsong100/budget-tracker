# Budget tracker

Local-first, UK-first "safe to spend" budget app for [All the Boring Stuff](https://alltheboringstuff.co.uk).

- Plan: [docs/PLAN.md](docs/PLAN.md)
- Market research: [docs/research.md](docs/research.md)
- Instructions for Claude Code: [CLAUDE.md](CLAUDE.md)

Status: Phases 0–6 built. Sync still needs checking against real accounts, and stays hidden on the site until licensing (Phase 7). `npm run dev` opens the app; `npm run harness` opens the storage test page.

## Publishing

A push to `main` runs `.github/workflows/publish.yml`, which opens or updates a pull request on `decision-tools`. It needs the `DECISION_TOOLS_TOKEN` secret. To try it by hand: `npm run build && node scripts/publish-to-site.mjs <path-to-a-decision-tools-checkout>`.

## Trying sync with real accounts

The redirect address to register with both is `http://localhost:4173/budget-planner/` for trials and `https://alltheboringstuff.co.uk/budget-planner/` for the site.

- **Dropbox:** create a "Scoped access, App folder" app. Allow public clients (PKCE). Enable `files.metadata.read`, `files.content.read` and `files.content.write`.
- **Google:** enable the Drive API, then create a "Web application" OAuth client with both redirect addresses and the `drive.appdata` scope. Add yourself as a test user.

Then run `VITE_DROPBOX_APP_KEY=... VITE_GOOGLE_CLIENT_ID=... npm run try:sync` and open the address it prints. For the site, set the repository variables `DROPBOX_APP_KEY` and `GOOGLE_CLIENT_ID`.
