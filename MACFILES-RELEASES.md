# Publishing MacFiles downloads

Deploy the contents of `website/` to Cloudflare Pages. It includes the landing page and an advanced-mode Pages Worker. Keep credentials, app archives, the Git checkout, and local development state outside this folder.

1. Create a private R2 bucket for production releases.
2. In the Pages project's production settings, add an R2 bucket binding named `RELEASES` for that bucket. Add an encrypted secret named `RELEASE_PASSWORD` containing a random ASCII password (for example, generate one with `openssl rand -hex 32` and save it in your password manager). Use a separate bucket and secret if you configure preview deployments.
3. Deploy or redeploy `website/` after configuring the bindings. Open `https://<your-site>/admin` over HTTPS and sign in as `publisher`.
4. On your Mac, archive the distribution-ready app from the repository root with `ditto -c -k --sequesterRsrc --keepParent MacFiles.app /tmp/MacFiles.zip`. Enter the app's three-part version, choose the ZIP, and select **Publish release**. The limit per upload is 95 MiB.
5. Visit the homepage. Its download button points to the largest numeric version. Before the first upload it points to the explorer preview.

Each version identifies one immutable ZIP. A retry with identical bytes is safe. To replace a build, publish a new version. The public JSON endpoint at `/api/releases/latest` returns the version, size, SHA-256 checksum and download path. Previous versions remain available at `/download/<version>`. To withdraw a release, delete that version's object in the private R2 dashboard. The next highest remaining version becomes current.

[Pages advanced mode](https://developers.cloudflare.com/pages/functions/advanced-mode/) · [Pages bindings](https://developers.cloudflare.com/pages/functions/bindings/) · [R2 pricing](https://developers.cloudflare.com/r2/pricing/)
