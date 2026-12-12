# Matreshka RP — DROP virtual casino

## Frontend
GitHub Pages serves `index.html`. The app requires Telegram Mini App context and validates Telegram `initData` against the API on every request.

## Cloudflare Worker API
Source: `worker.js`. It must be deployed to the existing Worker `matreshka-drop-bot` (preserve the current Telegram bot webhook/start behavior when merging; do not blindly replace the bot worker if it handles updates).

Required Worker bindings/secrets:
- D1 binding named `DB`, initialized with `schema.sql`
- Secret `BOT_TOKEN`: Telegram bot token (never commit it)
- Secret `ADMIN_ID`: owner's numeric Telegram user ID (never expose it in frontend)

Routes:
- `POST /api/auth` — verify Telegram Mini App initData, create/load player
- `GET /api/me` — profile and server-side balance
- `GET /api/transactions` — recent ledger entries
- `POST /api/game/play` — server-side virtual DROP round
- `GET /api/admin` — owner-only check

All game outcomes and balance updates are server-side. Initial balance is 1000 virtual DROP for new accounts. There are no real-money deposits, withdrawals, or cash value.

## Important deployment note
The frontend is configured for `https://matreshka-drop-bot.nekit-legislations.workers.dev`. The Worker source and D1 schema are prepared here, but the live Worker must be updated and its D1 binding/secrets configured in Cloudflare before authentication and API features work. Preserve existing bot webhook routes while deploying this API.
