# Friending News editor

The editor uses the Webadmin Next.js process at a separate HTTPS origin, `editor.friending.com`. It has its own sign-in page and a host-only session. The virtual host allows the editor page, its API and the required static files. It redirects `/` to `/editor` and excludes the main dashboard and admin APIs.

## Access and publishing

- Friending Newsroom may show only Friending and AttendeeMatch. Keep all other publications out of its website picker, help, previews and public placements.
- After a section is saved, a red banner above the article explains that changes are private. Either **Continue** button opens the same publication step. Only the final confirmation publishes the changes.
- An active owner opens **Admin users** at `/admins` on the main console. In the News editor panel, grant or revoke access by email and select an available image model. The list comes from the configured Newsroom providers. Model changes apply to new jobs and retries.
- An editor grant covers both friending.com and attendeematch.com. Each editor needs an explicit grant. Core stores the grants in `newsroom_editors` independently of administrator roles, checks access on each request and invalidates outstanding codes and sessions when access is revoked. Login uses a single-use six-digit email code valid for ten minutes. Sessions expire after twelve hours.
- The article list covers News. Each pencil opens one field. Saving records a private working copy. Choose the site before generation. The editor keeps existing articles on their original site. Publish applies saved changes to WordPress or the AttendeeMatch news database after a version check. Unpublish moves a published story to drafts and releases its featured slots.
- Create a News draft from a public article URL, public YouTube video or pasted transcript. The default length is 500–2,000 body characters including spaces. Two images are requested by default, including the cover, with up to four total. The writing rules live in `editor_writing_skill()` in the Newsroom plugin. The browser offers dictation when it supports speech recognition.
- LinkedIn is optional. The publisher queues the approved text, hashtags and image together with the article link. Declining sharing suppresses the automatic send for that story. An existing delivery receipt prevents duplicate sends. Review the Newsroom LinkedIn runbook for delivery and retry behavior.
- On Friending, Featured stories includes published News and Podcasts. Each page has an independent limit of four. A checkbox saves immediately. A story may appear on both pages. Selected stories take turns in the lead every ten seconds. Recent stories fill unused slots. Visitors can pause and advance manually. Reduced motion starts paused. On AttendeeMatch, select a single lead independently for the homepage and News.
- Trash removes the article and its featured placements. It cancels pending shares or schedules removal of the recorded post on the shared Friending Inc LinkedIn page. Check Trash for the delivery status. Restoring returns the article to Drafts. It never restores the LinkedIn post. Separately shared posts need manual removal.

## Budapest

The same Webadmin process serves `editor.budapest.app` on a separate HTTPS origin. It always opens the Budapest library. Core permits only `zsolt@friending.com` on this desk and keeps its grant, revocation, codes, sessions and model in `newsroom_editors_budapest`. The first valid code request or owner settings read initializes the grant. Revocation persists across later sign-in attempts. The same address with active Webadmin owner access may revoke or restore its own grant and choose a model under **Admin users**. No other owner can add a Budapest editor.

On **Featured stories**, select up to four published Budapest stories for each of **Homepage** and **News**. The first is a fixed lead. Use **Make lead** on another selection to move it to the front. The most recent remaining published stories fill vacancies. Changing one page leaves the other page untouched. The optional LinkedIn flow still uses the shared Friending Inc page and requires approval.

Release the matching WordPress plugin, Core, Webadmin and Budapest public web build. Verify the public feed and `https://budapest.app/news` before inviting the editor. Configure DNS and TLS for the new host using [editor.budapest.app.conf](editor.budapest.app.conf) and repeat the origin checks below. Keep the existing Friending virtual host in place. The editor must never be able to switch websites on this host.

## Release checklist

1. Release the compatible AttendeeMatch news service first, including its private versioned list, receipts and trash commands. Deploy the compatible WordPress Newsroom plugin, workers and static assets through the existing `website/newsroom/deploy.sh --editorial-update` procedure for an already provisioned site. Confirm both the proposals and LinkedIn timers. Check the existing OpenAI writer, Google video transcription and selected image provider configuration. LinkedIn delivery requires valid organization credentials. If a public video cannot be transcribed, paste its transcript using the Podcast input.
2. Release the matching Core provider through its normal release procedure. Verify the existing MongoDB replica set, mail transport and Newsroom bridge. Keep all credentials server-side.
3. Release the matching Webadmin build following [DEPLOYMENT.md](DEPLOYMENT.md). Use clean, synchronized release commits. The existing Webadmin process serves the dashboard and the standalone editors.
4. Point the editor DNS record at the Webadmin proxy. Issue the HTTPS certificate and install [editor.friending.com.conf](editor.friending.com.conf) with the correct local paths and upstream port. The template uses port 3006. Ensure the SSL, headers, rewrite, proxy and proxy_http modules are enabled. Run `apache2ctl configtest` before reload.
5. Check HTTP redirection, the HTTPS sign-in page, static assets and the guest API response (401). Check that `/admins`, `/login` and `/api/admin/editor-settings` return 404 on the editor host. A cross-origin editor API request must be refused (403). Verify the main admin console still uses its own login.
6. Grant an authorized editor from the owner panel. Verify the selected model and the separate highlights counts. Use disposable test data for publication, social delivery and revocation tests.

## Local verification

For Budapest include `tests/budapestEditor.test.mts`, the isolated Core editor tests and `php tests/budapest.php /path/to/disposable/wordpress`. Verify that a change to the homepage lead appears at `/#news` while the lead on `/news` stays in place. Use local mail and social fixtures.

Run the standard Webadmin checks, including `tests/editor.test.mts` and `tests/editorDestinations.test.mts`. Core has `tests/newsroom_editor_test.php` and `tests/newsroom_access_test.php` for an isolated test replica set. The Newsroom fixture `php tests/editor.php /path/to/disposable/wordpress` requires a local WordPress environment, installed plugin and private fixture directories for both workers. It creates posts, changes features and intercepts provider calls. Only use it with a disposable database.
