# GTA VI Trophy Tracker

Spoiler-safe GTA VI trophy tracker that syncs live from your PlayStation account.

- `index.html` – the tracker page
- `api/trophies.js` – Vercel serverless function that signs in to PSN and returns your trophies. Hidden trophies you haven't earned are stripped on the server, so spoilers never reach the browser.

## Setup
1. Import this repo into Vercel (Add New → Project).
2. Add an environment variable `NPSSO` = your 64-character NPSSO token.
3. Deploy.

## When the token expires (~every 2 months)
1. Sign in at playstation.com, then open https://ca.account.sony.com/api/v1/ssocookie
2. Copy the `npsso` value.
3. Vercel → Project → Settings → Environment Variables → edit `NPSSO` → save.
4. Deployments → ⋯ on the latest → Redeploy.

Optional env vars: `GAME_NAME` (default "Grand Theft Auto VI"), `GTA_NP_ID` (skip the title lookup).

Uses the unofficial [psn-api](https://github.com/achievements-app/psn-api) library.
