#!/usr/bin/env bash
# ─────────────────────────────────────────────
#  ZenoBot · one-click start for Termux (Android), Linux and macOS
#  Run it:   bash zenobot.sh          (from the folder where you saved it)
#  - No git, no sudo, no root needed. If Node.js 22.13+ is missing, a private copy is
#    downloaded into the "runtime" folder (Termux installs it with pkg instead).
#  - First run: asks your number once and shows the pairing code.
#  - Later runs: resumes the saved session. Restarts the bot if it stops. Ctrl+C to quit.
# ─────────────────────────────────────────────
cd "$(dirname "$0")" || exit 1
RAW="https://raw.githubusercontent.com/arhinzawahyu/zenobot/master/index.js"
# Session ID from your ZenoBot session site (leave empty to link with your number instead)
ZENO_SESSION_ID=""
ZENO_SESSION_API=""
[ -z "${SESSION_ID:-}" ] && SESSION_ID="$ZENO_SESSION_ID"
[ -z "${SESSION_API:-}" ] && SESSION_API="$ZENO_SESSION_API"
[ -n "${SESSION_ID:-}" ] && export SESSION_ID SESSION_API
say() { printf '\n\033[1;35m[ZenoBot]\033[0m %s\n' "$*"; }
have() { command -v "$1" >/dev/null 2>&1; }
node_ok() { have node && node -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>22||(a===22&&b>=13)?0:1)' >/dev/null 2>&1; }
fetch() { # fetch URL OUTFILE
  if have curl; then curl -fsSL "$1" -o "$2"; elif have wget; then wget -q "$1" -O "$2"; else return 127; fi
}

# Standalone script in a busy folder (home, Downloads)? Work in its own "ZenoBot" folder.
if [ ! -f index.js ] && [ ! -f start.js ]; then mkdir -p ZenoBot && cd ZenoBot || exit 1; fi

export NODE_NO_WARNINGS=1
export MALLOC_ARENA_MAX="${MALLOC_ARENA_MAX:-2}"
export MALLOC_TRIM_THRESHOLD_="${MALLOC_TRIM_THRESHOLD_:-131072}"
export PATH="$PWD/runtime/bin:$PATH"

IS_TERMUX=0
[[ "${PREFIX:-}" == *com.termux* ]] && IS_TERMUX=1

# 24/7 mode: default ON on Termux, opt-in elsewhere (ZENO_247=0 to disable).
ZENO_247="${ZENO_247:-$IS_TERMUX}"
[ "$ZENO_247" = "1" ] && export ZENO_MAX_RESTARTS="${ZENO_MAX_RESTARTS:-0}"
SELF="$(cd "$(dirname "$0")" && pwd)/$(basename "$0")"
LOGFILE="$PWD/logs/termux.log"

# Private Node.js 22 (Linux / macOS, no sudo). SHA-256 is verified.
get_portable_node() {
  local os arch base line sum file sha
  case "$(uname -s)" in Linux) os=linux ;; Darwin) os=darwin ;; *) say "Unsupported system. Install Node.js 22.13+ from nodejs.org and run this again."; return 1 ;; esac
  case "$(uname -m)" in x86_64|amd64) arch=x64 ;; aarch64|arm64) arch=arm64 ;; armv7l) arch=armv7l ;; *) say "Unsupported CPU ($(uname -m)). Install Node.js 22.13+ yourself and run this again."; return 1 ;; esac
  have tar || { say "'tar' is missing. Install it (for example: sudo apt install tar) and run this again."; return 1; }
  say "Setting up Node.js (one time, about 30 MB, no sudo needed)…"
  base="https://nodejs.org/dist/latest-v22.x"
  mkdir -p runtime
  fetch "$base/SHASUMS256.txt" runtime/SHASUMS256.txt || { say "Could not reach nodejs.org — check your internet (or install curl)."; return 1; }
  line="$(grep -E " node-v[0-9.]+-$os-$arch\.tar\.gz$" runtime/SHASUMS256.txt | head -n1)"
  [ -n "$line" ] || { say "No Node.js build found for $os-$arch."; return 1; }
  sum="${line%% *}"; file="${line##* }"
  fetch "$base/$file" runtime/node.tar.gz || { say "Node.js download failed — check your internet."; return 1; }
  if have sha256sum; then sha="$(sha256sum runtime/node.tar.gz | cut -d' ' -f1)"; else sha="$(shasum -a 256 runtime/node.tar.gz | cut -d' ' -f1)"; fi
  [ "$sha" = "$sum" ] || { say "Node.js download is corrupt (hash mismatch). Run this again."; rm -f runtime/node.tar.gz; return 1; }
  tar -xzf runtime/node.tar.gz -C runtime --strip-components=1 || { say "Could not unpack Node.js."; return 1; }
  rm -f runtime/node.tar.gz runtime/SHASUMS256.txt
}

