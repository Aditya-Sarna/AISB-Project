#!/bin/sh
# Sets up Sovereign in every AI app on this computer. Runs only the files in this folder.
cd "$(dirname "$0")" || exit 1
PATH="$PATH:/opt/homebrew/bin:/usr/local/bin:$HOME/.volta/bin:$HOME/miniconda3/bin:$HOME/anaconda3/bin"
for d in "$HOME"/.nvm/versions/node/*/bin; do [ -d "$d" ] && PATH="$PATH:$d"; done
NODE="$(command -v node)"
if [ -z "$NODE" ] || [ "$("$NODE" -p 'process.versions.node.split(".")[0] >= 18')" != "true" ]; then
  echo "Sovereign needs Node.js 18 or later. Install it from https://nodejs.org, then open this file again."
  exit 1
fi
"$NODE" app/bin/sovereign.js setup --open "$@"
code=$?
[ $code -eq 0 ] && printf '\nDone. You can delete this folder.\n'
exit $code
