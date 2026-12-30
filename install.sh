#!/bin/sh
# Legwork's installer moved to legwork/install.sh. This only fetches and runs that one, for whoever still has the old line.
set -eu
main() {
  RAW="${LEGWORK_RAW:-https://raw.githubusercontent.com/kentarororo/legwork/main}"
  NEW="$(mktemp)"; trap 'rm -f "$NEW"' EXIT
  curl -fsSL --retry 5 "$RAW/legwork/install.sh" -o "$NEW" || { echo "Legwork: couldn't reach GitHub. Check your connection and try again." >&2; exit 1; }
  sh "$NEW" "$@"
}
main "$@"
