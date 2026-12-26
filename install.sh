#!/bin/sh
# Legwork installer for Mac and Linux. Installs or updates Legwork and adds it to your AI apps
# (Claude, ChatGPT desktop, Codex, Antigravity, Gemini CLI, Cursor, VS Code, Devin, LM Studio). Run it again to update.
#
#   curl -fsSL https://raw.githubusercontent.com/kentarororo/legwork/main/install.sh | sh
#
# Game somewhere unusual?  ... | sh -s -- --wow "/path/to/World of Warcraft"
# Only some of your apps?      ... | sh -s -- --apps claude,chatgpt,gemini,claude-code,cursor,vscode,devin,lmstudio
set -eu

RAW="${LEGWORK_RAW:-https://raw.githubusercontent.com/kentarororo/legwork/main}"
say() { printf '%s\n' "$*"; }
fail() { say "Legwork: $*" >&2; exit 1; }

# 1. Where Legwork lives (the same folder its self-update uses).
case "$(uname -s)" in
  Darwin) HOME_DIR="$HOME/Library/Application Support/Legwork" ;;
  *) HOME_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/legwork" ;;
esac
mkdir -p "$HOME_DIR"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

# 2. Node.js 18 or newer (the AI app runs Legwork with it). None here? Then Legwork gets its own copy, from nodejs.org,
#    in its own folder: nothing to install first, and nothing else on this computer changes.
sum256() { if command -v shasum >/dev/null 2>&1; then shasum -a 256 "$1" | cut -d' ' -f1; elif command -v sha256sum >/dev/null 2>&1; then sha256sum "$1" | cut -d' ' -f1; fi; }
new_enough() { [ -n "$1" ] && [ -x "$1" ] && [ "$("$1" -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0)" -ge 18 ]; }
NODE_VERSION=24.24.0
NODE="$(command -v node || true)"
[ -z "${LEGWORK_OWN_NODE:-}" ] || NODE=""
new_enough "$NODE" || NODE="$HOME_DIR/runtime/node"
if ! new_enough "$NODE"; then
  case "$(uname -s)-$(uname -m)" in
    Darwin-arm64) KIND=darwin-arm64; WANT=a729e07b7a04780eaf657544ab0a6d6c25a64a06f835cbc4caf50d9fe4126e14 ;;
    Darwin-x86_64) KIND=darwin-x64; WANT=584e8ea7a28ae61bd74d550c23883026b6febf7c0def35588a0ff62128875272 ;;
    Linux-x86_64) KIND=linux-x64; WANT=dde10a3a9dc4b3a942ecd0aef322dd9ed3ad869eebe7988cfba8101efd6ea937 ;;
    Linux-aarch64) KIND=linux-arm64; WANT=b6f6681e3560e4d61ffbcd6686e25640624276f4b6b28015647bbeee0fb9a5a8 ;;
    *) fail "Legwork needs Node.js 18 or newer. Install the LTS version from https://nodejs.org, then run this again." ;;
  esac
  say "Downloading Node.js, which runs Legwork (about 50 MB)..."
  PACK="node-v$NODE_VERSION-$KIND"
  curl -fsSL --retry 5 "https://nodejs.org/dist/v$NODE_VERSION/$PACK.tar.gz" -o "$TMP/node.tar.gz" || fail "couldn't download Node.js. Check your connection and try again."
  [ "$(sum256 "$TMP/node.tar.gz")" = "$WANT" ] || fail "the Node.js download doesn't match its checksum. Try again."
  tar -xzf "$TMP/node.tar.gz" -C "$TMP" "$PACK/bin/node" "$PACK/LICENSE"
  mkdir -p "$HOME_DIR/runtime"
  mv -f "$TMP/$PACK/bin/node" "$HOME_DIR/runtime/node"
  mv -f "$TMP/$PACK/LICENSE" "$HOME_DIR/runtime/node-LICENSE.txt"
  new_enough "$NODE" || fail "Node.js doesn't start on this computer. Install the LTS version from https://nodejs.org, then run this again."
fi

# 3. Download the newest release and check it against the checksum GitHub lists for it.
say "Downloading Legwork..."
curl -fsSL --retry 5 "$RAW/dist/latest.json" -o "$TMP/latest.json" || fail "couldn't reach GitHub. Check your connection and try again."
curl -fsSL --retry 5 "$RAW/dist/legwork.mcpb" -o "$TMP/legwork.zip" || fail "couldn't download legwork.mcpb from GitHub."
WANT="$(sed -n 's/.*"sha256": *"\([a-f0-9]\{64\}\)".*/\1/p' "$TMP/latest.json" | head -n 1)"
GOT="$(sum256 "$TMP/legwork.zip")"
[ -n "$GOT" ] || GOT="$WANT" # nothing here that can check it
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
case " $* " in *" --apps "*) ASK= ;; *) ASK=1 ;; esac # the double-click installer has asked already
if [ -n "$ASK" ] && [ ! -f "$HOME_DIR/tools-allowed" ] && [ -z "${CI:-}" ] && [ -t 1 ] && { [ -d "$HOME/.codex" ] || [ -d "$HOME/.gemini" ]; } && (: </dev/tty) 2>/dev/null; then
  say ""
  say "Codex, ChatGPT desktop and Gemini CLI ask before each step a tool takes."
  printf '%s' "Let Legwork's own tools run without asking each time? They read your character and save plans in the game folder. [y/N] "
  ANSWER=""; read -r ANSWER </dev/tty || true
  case "$ANSWER" in [Yy]*) set -- "$@" --allow-tools; : > "$HOME_DIR/tools-allowed" ;; esac
fi

# 6. Put the addon into the game and add Legwork to the AI apps found on this computer.
"$NODE" "$HOME_DIR/app/start.mjs" setup --node "$NODE" "$@"

# 7. Claude Code keeps its list in one big file of its own, so its own command adds Legwork.
PREV=""
for A in "$@"; do
  if [ "$PREV" = "--apps" ]; then case ",$A," in *,claude-code,*)
    CLAUDE="$(PATH="$PATH:$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin" command -v claude || true)"
    if [ -n "$CLAUDE" ]; then
      "$CLAUDE" mcp remove --scope user legwork >/dev/null 2>&1 || true
      "$CLAUDE" mcp add --scope user legwork -- "$NODE" "$HOME_DIR/app/start.mjs" >/dev/null 2>&1 && say "Claude Code: Legwork added." || say "Claude Code: couldn't add Legwork by itself, use the line above."
    fi ;;
  esac; fi
  PREV="$A"
done
