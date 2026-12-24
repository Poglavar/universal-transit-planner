<!-- Open work for this repository: fixes and improvements found in audits. -->

# Backlog

## Audit 2026-12-23

Checked: only what feeds /prijevoz/. The live planner and leaderboard, the script addresses and their headers, the default project, the language choice, and the bundled Zagreb data. Not checked: cost formulas, project saving, the 3D walk, and other cities. In good shape: version 1.9.0 is live, the default project opens without page errors, and the five Zagreb data files match their source (`refresh-data.mjs --check`).

### Fixes
- **After a release, some visitors can get old scripts with new ones** — 15 of the 78 scripts on /prijevoz/ have no `?v=`, among them `city-config.generated.js`, `world-mode.js`, `tram-switch-utils.js`, `planner-grade/line-speed.js` and `station3d-planner.js`. The server sends no `Cache-Control` for them, so a browser may reuse its old copy without asking. The deploy clears Cloudflare, but not browsers. Not reproduced: opening the page before and after a release in the same browser would settle it. Add the version to every script in the build. Effort: S.

### Improvements
- **Load fewer files at start** — the page asks for 78 separate scripts. The build could join the planner's own scripts into one or two versioned files, which would also solve the item above. Measure the start on a phone first. Effort: M.
- **Bring `docs/extraction-status.md` up to date** — it was last changed on 22 September and describes Station3D `v0.1.0-alpha.2`, while `package.json` uses `v1.5.1`. Effort: S.
