# Project structure

The real layout of the repository, kept here instead of the main README.

[Back to the README](../README.md) · [All docs](./README.md)

The runtime folders (`instances/`, `vault/`, `state/`) are created on first run and are git-ignored.

## Tech stack

Node.js 22.13+ (ESM) · [Baileys](https://github.com/WhiskeySockets/Baileys) `7.2.4` (stock, unforked) · FFmpeg · yt-dlp · Tesseract.js · PptxGenJS · PM2 · Docker.

## Top level

```text
zenobot/
├── index.js                 # Launcher: asks for your number, pairs, supervises start.js
├── start.js                 # Per-session worker: Baileys socket, events, scheduler
├── router.js                # Command router (cold commands load lazily)
├── config.js                # Owner number, codename, reconnect settings
├── dp.mjs                   # Profile picture tool
├── core/                    # Runtime: env, identity, JID resolver, limiter, vault, settings
├── modules/                 # Command modules (ghost, peek, lurk, download, group, ppt ...)
├── lib/                     # Helpers (yt-dlp, FFmpeg, LLM, subtitles, movies, ppt/ ...)
├── scripts/                 # Postinstall patches and maintenance scripts
├── patches/                 # Legacy Baileys rc14 decrypt fix (not used on 7.2.x)
├── assets/                  # Banner, setup flow, session button, footer (SVG)
├── fonts/                   # Fonts for stickers and text effects
├── test/                    # Node test files
├── docs/                    # Guides, command reference, troubleshooting
├── ZenoBot-Start.bat        # Windows launcher
├── ZenoBot-Start.command    # macOS launcher
├── zenobot.sh               # Linux / macOS / Termux installer
├── zenobot-bun.sh           # Experimental Bun launcher
├── Dockerfile               # Node 22 image, session volume at /app/instances
├── Procfile                 # worker: node index.js
├── ecosystem.config.cjs     # PM2 production config
├── .env.example             # Launcher variables
├── keys.env.example         # Optional API keys
└── package.json
```

## Mermaid overview

```mermaid
flowchart LR
    ROOT["zenobot/"]
    LAUNCH["Launchers<br/>index.js · start.js<br/>zenobot.sh · ZenoBot-Start.*"]
    CORE["core/<br/><i>env, identity, settings,<br/>limits, vault, state</i>"]
    MODS["modules/<br/><i>command modules</i>"]
    LIB["lib/<br/><i>AI, media, subtitles,<br/>downloads, buttons</i>"]
    SCR["scripts/ · patches/<br/><i>postinstall & maintenance</i>"]
    DOCS["docs/ · assets/<br/><i>guides and SVG art</i>"]
    TST["test/<br/><i>node --test suites</i>"]

    ROOT --> LAUNCH
    ROOT --> CORE
    ROOT --> MODS
    ROOT --> LIB
    ROOT --> SCR
    ROOT --> DOCS
    ROOT --> TST
```

> [!CAUTION]
> `instances/` holds your WhatsApp login, and `.env` / `keys.env` hold your keys. They are git-ignored; never commit, upload or share them (including inside zip files).