# 1) prerequisites ───────────────────────────
if [ "$IS_TERMUX" -eq 1 ]; then
  if ! node_ok || ! have ffmpeg || ! have curl || ! have tar; then
    say "Installing Node.js, ffmpeg and curl (Termux)…"
    pkg update -y || say "pkg update failed (mirror/internet) — trying the install anyway…"
    pkg install -y nodejs-lts ffmpeg curl tar tmux
  fi
  have ffmpeg || say "⚠️ ffmpeg is still missing. Run in Termux: pkg install ffmpeg -y  (then restart the bot)"
elif ! node_ok; then
  get_portable_node || exit 1
fi
node_ok || { say "Node.js 22.13+ is still missing (found: $(node -v 2>/dev/null || echo none)). On Alpine/very old systems install Node.js 22.13+ with your package manager, then run this again."; exit 1; }

# 2) launcher ────────────────────────────────
if [ ! -f index.js ]; then
  say "Downloading the launcher (index.js)…"
  fetch "$RAW" index.js || { say "Download failed — check your internet."; exit 1; }
  [ -f package.json ] || echo '{"type":"module"}' > package.json
fi

# 3) number (asked once) ─────────────────────
# A linked session lives in instances/ (bot next to index.js) or zenobot/instances/ (bot downloaded by the launcher).
linked() { [ -n "${SESSION_ID:-}" ] || [ -n "$(ls -A instances 2>/dev/null)" ] || [ -n "$(ls -A zenobot/instances 2>/dev/null)" ]; }
NUMFILE=".zenobot-number"
if [ ! -s "$NUMFILE" ] && ! linked; then
  while :; do
    read -r -p "Your WhatsApp number, digits only with country code (e.g. 923001234567): " N
    N="${N//[^0-9]/}"
    [ "${#N}" -ge 8 ] && [ "${#N}" -le 15 ] && { echo "$N" > "$NUMFILE"; break; }
    echo "That does not look right — try again."
  done
fi

# 4) keep the phone awake (Termux) ───────────
have termux-wake-lock && termux-wake-lock

# 4b) 24/7: run detached in tmux so closing the session or the app won't kill the bot.
if [ "$ZENO_247" = "1" ] && have tmux && [ -z "${TMUX:-}" ] && [ -z "${ZENO_NO_TMUX:-}" ]; then
  mkdir -p logs
  if tmux has-session -t zenobot 2>/dev/null; then
    say "ZenoBot is already running in tmux. Attach with: tmux attach -t zenobot"
    exit 0
  fi
  if have tee; then
    tmux new-session -d -s zenobot "ZENO_NO_TMUX=1 ZENO_247=1 bash '$SELF' 2>&1 | tee -a '$LOGFILE'"
  else
    tmux new-session -d -s zenobot "ZENO_NO_TMUX=1 ZENO_247=1 bash '$SELF' >> '$LOGFILE' 2>&1"
  fi
  say "24/7 mode: running detached in tmux (keeps running when you close the app)."
  say "  attach : tmux attach -t zenobot"
  say "  stop   : tmux send-keys -t zenobot C-c && tmux kill-session -t zenobot"
  say "  logs   : tail -f $LOGFILE"
  exit 0
fi

# 4c) Termux:Boot autostart (one-time, only when the Termux:Boot app is installed)
if [ "$IS_TERMUX" -eq 1 ] && [ -d "$HOME/.termux/boot" ] && [ ! -f "$HOME/.termux/boot/zenobot.sh" ]; then
  mkdir -p "$HOME/.termux/boot"
  printf '%s\n' \
    '#!/data/data/com.termux/files/usr/bin/sh' \
    'termux-wake-lock' \
    'sleep 8' \
    "bash '$SELF'" > "$HOME/.termux/boot/zenobot.sh"
  chmod +x "$HOME/.termux/boot/zenobot.sh"
  say "Termux:Boot ready - the bot starts by itself after a phone restart."
fi

# 5) run + auto-restart (24/7: never give up, backoff 5s..60s) ──
FAILS=0
WAIT=5
while :; do
  have termux-wake-lock && termux-wake-lock
  if linked || [ ! -s "$NUMFILE" ]; then ARGS=(); else ARGS=("--phone=$(cat "$NUMFILE")"); fi
  say "Starting ZenoBot… (Ctrl+C to stop)"
  START=$(date +%s)
  node index.js "${ARGS[@]}"
  code=$?
  [ "$code" -eq 0 ] && { say "Stopped."; break; }
  UP=$(( $(date +%s) - START ))
  if [ "$ZENO_247" = "1" ]; then
    # never give up; double the wait after each crash (5s..60s), reset after 10 min of stability
    [ "$UP" -ge 600 ] && WAIT=5
    say "Bot exited (code $code) — 24/7 restart in ${WAIT}s…"
    sleep "$WAIT"
    WAIT=$(( WAIT * 2 )); [ "$WAIT" -gt 60 ] && WAIT=60
  else
    if [ "$UP" -lt 40 ]; then FAILS=$((FAILS+1)); else FAILS=0; fi
    if [ "$FAILS" -ge 3 ]; then
      say "Stopped: the bot failed 3 times in a row. Read the error above, then run: bash zenobot.sh. Need help? Open an issue: https://github.com/arhinzawahyu/zenobot/issues"
      exit 1
    fi
    say "Bot exited (code $code) — restarting in 5 s…"; sleep 5
  fi
done
