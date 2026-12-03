#!/usr/bin/env bash
# Shared settings and helpers for the deploy scripts. Sourced, never run.
# Works with the bash 3.2 that ships with macOS.
# shellcheck shell=bash
# shellcheck disable=SC2034 # the variables below are used by the scripts that source this file

set -euo pipefail

DEPLOY_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$DEPLOY_DIR/.." && pwd)"
STATE_DIR="$DEPLOY_DIR/.state" # git-ignored: SSH key, host address, known_hosts

# Everything the stack creates carries the tag Stack=$STACK. Teardown deletes
# what carries that tag and nothing else.
STACK="${STACK:-arctic-express-demo}"
TAG_KEY="Stack"

export AWS_REGION="${AWS_REGION:-eu-north-1}"
export AWS_DEFAULT_REGION="$AWS_REGION"
export AWS_PAGER=""

INSTANCE_TYPE="${INSTANCE_TYPE:-m7i-flex.large}" # free-plan eligible; t3.medium is refused on a free-plan account
KEY_FILE="$STATE_DIR/$STACK.pem"
HOST_FILE="$STATE_DIR/$STACK.host"
KNOWN_HOSTS="$STATE_DIR/$STACK.known_hosts"
SSH_USER="ubuntu"

# Paths on the instance (the same values are written in user-data.sh and
# remote-release.sh).
APP_DIR="/opt/arctic-express"
DATA_DIR="/var/lib/arctic-express"
DB_PATH="$DATA_DIR/arctic-express.db"
ENV_PATH="/etc/arctic-express/env"
SERVICE="arctic-express"

log() { printf '\033[1m==>\033[0m %s\n' "$*" >&2; }
warn() { printf '\033[33mwarning:\033[0m %s\n' "$*" >&2; }
die() {
  printf '\033[31merror:\033[0m %s\n' "$*" >&2
  exit 1
}
need() { command -v "$1" >/dev/null 2>&1 || die "'$1' is not installed"; }

confirm() { # confirm "question"; YES=1 skips it
  [ "${YES:-}" = "1" ] && return 0
  local answer
  printf '%s [y/N] ' "$1" >&2
  read -r answer
  [ "$answer" = "y" ] || [ "$answer" = "Y" ] || die "aborted"
}

# Checks that the AWS CLI is signed in and shows where we are about to work.
aws_ready() {
  need aws
  local account
  account="$(aws sts get-caller-identity --query Account --output text 2>/dev/null)" ||
    die "the AWS CLI has no valid credentials. Set AWS_PROFILE (or run 'aws configure'), see deploy/README.md"
  log "AWS account $account, region $AWS_REGION, stack tag $TAG_KEY=$STACK"
}

tag_filter() { printf 'Name=tag:%s,Values=%s' "$TAG_KEY" "$STACK"; }
tag_spec() { printf 'ResourceType=%s,Tags=[{Key=%s,Value=%s},{Key=Name,Value=%s}]' "$1" "$TAG_KEY" "$STACK" "$STACK"; }

# Each prints nothing or "None" when the resource does not exist: test with `exists`.
find_instance() {
  aws ec2 describe-instances \
    --filters "$(tag_filter)" "Name=instance-state-name,Values=pending,running,stopping,stopped" \
    --query 'Reservations[].Instances[].InstanceId' --output text
}
find_eip_alloc() {
  aws ec2 describe-addresses --filters "$(tag_filter)" --query 'Addresses[0].AllocationId' --output text
}
find_eip_ip() {
  aws ec2 describe-addresses --filters "$(tag_filter)" --query 'Addresses[0].PublicIp' --output text
}
find_sg() {
  aws ec2 describe-security-groups --filters "$(tag_filter)" --query 'SecurityGroups[0].GroupId' --output text
}
exists() { [ -n "$1" ] && [ "$1" != "None" ]; }

# The public address, read from the local state file written by provision.sh,
# so that deploy, logs and rollback need the SSH key but no AWS credentials.
host_ip() {
  [ -s "$HOST_FILE" ] || die "no host recorded in $HOST_FILE: run deploy/provision.sh first"
  cat "$HOST_FILE"
}
# 13.48.1.2 -> 13-48-1-2.sslip.io, a public DNS name that resolves to that IP.
site_host() {
  local ip
  ip="$(host_ip)"
  printf '%s.sslip.io' "$(printf '%s' "$ip" | tr . -)"
}
site_url() { printf 'https://%s' "$(site_host)"; }

ssh_run() {
  [ -s "$KEY_FILE" ] || die "SSH key $KEY_FILE is missing (it is created by deploy/provision.sh)"
  ssh -i "$KEY_FILE" -o IdentitiesOnly=yes -o StrictHostKeyChecking=accept-new \
    -o UserKnownHostsFile="$KNOWN_HOSTS" -o ConnectTimeout=10 -o ServerAliveInterval=15 \
    -o LogLevel=ERROR "$SSH_USER@$(host_ip)" "$@"
}

# public_health <tries>: waits until the public URL answers /api/health with ok:true.
public_health() {
  local url body
  url="$(site_url)/api/health"
  for _ in $(seq 1 "${1:-30}"); do
    if body="$(curl -fsS --max-time 5 "$url" 2>/dev/null)" && printf '%s' "$body" | grep -q '"ok":true'; then
      log "healthy: $url -> $body"
      return 0
    fi
    sleep 2
  done
  return 1
}
