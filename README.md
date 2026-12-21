<a name="top"></a>

<div align="center">

<img src="assets/banner.svg" width="100%" alt="ZenoBot — a self-hosted WhatsApp bot with recovery, downloads, AI and group tools"/>

# ZenoBot

**A self-hosted WhatsApp bot you can actually keep running.**  
Baileys v7.2.4 · Node.js 22.13+ · multi-session · pairing code · no custom fork required.

[![Version](https://img.shields.io/badge/version-2.6.0-0D9488?style=flat-square&labelColor=0B1622)](package.json)
[![License: MIT](https://img.shields.io/badge/license-MIT-14B8A6?style=flat-square&labelColor=0B1622)](LICENSE)
[![Node.js](https://img.shields.io/badge/Node.js-22.13%2B-22C55E?style=flat-square&logo=nodedotjs&logoColor=white&labelColor=0B1622)](https://nodejs.org)
[![Baileys](https://img.shields.io/badge/Baileys-7.2.4-25D366?style=flat-square&labelColor=0B1622)](https://github.com/WhiskeySockets/Baileys)

[Quick start](#quick-start) · [Security](#security-and-privacy) · [Features](#feature-map) · [Commands](#commands-and-configuration) · [Docs](docs/README.md) · [FAQ](#faq)

</div>

---

## Overview

ZenoBot connects to WhatsApp through **Linked Devices** and runs on your own VPS, PC, phone or panel. It is designed to be quiet by default, easy to update, and useful for real daily work: recovering deleted or edited messages, revealing view-once media, downloading media, searching Islamic references, moderating groups and scheduling messages.

Most selection prompts are plain text by default so they work on every WhatsApp client. Native buttons, polls and list menus are available as opt-in reply modes.

> [!IMPORTANT]
> ZenoBot is an unofficial client and is not affiliated with WhatsApp or Meta. Automating a personal account can conflict with WhatsApp's Terms of Service. Use an account you can afford to risk, respect other people's privacy, and only use recovery features where you have consent.

<div align="center">
  <img src="assets/setup-flow.svg" width="92%" alt="Four steps: pair WhatsApp, save your Session ID, run on any host, then send .menu from chat"/>
</div>

## Quick start

### Option 1 — One-click launchers

| Platform | File | Start |
|---|---|---|
| Windows | [`ZenoBot-Start.bat`](ZenoBot-Start.bat) | double-click |
| macOS | [`ZenoBot-Start.command`](ZenoBot-Start.command) | double-click |
| Android (Termux) | [`zenobot.sh`](zenobot.sh) | `bash zenobot.sh` |
| Linux | [`zenobot.sh`](zenobot.sh) | `bash zenobot.sh` |

The launcher installs a private Node.js 22.13+ copy when needed, downloads the bot, asks for your number once, prints an 8-character pairing code, and restarts the bot if it stops. Enter the code in WhatsApp → **Settings → Linked devices → Link a device → Link with phone number instead**.

Full walkthrough: [One-click start](docs/one-click-deploy.md).

### Option 2 — One file on any server or panel

Only [`index.js`](index.js) is needed. On first start it downloads the rest of the project and installs dependencies.

```bash
# Node.js 22.13+
node index.js

# or Bun
bun index.js
```

On a non-interactive panel, set `const BOT_NUMBER = '6281234567890';` near the top of `index.js` (digits only, country code included), or pass `--phone=6281234567890`. Then enter the printed pairing code in WhatsApp.

### Option 3 — Session ID (no pairing on the server)

Pair once, keep your `ZenoBot…` Session ID private, and let any host start with that login instead of pairing again.

<p align="center">
  <a href="docs/session-id.md"><img src="assets/get-session-id.svg" alt="Get a pairing code" width="520"></a>
</p>

Set `SESSION_ID` and `SESSION_API` (must be `https://`), or put them in `.env`, or use `node index.js --session-id=ZenoBot...`. The login is downloaded once and stored locally. Uploading refreshed credentials is **off by default**; opt in with `SESSION_SYNC=on`. Guide: [Session ID](docs/session-id.md).

### Option 4 — Git, PM2 or Docker

```bash
git clone https://github.com/arhinzawahyu/zenobot.git
cd zenobot
npm install
npm start
```

```bash
# PM2
pm2 start ecosystem.config.cjs
pm2 save && pm2 startup
```

```bash
# Docker
docker build -t zenobot .
docker run -d --name zenobot -v zenobot-data:/app/instances zenobot
```

With Docker, pass `--phone=` once, or provide `SESSION_ID` and `SESSION_API` (HTTPS). The `instances/` folder holds your WhatsApp login; keep it on persistent storage. More: [Deployment guide](docs/whatsapp-bot-deployment.md) · [Manual install](docs/manual-install.md) · [Bun launcher](docs/bun-launcher.md).

Send **`.menu`** in WhatsApp after linking. The default prefix is `.` (change it with `.prefix`).

---

## Security and privacy

ZenoBot is split into a small launcher and the bot runtime. Security defaults are conservative:

- **No hidden developer owner.** Nobody is treated as an owner unless you configure that number yourself (`ZENO_DEV_ACCESS` is off by default).
- **No bundled API credentials.** ESM/API secrets are not shipped in the source; provide `ESM_INTERNAL_SECRET`, `ESM_API_KEY` (optional) or other keys through `.env`, `keys.env` or `.setvar`.
- **Session credentials stay local by default.** Refreshed login data is never uploaded unless you explicitly set `SESSION_SYNC=on`, and `SESSION_API` must use HTTPS.
- **Owner-scoped controls.** Destructive actions, `.setvar`, `.offin`, sessions, limits and broadcast tools require the bot owner.
- **No fake channel identity.** The "forwarded from channel" label is only added when you configure your own `ZENO_NEWSLETTER_JID`.
- **Local data.** Logins, settings, caches and saved media live under `instances/`, `vault/` and state files ignored by git. Back them up privately and never share `instances/`.
- **Secrets are ignored.** `.env`, `keys.env`, `instances/`, `session/`, `vault/` and runtime state are in `.gitignore`.

Review [Settings and keys](docs/settings-and-keys.md) before exposing a bot in public mode.

---

## Feature map

Each feature has a clear job — use this map to pick the right one. Send `.menu` for the live list or see the full [command reference](docs/whatsapp-bot-commands.md).

### Recovery and privacy

| Feature | What it does | Commands |
|---|---|---|
| **Ghost** | Recovers deleted messages and shows the original text when a message is edited. Covers text, images, video, documents, voice notes, sound stickers and poll text. | `.ghost`, `.ghost on\|off`, `.ghost edit on\|off` |
| **Peek** | Reveals view-once photos and videos to your own chat/owner DM; can forward new ones automatically. | `.peek`, `.peek auto`, `.peek watch`, `.peek dest` |
| **Lurk** | Watches statuses silently and saves them to the owner's chat without sending "seen" unless enabled. | `.lurk`, `.lurk react`, `.lurk download`, `.lurk emoji` |
| **Offin** | Owner-only quiet mode for auto-saving statuses and backing up deleted DMs into the owner chat. | `.offin` |
| **Stealth defaults** | The bot appears offline, does not send read receipts, typing indicators or status reactions until switched on. | `.presence`, `.lurk`, `.privacy` |

Details: [Stealth mode](docs/stealth.md) · [Features in detail](docs/features.md).

### Downloaders

| Engine | Sources | Commands |
|---|---|---|
| **Universal downloader** | YouTube, Instagram, TikTok, Facebook, X/Twitter, Pinterest, Threads, Reddit, generic links, GitHub repos, MediaFire | `.dl`, `.play`, `.yt`, `.yta`, `.ytv`, `.video`, `.ytdl`, `.mp3`, `.ig`, `.tiktok`, `.fb`, `.twitter`, `.pinterest`, `.threads`, `.reddit`, `.pdl`, `.pdlzip`, `.gitdl`, `.mfdl` |
| **Movies and series** | Search, seasons, episodes, paging and quality selection | `.movie`, `.series`, `.continue`, `.movieinfo` |
| **Books** | Search free books and send the file | `.book <query>`, `.book dl <n>` |
| **Instagram+** (owner) | Story, profile, search and post ZIP helpers | `.igzip`, `.igstory`, `.igsearch`, `.igprofile` |
| **APK and device info** | APK download plus basic mobile/laptop info | `.apk`, `.betaapk`, `.mobileinfo`, `.laptopinfo` |
| **ESM API** | Dedicated media/APK/AI endpoints with fallbacks to built-in downloaders | `.esm`, `.esmvideo`, `.esmsearch`, `.esmimage`, `.esmai`, `.esmapk` |

Several extraction engines are tried automatically when one fails. Limits are owner-controlled with `.dlcap` and `.dlcap quality`. Guides: [Movie and series downloader](docs/whatsapp-movie-series-downloader.md) · [Book downloader](docs/book-downloader.md).

### AI, speech and documents

| Feature | What it does | Commands |
|---|---|---|
| **Free AI chat** | Built-in free models with automatic fallback providers; optional Groq, Gemini, Puter, OpenAI/OpenRouter keys make it faster. | `.ai`, `.ai2`, `.ai3`, `.bot`, `.gemini`, `.scholar`, `.gpt`, `.claude`, `.grok`, `.deepseek`, `.kimi` |
| **AI images** | Generates images from a text prompt. | `.photo`, `.imagine`, `.ai image` |
| **Speech and subtitles** | Transcription and translation using Whisper large-v3 via Groq. | `.subtitle` (`.st`), `.trb`, `.trt` |
| **Documents and OCR** | PowerPoint generator, PDF tools, OCR, text-to-speech, QR and barcode tools. | `.ppt`, `.pdf`, `.ocr`, `.tts`, `.qr`, `.barcode` |
| **Ayah/Islamic AI search** | Contextual Quran and hadith search with Gemini when configured. | `.quransearch`, `.hadeessearch`, `.islamsearch` |

Guides: [AI assistant](docs/ai-assistant.md) · [Subtitles](docs/subtitles.md) · [PowerPoint](docs/presentations.md) · [Optional features](docs/optional-features.md).

### Islamic tools

- **Prayer times** — `.prayertimes <city>`
- **Quran verse lookup** — `.quran <surah:ayah>` or `.quran <surah name> <ayah>`
- **Full Surah and Juz/Para** — `.sora <surah>` and `.para <number>`
- **Hadith** — `.bukhari <number>`, `.muslim <number>`
- **Topic search** — `.quransearch`, `.hadeessearch`, `.islamsearch`

Guide: [Islamic tools](docs/islamic-tools.md).

### Groups and moderation

| Area | Commands |
|---|---|
| **Administration** | `.open`, `.close`, `.kick`, `.add`, `.promote`, `.demote`, `.tag`, `.tagall`, `.hidetag`, `.welcome`, `.goodbye`, `.setgname`, `.setgdesc`, `.setgpp`, `.link`, `.admins`, `.leave`, `.join` |
| **Protection** | `.antilink`, `.antispam`, `.antisticker`, `.antiword`, `.antitag`, `.antigm`, `.antifake`, `.antiforward`, `.antibot`, `.antipromote`, `.antidemote`, `.gshield`, `.muteuser`, `.mutesticker`, `.dnd`, `.warn`, `.noaction` |
| **Tools** | `.poll`, `.vote`, `.afk`, `.msgs`, `.inactive`, `.left`, `.common`, `.kickall`, `.kickcc`, `.approveall`, `.declineall`, `.gclone`, `.revoke`, `.purge` |
| **Monitoring** | `.stalk`, `.statusalert`, `.watch`, `.ginfo`, `.activity`, `.chatstats`, `.schedule` |

### Scheduling and automation

Schedule text or media to a private chat, group or channel (newsletter) using a number, `@username`, JID or LID. Reply to any message to schedule it, and use `.schedule open` / `.schedule close` to automate group hours.

```text
.schedule <message> <target> dd,mm,yy hour minute am/pm
```

### Multi-session and owner tools

- **Sessions** — run several numbers from one install: `.addsession <number>`, `.setsession <Session ID>`, `.delsession`, or `node index.js --add`.
- **Owner** — `.setpp`, `.setabout`, `.setstatus`, `.getpair`, `.addowner`, `.ban`, `.pmblocker`, `.setcmd`, `.setvar`, `.getvar`, `.fixkeys`.
- **Presence and privacy** — `.presence`, `.privacy`, `.rejectcalls`, `.block`, `.mute`, `.archive`, `.clearchat`, `.disappearing`.

Guide: [Multi-session](docs/multi-session.md).

### Customization and platform

- **Reply modes** — `.replymode text|poll|list|buttons`. Plain text is the default for maximum compatibility.
- **135 reply languages** — `.lang <name>`, `.lang list`, `.lang reset`. Replies, menus and polls are translated and cached; commands can be typed in the chosen language.
- **Custom pairing codes** — readable 8-character codes such as `ZENMATE1` (falls back to a random code). Set your own list with `ZENO_PAIR_CODES`, or disable with `ZENO_PAIR_CODES=off`.
- **Native buttons without a fork** — real interactive buttons, lists, copy and URL buttons on stock Baileys.
- **Resource limits** — `.ramlimit`, `.cpulimit`, `.dlcap`, `.dlcap quality`, plus live `.cpu`, `.ram`, `.rom`, `.disk` usage.
- **Stickers and media tools** — `.sticker`, `.toimg`, `.tovid`, `.take`, `.stickercrop`, `.circle`, `.attp`, `.meme`, `.tomp3`, `.vn`, `.trim`, `.compress`, `.speed`, `.pitch`, `.reverse`, `.8d`, `.bassboost`, `.fx`.
- **Text effects and games** — `.textmaker` (50+ effects), `.tictactoe`, `.hangman`, `.trivia`, `.rps`, `.8ball`, `.ship`, `.rate`, `.truth`, `.dare`, `.dice`, `.coin`, `.hug`, `.kiss`, `.pat`.
- **Love and marriage** — `.date`, `.marry`, `.lover`, `.adopt`, `.love`, `.marrytop`, `.marrydaily` ([guide](docs/love-and-marriage.md)).
- **Business and communities** — `.catalog`, `.collections` (`.catalogue`), and owner `.community` tools ([features](docs/features.md#business-catalog-and-communities)).
- **Web utilities** — `.translate`, `.weather`, `.currency`, `.crypto`, `.wiki`, `.define`, `.urban`, `.news`, `.github`, `.npm`, `.whois`, `.shorten`, `.speedtest`, `.tempmail`, `.web2img`.
- **Offline utilities** — `.calc`, `.color`, `.base64`, `.hash`, `.morse`, `.password`, `.uuid`, `.age`, `.bmi`, `.time`, `.budget`, `.task`.

---

## Commands and configuration

The default prefix is `.`. In **private mode** only owners can use the bot; in **public mode** everyone can use non-owner commands. Switch with `.mode`.

### Environment essentials

Copy `.env.example` to `.env` or set these in your panel. Legacy `WRAITH_*` variable names are still accepted as aliases for `ZENO_*`.

| Variable | Purpose |
|---|---|
| `ZENO_NUMBER` | Your WhatsApp number, digits with country code, for non-interactive launchers. Optional on interactive terminals. |
| `SESSION_ID` | Optional `ZenoBot…` Session ID for login restore. |
| `SESSION_API` | HTTPS address of your session site/store. Required for short IDs. |
| `SESSION_SYNC` | `off` by default. Set `on` only if you want refreshed login data uploaded to `SESSION_API`. |
| `ZENO_DEV_ACCESS` | Optional number to treat as owner on your own deployment. Off by default. |
| `BOT_LANGUAGE` | Default reply language code/name (for example `en`, `ur`, `hi`, `ar`). |
| `ZENO_MAX_DOWNLOAD_MB`, `ZENO_VIDEO_HEIGHT` | Download size and video height limits. |
| `ZENO_CPU_LIMIT`, `ZENO_RAM_LIMIT_MB` | Optional CPU/RAM caps. |
| `ZENO_MENU_IMAGE` | Optional HTTPS image URL for the menu card. |
| `ZENO_CHANNEL_LINK`, `ZENO_NEWSLETTER_JID` | Optional links to your own channel; nothing is branded by default. |
| `ZENO_MANUAL_URL` | Optional PDF URL used by `.usermanual`. Without it, the command shares the docs links. |

Optional API keys (`GROQ_API_KEY`, `GEMINI_API_KEY`, `PUTER_TOKEN`, `OPENAI_API_KEY`, `OPENROUTER_API_KEY`, `ESM_INTERNAL_SECRET`, `ESM_API_KEY`) can be set with `.setvar <KEY> <value>` or in `keys.env`. The bot runs without any key; keys only unlock faster or extra providers.

See [Configuration](docs/whatsapp-bot-configuration.md) and [Settings and keys](docs/settings-and-keys.md) for every option.

---

## Documentation

Everything beyond this page lives in [`docs/`](docs/README.md).

| Topic | Guides |
|---|---|
| **Getting started** | [One-click start](docs/one-click-deploy.md) · [Manual install](docs/manual-install.md) · [Deployment](docs/whatsapp-bot-deployment.md) · [Session ID](docs/session-id.md) · [Bun launcher](docs/bun-launcher.md) |
| **Using the bot** | [Features](docs/features.md) · [Commands](docs/whatsapp-bot-commands.md) · [Categories](docs/command-categories.md) · [Stealth](docs/stealth.md) · [Settings and keys](docs/settings-and-keys.md) · [Configuration](docs/whatsapp-bot-configuration.md) |
| **Feature guides** | [AI assistant](docs/ai-assistant.md) · [Subtitles](docs/subtitles.md) · [PowerPoint](docs/presentations.md) · [Movies and series](docs/whatsapp-movie-series-downloader.md) · [Books](docs/book-downloader.md) · [Islamic tools](docs/islamic-tools.md) · [Love and marriage](docs/love-and-marriage.md) · [Multi-session](docs/multi-session.md) · [Optional features](docs/optional-features.md) |
| **Help** | [Troubleshooting](docs/whatsapp-bot-troubleshooting.md) · [FAQ](docs/faq.md) · [Contributing](docs/contributing.md) |
| **Reference** | [Project structure](docs/project-structure.md) · [Architecture](docs/whatsapp-bot-architecture.md) · [JID system](docs/whatsapp-jid-system.md) |

---

## FAQ

<details>
<summary><b>Is ZenoBot free and open source?</b></summary>

Yes. It is released under the MIT License with no paid tiers. Optional services you connect yourself (API keys, hosting) follow their own terms.

</details>

<details>
<summary><b>Does it need a custom Baileys fork or a QR code?</b></summary>

No. ZenoBot runs on stock Baileys v7.2.4 and links with an 8-character pairing code. Enter it under **Linked devices → Link with phone number instead**. You can also use QR mode with `node start.js --qr`.

</details>

<details>
<summary><b>How do I get a Session ID?</b></summary>

A Session ID comes from a ZenoBot session site (a small service you deploy yourself; see [Session ID](docs/session-id.md)). You can always link with a pairing code instead. Treat a Session ID like a password.

</details>

<details>
<summary><b>Why does the bot not reply, or show "Waiting for this message"?</b></summary>

Some WhatsApp clients do not render interactive cards, so replies can look skipped. ZenoBot defaults to plain text. Send `.replymode text` to force it; use `.replymode poll`, `list` or `buttons` only if your client shows them.

</details>

<details>
<summary><b>Can it recover deleted or edited messages?</b></summary>

Yes. Ghost covers anti-delete and anti-edit for text and media; Peek handles view-once media; Lurk watches statuses. Use these features responsibly and only with consent.

</details>

<details>
<summary><b>Can I run several WhatsApp numbers from one install?</b></summary>

Yes. Owners add sessions with `.addsession`, `.setsession` or by starting `node index.js --add`. Each session keeps its own data in `instances/`.

</details>

<details>
<summary><b>Is it safe? Can my number get restricted?</b></summary>

Your data stays on your own device and security defaults are conservative. ZenoBot is still an unofficial client: avoid spam, bulk messaging and suspicious automation, and consider a secondary number.

</details>

<details>
<summary><b>Does it work on a small VPS or phone?</b></summary>

Yes. A 1 vCPU / 1 GB VPS is comfortable; Termux works on Android. Lower RAM and download limits with `.ramlimit`, `.cpulimit`, `.dlcap` and `.dlcap quality`.

</details>

---

## Credits and license

- **Maintainer:** [arhinzawahyu](https://github.com/arhinzawahyu)
- **Runtime:** [Baileys](https://github.com/WhiskeySockets/Baileys) v7.2.4 and the Node.js ecosystem
- **License:** [MIT](LICENSE). See `LICENSE` for the full copyright notice.

Contributions are welcome — see [Contributing](docs/contributing.md). Please open an [issue](https://github.com/arhinzawahyu/zenobot/issues) for bugs or feature requests.

<div align="center">
  <img src="assets/footer.svg" width="100%" alt="ZenoBot — self-hosted WhatsApp bot, MIT licensed"/>
  <br/>
  <a href="#top">Back to top</a>
</div>
