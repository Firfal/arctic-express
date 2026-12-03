# Deploy journal

## 2026-12-03 14:19 EET: first release on AWS

- Target: AWS account "Sauna Shipper", region eu-north-1, one EC2 instance (m7i-flex.large, free-plan eligible), stack tag `Stack=arctic-express-demo`.
- Live before: nothing.
- Released: `origin/main` at 95320cb (merges of #17, #19, #24), release `20261203-121901-95320cb`.
- Way back: `deploy/ctl.sh rollback` once a second release exists; `deploy/teardown.sh` removes everything.
- Data: new SQLite file on the instance, seeded with the demo store (3 products). No earlier data.
- Checks after: `/api/health` answers `{"ok":true,"products":3}`; `/`, `/store`, `/admin`, `/admin/report` answer 200, an unknown path 404; one real negotiation answered in 7 s (seller reply, Claude).
- Not done yet: Creem webhook not registered (`CREEM_WEBHOOK_SECRET` empty), Creem products not seeded on the instance, no payment made end to end.
- Change made during the run: `provision.sh` now checks the first-boot marker with sudo (the data folder is closed to the SSH user); t3.medium is refused on the free plan, use `INSTANCE_TYPE=m7i-flex.large`.
