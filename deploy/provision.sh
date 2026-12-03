#!/usr/bin/env bash
# Creates (or completes) the hosting stack: security group, SSH key pair,
# Elastic IP, one EC2 instance. Safe to run again: every step looks for what
# already exists first. Running it again also re-points the SSH rule at your
# current public IP (useful when you change network).
#
#   AWS_PROFILE=<profile> deploy/provision.sh
#
# Optional: AWS_REGION (eu-north-1), INSTANCE_TYPE (t3.medium), STACK
# (arctic-express-demo), SSH_CIDR (your public IP/32), ACME_EMAIL (none).

# shellcheck source=deploy/lib.sh
. "$(dirname "$0")/lib.sh"

need ssh
need curl
aws_ready
mkdir -p "$STATE_DIR"
chmod 700 "$STATE_DIR"

# --- network -----------------------------------------------------------------
vpc="$(aws ec2 describe-vpcs --filters Name=is-default,Values=true --query 'Vpcs[0].VpcId' --output text)"
exists "$vpc" || die "no default VPC in $AWS_REGION. Create one with: aws ec2 create-default-vpc"

sg="$(find_sg)"
if exists "$sg"; then
  log "security group $sg already exists"
else
  sg="$(aws ec2 create-security-group --group-name "$STACK" --vpc-id "$vpc" \
    --description "Arctic Express demo: web from anywhere, SSH from the deployer only" \
    --tag-specifications "$(tag_spec security-group)" --query GroupId --output text)"
  log "created security group $sg"
fi

allow() { # allow <port> <cidr>; quietly accepts a rule that is already there
  local out
  if ! out="$(aws ec2 authorize-security-group-ingress --group-id "$sg" --protocol tcp --port "$1" --cidr "$2" 2>&1)"; then
    case "$out" in
      *InvalidPermission.Duplicate*) ;;
      *) die "$out" ;;
    esac
  fi
}
allow 80 0.0.0.0/0  # certificate challenge, redirect to HTTPS
allow 443 0.0.0.0/0 # the site and the Creem webhook

ssh_cidr="${SSH_CIDR:-}"
if [ -z "$ssh_cidr" ]; then
  my_ip="$(curl -fsS --max-time 10 https://checkip.amazonaws.com | tr -d '[:space:]')" ||
    die "could not find your public IP; set SSH_CIDR=x.x.x.x/32"
  ssh_cidr="$my_ip/32"
