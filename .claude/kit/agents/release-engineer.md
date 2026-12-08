## Repo context
A Next.js app on Vercel with one static page. Source in `src/`; Vitest unit and component tests beside it (`src/**/*.test.ts` and `.tsx`); the Playwright browser suite in `e2e/` (`playwright.config.ts`). No database, no CI.

## Defaults
- Base branch: `origin/main`.
- Fast gate: `npm run typecheck`, `npm run lint`, `npm test`.
- Slow tier: `npm run test:e2e` (Playwright's `webServer` runs `next build`, then `next start`, so it always tests the branch's code). Run it when the diff touches `src/components/`, `src/app/`, `src/lib/orbit/scene/`, the fit or label code in `src/lib/orbit/` (`cameraFit.ts`, `viewBand.ts`, `labelLayout.ts`, `velocities.ts`, `view.ts`), `e2e/` or `playwright.config.ts`. Otherwise `npm run build` alone. A test named "KNOWN BUG: …" asserts a bug's current behaviour, so it passes until the bug is fixed and goes red then. A fix updates the test with it.
- After you: nothing runs on the PR. Vercel builds a preview, and merging to `main` deploys to production.

## Worktrees
- Setup, run in the worktree: `npm ci && npx playwright install chromium`. A fresh worktree has no `node_modules`; the Chromium build lives in `~/Library/Caches/ms-playwright`, shared by every checkout, so the install is usually a no-op. `.env` (the ElevenLabs key, for `npm run narration` only) isn't needed.
- Checkouts share orbits's port block (3300–3399): `npm run dev` and `npm start` on 3300, the e2e server on 3302. Two checkouts can't run `test:e2e` at once. Playwright refuses to start if 3302 already answers, and `e2e/global-setup.ts` stops the run if the server there isn't serving this checkout's build (another run came up while this one built). Either failure is a collision (find the holder with `lsof -nP -iTCP:3302 -sTCP:LISTEN`), not a regression.
