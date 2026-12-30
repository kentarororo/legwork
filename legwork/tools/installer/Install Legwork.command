#!/bin/bash
# Double-click installer for Mac: asks which AI apps you use, then runs Legwork's install line (install.sh), which
# does the work and is always the newest. Nothing has to be installed first. It never needs your password.
RAW="${LEGWORK_RAW:-https://raw.githubusercontent.com/kentarororo/legwork/main}"
TITLE="Legwork for WoW Forever"
clear 2>/dev/null
echo "$TITLE"
echo

ask() { "${LEGWORK_OSASCRIPT:-/usr/bin/osascript}" "$@" 2>/dev/null; }
box() { ask -e 'on run a' -e 'display dialog (item 1 of a) with title (item 2 of a) buttons {"OK"} default button 1' -e 'end run' "$1" "$TITLE" >/dev/null; }
stop() { echo "$1"; [ -n "${LEGWORK_APPS:-}" ] || box "$1"; exit 1; }

NAMES=("Claude" "ChatGPT and Codex" "Gemini (Antigravity)" "Claude Code" "Cursor" "VS Code" "Devin (was Windsurf)" "LM Studio")
IDS=(claude chatgpt gemini claude-code cursor vscode devin lmstudio)
S="$HOME/Library/Application Support"
here() {
  case "$1" in
    claude) [ -d "$S/Claude" ] || [ -d /Applications/Claude.app ] ;;
    chatgpt) [ -d "$HOME/.codex" ] || [ -d /Applications/ChatGPT.app ] ;;
    gemini) [ -d "$HOME/.gemini" ] ;;
    claude-code) [ -x "$HOME/.local/bin/claude" ] || [ -x /opt/homebrew/bin/claude ] || [ -x /usr/local/bin/claude ] ;;
    cursor) [ -d "$HOME/.cursor" ] ;;
    vscode) [ -d "$S/Code/User" ] ;;
    devin) [ -d "$HOME/.codeium" ] || [ -d "$HOME/.config/devin" ] ;;
    lmstudio) [ -d "$HOME/.lmstudio" ] ;;
  esac
}

# 1. Which AI apps? The ones on this Mac are picked already.
APPS="${LEGWORK_APPS:-}"; WOW="${LEGWORK_WOW_PATH:-}"; TOOLS=()
if [ -z "$APPS" ]; then
  FOUND=()
  for i in "${!IDS[@]}"; do here "${IDS[$i]}" && FOUND+=("${NAMES[$i]}"); done
  PICKED="$(ask -e 'on run a' -e 'set n to (item 1 of a) as integer' -e 'set theNames to items 2 thru (n + 1) of a' \
    -e 'if (count of a) > (n + 1) then' -e 'set f to items (n + 2) thru -1 of a' -e 'else' -e 'set f to {}' -e 'end if' \
    -e 'set r to choose from list theNames with title "Legwork for WoW Forever" with prompt "Which AI do you use? What is on this Mac is picked already. Hold the Command key to pick more than one." default items f OK button name "Install" with multiple selections allowed' \
    -e 'if r is false then return ""' -e "set AppleScript's text item delimiters to linefeed" -e 'return r as text' -e 'end run' "${#NAMES[@]}" "${NAMES[@]}" "${FOUND[@]}")"
  [ -n "$PICKED" ] || { echo "Nothing installed."; exit 0; }
  while IFS= read -r p; do for i in "${!NAMES[@]}"; do [ "${NAMES[$i]}" = "$p" ] && APPS="$APPS${APPS:+,}${IDS[$i]}"; done; done <<< "$PICKED"

  # 2. The game.
  for d in "/Applications/World of Warcraft" "$HOME/Applications/World of Warcraft" "/Applications/Games/World of Warcraft"; do
    [ -z "$WOW" ] && [ -d "$d/_forever_" ] && WOW="$d"
  done
  while [ ! -d "$WOW/_forever_" ]; do
    WOW="$(ask -e 'POSIX path of (choose folder with prompt "Where is World of Warcraft? Pick the folder that has _forever_ in it.")')"
    [ -n "$WOW" ] || { echo "Nothing installed."; exit 0; }
    WOW="${WOW%/}"; [ "$(basename "$WOW")" = "_forever_" ] && WOW="$(dirname "$WOW")"
  done

  # 3. May Legwork's own tools run without a question each time? Only the player can say so.
  case ",$APPS," in *,chatgpt,*)
    A="$(ask -e 'button returned of (display dialog "Let Legwork work without asking you before each step in ChatGPT and Codex?" & return & return & "Only its own tools: they read your character and save guides in the game folder." with title "Legwork for WoW Forever" buttons {"Ask me each time", "Yes, let it work"})')"
    [ "$A" = "Yes, let it work" ] && TOOLS=(--allow-tools) ;;
  esac

  # Claude writes its settings file while it is open, which could undo what is added here.
  case ",$APPS," in *,claude,*)
    while pgrep -x Claude >/dev/null; do
      A="$(ask -e 'button returned of (display dialog "Claude is still open. Quit it first (Command-Q), then press Go on." with title "Legwork for WoW Forever" buttons {"Stop", "Go on"} default button 2)')"
      [ "$A" = "Go on" ] || { echo "Nothing installed."; exit 0; }
    done ;;
  esac
fi

# 4. The work. The addons are about 250 MB the first time.
echo "Installing. The first time takes a few minutes."
SCRIPT="$(mktemp)"; LOG="$(mktemp)"; trap 'rm -f "$SCRIPT" "$LOG"' EXIT
curl -fsSL --retry 5 "$RAW/legwork/install.sh" -o "$SCRIPT" || stop "Couldn't reach GitHub. Check your internet connection and try again."
sh "$SCRIPT" --apps "$APPS" ${WOW:+--wow "$WOW"} "${TOOLS[@]}" 2>&1 | tee "$LOG"
[ "${PIPESTATUS[0]}" -eq 0 ] || stop "Legwork isn't installed. $(grep '^Legwork: ' "$LOG" | tail -n 1 | cut -c10-)"

NEEDS="$(sed -n '/^ACTION NEEDED: /,/^$/p' "$LOG" | sed 's/^ACTION NEEDED: //')"
echo
if [ -z "${LEGWORK_APPS:-}" ]; then
  if [ -n "$NEEDS" ]; then box "Legwork is installed, but one thing is in its way:

$NEEDS"
  else box "Legwork is installed.

1. Open your AI app. If it is open now, quit it first.
2. Start WoW Forever. If it is running, quit it first.
3. Tick what you want in the list that opens in the game. Then click the orc by your minimap and ask it anything."; fi
fi
echo "You can close this window."
