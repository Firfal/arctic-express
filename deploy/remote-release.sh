#!/usr/bin/env bash
# Runs ON the instance as root, sent over SSH by deploy.sh. Builds the release
# that deploy.sh uploaded, switches to it, checks health, and goes back to the
# previous release by itself if the new one does not answer.
#   remote-release.sh <release-name>
set -euo pipefail

release="$1"
base="${ARCTIC_BASE:-/opt/arctic-express}"
data="${ARCTIC_DATA:-/var/lib/arctic-express}"
dir="$base/releases/$release"
db="$data/arctic-express.db"

[ -d "$dir" ] || {
  echo "release folder $dir is missing" >&2
  exit 1
}

# The build gets a throwaway database path: building new code must never open
# or migrate the live database while the old release is still serving.
as_app() { sudo -u arctic -H env NEXT_TELEMETRY_DISABLED=1 DATABASE_PATH="$dir/.build-db/build.db" "$@"; }

health() {
  for _ in $(seq 1 30); do
    if curl -fsS --max-time 3 http://127.0.0.1:3000/api/health 2>/dev/null | grep -q '"ok":true'; then return 0; fi
    sleep 1
  done
  return 1
}

cd "$dir"
echo "==> installing dependencies"
as_app npm ci --no-audit --no-fund
echo "==> building"
as_app npm run build
rm -rf "$dir/.build-db"

# Snapshot of the database before the new code touches it. A rollback brings
# the code back, not the data: this file is the way back for the data.
if [ -f "$db" ]; then
  sudo -u arctic sqlite3 "$db" ".backup '$data/backups/before-$release.db'"
  echo "==> database snapshot: $data/backups/before-$release.db"
fi

previous=""
if [ -L "$base/current" ]; then
  previous="$(readlink "$base/current")"
  ln -sfn "$previous" "$base/previous"
fi
ln -sfn "$dir" "$base/current"
echo "==> switching to $release (was: ${previous:-nothing})"
systemctl restart arctic-express

if health; then
  echo "==> healthy: $(curl -fsS http://127.0.0.1:3000/api/health)"
else
  echo "!! the new release does not answer /api/health. Last log lines:" >&2
  journalctl -u arctic-express -n 40 --no-pager >&2 || true
  if [ -n "$previous" ]; then
    ln -sfn "$previous" "$base/current"
    systemctl restart arctic-express
    if health; then
      echo "!! rolled back to $previous, which is healthy" >&2
    else
      echo "!! rolled back to $previous, which does NOT answer either" >&2
    fi
  fi
  exit 1
fi

# Keep the three newest releases, and always the current and the previous one.
keep_current="$(readlink "$base/current")"
keep_previous="$(readlink "$base/previous" 2>/dev/null || true)"
find "$base/releases" -mindepth 1 -maxdepth 1 -type d | sort -r | tail -n +4 | while read -r old; do
  if [ "$old" != "$keep_current" ] && [ "$old" != "$keep_previous" ]; then rm -rf "$old"; fi
done
