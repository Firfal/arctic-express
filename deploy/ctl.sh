#!/usr/bin/env bash
# Day-to-day commands on the running instance. Needs the SSH key in
# deploy/.state, no AWS credentials.
#
#   deploy/ctl.sh url          the public URL and the Creem webhook URL
#   deploy/ctl.sh status       service state, current and previous release, health
#   deploy/ctl.sh logs [caddy] follow the app log (or the proxy log), Ctrl-C to stop
#   deploy/ctl.sh seed         add the demo store and products if missing
#   deploy/ctl.sh rollback     switch back to the previous release (code only)
#   deploy/ctl.sh restart      restart the app (drops negotiations in progress)
#   deploy/ctl.sh backup       copy a snapshot of the database to deploy/.state/backups
#   deploy/ctl.sh ssh          open a shell on the instance

# shellcheck source=deploy/lib.sh
. "$(dirname "$0")/lib.sh"

cmd="${1:-}"
case "$cmd" in
  url)
    printf 'Site           %s\nHealth         %s/api/health\nCreem webhook  %s/api/creem/webhook\n' \
      "$(site_url)" "$(site_url)" "$(site_url)"
    ;;
  status)
    ssh_run "printf 'service   '; systemctl is-active $SERVICE || true
      printf 'proxy     '; systemctl is-active caddy || true
      printf 'current   '; readlink $APP_DIR/current || echo none
      printf 'previous  '; readlink $APP_DIR/previous || echo none
      printf 'health    '; curl -fsS --max-time 3 http://127.0.0.1:3000/api/health || printf 'no answer'; echo
      printf 'disk      '; df -h / | awk 'NR==2 {print \$4 \" free\"}'"
    public_health 1 || warn "$(site_url)/api/health does not answer from here"
    ;;
  logs)
    unit="$SERVICE"
    [ "${2:-}" = "caddy" ] && unit="caddy"
    ssh_run "sudo journalctl -u $unit -n 100 -f --no-pager"
    ;;
  seed)
    ssh_run "test -L $APP_DIR/current" || die "nothing deployed yet: run deploy/deploy.sh first"
    # db:seed only adds what is missing. Never run db:reset here: it deletes the database.
    ssh_run "cd $APP_DIR/current && sudo -u arctic -H env DATABASE_PATH=$DB_PATH npm run --silent db:seed"
    public_health 5 || warn "seeded, but the public health check does not answer"
    ;;
  rollback)
    ssh_run "sudo bash -s" <<REMOTE
set -euo pipefail
[ -L $APP_DIR/previous ] || { echo "there is no previous release to go back to" >&2; exit 1; }
now="\$(readlink $APP_DIR/current)"
back="\$(readlink $APP_DIR/previous)"
[ -d "\$back" ] || { echo "previous release \$back is gone" >&2; exit 1; }
ln -sfn "\$back" $APP_DIR/current
ln -sfn "\$now" $APP_DIR/previous
systemctl restart $SERVICE
echo "switched from \$now to \$back"
REMOTE
    public_health 20 || die "rolled back, but the app does not answer: deploy/ctl.sh logs"
    log "the code is back on the previous release. The database was not changed; snapshots are in $DATA_DIR/backups on the instance"
    ;;
  restart)
    confirm "Restart the app? Negotiations in progress are lost."
    ssh_run "sudo systemctl restart $SERVICE"
    public_health 20 || die "the app does not answer after the restart: deploy/ctl.sh logs"
    ;;
  backup)
    mkdir -p "$STATE_DIR/backups"
    out="$STATE_DIR/backups/arctic-express-$(date -u +%Y%m%d-%H%M%S).db"
    ssh_run "test -f $DB_PATH" || die "there is no database on the instance yet"
    ssh_run "sudo -u arctic sqlite3 $DB_PATH \".backup '$DATA_DIR/backups/download.db'\" && sudo cat $DATA_DIR/backups/download.db" > "$out"
    [ -s "$out" ] || die "the backup came back empty"
    log "database snapshot saved to $out"
    ;;
  ssh)
    ssh_run
    ;;
  *)
    sed -n '2,13p' "$0" | sed 's/^# \{0,1\}//' >&2
    exit 2
    ;;
esac
