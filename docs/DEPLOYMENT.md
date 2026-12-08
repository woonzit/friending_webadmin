# Friending Webadmin deployment

This document contains no credential values. Secret material stays on the
server and must never be pasted into source, commits, logs, screenshots, or AI
prompts.

## Runtime map

| Item | Value |
|---|---|
| Public URL | `https://friendingapp.com` |
| Server | `googlecloud@34.30.1.210` |
| Host override | `FRIENDING_WEBADMIN_HOST` |
| SSH key | `FRIENDING_WEBADMIN_SSH_KEY` or `$HOME/.ssh/googlecloud` |
| Application directory | `/opt/friending/admin` |
| Internal listener | `127.0.0.1:3006` |
| PM2 process | `friending-webadmin` |
| Core endpoint | `https://core.friending.com` |
| Core repository | `woonzit/friending_core` |
| Webadmin repository | `woonzit/friending_webadmin` |

The host is shared with other live products. Never modify `/opt/ingatlan`,
`/opt/zsakmany`, `/opt/friending/new`, `/opt/friending/pic`, `/opt/friending/coffee`, or unrelated
Apache vhosts.

## DNS and TLS

`friendingapp.com` has an A record for `34.30.1.210`.

Expected Apache TLS files:

```text
/etc/apache2/ssl/friendingapp_com.crt
/etc/apache2/ssl/friendingapp.com.key
/etc/apache2/ssl/friendingapp_com.ca-bundle
```

The private key must be owned by root and mode `0600`. Validate that the certificate and key match
before changing the vhost. Apache configuration is infrastructure-owned and is not stored in this
repository. The existing `friendingapp.com` vhost is in
`/etc/apache2/sites-available/000-default.conf`; back it up before replacing its old document-root
handling with a reverse proxy to `127.0.0.1:3006`.

Then run `sudo apache2ctl configtest` before `sudo systemctl reload apache2`.
Never reload Apache after a failed config test.

## Server-only environment

`/opt/friending/admin/.env.local` is mode `0600` and contains exactly these
server-only variables:

```text
CORE_API_BASE=https://core.friending.com
WEBADMIN_API_SECRET=<same value as Core WEBADMIN_SECRET>
WEBADMIN_SESSION_SECRET=<independent random value, at least 32 bytes>
```

Neither secret may use a `NEXT_PUBLIC_` prefix. The session key must not reuse
the Core secret.

## Authentication bootstrap

Core owns the `friending_new.admin_emails` allow-list. The first production
owner is bootstrapped once in MongoDB; all later administrators are managed
from the Admin users page. A bootstrap record contains:

```text
email, role=owner, is_active=true, created_at, updated_at
```

Login codes are short-lived and are sent through the existing Friending
transactional mail pipeline. The Next.js application signs its own host-only
HttpOnly session cookie and rechecks active Core membership on every protected
request.

## Deploy

A release ships one reviewed commit, in this order. `deploy.sh` implements
steps 2 to 7 and refuses to start unless step 1 has happened.

1. **Publish `main` first.** The commit must already exist on its upstream.
   The script refuses a dirty tree, a branch without an upstream, and a HEAD
   that is ahead of or behind that upstream — deploying an unpublished commit
   would leave production on a state nobody can fetch.
2. **Stage an exact archive.** `git archive` of that commit is written to a
   temporary tar, hashed with SHA-256, extracted, and hashed again. Only
   tracked files of the reviewed commit reach the stage; an untracked or
   ignored file on the workstation can never reach production. The script
   prints the commit and the archive hash — record both with the release.
3. **Local gates.** `npm test`, `npm run typecheck`, `npm run build` and
   `npm audit --omit=dev` (`scripts/audit-gate.sh`) run on the workstation
   before anything is uploaded. Only when the owner explicitly accepts an
   advisory that has no fixed release may the release set
   `FRIENDING_WEBADMIN_AUDIT_ALLOW=<GHSA id>[,<GHSA id>]` for that one run;
   every other advisory still stops it. Record the accepted ids with the release.
4. **Upload the stage.** `rsync` without `--delete`, excluding `.env.local`,
   `.env`, `.deploy_commit`, `node_modules`, `.next/`, `.git`, build info and
   logs. The server keeps its own environment file, its build cache and its
   deploy record; nothing server-owned is overwritten from a workstation.
5. **Remove what the release removed.** rsync never deletes, so a tracked
   file that left the repository would otherwise stay on the server: still
   compiled, still served when it is a route, still run when it is a test.
   Before uploading, the script reads the live `.deploy_commit` and lists the
   tracked files of that commit that the released commit no longer has
   (`scripts/deploy-prune.sh list`); after the upload the server's copy of the
   same script removes exactly those files and the directories they leave
   empty (`apply`). It checks every path before it removes the first one and
   refuses a list that names anything absolute, outside the application
   directory, server-owned or generated. The dry run prints the list. The
   script stops before uploading when the deploy record names a commit the
   workstation does not have: fetch first.
6. **Server install and build.** The script asserts that `.env.local` is
   present, then runs `npm ci` and `npm run build` in `/opt/friending/admin`,
   both at low priority (`nice -n 15`). The test suite and the typecheck are
   not repeated there: they passed in step 3 on this exact commit, and the
   server is a two-core machine shared with other live products, where the
   suite held one core for eleven minutes. `next build` still stops on a type
   error. Say on the team channel that a release is starting, and do not
   start one beside another batch job on that machine.
7. **Restart PM2 as the `googlecloud` user.** The PM2 daemon that owns
   `friending-webadmin` belongs to that login user. Never wrap this in `sudo`:
   under `sudo` PM2 talks to root's daemon and reports the process as not
   found, which looks like a missing app while the real one keeps running the
   old code. The script restarts through the same SSH login, then writes the
   exact commit to `.deploy_commit` and runs `pm2 save`.
