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

## First deployment (one-time)
1. In Cloudflare, create a D1 database named `matreshka-drop-db`.
2. Run the SQL from `schema.sql` against that database (Cloudflare Dashboard → D1 → Console).
3. Copy the D1 database ID into `wrangler.toml`, replacing `REPLACE_WITH_CLOUDFLARE_D1_DATABASE_ID`.
4. Deploy this folder as a new Worker named `matreshka-drop-api` (for example with Wrangler: `npx wrangler deploy`). Do not overwrite `matreshka-drop-bot`.
5. Add Worker secrets `BOT_TOKEN` and `ADMIN_ID`. `BOT_TOKEN` is the bot token from BotFather; `ADMIN_ID` is your own numeric Telegram ID. Keep both private. With Wrangler: `npx wrangler secret put BOT_TOKEN` and `npx wrangler secret put ADMIN_ID`.
6. Confirm `https://matreshka-drop-api.nekit-legislations.workers.dev/health` returns `{"ok":true,"service":"matreshka-drop-api"}`.
7. Open the GitHub Pages app inside the Telegram bot's Mini App button.

The API hostname is already set in `index.html`. If Cloudflare assigns a different workers.dev hostname, update the `API` constant in `index.html`.

The Worker starts each new account with 1000 virtual DROP and logs that initial grant. The current game endpoint is a simple server-authoritative round prototype; it is not a full multi-step Crash/Mines/card-table engine yet. There are no cash deposits or real-money withdrawals.
