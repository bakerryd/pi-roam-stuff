# Diet

A Pi Roam app that keeps a food diary, a weight log and goals, with a dietary agent beside it.

- **Log by chat**: tell the agent what you ate, attach, paste or drop a photo, or both. It estimates calories and macros,
  logs the meal and keeps a small copy of the photo.
- **Diary**: a day's totals against your targets, its meals, the last 14 days, your weight, and the agent's newest
  summary with suggestions.
- **Every agent in this Pi** can use the diary through `yren__diet__diary__*`: `overview`, `history`, `log_meal`,
  `update_meal`, `delete_meal`, `log_weight`, `delete_weight`, `set_profile`, `save_review`.

The diary is one thing in Pi, so whoever has a role in this Pi, and every session's agents, can read it. Photos are
shrunk with macOS's `sips`; elsewhere a meal is logged without its photo.

## Files

`contract.ts` the diary's kind · `store.ts`, `server.ts` its data · `worker.ts`, `coach.ts`, `photo.ts` what agents get ·
`diary-view.tsx` and the cards, `coach-panel.tsx`, `diet-app.tsx` the page · `stats.ts` the figures both use.

## Commands

`npm install --ignore-scripts`, `npm run format`, `npx tsc -p .`, `npm test`, `npm run test:agent`.
