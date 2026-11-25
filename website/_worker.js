// Cloudflare Pages advanced-mode Worker. RELEASES is a private R2 bucket.
const maxBytes = 95 * 1024 * 1024;
const versionPattern = /^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/;
const adminHeaders = { 'Cache-Control': 'no-store', 'X-Frame-Options': 'DENY', 'X-Content-Type-Options': 'nosniff' };

function releaseKey(version) {
  // R2 lists keys in ascending order. Invert each component so limit:1 gives the latest.
  const order = version.split('.').map(part => String(999999 - Number(part)).padStart(6, '0'));
  return 'stable/' + order.join('.') + '/MacFiles-' + version + '.zip';
}

function message(text, status, extra = {}) {
  return new Response(text, { status, headers: { ...adminHeaders, ...extra } });
}

async function authorize(request, env) {
  if (!env.RELEASE_PASSWORD) return message('Release uploads are not configured.', 503);
  const expected = 'Basic ' + btoa('publisher:' + env.RELEASE_PASSWORD);
  const hash = value => crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  const [provided, required] = await Promise.all([hash(request.headers.get('Authorization') || ''), hash(expected)]);
  if (!crypto.subtle.timingSafeEqual(provided, required)) {
    return message('Publisher sign-in required.', 401, { 'WWW-Authenticate': 'Basic realm="MacFiles releases", charset="UTF-8"' });
  }
}

const form = `<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>Publish MacFiles</title>
<link rel="stylesheet" href="/style.css"><main class="publisher">
<h1>Publish a release</h1><p>Upload a zipped MacFiles.app. The highest published version becomes the public download.</p>
<form><label>Version <input name="version" required placeholder="0.8.17" maxlength="20"></label>
<label>MacFiles ZIP <input name="archive" type="file" accept=".zip" required></label>
<button class="action">Publish release</button></form><p role="status" aria-live="polite"></p>
<a href="/">Back to MacFiles</a></main><script src="/publisher.js"></script></html>`;

async function publish(request, env, version) {
  if (request.headers.get('Origin') !== new URL(request.url).origin) return message('Use the publisher on this site.', 403);
  if (!versionPattern.test(version)) return message('Enter a version such as 0.8.17.', 400);
  if (request.headers.get('Content-Type') !== 'application/zip') return message('Choose a ZIP archive.', 415);
  const size = Number(request.headers.get('Content-Length'));
  if (!size || size < 22 || !request.body) return message('The ZIP file is empty or incomplete.', 400);
  if (size > maxBytes) return message('The upload limit is 95 MiB.', 413);
  const digest = request.headers.get('X-Content-SHA256') || '';
  if (!/^[0-9a-f]{64}$/.test(digest)) return message('Missing file checksum.', 400);
  const key = releaseKey(version);
  const object = await env.RELEASES.put(key, request.body, {
    sha256: digest, onlyIf: { etagDoesNotMatch: '*' }, customMetadata: { version, sha256: digest }
  });
  if (!object) {
    const existing = await env.RELEASES.head(key);
    return existing?.customMetadata.sha256 === digest
      ? message('This exact release is already published.', 200)
      : message('This version already has a different ZIP. Choose a new version.', 409);
  }
  return message('Published MacFiles ' + version + '.', 201);
}

async function publicRelease(request, bucket, path) {
  if (!['GET', 'HEAD'].includes(request.method)) return message('Method not allowed.', 405, { Allow: 'GET, HEAD' });
  if (path === '/api/releases/latest') {
    const { objects } = await bucket.list({ prefix: 'stable/', limit: 1, include: ['customMetadata'] });
    if (!objects.length) return message('No release published yet.', 404);
    const { version, sha256 } = objects[0].customMetadata;
    return Response.json({ version, sha256, size: objects[0].size, download: '/download/' + version },
      { headers: { 'Cache-Control': 'no-store' } });
  }
  const version = path.slice('/download/'.length);
  if (!versionPattern.test(version)) return message('Release not found.', 404);
  const key = releaseKey(version);
  const object = request.method === 'HEAD' ? await bucket.head(key) : await bucket.get(key);
  if (!object) return message('Release not found.', 404);
  return new Response(object.body || null, { headers: {
    'Content-Type': 'application/zip', 'Content-Disposition': 'attachment; filename="MacFiles-' + version + '.zip"',
    'Content-Length': String(object.size), ETag: object.httpEtag, 'X-Content-Type-Options': 'nosniff'
  } });
}

export default {
  async fetch(request, env) {
    const path = new URL(request.url).pathname;
    const admin = path === '/admin' || path.startsWith('/admin/');
    const release = path === '/api/releases/latest' || path.startsWith('/download/');
    if (!admin && !release) return env.ASSETS.fetch(request);
    try {
      if (admin) {
        const denied = await authorize(request, env);
        if (denied) return denied;
      }
      if (!env.RELEASES) return message('Release storage is not configured.', 503);
      if (!admin) return await publicRelease(request, env.RELEASES, path);
      if (path === '/admin' || path === '/admin/') {
        if (request.method !== 'GET') return message('Method not allowed.', 405, { Allow: 'GET' });
        return message(form, 200, { 'Content-Type': 'text/html; charset=utf-8',
          'Content-Security-Policy': "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'" });
      }
      if (!path.startsWith('/admin/releases/')) return message('Not found.', 404);
      if (request.method !== 'PUT') return message('Method not allowed.', 405, { Allow: 'PUT' });
      return await publish(request, env, path.slice('/admin/releases/'.length));
    } catch {
      return message('Release storage could not complete the request. Retry with the same ZIP.', 503);
    }
  }
};
