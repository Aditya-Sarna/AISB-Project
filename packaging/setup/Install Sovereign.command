#!/bin/sh
# Sets up Sovereign in every AI app on this computer. Runs only the files in this folder. If Node.js is missing, it
# gets the official one from nodejs.org, checks it, and keeps it in ~/.sovereign/node, for Sovereign only.
cd "$(dirname "$0")" || exit 1
NODE_VERSION=26.15.1
OWN="${SOVEREIGN_DIR:-$HOME/.sovereign}/node"
PATH="$PATH:/opt/homebrew/bin:/usr/local/bin:$HOME/.volta/bin:$HOME/miniconda3/bin:$HOME/anaconda3/bin"
for d in "$HOME"/.nvm/versions/node/*/bin; do [ -d "$d" ] && PATH="$PATH:$d"; done
works() { [ -n "$1" ] && [ "$("$1" -p 'Number(process.versions.node.split(".")[0]) >= 18' 2>/dev/null)" = "true" ]; }
get_node() {
  case "$(uname -s)-$(uname -m)" in
    Darwin-arm64) p=darwin-arm64 want=61736b6519adcc3142aba5a7cffe0763cd750f96b58a27ea4c95f109d9fe6515 ;;
    Darwin-x86_64) p=darwin-x64 want=e03baed9ebdf74d98987bff133984d3546458ace517fe6669c6e995ff0c61a32 ;;
    Linux-aarch64) p=linux-arm64 want=445cbe20f8dd106dabd470c81bcb0f7758684dac81dc2b68dffcb8af6de927b5 ;;
    Linux-x86_64) p=linux-x64 want=1866b4e5a0116e006cdffd40c32980429760613406df18fa5e8900efd0a662cd ;;
    *) return 1 ;;
  esac
  echo "Getting Node.js, which Sovereign runs on. This takes a minute."
  t="$(mktemp -d)" || return 1
  n="node-v$NODE_VERSION-$p"
  curl -fsSL "https://nodejs.org/dist/v$NODE_VERSION/$n.tar.gz" -o "$t/n.tar.gz" || { rm -rf "$t"; return 1; }
  if command -v shasum >/dev/null 2>&1; then sum="$(shasum -a 256 "$t/n.tar.gz")"; else sum="$(sha256sum "$t/n.tar.gz")"; fi
  [ "${sum%% *}" = "$want" ] || { echo "The Node.js download is damaged, so it wasn't used."; rm -rf "$t"; return 1; }
  mkdir -p "$OWN/bin" && chmod 700 "$(dirname "$OWN")" && tar -xzf "$t/n.tar.gz" -C "$t" "$n/bin/node" "$n/LICENSE" && mv -f "$t/$n/bin/node" "$OWN/bin/node" && mv -f "$t/$n/LICENSE" "$OWN/LICENSE"
  ok=$?
  rm -rf "$t"
  return $ok
}
NODE="$(command -v node)"
works "$NODE" || NODE="$OWN/bin/node"
works "$NODE" || get_node
if ! works "$NODE"; then
  echo "Sovereign needs Node.js 18 or later, and it couldn't be added automatically. Install it from https://nodejs.org, then try again."
  exit 1
fi
"$NODE" app/bin/sovereign.js setup --open "$@"
code=$?
[ $code -eq 0 ] && [ -z "${SOVEREIGN_ONE_COMMAND:-}" ] && printf '\nDone. You can delete this folder.\n'
exit $code
