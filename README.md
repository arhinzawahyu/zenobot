<a name="top"></a>

<div align="center">

<img src="assets/genie.svg" width="100%" alt="ZenoBot WhatsApp Bot: free, open-source, self-hosted WhatsApp Multi-Device bot on original Baileys v7 with nearly 400 commands"/>

# ZenoBot: Free Open-Source WhatsApp Bot (Baileys v7, Pairing Code, Native Buttons)

<p align="center">
  <a href="https://zenobot.freesrv.com/"><img src="assets/get-session-id.svg" alt="Get pairing code" width="520"></a>
</p>


**Working view-once on Baileys v7.2.4 · nearly 400 commands · deploys with a single file**

Anti-delete · anti-edit detection · view-once auto-send to DM · custom pairing code · native buttons · YouTube, movie, series and book downloaders · scheduling · group management · multi-session · one-command KataBump deploy · Quran and Islamic search

<br/>

[![Message the developer on WhatsApp](https://img.shields.io/badge/WhatsApp-Message_@insaf.pk-25d366?style=for-the-badge&logo=whatsapp&logoColor=white&labelColor=1b2140)](https://wa.me/923257853673?text=Hi%2C%20I%20need%20help%20with%20ZenoBot)
[![Documentation](https://img.shields.io/badge/Browse-Documentation-a78bfa?style=for-the-badge&logo=gitbook&logoColor=white&labelColor=1b2140)](docs/README.md)
[![Light version](https://img.shields.io/badge/Low_RAM-Al--Jin_Lite-00f0ff?style=for-the-badge&logo=github&logoColor=white&labelColor=1b2140)](https://github.com/themalik-g/zenobot-lite)

[![Version](https://img.shields.io/badge/version-2.6.0-00f0ff?style=flat-square&labelColor=1b2140)](https://github.com/themalik-g/zenobot-whatsapp-bot/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-00ff88?style=flat-square&labelColor=1b2140)](LICENSE)
[![Node.js](https://img.shields.io/badge/node-22.13%2B-3c873a?style=flat-square&logo=nodedotjs&logoColor=white&labelColor=1b2140)](https://nodejs.org)
[![Baileys](https://img.shields.io/badge/Baileys-7.2.4-25d366?style=flat-square&logo=whatsapp&logoColor=white&labelColor=1b2140)](https://github.com/WhiskeySockets/Baileys)
[![Stars](https://img.shields.io/github/stars/themalik-g/zenobot-whatsapp-bot?style=flat-square&logo=github&labelColor=1b2140&color=ffd700)](https://github.com/themalik-g/zenobot-whatsapp-bot/stargazers)
[![Forks](https://img.shields.io/github/forks/themalik-g/zenobot-whatsapp-bot?style=flat-square&logo=github&labelColor=1b2140&color=00f0ff)](https://github.com/themalik-g/zenobot-whatsapp-bot/network/members)
[![Issues](https://img.shields.io/github/issues/themalik-g/zenobot-whatsapp-bot?style=flat-square&labelColor=1b2140&color=ff6b6b)](https://github.com/themalik-g/zenobot-whatsapp-bot/issues)

<br/>

**[Deployment](#deployment)** &nbsp;•&nbsp;
**[Built-in features](#built-in-features-no-custom-fork-needed)** &nbsp;•&nbsp;
**[Features](#features-at-a-glance)** &nbsp;•&nbsp;
**[Documentation](#documentation)** &nbsp;•&nbsp;
**[FAQ](#faq)** &nbsp;•&nbsp;
**[Support](#support)**

</div>


<div align="center"><img src="assets/divider.svg" width="100%" alt=""/></div>

<a name="-aggressive-update-policy"></a>
## ⚡ Aggressive Update Policy

I don't have a release calendar. I have a **fix-on-discovery** policy.

| Event | My response | Typical turnaround |
|---|---|---|
| A user reports a broken feature | I reproduce it, patch it, ship it | **Same day** |
| Baileys releases a new version | I test it against ZenoBot, ship the upgrade | **Same day** |
| WhatsApp changes a protocol detail | I patch the affected module and push | **Same day** |
| Someone asks for a new feature | I build it if it's possible with Baileys | **Hours to days**, depending on scope |
| A developer is stuck fixing their own bot | I help them, publicly or privately | **When I see the message** |

**I reply.** Not through a form, not through an AI. Through WhatsApp (`@insaf.pk`), through GitHub issues, through the group. If you have a bug, I want to see it. If you have an idea, I want to hear it. If you have a fork and you're stuck on something I've already solved, I will send you the exact code.

**I am not here to compete.** There is room in this community for dozens of working bots. I would rather see a hundred bots that work than one that "owns the market". If another developer wants to use my view-once patch, or my buttons patch, or my pairing patch, take it. MIT license. It is already yours.

<div align="center"><img src="assets/divider.svg" width="100%" alt=""/></div>

## 🤝 Contributions and Help

Contributions are always welcome. Open a PR, open an issue, send me a message on WhatsApp. If you have an improvement, I will review it and merge it if it makes ZenoBot better for everyone. Not a single feature in this bot was built in isolation; every piece was either contributed by someone in the community, or debugged with someone in the community.

Are you a developer stuck on something? I can help. Not "might help if I have time", I will help, because I have been on the other side of the "why doesn't this work, everyone says it works, why doesn't it work" question long enough to know that the answer is almost always a one-line difference that nobody documented. If you have a view-once problem, a buttons problem, a pairing problem, a session persistence problem, or anything else, message me. If you are building a different bot and you want to port my patch, I will help you port it. If you are building a Baileys fork yourself and want to understand the identity path, I will walk you through it.

No hate. Only love. I have never and will never say a bad word about another bot, another developer, or another fork. Everyone building in this space is doing something hard, with no documentation, against a company that does not want them to exist. We are all in the same fight. Let us be kind to each other.

Free support, always. Not "free tier". Not "premium support plan". Free. Message me, I answer.

<div align="center"><img src="assets/divider.svg" width="100%" alt=""/></div>

## Overview

**ZenoBot** is a free, open-source **WhatsApp bot** for Node.js 22.13+, built on the **original [Baileys](https://github.com/WhiskeySockets/Baileys) `v7.2.4`**, with no custom fork. It links to your account through **Linked Devices** with an 8-character pairing code (no QR scan) and runs on your own VPS, PC, phone or hosting panel. It ships with nearly 400 commands: media downloaders, message recovery, scheduling, group moderation, free AI chat, stickers, movies, books and Islamic tools.

Its main strength is how easy it is to deploy: **one file, one command, one pairing code**, on every platform.

> [!IMPORTANT]
> ZenoBot is an unofficial project and is not affiliated with or endorsed by WhatsApp or Meta. Automating a personal account can violate WhatsApp's Terms of Service and may lead to restrictions. Use accounts you can afford to risk, and only with the consent of the people you chat with.

<div align="center"><img src="assets/divider.svg" width="100%" alt=""/></div>

## Built-in features (no custom fork needed)

Many WhatsApp bots need a custom Baileys fork or extra plugins for the good parts. **ZenoBot ships them all built in, on the original upstream Baileys `v7.2.4`**, so you keep upstream security and protocol fixes:

- 🔑 **Custom pairing code**: readable 8-character codes such as `ALMEHTAB` instead of random ones, with automatic fallback.
- 🔘 **Native buttons**: real WhatsApp interactive buttons, lists, copy and URL buttons, with no button fork. Plain text is the default because it shows on every client; switch with `.replymode text|poll|list|buttons`.
- 👁️ **View-once auto-send to DM**: `.peek auto on` forwards every view-once photo and video to your DM (or the same chat). Works on Baileys 7.2.4.
- ✏️ **Anti-edit detection**: see the original text of edited messages, together with anti-delete for text, images, video, documents and voice notes.
- 🚀 **One-command KataBump deploy** (open to everyone, or try it at [wa.me/insaf.pk](https://wa.me/insaf.pk)): `.kb <api>,<server id>,<number>` wipes a server, installs ZenoBot Lite, sets your number and sends you the pairing code, editing a single progress message at every step.
- 🔀 **Multi-session**: several WhatsApp numbers from one install (`.addsession`, `.setsession`).
- 🌐 **135 reply languages**: `.lang urdu`, `.lang hindi`, `.lang arabic` and more. Replies, menus and polls are translated and cached, and commands can be typed in the chosen language.
- 🎞️ **Sound stickers**: `.sticker` on a video with sound makes a sticker that plays audio, with sticker plus audio as the fallback.
- 🛍️ **Business catalog and communities**: `.catalog`, `.collections`, `.community`.

<details>
<summary><b>See the full list of what makes ZenoBot different</b></summary>

<br/>

| | |
|---|---|
| **⬇️ YouTube downloads that keep working** | Several integrated download engines. If one fails, the next is tried automatically. |
| **🕵️ Anti-delete and anti-edit detection** | See what people deleted or edited: text, images, video, documents, voice notes. |
| **👁️ View-once saver** | Reply to a view-once photo or video and the real media lands in the owner's DM. `.peek auto on` sends them automatically. |
| **🖼️ Full-size profile pictures** | `.getpp` fetches the full-resolution picture of any user or group. |
| **📚 Dedicated book engine** | `.book` finds and sends free books ([details](docs/book-downloader.md)). |
| **🎬 Dedicated movie and series engine** | Seasons, episodes, paging and quality choice ([details](docs/whatsapp-movie-series-downloader.md)). |
| **🕌 Quran and Islamic search** | Verse lookup, AI and keyword search, hadith, plus full **Surah** and **Juz/Para** PDF downloads ([details](docs/islamic-tools.md)). |
| **⏰ Full scheduling** | Schedule text or media to groups, channels and private chats. |
| **👥 Complete group management** | Moderation, anti-link, anti-spam, warnings, welcome messages, bulk tools. |
| **🔑 Custom pairing codes** | Readable codes like `ALMEHTAB` with automatic fallback to a random code (`WRAITH_PAIR_CODES` for your own list). |
| **🔘 Native buttons without a fork** | Interactive buttons, lists, copy and URL buttons built on plain upstream Baileys. |
| **🚀 One-command KataBump deploy** | `.kb` installs and pairs ZenoBot Lite on a KataBump server from WhatsApp. Test bot: [wa.me/insaf.pk](https://wa.me/insaf.pk). |
| **🔀 Flawless multi-session** | Run several WhatsApp numbers from one install. |
| **💬 Four reply modes** | Selection prompts as text (default, shows on every client), poll, list menu or buttons: `.replymode text\|poll\|list\|buttons`. |
| **🌐 135 languages** | The bot answers in your language: `.lang <name>`, `.lang list`, `.lang reset`. Commands can be typed in that language too. |
| **🔒 Original Baileys v7.2.4** | No custom fork, so you stay on the upstream security and protocol fixes. |
| **📖 Built-in manual** | Guide and details of every feature through a WhatsApp list: send `.menu`, or `.usermanual` for the PDF. |
| **🆓 Fully open source** | MIT licence. No paid tiers, no subscriptions. |

</details>

<div align="center"><img src="assets/divider.svg" width="100%" alt=""/></div>

<a name="deployment"></a>
## Deployment

Every method ends the same way: the bot prints an **8-character pairing code**, you enter it in WhatsApp, and you are online. Your session is saved, so later restarts need no new code.

### 🔑 Deploy with a Session ID (no pairing on the server)

Link once on the ZenoBot session site (QR or pairing code), get a short `ZenoBot…` Session ID (for example `ZenoBotk7x2mq4p9a`), and any host can start the bot with it. No pairing code is asked again.

<p align="center">
  <a href="https://zenobot.freesrv.com/"><img src="assets/get-session-id.svg" alt="Get pairing code" width="520"></a>
</p>

Set `SESSION_ID` (and `SESSION_API`) as a panel variable, in `.env`, at the top of `index.js`, or with `node index.js --session-id=ZenoBot...`. The launchers you download from the session site already contain both. Guide: [Session ID](docs/session-id.md).

### The universal method (VPS, panel, Windows, macOS, Linux; Bun also supported)

Only `index.js` is needed. On first start it downloads the rest of the bot and installs the dependencies by itself. Requires Node.js 22.13 or newer, or [Bun](docs/bun-launcher.md) (the [one-click launchers](docs/one-click-deploy.md) below install what is missing). Start with `node index.js` or `bun index.js`.

<div align="center">
  <img src="assets/setup-flow.svg" alt="ZenoBot first-run flow: get index.js, set number, start, copy pairing code, link device" width="420"/>
</div>

| Step | What to do |
|:---:|---|
| **1** | **Download [`index.js`](https://raw.githubusercontent.com/themalik-g/zenobot-whatsapp-bot/main/index.js)** and upload it to your server or folder. Make sure it is named exactly `index.js` (browsers sometimes rename it to `index (1).js`). |
| **2** | **Number (optional on interactive terminals):** open `index.js` and put your number in `const BOT_NUMBER = '923001234567';` (digits only, with country code). If you leave it empty, the terminal asks you for it. **If your panel has no keyboard or console input (non-interactive), you must set it here**; you can also pass `--phone=923001234567`. |
| **3** | **Start:** `node index.js` (or `bun index.js` on a Bun server) |
| **4** | **Copy the pairing code** shown in the console. |
| **5** | **Link it:** WhatsApp → **Settings → Linked devices → Link a device → Link with phone number instead**, then enter the code. |
| **6** | Send **`.menu`** to the bot. |

Keep it running 24/7 with PM2: `pm2 start index.js --name zenobot && pm2 save && pm2 startup`.

<details>
<summary><b>🧰 Other platforms: VPS, panels, Windows, macOS, Android, Bun, Docker</b></summary>

<br/>

<table>
<tr>
<td width="140"><b>🖥️ VPS / Linux server</b><br/><sub>recommended</sub></td>
<td>

```bash
apt update && apt install -y curl git ffmpeg
curl -fsSL https://deb.nodesource.com/setup_22.x | bash - && apt install -y nodejs
npm install -g pm2
mkdir -p ~/zenobot && cd ~/zenobot
curl -L -o index.js https://raw.githubusercontent.com/themalik-g/zenobot-whatsapp-bot/main/index.js
nano index.js          # optional: set BOT_NUMBER = '923001234567'
node index.js          # copy the pairing code, link it in WhatsApp, then Ctrl+C
pm2 start index.js --name zenobot && pm2 save && pm2 startup
```

Or upload `index.js` with FileZilla, WinSCP or `scp` instead of `curl`. 1 vCPU and 1 GB RAM is enough. Full guide: [VPS section](docs/whatsapp-bot-deployment.md#3-vps--linux-server-recommended).
</td>
</tr>
<tr>
<td><b>🧩 Bot panels</b><br/><sub>Pterodactyl, bot-hosting, etc.</sub></td>
<td>

1. Create a **Node.js 22.13+** server (512 MB RAM minimum, 1 GB better).
2. Upload `index.js` in the File Manager.
3. **Edit `BOT_NUMBER` in `index.js`.** Panels are non-interactive, so this step is required.
4. Set the startup command to `node index.js` and press **Start**.
5. Copy the pairing code from the console and link it in WhatsApp.

Details and thread-limit fixes: [Panel guide](docs/whatsapp-bot-deployment.md#5-pterodactyl--bot-hosting-panels).
</td>
</tr>
<tr>
<td><b>🪟 Windows, 🍎 macOS, 🐧 Linux</b><br/><sub>one-click</sub></td>
<td>

<a name="windows-macos-and-linux-one-click"></a>

- **Windows:** download `ZenoBot-Start.bat`, double-click, type your number, enter the code.
- **macOS:** double-click `ZenoBot-Start.command`.
- **Linux:** `bash zenobot.sh`

No Node.js, npm or git needed beforehand. Already have Node 22.13+? The universal method above works the same on Windows, macOS and Linux. To start again after a restart, open the same file; no new code is needed. Guide: [One-click start](docs/one-click-deploy.md).
</td>
</tr>
<tr>
<td><b>⚡ Bun server</b><br/><sub>panel or VPS</sub></td>
<td>

Same as Node.js: **upload `index.js` and start it.** `index.js` detects Bun and installs and runs everything with Bun itself, so Node.js and npm are not needed.

1. Upload `index.js` (and set `BOT_NUMBER` in it if the panel is non-interactive).
2. Set the startup command to `bun index.js` (or run `bun index.js` in a terminal).
3. Copy the pairing code from the console and link it in WhatsApp.

No Bun on your machine yet? One command installs it and starts the bot: `curl -fsSL -o zenobot-bun.sh https://raw.githubusercontent.com/themalik-g/zenobot-whatsapp-bot/main/zenobot-bun.sh && bash zenobot-bun.sh`. Guide: [Bun support](docs/bun-launcher.md).
</td>
</tr>
<tr>
<td><b>📱 Android</b><br/><sub>Termux</sub></td>
<td>

```bash
pkg install -y curl && curl -fsSL -o zenobot.sh https://raw.githubusercontent.com/themalik-g/zenobot-whatsapp-bot/main/zenobot.sh && bash zenobot.sh
```

Guide: [Termux](docs/one-click-deploy.md#android-phone-termux).
</td>
</tr>
<tr>
<td><b>🐳 Docker, ☁️ cloud</b></td>
<td>Docker, Docker Compose, Koyeb, Railway, Render and Fly.io: <a href="docs/whatsapp-bot-deployment.md">Deployment guide</a>.</td>
</tr>
<tr>
<td><b>🪶 Only 256 MB RAM?</b></td>
<td>Use <a href="https://github.com/themalik-g/zenobot-lite"><b>ZenoBot Lite</b></a> on any free host (Katabump and similar). See <a href="docs/lite-and-hosting.md">Lite and hosting options</a>.</td>
</tr>
</table>

> [!NOTE]
> The WhatsApp session lives in the `instances/` folder. On any host that wipes its disk on restart, keep that folder on persistent storage or the bot logs out each time.

</details>

<details>
<summary><b>🚀 Deploy ZenoBot Lite on KataBump from WhatsApp (.kb)</b></summary>

<br/>

Anyone can deploy **ZenoBot Lite** to a KataBump server straight from WhatsApp. No owner rights and no coding needed.

**Quickest way:** message **[wa.me/insaf.pk](https://wa.me/insaf.pk)** on WhatsApp and send:

```
.kb <api key>,<server id>,<your whatsapp number>
```

Example: `.kb ptlc_xxxxxxxx,7ee171bf,923001234567` (`7ee171bf` = the Server ID shown after the `#` on your dashboard)

(`.kbstart` works the same way.) The bot stops the server, clears old files, downloads `index.js` from [zenobot-lite](https://github.com/themalik-g/zenobot-lite), sets your number, starts the server and sends you the pairing code. It edits **one message** at every step and finishes with "Bot is live". Then open WhatsApp → Linked devices → Link with phone number and enter the code.

> 🔒 Send `.kb` in a **private chat**, because the API key is a secret. You can delete the key afterwards in the panel.

**How to get the two things you need from KataBump**

1. **API key**: log in to the KataBump panel, open your **Account** page → **API Credentials**, create a new key and copy it right away (it starts with `ptlc_` and is shown only once).
2. **Server ID**: open your server's **dashboard** and scroll down to the **Server Info** card (under Disk Usage). Find the **Server ID** row. The ID is the short code **after the `#`** (for example `# 7ee171bf` → the server ID is `7ee171bf`). Copy only the code, without the `#`.

If the panel menus look different, any Pterodactyl-style client API key and the short server ID work.

**Want to try first?** A test bot is running at **[wa.me/insaf.pk](https://wa.me/insaf.pk)**. Message it to see ZenoBot in action before you deploy your own.

</details>

<details>
<summary><b>⚙️ Low RAM, small disks and adjustable limits</b></summary>

<br/>

RAM, disk and download limits adapt to your server. Set them live from WhatsApp as owner:

`.ramlimit 512 restart` · `.cpulimit` · `.dlcap 500mb` · `.dlcap quality 480` · `.ram` · `.rom` · `.disk`

Details: [Lite and hosting options](docs/lite-and-hosting.md) · [Settings and keys](docs/settings-and-keys.md).

</details>

### Free self-deployment support, and hosting if you need it

Stuck while deploying? Message the developer on WhatsApp. Support is free and needs no premium plan. If you cannot pay for a server because of payment-method restrictions or similar, managed hosting is available from the owner on request. It is a courtesy, not a business.

[![Message @insaf.pk on WhatsApp](https://img.shields.io/badge/WhatsApp-Message_@insaf.pk-25d366?style=for-the-badge&logo=whatsapp&logoColor=white&labelColor=1b2140)](https://wa.me/923257853673?text=Hi%2C%20I%20need%20help%20with%20ZenoBot)

<div align="center"><img src="assets/divider.svg" width="100%" alt=""/></div>

## Features at a glance

<details>
<summary><b>Show the feature table (downloaders, Islamic tools, scheduling, group admin, AI, stickers)</b></summary>

<br/>

| Area | Highlights | More |
|---|---|---|
| Message recovery | Ghost (anti-delete, anti-edit), Peek (view-once), Lurk (status saver) | [Features](docs/features.md) |
| Downloaders | YouTube, Instagram, TikTok, Facebook, X, Pinterest, Threads, Reddit, GitHub, MediaFire | [Features](docs/features.md#universal-downloader) |
| Movies, series, books | `.movie` `.series` `.continue` `.book` | [Movies](docs/whatsapp-movie-series-downloader.md) · [Books](docs/book-downloader.md) |
| Islamic tools | `.quran` `.sora` `.para` `.islamsearch` `.bukhari` `.muslim` `.prayertimes` | [Islamic tools](docs/islamic-tools.md) |
| Scheduling | `.schedule` for groups, channels and chats, including group open/close | [Features](docs/features.md#scheduling) |
| Group admin | `.kick` `.promote` `.tagall` `.antilink` `.antispam` `.warn` `.gshield` | [Features](docs/features.md#group-management) |
| AI and documents | `.jin` `.bot` `.gemini` `.ppt` `.ocr` `.tts` `.subtitle` | [Features](docs/features.md#ai-speech-and-documents) |
| Stickers and media | `.sticker` (videos with sound become sound stickers) `.toimg` `.tomp3` `.textmaker` and more | [Features](docs/features.md#stickers-media-and-fun) |
| Languages | `.lang` switches replies to any of 135 languages | [Settings](docs/settings-and-keys.md#bot-language) |
| Stealth by default | Appears quiet until you switch behaviours on | [Stealth](docs/stealth.md) |

The bot runs without any API key. Optional free keys (Groq, Gemini and others) only make AI and speech faster: [Settings and keys](docs/settings-and-keys.md).

</details>
<div align="center"><img src="assets/divider.svg" width="100%" alt=""/></div>

<a name="documentation"></a>
## Documentation

<details>
<summary><b>Browse all guides (deployment, commands, troubleshooting, architecture)</b></summary>

<br/>

Everything beyond this page lives in [`docs/`](docs/README.md).

| Topic | Guides |
|---|---|
| 🚀 Getting started | [One-click start](docs/one-click-deploy.md) · [Manual install](docs/manual-install.md) · [Deployment](docs/whatsapp-bot-deployment.md) · [Lite and hosting](docs/lite-and-hosting.md) · [Bun support](docs/bun-launcher.md) |
| 🎮 Using the bot | [Features](docs/features.md) · [Commands](docs/whatsapp-bot-commands.md) · [Categories](docs/command-categories.md) · [Stealth](docs/stealth.md) · [Settings and keys](docs/settings-and-keys.md) · [Configuration](docs/whatsapp-bot-configuration.md) |
| 🎬 Dedicated engines | [Movies and series](docs/whatsapp-movie-series-downloader.md) · [Books](docs/book-downloader.md) · [Islamic tools](docs/islamic-tools.md) · [Subtitles](docs/subtitles.md) · [PowerPoint](docs/presentations.md) |
| 🔧 Help | [Troubleshooting](docs/whatsapp-bot-troubleshooting.md) · [FAQ](docs/faq.md) · [Support](docs/support.md) |
| 🏗️ Reference | [Project structure](docs/project-structure.md) · [Architecture](docs/whatsapp-bot-architecture.md) · [JID system](docs/whatsapp-jid-system.md) · [Changelog](docs/changelog/README.md) · [ZenoBot vs Levanter, Knight Bot and more](docs/zenobot-vs-levanter-knightbot.md) · [ZenoBot vs other bots](docs/zenobot-vs-other-whatsapp-bots.md) |
| 🤝 Project | [Contributing](docs/contributing.md) · [MIT License](LICENSE) |

</details>
<div align="center"><img src="assets/divider.svg" width="100%" alt=""/></div>

## Why choose ZenoBot

ZenoBot is, in our assessment, almost the best open-source bot for people who want **stock Baileys, active maintenance and free support in one package**. The honest comparison, including where Levanter, Knight Bot and others are the better pick, is in [docs/zenobot-vs-levanter-knightbot.md](docs/zenobot-vs-levanter-knightbot.md).

<details>
<summary><b>Compare ZenoBot with cloud bots and other self-hosted bots</b></summary>

<br/>

| | ZenoBot | Typical cloud bot | Other self-hosted bots |
|---|:---:|:---:|:---:|
| Price | Free | Monthly fee | Free |
| Data location | Your device | Provider's cloud | Your device |
| Deployment | One file, one command | Sign-up and dashboard | Usually manual |
| Baileys | Original upstream v7.2.4 from npm, no fork | n/a | Often a custom fork |
| View-once on stock Baileys | One of the rare few | Rare even on forks | Fork required |
| Anti-delete / anti-edit | Built in | Often paid | Varies |
| View-once saver | Built in | Rare | Varies |
| Downloader fallbacks | Multiple engines | Single | Varies |
| Free AI chat | Built in | Limited | Varies |
| Update speed | Same-day, every Baileys release | Depends on vendor | Varies |

Head-to-head with Levanter, Knight Bot and others, including where they win: [ZenoBot vs Levanter, Knight Bot and more](docs/zenobot-vs-levanter-knightbot.md). Feature-by-feature table: [ZenoBot vs other WhatsApp bots](docs/zenobot-vs-other-whatsapp-bots.md).

</details>
<div align="center"><img src="assets/divider.svg" width="100%" alt=""/></div>

<a name="faq"></a>
## FAQ

<details>
<summary><b>Is ZenoBot free and open source?</b></summary>

<br/>

Yes. It is released under the MIT License with no paid tiers. Optional services you connect yourself (such as an API key) follow their own pricing.

</details>

<details>
<summary><b>How fast do you push fixes and updates?</b></summary>

<br/>

Same day, in most cases. When Baileys releases a new version, ZenoBot is updated on it the same day. When a feature breaks, it is patched on the same day. See the [Aggressive Update Policy](#-aggressive-update-policy) section. If something is broken for you and hasn't been fixed, message @insaf.pk. It probably means I haven't seen it yet, not that I've stopped caring.

</details>

<details>
<summary><b>Does ZenoBot support custom pairing codes?</b></summary>

<br/>

Yes, built in. The bot asks WhatsApp for readable codes such as `ALMEHTAB` first and falls back to a random code if one is not accepted. Set your own list with `WRAITH_PAIR_CODES`, or turn it off with `WRAITH_PAIR_CODES=off`. Codes are 8 characters from `1-9 A-H J-N P-T V-Z`.

</details>

<details>
<summary><b>Does it have native WhatsApp buttons without a custom Baileys fork?</b></summary>

<br/>

Yes. Native-flow buttons, lists, copy and URL buttons are built in on plain upstream Baileys. Choose how selection prompts appear with `.replymode text`, `.replymode poll` or `.replymode buttons`.

</details>

<details>
<summary><b>Can it send view-once photos and videos to my DM automatically?</b></summary>

<br/>

Yes. `.peek auto on` forwards view-once media automatically, and `.peek dest owner|same|both` picks where it goes. You can also reply to a view-once message with `.peek`.

</details>

<details>
<summary><b>Does it detect edited and deleted messages?</b></summary>

<br/>

Yes. Ghost covers anti-delete and anti-edit detection for text, images, video, documents and voice notes. Turn edit detection on with `.ghost edit on`.

</details>

<details>
<summary><b>How do I host ZenoBot for free on KataBump?</b></summary>

<br/>

Use [ZenoBot Lite](https://github.com/themalik-g/zenobot-lite). From a running ZenoBot, send `.kb <api key>,<server id>,<number>` and the bot deploys it, then sends you the pairing code. No bot yet? Message [wa.me/insaf.pk](https://wa.me/insaf.pk) and send the same command there.

</details>

<details>
<summary><b>How do I deploy a WhatsApp bot on a VPS?</b></summary>

<br/>

Download `index.js`, upload it to the server, optionally set your number in it, run `node index.js`, then enter the pairing code under Linked Devices in WhatsApp. See [Deployment](#deployment).

</details>

<details>
<summary><b>Do I need a QR code?</b></summary>

<br/>

No. ZenoBot uses an 8-character pairing code. Enter it in WhatsApp under **Linked devices → Link with phone number instead**.

</details>

<details>
<summary><b>Is it safe? Can my number get banned?</b></summary>

<br/>

Your data stays on your own device. However, ZenoBot is an unofficial client, and WhatsApp can restrict accounts that use automation. Avoid bulk messaging or spam, and consider a secondary number.

</details>

<details>
<summary><b>Does it work with WhatsApp Business?</b></summary>

<br/>

Yes, through Linked Devices on both WhatsApp Messenger and WhatsApp Business.

</details>

<details>
<summary><b>Can I run more than one WhatsApp number?</b></summary>

<br/>

Yes. Owners add sessions with `.addsession` and remove them with `.delsession`. Each session keeps its own data inside `instances/`.

</details>

<details>
<summary><b>Can I run it on a very small server?</b></summary>

<br/>

Yes. Cap RAM and downloads with `.ramlimit` and `.dlcap`, or use [ZenoBot Lite](https://github.com/themalik-g/zenobot-lite) on hosts with 256 MB of RAM.

</details>

<details>
<summary><b>Why does the bot not reply, or why do I only see "Waiting for this message"?</b></summary>

<br/>

Interactive cards (buttons and list menus) are not displayed by every WhatsApp client, so the reply looks skipped. ZenoBot now defaults to **plain text** replies, which work everywhere. If a stored setting from an older version still hides replies, send `.replymode text`. Use `.replymode list` or `.replymode buttons` only if your WhatsApp shows them. Details: [Settings and keys](docs/settings-and-keys.md#reply-modes-text-poll-list-buttons).

</details>

<details>
<summary><b>Can ZenoBot reply in Urdu, Hindi, Arabic or another language?</b></summary>

<br/>

Yes. The owner sends `.lang urdu` (or any of 135 languages, see `.lang list`). Replies, menus and polls are translated once and cached on disk, and commands can be typed in the chosen language. `.lang reset` goes back to the default, which you can also set with `BOT_LANGUAGE` in `.env` or `index.js`. See [Settings and keys](docs/settings-and-keys.md#bot-language).

</details>

<details>
<summary><b>Does the sticker maker keep the sound of a video?</b></summary>

<br/>

Yes. When the installed Baileys can encode it, `.sticker` on a video with sound sends one WhatsApp sound sticker (experimental; older WhatsApp apps may not play it). Otherwise it sends the sticker and then the audio. `.sticker split` forces two messages and `.sticker mute` skips the audio.

</details>

More answers: [FAQ](docs/faq.md) · [Troubleshooting](docs/whatsapp-bot-troubleshooting.md).

<div align="center"><img src="assets/divider.svg" width="100%" alt=""/></div>

<a name="support"></a>
## Support

- **WhatsApp:** message **@insaf.pk** with a screenshot of the error. Free, no premium needed.
- **GitHub:** [report a bug](https://github.com/themalik-g/zenobot-whatsapp-bot/issues/new?labels=bug) or [request a feature](https://github.com/themalik-g/zenobot-whatsapp-bot/issues/new?labels=enhancement).

[![Message @insaf.pk on WhatsApp](https://img.shields.io/badge/WhatsApp-Message_@insaf.pk-25d366?style=for-the-badge&logo=whatsapp&logoColor=white&labelColor=1b2140)](https://wa.me/923257853673?text=Hi%2C%20I%20need%20help%20with%20ZenoBot)

<div align="center"><img src="assets/divider.svg" width="100%" alt=""/></div>

<a name="thanks-qadeer-bhai"></a>
## 🙏 Thanks to Qadeer Bhai

Big thanks to **Qadeer Bhai** (Stable Bails, `@qadeer-xtech/stablebail`): his working view-once setup was the reference that helped fix view-once in ZenoBot.

## License and contributing

Released under the [MIT License](LICENSE). Copyright (c) 2026 MALIK. Contributions are welcome: see [Contributing](docs/contributing.md) and the [project structure](docs/project-structure.md).

<details>
<summary>Search keywords</summary>

<br/>

WhatsApp bot, WhatsApp bot Node.js, WhatsApp multi-device bot, Baileys v7 bot, open source WhatsApp bot, self-hosted WhatsApp bot, WhatsApp bot pairing code, WhatsApp anti-delete bot, WhatsApp view once stock baileys, stock baileys view once working, WhatsApp view once saver, WhatsApp status saver, WhatsApp YouTube downloader bot, WhatsApp movie downloader bot, WhatsApp book downloader, WhatsApp group management bot, WhatsApp message scheduler, WhatsApp Quran bot, WhatsApp bot VPS deploy, Termux WhatsApp bot, Pterodactyl WhatsApp bot, KataBump WhatsApp bot, free WhatsApp bot hosting, WhatsApp bot custom pairing code, WhatsApp bot native buttons, WhatsApp anti-edit bot, WhatsApp view once to DM, Baileys without fork, WhatsApp bot with buttons, ZenoBot MD.

</details>

<div align="center">

<img src="assets/footer.svg" width="100%" alt="Built with love by Malik Mehtab. Star ZenoBot if it helped you."/>

**Built by [Malik Mehtab](https://github.com/themalik-g)** &nbsp;|&nbsp; [⬆ Back to top](#top)

</div>
