# Hosting on AWS: runbook

One small EC2 instance in Stockholm (`eu-north-1`) runs the whole app: Node 22, the Next.js server as a systemd service, the SQLite file on the instance disk, and Caddy in front for HTTPS.

Status: the scripts are written, linted and rehearsed locally (build from a git archive, production start, health, seed, restart). **They have not run against a real AWS account yet.** The first run is the test: do it well before the demo.

## Why this setup

- **One process, one disk.** The negotiation engine keeps its state in memory and the data is a SQLite file. That rules out anything that runs several copies or forgets its disk: Lambda and Amplify (functions, no persistent disk), App Runner and ECS/Fargate (containers with ephemeral storage, extra moving parts: image registry, roles, load balancer, EFS for the file).
- **One EC2 instance does all of it** with only EC2 permissions: no IAM role, no registry, no load balancer, no Docker. Lightsail would work the same way but needs its own permission family and has no advantage here.
- **Created in about 5 minutes, deleted in about 2**, and everything it creates carries the tag `Stack=arctic-express-demo`, so teardown removes exactly that.

### HTTPS without a domain name

The instance gets an Elastic IP (a fixed address that survives restarts). [sslip.io](https://sslip.io) is a public DNS service that resolves any name built from an IP to that IP, so the address `13.48.1.2` gives the URL:

```
https://13-48-1-2.sslip.io
```

Caddy asks for a certificate for that name by itself (Let's Encrypt first, ZeroSSL if Let's Encrypt refuses) and renews it. Nothing to buy, nothing to configure. The URL stays the same until teardown: it is the demo link and the Creem webhook target.

## What you need

- AWS CLI v2, signed in: either `export AWS_PROFILE=<name>` (SSO or access keys set with `aws configure --profile <name>`), or `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` in your shell. Never write keys in a file of this repo.
- Permissions: the policy in [Minimal IAM policy](#minimal-iam-policy) below, or the managed policy `AmazonEC2FullAccess`.
- A default VPC in `eu-north-1` (every account has one unless it was deleted) and room for 2 vCPUs of standard instances and 1 Elastic IP (default quotas are 5 or more of each on an active account).
- `ssh`, `git`, `curl` (already on macOS), and the team `.env` at the repo root.
- If you redeem hackathon AWS credits, do it in the Billing console (Credits) on the same account before or after: it does not block the scripts.

## First time, in order

Run from the repo root. About 10 minutes in total.

```bash
export AWS_PROFILE=<your profile>   # region defaults to eu-north-1

deploy/provision.sh     # ~5 min: firewall, SSH key, fixed IP, instance, first-boot setup, certificate
deploy/push-env.sh      # ~5 s:   sends .env to the host, shows names only
deploy/deploy.sh        # ~3 min: builds origin/main on the instance, starts it, checks /api/health
deploy/ctl.sh seed      # ~5 s:   demo store and its 3 products (only adds what is missing)
deploy/ctl.sh url       # prints the site URL and the Creem webhook URL
```

Check: `curl https://<host>/api/health` answers `{"ok":true,"products":3}`.

`provision.sh` is safe to run again at any time: it creates only what is missing.

### The Creem webhook

`deploy/ctl.sh url` prints it: `https://<host>/api/creem/webhook`.

In the Creem dashboard, in test mode, open the webhooks page (Developers section; see https://docs.creem.io if it moved), add that URL and select the event `checkout.completed`. Copy the signing secret into `CREEM_WEBHOOK_SECRET` in your local `.env`, then run `deploy/push-env.sh` again.

## Everyday commands

| I want to | Command |
|---|---|
| Put the latest `main` online | `deploy/deploy.sh` |
| Put another commit or branch online | `deploy/deploy.sh <git ref>` (committed files only) |
| Go back to the previous release | `deploy/ctl.sh rollback` |
| Change a key or a setting | edit `.env`, then `deploy/push-env.sh` |
| See what is running | `deploy/ctl.sh status` |
| Read the app log, live | `deploy/ctl.sh logs` |
| Read the proxy / certificate log | `deploy/ctl.sh logs caddy` |
| Save a copy of the database on my machine | `deploy/ctl.sh backup` |
| Open a shell on the instance | `deploy/ctl.sh ssh` |

These need the files in `deploy/.state/` (SSH key and host address, git-ignored), not AWS credentials. To let a teammate deploy, send them the two files `deploy/.state/arctic-express-demo.pem` and `.host` over a private channel, then run `SSH_CIDR=<their public IP>/32 deploy/provision.sh`. SSH is open to one address at a time.

**You changed network** (venue wifi, phone hotspot) and SSH times out: run `deploy/provision.sh` again. It points the SSH rule at your new public IP and changes nothing else.

## How a deploy works, and how to roll back

1. `deploy.sh` uploads the committed files of the chosen ref to a new folder `/opt/arctic-express/releases/<date>-<sha>`.
2. The instance runs `npm ci` and `npm run build` there. **The old release keeps serving during the build.**
3. A snapshot of the database is saved in `/var/lib/arctic-express/backups/before-<release>.db`.
4. The `current` link moves to the new release and the service restarts (a few seconds without answer).
5. `/api/health` is checked. **If it does not answer within 30 seconds, the previous release is put back automatically** and the script fails with the log.

Rollback by hand: `deploy/ctl.sh rollback` swaps `current` and `previous` and restarts, in about 5 seconds. Run it twice to come back.

A rollback brings back the **code**, not the data. If a release damaged the database, the snapshot from step 3 is the way back; restoring it overwrites everything written since, so decide that with the team.

The database is at `/var/lib/arctic-express/arctic-express.db`, outside the releases: deploys and rollbacks never delete it. Never run `npm run db:reset` on the instance: it deletes the database.

## Rules for a live demo

- **No deploy, no `push-env.sh`, no restart during a demo.** Each one restarts the single process and drops the negotiations in progress. The scripts ask before restarting.
- Do the last deploy at least 15 minutes before going on stage, then open the store page and run one negotiation to warm it up.
- Before going on stage: `deploy/ctl.sh status` (service `active`, health ok) and `deploy/ctl.sh backup`.
- The service restarts by itself if the process crashes (2 seconds) and after a reboot. Automatic system updates are switched off on the instance so nothing restarts on its own.
- Keep the local fallback ready: `npm run dev` on a laptop plus a tunnel, with the Creem webhook URL to switch in the Creem dashboard. If the venue network blocks the instance, a phone hotspot is the first thing to try.

## If HTTPS does not come up

`provision.sh` ends by checking the certificate. If it warns:

1. `deploy/ctl.sh logs caddy` shows why. Caddy retries by itself; a first certificate normally takes under 30 seconds.
2. Ports 80 and 443 must be open to the world (they are, unless the security group was edited by hand).
3. `sslip.io` is a free shared service: the certificate authorities limit how many certificates a shared name can get per week. Caddy then switches to ZeroSSL by itself. If both refuse, run `deploy/teardown.sh` then `ACME_EMAIL=<a team address> deploy/provision.sh`: a new IP gives a new name, and an email lets ZeroSSL register the account.
4. Last resort for the demo: the local fallback with a tunnel (above). An AWS-only alternative is a CloudFront distribution in front of the instance (URL `https://dxxxx.cloudfront.net`); it is not scripted here and takes 10 to 15 minutes to create.

## Cost

Rough on-demand prices in `eu-north-1` (check the AWS pricing pages; these are from memory, not from an invoice):

| Item | Per day |
|---|---|
| `t3.medium` instance (2 vCPU, 4 GB) | about $1.05 |
| Public IPv4 address | about $0.12 |
| 20 GB gp3 disk | about $0.06 |
| **Total** | **about $1.25 per day** |

Traffic for a demo is negligible. `INSTANCE_TYPE=t3.small deploy/provision.sh` halves the instance line (2 GB of memory, with 2 GB of swap for the build). An Elastic IP that is not attached to a running instance still costs money: tear down when the hackathon is over.

## Teardown

```bash
deploy/teardown.sh
```

About 2 minutes. It lists what it found with the tag `Stack=arctic-express-demo`, asks you to type the stack name, downloads a last database snapshot to `deploy/.state/backups/`, then deletes the instance and its disk, the Elastic IP, the security group and the key pair, and checks nothing is left. The URL stops working and cannot be recovered: a new `provision.sh` gives a new IP, so a new URL and a new Creem webhook URL.

## Minimal IAM policy

Only EC2 actions are used (plus `sts:GetCallerIdentity`, which needs no permission).

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": [
        "ec2:DescribeVpcs",
        "ec2:DescribeImages",
        "ec2:DescribeInstances",
        "ec2:DescribeAddresses",
        "ec2:DescribeSecurityGroups",
        "ec2:DescribeSecurityGroupRules",
        "ec2:DescribeKeyPairs",
        "ec2:CreateSecurityGroup",
        "ec2:AuthorizeSecurityGroupIngress",
        "ec2:RevokeSecurityGroupIngress",
        "ec2:DeleteSecurityGroup",
        "ec2:CreateKeyPair",
        "ec2:DeleteKeyPair",
        "ec2:AllocateAddress",
        "ec2:AssociateAddress",
        "ec2:ReleaseAddress",
        "ec2:RunInstances",
        "ec2:TerminateInstances",
        "ec2:CreateTags"
      ],
      "Resource": "*",
      "Condition": { "StringEquals": { "aws:RequestedRegion": "eu-north-1" } }
    }
  ]
}
```

## What is on the instance

| Path | What |
|---|---|
| `/opt/arctic-express/releases/` | the three newest releases |
| `/opt/arctic-express/current`, `previous` | links to the release that serves and to the one before |
| `/var/lib/arctic-express/arctic-express.db` | the database (`DATABASE_PATH`) |
| `/var/lib/arctic-express/backups/` | one snapshot per deploy |
| `/etc/arctic-express/env` | the variables from `.env`, readable by root only |
| `/etc/systemd/system/arctic-express.service` | the service: `next start` on `127.0.0.1:3000`, restart always |
| `/etc/caddy/Caddyfile` | the proxy: HTTPS on 443 to `127.0.0.1:3000` |

Files in this folder: `provision.sh`, `user-data.sh` (first-boot setup, run by the instance), `push-env.sh`, `deploy.sh`, `remote-release.sh` (the part of a deploy that runs on the instance), `ctl.sh`, `teardown.sh`, `lib.sh` (shared settings). Settings by environment variable: `AWS_REGION`, `INSTANCE_TYPE`, `STACK`, `SSH_CIDR`, `ACME_EMAIL`, `YES=1` (skip questions).

Known limits, accepted for a hackathon: the firewall opens SSH to the deployer's IP only, but the key file on the deployer's laptop is the only credential; the build runs on the instance and uses its CPU for a minute or two; `.env` lines must be plain `KEY=value` (no comment after a value).
