#!/bin/bash
# Stands in for osascript when the Mac installer is tested (LEGWORK_OSASCRIPT): checks that each question is a script
# macOS can read, notes it down, and answers like a player would: Claude and ChatGPT, yes, go on.
S=(); A=()
while [ $# -gt 0 ]; do if [ "$1" = -e ]; then S+=(-e "$2"); shift 2; else A+=("$1"); shift; fi; done
if command -v osacompile >/dev/null; then osacompile -o "$(mktemp -d)/x.scpt" "${S[@]}" || { echo "BAD SCRIPT ${S[*]}" >> "$LEGWORK_ASKED"; exit 1; }; fi
printf '%s\n' "${S[*]} ${A[*]}" >> "$LEGWORK_ASKED"
case "${S[*]}" in
  *"choose from list"*) printf 'Claude\nChatGPT and Codex\n' ;;
  *"choose folder"*) echo "$LEGWORK_TEST_GAME/_forever_/" ;;
  *"Yes, let it work"*) echo "Yes, let it work" ;;
  *"Go on"*) echo "Go on" ;;
esac
