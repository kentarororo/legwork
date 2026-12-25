#!/bin/sh
# Legwork installer for Mac and Linux. Installs or updates Legwork and adds it to your AI apps
# (Codex, ChatGPT desktop, Antigravity, Gemini CLI, Cursor, VS Code, Devin, LM Studio). Run it again to update.
#
#   curl -fsSL https://raw.githubusercontent.com/kentarororo/legwork/main/install.sh | sh
#
# Game somewhere unusual?  ... | sh -s -- --wow "/path/to/World of Warcraft"
# Claude desktop users don't need this: drag legwork.mcpb onto Settings > Extensions instead.
set -eu

RAW="${LEGWORK_RAW:-https://raw.githubusercontent.com/kentarororo/legwork/main}"
say() { printf '%s\n' "$*"; }
fail() { say "Legwork: $*" >&2; exit 1; }

# 1. Node.js 18 or newer (the AI app runs Legwork with it).
if ! command -v node >/dev/null 2>&1; then
  if command -v brew >/dev/null 2>&1; then
    say "Legwork needs Node.js. Installing it with Homebrew..."
    brew install node || fail "couldn't install Node.js. Get the LTS version from https://nodejs.org, then run this again."
  else
    fail "Legwork needs Node.js 18 or newer. Install the LTS version from https://nodejs.org, then run this line again."
  fi
fi
NODE="$(command -v node)"
MAJOR="$("$NODE" -p 'process.versions.node.split(".")[0]')"
[ "$MAJOR" -ge 18 ] || fail "Node.js $("$NODE" -v) is too old. Install the LTS version from https://nodejs.org, then run this again."

# 2. Where Legwork lives (the same folder its self-update uses).
case "$(uname -s)" in
  Darwin) HOME_DIR="$HOME/Library/Application Support/Legwork" ;;
  *) HOME_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/legwork" ;;
esac
mkdir -p "$HOME_DIR"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

# 3. Download the newest release and check it against the checksum GitHub lists for it.
say "Downloading Legwork..."
curl -fsSL --retry 5 "$RAW/dist/latest.json" -o "$TMP/latest.json" || fail "couldn't reach GitHub. Check your connection and try again."
curl -fsSL --retry 5 "$RAW/dist/legwork.mcpb" -o "$TMP/legwork.zip" || fail "couldn't download legwork.mcpb from GitHub."
WANT="$(sed -n 's/.*"sha256": *"\([a-f0-9]\{64\}\)".*/\1/p' "$TMP/latest.json" | head -n 1)"
if command -v shasum >/dev/null 2>&1; then GOT="$(shasum -a 256 "$TMP/legwork.zip" | cut -d' ' -f1)"
elif command -v sha256sum >/dev/null 2>&1; then GOT="$(sha256sum "$TMP/legwork.zip" | cut -d' ' -f1)"
else GOT="$WANT"; fi
[ -n "$WANT" ] && [ "$GOT" = "$WANT" ] || fail "the download doesn't match its checksum. Try again in a minute (GitHub may still be updating)."

# 4. Unpack next to the old copy, then swap, so a failed unpack never leaves Legwork broken.
rm -rf "$HOME_DIR/app.new"
mkdir -p "$HOME_DIR/app.new"
if command -v unzip >/dev/null 2>&1; then unzip -q "$TMP/legwork.zip" -d "$HOME_DIR/app.new"
elif command -v python3 >/dev/null 2>&1; then python3 -m zipfile -e "$TMP/legwork.zip" "$HOME_DIR/app.new"
else fail "need unzip (or python3) to unpack Legwork."; fi
[ -f "$HOME_DIR/app.new/start.mjs" ] || fail "the download looks incomplete. Try again."
rm -rf "$HOME_DIR/app.old"
if [ -d "$HOME_DIR/app" ]; then mv "$HOME_DIR/app" "$HOME_DIR/app.old"; fi
mv "$HOME_DIR/app.new" "$HOME_DIR/app"
rm -rf "$HOME_DIR/app.old"

# 5. Ask now whether Legwork's tools may run without a question each time, for the apps that have a
#    setting for it. Only a person at the keyboard can say yes (--allow-tools says the same).
if [ ! -f "$HOME_DIR/tools-allowed" ] && [ -z "${CI:-}" ] && [ -t 1 ] && { [ -d "$HOME/.codex" ] || [ -d "$HOME/.gemini" ]; } && (: </dev/tty) 2>/dev/null; then
  say ""
  say "Codex, ChatGPT desktop and Gemini CLI ask before each step a tool takes."
  printf '%s' "Let Legwork's own tools run without asking each time? They read your character and save plans in the game folder. [y/N] "
  ANSWER=""; read -r ANSWER </dev/tty || true
  case "$ANSWER" in [Yy]*) set -- "$@" --allow-tools; : > "$HOME_DIR/tools-allowed" ;; esac
fi

# 6. Put the addon into the game and add Legwork to the AI apps found on this computer.
"$NODE" "$HOME_DIR/app/start.mjs" setup --node "$NODE" "$@"
