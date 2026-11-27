# Publishing Folders downloads

Deploy the contents of `website/` to Cloudflare Pages. It includes the landing page and an advanced-mode Pages Worker. Keep credentials, app archives, the Git checkout, and local development state outside this folder.

1. Create a private R2 bucket for production releases.
2. In the Pages project's production settings, add an R2 bucket binding named `RELEASES` for that bucket. Add an encrypted secret named `RELEASE_PASSWORD` containing a random password of at least 24 printable ASCII characters without spaces (for example, generate one with `openssl rand -hex 32` and save it in your password manager). Use a separate bucket and secret if you configure preview deployments.
3. In Cloudflare Zero Trust, create one self-hosted Access application covering the publisher hostname and both protected paths (the exact paths /upload and /admin and their descendants). Give this application a single Allow policy for your exact email address. Use an identity provider that enforces MFA for your account, preferably a passkey or security key. Enable only that login method. Apply the same protection to any alternate hostname where you intend to sign in. Keep preview environments isolated from production secrets and storage.
4. In Pages production settings, set `ACCESS_ISSUER` to your team URL (for example `https://your-team.cloudflareaccess.com`, without a trailing slash), `ACCESS_AUD` to that application's audience tag, and `PUBLISHER_EMAIL` to your exact sign-in email. The Worker checks the signed Access token before issuing the publisher password challenge.
5. Deploy or redeploy `website/` after configuring the bindings. Open `https://mac-folders.com/upload` over HTTPS and sign in as `publisher`.
6. Use a Python environment with `dmgbuild==1.6.5` installed. From the repository root run `python3 src/Files.Mac/Packaging/create_dmg.py` with the distribution-ready Folders.app in place. It creates a compressed disk image in Downloads containing the app and an Applications shortcut. Enter the app version, choose that DMG, add optional notes and select **Publish release**. The limit per upload is 95 MiB.
7. Visit the homepage. Its download button opens /download, which lists the highest numbered release. The public /updates page lists release notes and earlier downloads. /new redirects to /updates. Before the first upload the download page shows the empty release state.

Each version identifies one immutable download. A retry with identical bytes is safe. To replace a build, publish a new version. The public JSON endpoint at `/api/releases/latest` returns the version, size, SHA-256 checksum and download path. Previous versions remain available at `/download/<version>`. To withdraw a release, delete that version's object in the private R2 dashboard. The next highest remaining version becomes current.

[Pages advanced mode](https://developers.cloudflare.com/pages/functions/advanced-mode/) · [Pages bindings](https://developers.cloudflare.com/pages/functions/bindings/) · [R2 pricing](https://developers.cloudflare.com/r2/pricing/)

## Maintaining the publisher

Edit `release-worker/worker.js`. From `release-worker/`, run `npm ci`, `npm test`, and `npm run build` to regenerate the self-contained `website/_worker.js` used by Pages Direct Upload.

After deployment, check in a private browser window that /upload and /admin prompt for Access login, verify your account requires MFA, and confirm another account is denied. Downloads and update history should remain public.

Add mac-folders.com as a custom domain in the Pages project. The packager defaults to https://mac-folders.com. To test against another origin use --release-site, or pass an empty string for a development build. The Folders menu and Settings → About check that site’s latest published version. Development builds packaged without a site let you enter it in Settings → About.

## Enable release statistics before the first download

Create a Cloudflare D1 database and run the SQL in `release-worker/migrations/0001_release_counts.sql` in its D1 console. Bind it to the Pages production environment as `RELEASE_METRICS` and redeploy. Use a separate database for previews. Open `/upload/metrics` as the publisher to verify the binding, then confirm a test download increments the expected source. A missing binding disables collection. Failed writes are logged and do not interrupt downloads.

The private JSON report gives lifetime counts by event and source, plus the most recent 30 UTC days by release. Older daily aggregates remain in D1 for future reporting. Download-page visits from homepage links, update-history views, file requests from the download page, release history, in-app updater, and direct links are counted separately. Update checks from build 35 onward count the version offered (empty before a release). Homepage release-label lookups do not count as app checks. Earlier clients use unmarked direct links.

Counts represent requests. Retries, bots and shared links can affect them. A download response starting does not establish a completed transfer, installation, unique user, or successful upgrade. No identifiers, full URLs, IP addresses or user agents are stored by these counters.

## Bug and crash reports

Run the SQL in `release-worker/migrations/0002_reports.sql` in the same D1 database before enabling reporting. The public POST endpoint is /api/reports. Configure a Cloudflare rate limiting rule for POST requests to this path (for example, ten per minute per IP). The Worker also caps accepted reports at 2,000 per UTC day. Review reports at /upload/reports using the same publisher credentials. Reports persist until removed by the owner in D1.

Users can submit a written report in the Folders menu or Settings → About. After a crash the next launch offers a preview and a per-report choice. Only the diagnostic summary and per-report receipt are submitted. Keep matching build symbols to interpret executable offsets. The first reporting-enabled launch establishes a local baseline, and subsequent launches look for the newest readable fatal diagnostic from the last seven days.

## Patch notes for each release

Add each change to the highest numbered `documents/X.Y.Z.md` file. Keep that version open through all fixes and test builds. When the owner wraps it, run `npm --prefix release-worker run notes:wrap -- X.Y.Z` with the current number. For example, wrapping 1.0.1 creates an empty `documents/1.0.2.md`. Build the Worker with `npm --prefix release-worker run build` and deploy the website with the normal Pages command. The updates page shows a version’s notes once its matching download is published. The optional upload summary can be used for an announcement.