8. **Smoke.** Run the checks under *Verification* below before you call the
   release done.

The canonical commands are:

```bash
./deploy.sh        # dry run: itemized rsync of the staged archive
./deploy.sh --go   # gates, upload, server install and build, restart, deploy record
```

The dry run stages and hashes the archive exactly like a real release, so the
file list it prints is the file list `--go` would upload, followed by the files
`--go` would remove from the server.

The removal list covers the step from the live commit to the released one. If
a release stopped at the server build, its uploaded files are on the server
while `.deploy_commit` still names the previous commit: release a fixed commit
on top (its list is computed from the same live commit), or, to go back,
compare the server tree with the live commit by hand before the next release.

Feature readiness flags are compatibility cutovers, not deploy conveniences. Flip a flag only
after its matching Core provider release is live and its authenticated boundary smoke has passed.
If Core is rolled back, un-flip the dependent Webadmin flag in the same recovery window; leaving a
new consumer enabled against an older provider intentionally fails closed and can make shared pages
such as registered-user detail unavailable.

## Verification

After deployment:

```bash
curl -sS -I https://friendingapp.com/login
curl -sS -I https://friendingapp.com/
curl -sS -X POST https://friendingapp.com/api/admin/overview \
  -H 'Content-Type: application/json' \
  -H 'Origin: https://friendingapp.com' \
  -H 'X-Friending-Admin-Request: 1' \
  --data '{}'
```

Expected results:

- `/login` returns `200`;
- `/` redirects an unauthenticated visitor to `/login`;
- the admin proxy returns `401` without the signed cookie;
- TLS hostname and chain validate;
- `X-Robots-Tag`, CSP, frame, referrer and content-type headers are present;
- `pm2 describe friending-webadmin` is online with no unstable restart loop;
- the Apache error log contains no new proxy or TLS errors.

Do not use a real login-code request as a routine health check because it sends
mail and consumes the per-address rate limit.

Read the live `.deploy_commit` immediately before and after cutover, and verify
that the deployed source hashes match the archive hash the script printed.
Never overwrite a newer divergent release you did not publish.

## Rollback

A rollback is an ordinary release of the previous good commit — never an edit
on the server.

1. Identify the commit to return to: the value `.deploy_commit` held before the
   release, which is also the commit named in the previous release record.
2. Check that commit out locally (it is already published, so the upstream
   guard is satisfied) and run `./deploy.sh` then `./deploy.sh --go`. The same
   staged archive, gates, restart and deploy record apply.
3. Re-run the smoke checks and confirm `.deploy_commit` names the commit you
   rolled back to.

If the release also flipped a readiness switch, un-flip it in the same recovery
window: a consumer left enabled against a rolled-back provider fails closed and
can make shared pages unavailable. A rollback of Webadmin alone never requires a
Core rollback, but a Core rollback always requires un-flipping the dependent
Webadmin switch.

## Woonz read-only reporting

`/woonz` reads the separate Woonz service at `https://woonz.com/api/admin-report`.
Provision `WOONZ_ADMIN_SECRET` in `.env.local` with the dedicated, independently
random Woonz reporting key. It is not the Core or session secret. The matching
value lives outside Woonz's document root in `/opt/woonz/private/config.php`.
Never print either value. This adds one server-only variable to the three listed
above. Deploy the Woonz provider before this dashboard consumer.

The page rechecks Core membership on every server render. The Woonz service
checks the same authoritative active-admin allow-list again and masks recipients
for viewers. The browser receives only the validated report, never the key or a
Core credential. Woonz owns its `woonz_*` collections and queues its transactional
messages through the existing Friending mail service; this integration does not
change Core routes or trigger mail from the reporting page.

The report requests Woonz version 3 explicitly, adding optional subscriber country
and canonical social profile links. Viewers receive empty values for those fields.
Deploy the Woonz provider first; it retains unchanged version 1 and 2 responses for
an older admin or rollback. Country totals include earlier events as Unknown and reconcile with the
selected period's page views. The local DB-IP Country Lite data is maintained by
Woonz outside its document root, with attribution in the report.

## Friending public website reporting

`/site-analytics` reads version 1 of `https://friending.com/site-metrics/report.php`.
Provision the independent `SITE_ANALYTICS_ADMIN_SECRET` in `.env.local`; its matching
value is stored outside the public document root in
`/opt/friending/site-analytics/private/config.php`. The collector deployment provisions
this key without printing it. Deploy the provider before this consumer, then use the
normal Webadmin deployment to load the environment. No Core deployment is involved.

Every render rechecks active Core membership; the provider checks `admin_emails` again.
The strict report parser admits only bounded page, click, country, device, source and
anonymous visit records. No browser endpoint can supply the reporting actor. All roles
receive the same anonymous read-only report, with no account links, form fields, raw IP
addresses, original browser identifiers or full URLs. Service errors are unavailable
states, never zero traffic. The provider owns only `site_analytics_*` collections.

Collection covers published WordPress pages/posts/category archives plus static GO and
Safety. A MU plugin refreshes the public-page allow-list on publication changes and
adds the tracker to eligible public pages. Tab session identifiers rotate after thirty
minutes idle or twenty-four hours; storage failure limits grouping to the current page.
The report distinguishes a click from a later page view, and the homepage-to-GO funnel
requires both in order in the same tab visit. The visit list is paginated and long paths
are explicitly truncated. Events expire after ninety days. Country lookup uses a local
DB-IP database refreshed weekly; the report and public privacy page provide attribution.

Provider source and deployment instructions live in the marketing workspace's
`website/analytics/README.md`. The Webadmin release must verify the real server adapter
against an active operator, with secrets kept in memory, and a guest route redirect.