fi
# SSH is open to one address only: remove SSH rules for any other address.
stale="$(aws ec2 describe-security-group-rules --filters "Name=group-id,Values=$sg" \
  --query "SecurityGroupRules[?IsEgress==\`false\` && FromPort==\`22\` && CidrIpv4!='$ssh_cidr'].SecurityGroupRuleId" \
  --output text)"
if exists "$stale"; then
  # shellcheck disable=SC2086 # a list of rule ids, split on purpose
  aws ec2 revoke-security-group-ingress --group-id "$sg" --security-group-rule-ids $stale >/dev/null
fi
allow 22 "$ssh_cidr"
log "SSH allowed from $ssh_cidr only; 80 and 443 open to the world"

# --- SSH key -----------------------------------------------------------------
key_in_aws="$(aws ec2 describe-key-pairs --filters "Name=key-name,Values=$STACK" --query 'KeyPairs[0].KeyName' --output text)"
if exists "$key_in_aws"; then
  [ -s "$KEY_FILE" ] || die "key pair '$STACK' exists in AWS but $KEY_FILE is missing on this machine. Get the file from the teammate who provisioned, or run deploy/teardown.sh and start again"
  log "key pair $STACK already exists"
else
  rm -f "$KEY_FILE"
  (umask 077 && aws ec2 create-key-pair --key-name "$STACK" --key-type ed25519 --key-format pem \
    --tag-specifications "$(tag_spec key-pair)" --query KeyMaterial --output text > "$KEY_FILE")
  log "created key pair $STACK, private key saved in $KEY_FILE (git-ignored)"
fi

# --- fixed public address ----------------------------------------------------
alloc="$(find_eip_alloc)"
if exists "$alloc"; then
  log "Elastic IP $alloc already exists"
else
  alloc="$(aws ec2 allocate-address --domain vpc --tag-specifications "$(tag_spec elastic-ip)" \
    --query AllocationId --output text)"
  log "allocated Elastic IP $alloc"
fi
ip="$(find_eip_ip)"
exists "$ip" || die "could not read the Elastic IP address"
printf '%s\n' "$ip" > "$HOST_FILE"
host="$(site_host)"

# --- instance ----------------------------------------------------------------
instance="$(find_instance)"
case "$instance" in
  *[[:space:]]*) die "more than one instance carries $TAG_KEY=$STACK: $instance. Run deploy/teardown.sh" ;;
esac
if exists "$instance"; then
  log "instance $instance already exists"
else
  ami="$(aws ec2 describe-images --owners 099720109477 \
    --filters 'Name=name,Values=ubuntu/images/hvm-ssd-gp3/ubuntu-noble-24.04-amd64-server-*' Name=state,Values=available \
    --query 'sort_by(Images,&CreationDate)[-1].ImageId' --output text)"
  exists "$ami" || die "no Ubuntu 24.04 image found in $AWS_REGION"
  user_data="$STATE_DIR/user-data.rendered.sh"
  sed -e "s/__SITE_HOST__/$host/" -e "s/__ACME_EMAIL__/${ACME_EMAIL:-}/" "$DEPLOY_DIR/user-data.sh" > "$user_data"
  instance="$(aws ec2 run-instances --image-id "$ami" --instance-type "$INSTANCE_TYPE" --count 1 \
    --key-name "$STACK" --security-group-ids "$sg" --user-data "file://$user_data" \
    --block-device-mappings '[{"DeviceName":"/dev/sda1","Ebs":{"VolumeSize":20,"VolumeType":"gp3","DeleteOnTermination":true}}]' \
    --metadata-options HttpTokens=required \
    --tag-specifications "$(tag_spec instance)" "$(tag_spec volume)" \
    --query 'Instances[0].InstanceId' --output text)"
  log "launched instance $instance ($INSTANCE_TYPE, Ubuntu 24.04, $ami)"
fi
aws ec2 wait instance-running --instance-ids "$instance"
aws ec2 associate-address --allocation-id "$alloc" --instance-id "$instance" >/dev/null
log "instance $instance is running at $ip"

# --- wait for the first-boot setup -------------------------------------------
log "waiting for SSH and for the first-boot setup (about 3 minutes on a new instance)"
ready=""
for _ in $(seq 1 90); do
  # sudo: the data folder is readable by the app user only.
  if ssh_run "sudo test -f $DATA_DIR/.bootstrapped" 2>/dev/null; then
    ready=1
    break
  fi
  sleep 5
done
if [ -z "$ready" ]; then
  ssh_run "sudo tail -n 30 /var/log/cloud-init-output.log" || true
  die "the instance did not finish its setup in time. Check the log above (or that SSH from $ssh_cidr works), then run this script again"
fi

# --- TLS certificate ---------------------------------------------------------
# Before the first deploy nothing listens behind the proxy, so a 502 from
# Caddy over valid HTTPS is the proof that the certificate was issued.
log "waiting for the TLS certificate of $host"
tls=""
for _ in $(seq 1 45); do
  code="$(curl -sS -o /dev/null --max-time 5 -w '%{http_code}' "https://$host/" 2>/dev/null || true)"
  case "$code" in
    502 | 200 | 404 | 308)
      tls=1
      break
      ;;
  esac
  sleep 4
done
if [ -n "$tls" ]; then
  log "HTTPS works"
else
  warn "no valid certificate yet for $host. Caddy keeps retrying; look at: deploy/ctl.sh logs caddy"
  warn "if it does not come, see 'If HTTPS does not come up' in deploy/README.md"
fi

cat >&2 <<DONE

Stack ready.
  URL            https://$host
  Creem webhook  https://$host/api/creem/webhook
Next:
  deploy/push-env.sh      # send .env to the host
  deploy/deploy.sh        # build and start the app
  deploy/ctl.sh seed      # demo store and products (first time only)
DONE
