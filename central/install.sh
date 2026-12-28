#!/usr/bin/env bash
# Sets up the study server on a Debian or Ubuntu computer that has its own address on the internet. As root:
#   sudo bash central/install.sh my-study.example.org
# Running it again updates the program and Node; the data and the passwords stay.
set -euo pipefail
HOST=${1:-}
R=${TEST_ROOT:-}   # only for tests: everything goes under this folder
APP=$R/opt/sovereign-study ENV=$R/etc/sovereign-study.env DATA=$R/var/lib/sovereign-study WHO=sovereign-study
FROM=$(cd "$(dirname "$0")/.." && pwd)
if ! printf '%s' "$HOST" | grep -Eq '^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$'; then echo "Say which address: sudo bash central/install.sh my-study.example.org"; exit 1; fi
if [ "$(id -u)" != 0 ]; then echo "Run this with sudo."; exit 1; fi
case $(uname -m) in x86_64) ARCH=x64 ;; aarch64|arm64) ARCH=arm64 ;; *) echo "This kind of computer isn't supported."; exit 1 ;; esac
say() { printf '\n%s\n' "$*"; }

say "1/5 System packages (https, security updates)"
export DEBIAN_FRONTEND=noninteractive
apt-get -qq update
apt-get -qq install -y caddy curl ca-certificates openssl unattended-upgrades >/dev/null
printf 'APT::Periodic::Update-Package-Lists "1";\nAPT::Periodic::Unattended-Upgrade "1";\n' > "$R/etc/apt/apt.conf.d/20auto-upgrades"
if [ ! -e "$R/swapfile" ] && [ -z "$(swapon --noheadings --show 2>/dev/null)" ]; then # the free server has 1 GB of memory
  fallocate -l 1G "$R/swapfile"; chmod 600 "$R/swapfile"; mkswap "$R/swapfile" >/dev/null; swapon "$R/swapfile"
  echo "/swapfile none swap sw 0 0" >> "$R/etc/fstab"
fi

say "2/5 Node"
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
curl -fsSL --retry 3 https://nodejs.org/dist/latest-v24.x/SHASUMS256.txt -o "$TMP/sums"
FILE=$(grep -Eo "node-v24[0-9.]+-linux-$ARCH\.tar\.gz" "$TMP/sums" | head -n 1)
if [ -z "$FILE" ]; then echo "Node wasn't found at nodejs.org."; exit 1; fi
if [ "$(cat "$APP/node/which" 2>/dev/null)" != "$FILE" ]; then
  curl -fsSL --retry 3 "https://nodejs.org/dist/latest-v24.x/$FILE" -o "$TMP/$FILE"
  (cd "$TMP" && grep "  $FILE\$" sums | sha256sum -c - >/dev/null) || { echo "The download of Node is damaged. Run this again."; exit 1; }
  mkdir -p "$APP/node.new"; tar -xzf "$TMP/$FILE" -C "$APP/node.new" --strip-components=1
  echo "$FILE" > "$APP/node.new/which"
  rm -rf "$APP/node"; mv "$APP/node.new" "$APP/node"
fi

say "3/5 The study server"
id "$WHO" >/dev/null 2>&1 || useradd --system --home-dir /nonexistent --shell /usr/sbin/nologin "$WHO"
rm -rf "$APP/app.new"; mkdir -p "$APP/app.new/central" "$DATA"
cp -R "$FROM/servers" "$APP/app.new/servers"; cp "$FROM"/central/*.js "$APP/app.new/central/"
chown -R root:root "$APP"; chmod -R go-w "$APP"; chmod -R a+rX "$APP"
chown "$WHO:$WHO" "$DATA"; chmod 700 "$DATA"
NEW=
if [ ! -e "$ENV" ]; then
  if [ -e "$DATA/study.db" ]; then echo "There is study data, but its passwords ($ENV) are gone. Put that file back first: without its DATA_KEY the data can't be read."; exit 1; fi
  NEW=1
  (umask 077; cat > "$ENV" <<END
ADMIN_KEY=$(openssl rand -hex 16)
SIGNUP_KEY=study-$(openssl rand -hex 5)
DATA_KEY=$(openssl rand -hex 32)
DATA_DIR=/var/lib/sovereign-study
HOST=127.0.0.1
PORT=8787
TRUST_PROXY=1
END
  )
fi
cat > "$R/etc/systemd/system/sovereign-study.service" <<END
[Unit]
Description=Sovereign study server
After=network.target
[Service]
User=$WHO
EnvironmentFile=/etc/sovereign-study.env
Environment=NODE_ENV=production
ExecStart=/opt/sovereign-study/node/bin/node --disable-warning=ExperimentalWarning /opt/sovereign-study/app/central/server.js
Restart=always
RestartSec=3
UMask=0077
StateDirectory=sovereign-study
StateDirectoryMode=0700
NoNewPrivileges=yes
ProtectSystem=strict
ProtectHome=yes
PrivateTmp=yes
PrivateDevices=yes
ProtectKernelTunables=yes
ProtectControlGroups=yes
CapabilityBoundingSet=
[Install]
WantedBy=multi-user.target
END
systemctl stop sovereign-study 2>/dev/null || true
rm -rf "$APP/app"; mv "$APP/app.new" "$APP/app"
systemctl daemon-reload; systemctl enable --quiet sovereign-study; systemctl restart sovereign-study

say "4/5 https"
cat > "$R/etc/caddy/Caddyfile" <<END
$HOST {
	reverse_proxy 127.0.0.1:8787
}
END
systemctl enable --quiet caddy; systemctl restart caddy

say "5/5 Checking"
OK=
for _ in $(seq 1 45); do if [ "$(curl -fsS --max-time 5 "https://$HOST/health" 2>/dev/null)" = ok ]; then OK=1; break; fi; sleep 2; done
if [ -n "$NEW" ]; then
  say "SAVE THESE THREE NOW, in a password manager. Don't send ADMIN_KEY or DATA_KEY to participants."
  grep -E '^(ADMIN_KEY|SIGNUP_KEY|DATA_KEY)=' "$ENV"
  echo "ADMIN_KEY: the researchers' password. SIGNUP_KEY: what participants need to sign up."
  echo "DATA_KEY: without it, the prompts can never be read again, not even from a backup."
fi
if [ -z "$OK" ]; then
  say "The server is installed, but https://$HOST doesn't answer yet. Wait five minutes and open it. If it still doesn't work:"
  echo "  sudo journalctl -u sovereign-study -u caddy -n 40"; exit 1
fi
say "It works. Researchers: https://$HOST/admin   Participants: https://$HOST/signup"
