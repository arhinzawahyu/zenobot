#!/usr/bin/env bash
# ZenoBot · macOS double-click starter. Runs zenobot.sh in this folder.
cd "$(dirname "$0")" || exit 1
# Session ID from the Jin pairing site (leave empty to link with your number instead)
ZENO_SESSION_ID=""
ZENO_SESSION_API=""
[ -z "${SESSION_ID:-}" ] && SESSION_ID="$ZENO_SESSION_ID"
[ -z "${SESSION_API:-}" ] && SESSION_API="$ZENO_SESSION_API"
[ -n "${SESSION_ID:-}" ] && export SESSION_ID SESSION_API
[ -f zenobot.sh ] || curl -fsSL -o zenobot.sh https://raw.githubusercontent.com/themalik-g/zenobot-whatsapp-bot/main/zenobot.sh
bash zenobot.sh
