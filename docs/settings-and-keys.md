# Settings, free API keys and reply modes

Everything is optional. The bot works out of the box.

[← Back to the README](../README.md) · [All docs](./README.md)

---

## Free API keys (optional)

ZenoBot works without keys, and every feature that uses an online service has a fallback. Adding free keys makes AI and speech features faster. Set them from WhatsApp (owner only):

```
.setvar GROQ_API_KEY <key>        # console.groq.com — free AI + Whisper large-v3 speech-to-text (most accurate)
.setvar GROQ_STT_MODEL <model>    # optional: default whisper-large-v3, backup whisper-large-v3-turbo
.setvar GEMINI_API_KEY <key>      # aistudio.google.com/apikey — AI, PPT outlines, subtitles
.setvar PUTER_TOKEN <token>       # needed only for .gpt .claude .grok .deepseek .kimi
.setvar IG_SESSIONID <cookie>     # only for the owner-only Instagram+ commands (use a spare account)
```

See the [Configuration Guide](./whatsapp-bot-configuration.md) for everything else.

## Download limits (`.dlcap`)

One owner command controls every download:

| Command | Effect |
|---|---|
| `.dlcap` | Show current limits |
| `.dlcap 800` / `.dlcap 1gb` | Maximum size of one download (up to 2000 MB) |
| `.dlcap quality 720` | Maximum video height (144–2160) |
| `.dlcap reset` | Back to the default (500 MB, 480p) |

Files above the document threshold are sent as documents, which WhatsApp handles more reliably for large videos.

## Reply modes: text, poll, list, buttons

Commands that ask you to choose something (movie results, book lists, menus) can answer in four ways. The owner switches with `.replymode`:

- `.replymode text` — numbered list, reply with the number (**default**, works on every client)
- `.replymode poll` — a poll; every ticked option runs and the poll is deleted when its time is up
- `.replymode list` — one "Select option" button that opens a list menu (some clients cannot display it)
- `.replymode buttons` — native WhatsApp buttons (some clients show "Waiting for this message")

**Replies missing?** Cards (list and buttons) are not rendered by every WhatsApp client, so the answer can look skipped. Text is the default for that reason. A mode you set with `.replymode` is kept; a mode stored by an older version that was never set by you is ignored, so upgraded bots start on text. Set the environment variable `WRAITH_REPLY_MODE` (or `ZENO_REPLY_MODE`) to choose another default.

A few messages whose whole point is a one-tap button (copy code, open link) are still sent as real buttons in every mode.

## Bot language

ZenoBot can answer in 135 languages. English needs no work. For any other language each line is translated once (Google, with MyMemory as fallback) and cached on disk in `state/i18n/`; if translation fails the original English is sent, so the bot never breaks.

| Command | What it does |
|---|---|
| `.lang` | Show the current language |
| `.lang urdu` (or `ur`, `hindi`, `arabic`, `español` …) | Change language (owner) |
| `.lang list` | List all 135 languages |
| `.lang commands` | Show command names in your language |
| `.lang reset` | Back to the default |

Commands typed in the chosen language are converted to English before they run, and numbers in Urdu, Arabic, Hindi or Bengali digits are understood in menus. Priority: `.lang` command, then `BOT_LANGUAGE` in `.env`, then `BOT_LANGUAGE` in `index.js`, then English.

## Sound stickers

`.sticker` on a video with audio sends ONE native WhatsApp sound sticker (full 512×512 square, Opus audio). `.sticker split` sends sticker and audio separately, `.sticker mute` drops the audio, `.sticker fit` keeps the padded shape. Reply `.sticker` to a sound sticker someone sent to send it again. `WA_SOUND_STICKER=0` turns the native format off (sticker + audio is used instead).

## Plugin settings (v2.3.0)

| Key | Used by | Needed? |
|---|---|---|
| `TELEGRAM_BOT_TOKEN` | `.tg` | Yes, free from @BotFather |
| `PRINCE_API_KEY` | `.remini` | No (shared key built in, offline enhancer as fallback) |
| `TDL_CHATS` | `.tdl` search | Only for search: chat ids, comma separated |
| `TDL_PATH` | `.tdl` | No: only if `tdl` is installed somewhere unusual |

Set any of them from WhatsApp with `.setvar KEY value`, or put them in `keys.env`.

## AI keys (`.bot`)

`OPENAI_API_KEY` (GPT), `GEMINI_API_KEY`, `GROQ_API_KEY` — set them from chat with `.bot key gpt|gemini|groq <key>` (or `.setvar`). Optional for GPT: `OPENAI_MODEL`, `OPENAI_BASE_URL`. Choose the engine with `.bot ai gpt|gemini|groq|free|auto`. See `docs/ai-assistant.md`.
