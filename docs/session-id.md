# Session ID

A **Session ID** (`ZenoBot` + 8 to 10 letters/digits, for example `ZenoBotk7x2mq4p9a`) is a short key to your saved WhatsApp login. Link once on the ZenoBot session site (QR code or pairing code), then start the bot anywhere with the ID instead of pairing again. Letters are not case-sensitive.

## Use it
Any ONE of these (first found wins): `node index.js --session-id=ZenoBot...` → `SESSION_ID` variable (panel, `.env`, Docker `-e`) → `const SESSION_ID` at the top of `index.js`.
`SESSION_API` is the `https://` address of your session site (optional for long gist IDs). Launchers downloaded from the site have both filled in.

## What happens on start
1. If `instances/main/session/auth.db` already came from this same ID, it is used as is.
2. Otherwise the login is downloaded from the site over HTTPS **once** and written into a new local `auth.db` (built-in `node:sqlite`). An older, different login is moved to `session.old-<time>`, never mixed.
3. If the site cannot be reached the bot says why and falls back to the normal pairing flow.
4. Uploading refreshed login data back to the site is **off by default**. If you want hosts that wipe their disk to keep getting fresh credentials, opt in with `SESSION_SYNC=on`; sync then runs at most every 10 minutes and only over `https://`.

## Storage
The bot keeps the login and all encryption keys in one SQLite file, `instances/<id>/session/auth.db`, plus a tiny `creds.json` copy of the login. An old session folder (thousands of small key files) is imported automatically on the first start and the old key files are removed. Requires Node.js 22.13 or newer.

## Rules
- **One Session ID = one running bot.** Starting the same ID in two places makes WhatsApp disconnect one of them.
- Treat the ID like a password: anyone who has it can control the linked account. If it leaks, open WhatsApp → Linked devices and log that device out.
- Session IDs from older versions are not accepted. Link again on your session site to get a `ZenoBot...` ID.

## Owner setup (once)
1. Deploy the session site (folder `zenobot-session-site`, see its README). You get one address.
2. In your GitHub project run: `node scripts/set-session-urls.js https://YOUR-SITE https://YOUR-SITE` (the site and the session store are now the same address).
   It fills in: `README.md` (button link), `index.js` (`SESSION_API`) and `lib/session-id.js` (`DEFAULT_API`).
3. Commit + push those files and `assets/get-session-id.svg`. Users now only need their `SESSION_ID`.
