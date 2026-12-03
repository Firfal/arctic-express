#!/usr/bin/env bash
# Sends the variables of a local .env file to the instance, then restarts the
# app so that it reads them. Values never appear on screen, in the process
# list or in the shell history: the lines go through the SSH connection's
# standard input into a root-only file (/etc/arctic-express/env).
#
#   deploy/push-env.sh                 # uses .env at the repo root
#   deploy/push-env.sh path/to/file
#   NO_RESTART=1 deploy/push-env.sh    # write the file, restart later
#
# Only plain KEY=value lines are sent. Comments and blank lines are dropped,
# and so are the variables the host decides itself (DATABASE_PATH, NODE_ENV,
# PORT, HOSTNAME). Do not put a comment after a value on the same line.

# shellcheck source=deploy/lib.sh
. "$(dirname "$0")/lib.sh"

env_file="${1:-$REPO_ROOT/.env}"
[ -f "$env_file" ] || die "$env_file does not exist"

keep='^[A-Za-z_][A-Za-z0-9_]*='
drop='^(DATABASE_PATH|NODE_ENV|PORT|HOSTNAME)='
lines() { grep -E "$keep" "$env_file" | grep -vE "$drop" || true; }

count="$(lines | wc -l | tr -d '[:space:]')"
[ "$count" -gt 0 ] || die "no KEY=value line found in $env_file"

log "sending $count variables to $(host_ip) (names only, values are not shown):"
lines | while IFS='=' read -r name value; do
  if [ -n "$value" ]; then printf '    %s\n' "$name" >&2; else printf '    %s (empty)\n' "$name" >&2; fi
done

lines | ssh_run "sudo sh -c 'umask 077 && cat > $ENV_PATH.new && mv $ENV_PATH.new $ENV_PATH'"
log "written to $ENV_PATH on the host (root only, mode 600)"

if [ "${NO_RESTART:-}" = "1" ]; then
  log "not restarted: the app reads the new values at its next restart (deploy/ctl.sh restart)"
  exit 0
fi
if ssh_run "test -L $APP_DIR/current"; then
  confirm "Restart the app now to load the variables? Negotiations in progress are lost."
  ssh_run "sudo systemctl restart $SERVICE"
  public_health 20 || die "the app does not answer after the restart: deploy/ctl.sh logs"
else
  log "no release yet: the first deploy/deploy.sh will start the app with these variables"
fi
