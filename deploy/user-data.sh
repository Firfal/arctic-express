#!/bin/bash
# First-boot setup of the instance (EC2 user data, runs once as root).
# provision.sh replaces __SITE_HOST__ and __ACME_EMAIL__ before launch.
# Log on the instance: /var/log/cloud-init-output.log
set -euxo pipefail
export DEBIAN_FRONTEND=noninteractive

SITE_HOST="__SITE_HOST__"
ACME_EMAIL="__ACME_EMAIL__"

# Nothing may restart or upgrade packages in the middle of a demo.
systemctl disable --now unattended-upgrades.service apt-daily.timer apt-daily-upgrade.timer || true

# 2 GB of swap so that `next build` on the instance cannot run out of memory.
if [ ! -f /swapfile ]; then
  fallocate -l 2G /swapfile
  chmod 600 /swapfile
  mkswap /swapfile
  swapon /swapfile
  echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

# Wait for the package lock instead of failing if a boot-time job holds it.
apt_get() { apt-get -o DPkg::Lock::Timeout=300 "$@"; }

apt_get update
# build-essential and python3: only used if better-sqlite3 has no prebuilt
# binary for this Node version and has to compile. sqlite3: database backups.
apt_get install -y ca-certificates curl gnupg build-essential python3 sqlite3 \
  debian-keyring debian-archive-keyring apt-transport-https

# Node.js 22 (NodeSource packages).
curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
apt_get install -y nodejs

# Caddy (official packages): reverse proxy that gets and renews the TLS
# certificate by itself.
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' |
  gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' \
  > /etc/apt/sources.list.d/caddy-stable.list
chmod o+r /usr/share/keyrings/caddy-stable-archive-keyring.gpg /etc/apt/sources.list.d/caddy-stable.list
apt_get update
apt_get install -y caddy

# The app runs as its own user, with no shell and no sudo.
id arctic >/dev/null 2>&1 ||
  useradd --system --create-home --home-dir /home/arctic --shell /usr/sbin/nologin arctic

# Releases live in /opt, the database in /var/lib: a deploy never touches it.
install -d -o arctic -g arctic /opt/arctic-express /opt/arctic-express/releases
install -d -o arctic -g arctic -m 750 /var/lib/arctic-express /var/lib/arctic-express/backups
install -d -o root -g root -m 755 /etc/arctic-express
[ -f /etc/arctic-express/env ] || install -o root -g root -m 600 /dev/null /etc/arctic-express/env

cat > /etc/systemd/system/arctic-express.service <<'UNIT'
[Unit]
Description=Arctic Express (Next.js, one process: the negotiation state is in memory)
After=network-online.target
Wants=network-online.target
StartLimitIntervalSec=0

[Service]
User=arctic
Group=arctic
WorkingDirectory=/opt/arctic-express/current
# Secrets pushed by deploy/push-env.sh. Root-only file, read by systemd.
EnvironmentFile=-/etc/arctic-express/env
Environment=NODE_ENV=production
Environment=NEXT_TELEMETRY_DISABLED=1
Environment=DATABASE_PATH=/var/lib/arctic-express/arctic-express.db
# Listens on localhost only: the world reaches it through Caddy.
ExecStart=/opt/arctic-express/current/node_modules/.bin/next start -H 127.0.0.1 -p 3000
Restart=always
RestartSec=2
NoNewPrivileges=true

[Install]
WantedBy=multi-user.target
UNIT

{
  if [ -n "$ACME_EMAIL" ]; then
    printf '{\n\temail %s\n}\n\n' "$ACME_EMAIL"
  fi
  cat <<CADDY
$SITE_HOST {
	reverse_proxy 127.0.0.1:3000 {
		# Streamed answers (negotiation, MCP) go out as they are produced.
		flush_interval -1
	}
}
CADDY
} > /etc/caddy/Caddyfile

systemctl daemon-reload
# Enabled now, started by the first deploy (there is no release yet).
systemctl enable arctic-express.service
systemctl enable caddy
systemctl restart caddy

touch /var/lib/arctic-express/.bootstrapped
