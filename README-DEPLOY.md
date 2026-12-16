# MATRESHKA DROP — deployment

## Authentication and support
- Players sign in with their Matreshka RP server number and in-game nickname.
- Support tickets, messages, and small image attachments are stored in D1 and shown on the website.
- The administrator signs in separately with a password.
- The support system does not use Telegram or send Telegram notifications.

## Required GitHub Actions secrets
Never commit secret values. Configure:
- `CF_API_TOKEN` — Cloudflare API token with Workers and D1 permissions.
- `CLOUDFLARE_ACCOUNT_ID` — Cloudflare account ID.
- `CF_D1_DATABASE_ID` — ID of the D1 database named `matreshka-drop-db`.
- `AUTH_SECRET` — long random signing secret (at least 32 random bytes). If this GitHub secret is unset after initial setup, the deployment workflow preserves the already-configured Cloudflare Worker secret instead of rotating it. On a brand-new deployment, set this secret before deploying.
- `ADMIN_PASSWORD` — unique administrator password.

The `Deploy MATRESHKA DROP API` workflow deploys `worker.js` and configures the Worker secrets. It requires the D1 database to exist first.

## D1 database
Create a Cloudflare D1 database named `matreshka-drop-db`. Save its Database ID as the GitHub secret `CF_D1_DATABASE_ID`. The Worker creates its tables on first API request and adds the player identity columns when upgrading an older database.

## Identity limitation
Server number + nickname is convenient, but does not prove ownership of the in-game account. Until the Matreshka RP server provides an official verification/API flow, another person could sign in using someone else's nickname. Do not rely on this login alone for sensitive account or payment actions.
