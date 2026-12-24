#!/bin/zsh
# Double-click to preview the site at http://localhost:8090.
# It rebuilds when you save a file; refresh the page to see the change.
# Close this window to stop.
cd "$(dirname "$0")" || exit 1
source ~/.zprofile >/dev/null 2>&1
source ~/.zshrc >/dev/null 2>&1
export PATH="$PATH:/opt/homebrew/bin:/usr/local/bin"
[ -d node_modules ] || npm install
npm run build || { echo "the build failed, see above"; exit 1; }
npm run watch &
trap 'kill %1 2>/dev/null' EXIT HUP INT TERM
(sleep 1; open http://localhost:8090) &
npm run serve
