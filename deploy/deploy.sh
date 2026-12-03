#!/usr/bin/env bash
# Builds a git ref on the instance and switches the site to it.
#
#   deploy/deploy.sh              # origin/main, freshly fetched
#   deploy/deploy.sh HEAD         # what is checked out here (committed files only)
#   YES=1 deploy/deploy.sh        # no confirmation question
#
# The old release keeps serving during the build. The switch restarts the one
# app process: negotiations in progress are lost. Never deploy during a demo.
# If the new release fails its health check, the previous one is put back.

# shellcheck source=deploy/lib.sh
. "$(dirname "$0")/lib.sh"

need git
need ssh
need curl
ref="${1:-origin/main}"

case "$ref" in
  origin/*) git -C "$REPO_ROOT" fetch --quiet origin ;;
esac
sha="$(git -C "$REPO_ROOT" rev-parse --short "$ref^{commit}")" || die "unknown git ref: $ref"
release="$(date -u +%Y%m%d-%H%M%S)-$sha"

log "deploying $ref ($sha) to $(site_url) as release $release"
git -C "$REPO_ROOT" log -1 --format='    %h %s (%cr)' "$ref" >&2
confirm "The switch restarts the app and drops negotiations in progress. Continue?"

log "uploading the source"
git -C "$REPO_ROOT" archive --format=tar.gz "$ref" |
  ssh_run "sudo -u arctic mkdir -p '$APP_DIR/releases/$release' && sudo -u arctic tar -xzf - -C '$APP_DIR/releases/$release'"

log "building on the instance (1 to 3 minutes)"
ssh_run "sudo bash -s -- '$release'" < "$DEPLOY_DIR/remote-release.sh" ||
  die "the release did not go live. The site is on the previous release if there was one. Logs: deploy/ctl.sh logs"

public_health 30 ||
  die "the app is healthy on the instance but $(site_url)/api/health does not answer: look at deploy/ctl.sh logs caddy"
log "live: $(site_url)  (way back: deploy/ctl.sh rollback)"
