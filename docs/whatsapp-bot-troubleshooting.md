# Troubleshooting

> **Still stuck?** Open an [issue](https://github.com/arhinzawahyu/zenobot/issues) with a screenshot of the error and the console output. See also the [FAQ](./faq.md).

## Sound sticker does not play

`.sticker` on a video with sound sends one native sound sticker. If it shows as a plain sticker, your WhatsApp app may not have sound stickers yet (update it). Check the console for `[sticker] sound sticker sent` or `[sticker:sound] …`. `.sticker split` or `WA_SOUND_STICKER=0` sends sticker + audio separately. If anything fails, the bot says why in the chat.

## The bot logged out: where did my session go?

It is renamed to `session.bak-<time>` next to the old session folder (the newest 3 are kept). These folders contain your login, so keep them private.

## "Waiting for this message. This may take a while."

**Symptom:** Recipients (or your own phone) see this placeholder instead of the bot's message, sometimes forever.

**Cause:** The receiving device failed to decrypt the message and asked the bot to re-send it. That only works if the bot can still find the original message (`getMessage`). Older builds kept just 100 messages for 5 minutes in RAM, never stored button/interactive messages, and lost everything on restart. Native-flow buttons sent from a non-business account are also rendered as "Waiting…" by many WhatsApp clients.

**Fixed in v1.3.3:**
- Persistent message store (`state/msgstore.json`, 3000 messages / 24 h, survives restarts)
- Relayed (interactive) messages are now stored too, so retries can be answered
- Retry counter cache extended to 10 min with `maxMsgRetryCount: 5`
- Group metadata cache so sender keys reach every participant
- `react`, `delete`, `edit`, `forward`, `poll` no longer get a newsletter `contextInfo`
- Default reply mode is plain text (the code now matches this; an old stored `list` that was never chosen with `.replymode` is ignored). Enable cards with `.replymode list` or `.replymode buttons`, or `ZENO_REPLY_MODE=buttons`
- If replies seem skipped, the client is not displaying list or button cards: send `.replymode text`

**If it still happens (stale encryption sessions):**
1. Stop the bot
2. Delete only `instances/<id>/session/session-*.json` and `sender-key-*.json` (keep `creds.json`)
3. Start the bot, then send one message from the recipient's side to rebuild the session

Tunables: `ZENO_MSG_STORE_MAX` (default 3000), `ZENO_MSG_STORE_TTL_H` (default 24).

---

## One-click start problems

**Symptom:** `ZenoBot-Start.bat` or `zenobot.sh` stops, hangs or keeps restarting.

**Fix:**
1. Windows blocks the file: **More info → Run anyway**. Browser blocks the download: open the downloads list and click **Keep → Keep anyway**.
2. Run it from a normal folder, not from inside a zip.
3. If it says it failed 3 times in a row, read the error lines just above that message (most often no internet or no free disk space), fix that, and open the file again. It continues where it stopped.
4. To start again after closing the window or restarting the device, open the same file again (`ZenoBot-Start.bat`, or `bash zenobot.sh`). No new pairing code is needed as long as the `ZenoBot` folder was kept.
5. Still stuck: see the table in [One-Click Start](./one-click-deploy.md#troubleshooting).

---

## Bot won't pair

**Symptom:** Pairing code shown but phone rejects it, or no code appears.

**Fix:**
1. Stop the bot
2. Delete `session/` folder
3. Restart — enter your phone number fresh
4. Enter the new pairing code within 60 seconds

If the code still fails:
- Ensure `config.js` `owner` matches your WhatsApp number
- Ensure `state/owner.json` matches too
- Try unlinking all stale devices from WhatsApp → Linked Devices

---

## `internal-server-error` on admin actions

**Symptom:** `.kick`, `.promote`, `.demote` fails with "Internal Server Error".

**Cause:** WhatsApp's group API received a `@lid` JID. It requires `@s.whatsapp.net`.

**Fixes:**
1. **Bot must be admin** in the group
2. **Target's PN must be resolvable** — reply to their message first
3. **If reply doesn't work**, use their phone number: `.kick 923001234567`
4. **Target is group owner** — cannot be removed/demoted

---

## Media download fails (`.dl` / `.mp3` / `.pdl`)

**Symptom:** Command reports failure or no media downloaded.

**Fixes:**
1. **Image Posts & Carousels:** Ensure `@postfetch/core` is installed (`npm install`). Try `.pdl <url>` or `.pdlzip <url>` directly for post extraction.
2. **Non-Post URLs in `.pdl`:** If `.pdl` fails on a standard video or profile link, use `.dl`, `.ig`, or `.tiktok` instead.
3. **Video Size Limit:** Videos exceeding 60 MB are skipped to prevent WhatsApp upload failures.
4. **Private Content:** Private Instagram/TikTok posts are login-gated and cannot be fetched without authentication.

---

## Channels command returns nothing

**Symptom:** `.getjid channels` returns empty or unavailable.

**Fixes:**
- `.getjid currentchat` inside a channel works via `newsletterMetadata`
- The bot caches channels as messages arrive (`state/channel-cache.json`)

---

## LID not resolving to PN

**Symptom:** `.getjid` shows LID but says "PN not found".

**Fixes:**
1. Reply to a message from that user in a group
2. Ensure bot has seen them message before
3. Perform an admin action (kick/promote) to trigger server resolution
4. Use `.getjid members` in group chats

---

## `Assertion failed: thread_create` / Node Platform Crash

**Symptom:** Bot crashes with `node_platform.cc:68 Assertion failed: thread_create(t.get(), start_thread, this))` on Pterodactyl panels, Docker, or limited VPS containers.

**Cause:** The host or container limits the maximum number of processes/threads (`NPROC` or CGroup `pids.max`). When running multiple sessions, V8 and libuv background thread allocation exceeds the container thread ceiling.

**Fix:**
ZenoBot defaults `--v8-pool-size=2` and `UV_THREADPOOL_SIZE=2` for spawned session processes. If running many concurrent sessions on tight host limits, set `UV_THREADPOOL_SIZE` and `ZENO_V8_POOL_SIZE` in your environment or `.env`:
```bash
UV_THREADPOOL_SIZE=2
ZENO_V8_POOL_SIZE=2
```

---

## Schedule says "not enough arguments"

**Check:**
- Date format: `dd,mm,yy` (commas) or `dd mm yy` (spaces)
- Time format: `hour minute am/pm` (three tokens)

**Example:**
```
.schedule Hello 923001234567 25,12,26 10 30 am
```

---

## Getting Help

When submitting issues:
1. Version: `node --version`, Baileys version in `package.json`
2. Error trace output
3. Command used
4. **NEVER share** `session/`, `.env`, or `state/owner.json`
