#!/usr/bin/env bash
# Deletes everything provision.sh created, found by the tag Stack=$STACK:
# instance and disk, Elastic IP, security group, key pair, then the local
# state. The database on the instance is destroyed with it; a last snapshot is
# downloaded first when the instance answers.
#
#   AWS_PROFILE=<profile> deploy/teardown.sh
#   FORCE=1 deploy/teardown.sh     # no question

# shellcheck source=deploy/lib.sh
. "$(dirname "$0")/lib.sh"

aws_ready

left_addresses() { aws ec2 describe-addresses --filters "$(tag_filter)" --query 'Addresses[].AllocationId' --output text; }
left_groups() { aws ec2 describe-security-groups --filters "$(tag_filter)" --query 'SecurityGroups[].GroupId' --output text; }

instances="$(find_instance)"
allocs="$(left_addresses)"
sgs="$(left_groups)"
keys="$(aws ec2 describe-key-pairs --filters "$(tag_filter)" --query 'KeyPairs[].KeyName' --output text)"

cat >&2 <<PLAN
About to delete in $AWS_REGION:
  instances        ${instances:-none}
  Elastic IPs      ${allocs:-none}
  security groups  ${sgs:-none}
  key pairs        ${keys:-none}
The site goes offline and its database is destroyed.
PLAN
if [ "${FORCE:-}" != "1" ]; then
  printf 'Type the stack name (%s) to confirm: ' "$STACK" >&2
  read -r answer
  [ "$answer" = "$STACK" ] || die "aborted, nothing was deleted"
fi

if exists "$instances" && [ -s "$HOST_FILE" ] && [ -s "$KEY_FILE" ]; then
  log "downloading a last database snapshot"
  "$DEPLOY_DIR/ctl.sh" backup || warn "no snapshot taken (instance unreachable or no database yet)"
fi

if exists "$instances"; then
  # shellcheck disable=SC2086 # a list of ids, split on purpose
  aws ec2 terminate-instances --instance-ids $instances >/dev/null
  log "terminating $instances (about a minute)"
  # shellcheck disable=SC2086
  aws ec2 wait instance-terminated --instance-ids $instances
fi
for alloc in $allocs; do
  aws ec2 release-address --allocation-id "$alloc"
  log "released Elastic IP $alloc"
done
for sg in $sgs; do
  deleted=""
  for _ in 1 2 3 4 5 6; do
    if aws ec2 delete-security-group --group-id "$sg" >/dev/null 2>&1; then
      deleted=1
      break
    fi
    sleep 5
  done
  [ -n "$deleted" ] || die "could not delete security group $sg (still in use?). Run this script again in a minute"
  log "deleted security group $sg"
done
for key in $keys; do
  aws ec2 delete-key-pair --key-name "$key" >/dev/null
  log "deleted key pair $key"
done

rm -f "$KEY_FILE" "$HOST_FILE" "$KNOWN_HOSTS" "$STATE_DIR/user-data.rendered.sh"

left="$(find_instance) $(left_addresses) $(left_groups)"
if [ -n "$(printf '%s' "$left" | tr -d '[:space:]')" ]; then
  die "still present with tag $TAG_KEY=$STACK: $left"
fi
log "nothing left with tag $TAG_KEY=$STACK in $AWS_REGION. Database snapshots, if any, are in $STATE_DIR/backups"
