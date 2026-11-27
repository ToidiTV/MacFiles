import { publisherNav } from './publisher-nav.js';
import { statsPage } from './stats.js';
import { receiveReport, reportInbox } from './reports.js';
import { countRequest, releaseMetrics } from './metrics.js';
import { createRemoteJWKSet, jwtVerify } from 'jose';

// Cloudflare Pages advanced-mode Worker. RELEASES is a private R2 bucket.
const maxBytes = 95 * 1024 * 1024;
const versionPattern = /^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/;
const adminHeaders = { 'Cache-Control': 'no-store', 'X-Frame-Options': 'DENY', 'X-Content-Type-Options': 'nosniff' };

function releaseKey(version, format = 'dmg') {
  // R2 lists keys in ascending order. Invert each component so limit:1 gives the latest.
  const order = version.split('.').map(part => String(999999 - Number(part)).padStart(6, '0'));
  return 'stable/' + order.join('.') + '/MacFiles-' + version + '.' + format;
}

function message(text, status, extra = {}) {
  return new Response(text, { status, headers: { ...adminHeaders, ...extra } });
}

// Cache rotating public keys within this isolate. Only the configured issuer supplies keys.
let keySet;
let keyIssuer;

async function authorize(request, env) {
  if (!/^[\x21-\x7e]{24,}$/.test(env.RELEASE_PASSWORD || '')) return message('Set a strong publisher password in Cloudflare to enable uploads.', 503);
  const { ACCESS_ISSUER: issuer, ACCESS_AUD: audience, PUBLISHER_EMAIL: email } = env;
  if (!/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/.test(issuer || '') || !audience || !email?.trim()) {
    return message('Publisher access is not configured.', 503);
  }
  const token = request.headers.get('Cf-Access-Jwt-Assertion');
  if (!token || token.length > 16384) return message('Publisher access required.', 403);
  if (issuer !== keyIssuer) {
    keySet = createRemoteJWKSet(new URL('/cdn-cgi/access/certs', issuer));
    keyIssuer = issuer;
  }
  try {
    const { payload } = await jwtVerify(token, keySet, {
      issuer, audience, algorithms: ['RS256'], requiredClaims: ['exp', 'sub', 'email']
    });
    if (typeof payload.email !== 'string' || payload.email.toLowerCase() !== email.trim().toLowerCase()) {
      return message('Publisher access required.', 403);
    }
  } catch { return message('Publisher access required.', 403); }
  const expected = 'Basic ' + btoa('publisher:' + env.RELEASE_PASSWORD);
  const hash = value => crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  const [provided, required] = await Promise.all([hash(request.headers.get('Authorization') || ''), hash(expected)]);
  if (!crypto.subtle.timingSafeEqual(provided, required)) {
    return message('Publisher sign-in required.', 401, { 'WWW-Authenticate': 'Basic realm="Folders releases", charset="UTF-8"' });
  }
}

const form = `<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>Publish Folders</title>
<link rel="stylesheet" href="/style.css"><body class="publisher-shell">${publisherNav('/upload')}<main class="publisher">
<h1>Publish a release</h1><p>Upload the Folders disk image (.dmg). The highest published version becomes the public download.</p>
<form><label>Version <input name="version" required placeholder="1.0.0" maxlength="20"></label>
<label>What’s new (optional)<textarea name="notes" maxlength="240" rows="3"></textarea></label>
<label>Folders DMG <input name="archive" type="file" accept=".dmg" required></label>
<button class="action">Publish release</button></form><p role="status" aria-live="polite"></p>
</main><script src="/publisher.js"></script></html>`;

async function publish(request, env, version) {
  if (request.headers.get('Origin') !== new URL(request.url).origin) return message('Use the publisher on this site.', 403);
  if (!versionPattern.test(version)) return message('Enter a version such as 1.0.0.', 400);
  if (request.headers.get('Content-Type') !== 'application/x-apple-diskimage') return message('Choose a DMG disk image.', 415);
  const size = Number(request.headers.get('Content-Length'));
  if (!size || size < 512 || !request.body) return message('The disk image is empty or incomplete.', 400);
  if (size > maxBytes) return message('The upload limit is 95 MiB.', 413);
  const digest = request.headers.get('X-Content-SHA256') || '';
  if (!/^[0-9a-f]{64}$/.test(digest)) return message('Missing file checksum.', 400);
  let notes;
  try {
    notes = decodeURIComponent(request.headers.get('X-Release-Notes') || '').trim();
  } catch { return message('Invalid release notes.', 400); }
  if (notes.length > 240) return message('Keep release notes to 240 characters.', 400);
  const key = releaseKey(version);
  if (await env.RELEASES.head(releaseKey(version, 'zip'))) return message('This version already has a published download.', 409);
  const existing = await env.RELEASES.head(key);
  if (existing) return existing.customMetadata.sha256 === digest
    ? message('This exact release is already published.', 200)
    : message('This version already has a different download. Choose a new version.', 409);

  // Forward the body at its known length so R2 can stream it. Verify the UDIF trailer before committing.
  let offset = 0;
  const magic = new Uint8Array(4);
  let invalid = false;
  const stream = new FixedLengthStream(size);
  const writer = stream.writable.getWriter();
  const transfer = request.body.pipeTo(new WritableStream({
    async write(chunk) {
      const start = Math.max(offset, size - 512);
      const end = Math.min(offset + chunk.length, size - 508);
      if (end > start) magic.set(chunk.subarray(start - offset, end - offset), start - (size - 512));
      offset += chunk.length;
      if (offset >= size && (offset !== size || String.fromCharCode(...magic) !== 'koly')) {
        invalid = true;
        const error = new Error('Invalid DMG trailer');
        await writer.abort(error);
        throw error;
      }
      return writer.write(chunk);
    },
    close() {
      invalid = offset !== size;
      return invalid ? writer.abort(new Error('Incomplete DMG')) : writer.close();
    },
    abort(reason) { return writer.abort(reason); }
  }));
  let object;
  try {
    [object] = await Promise.all([env.RELEASES.put(key, stream.readable, {
      sha256: digest, onlyIf: { etagDoesNotMatch: '*' }, customMetadata: { version, sha256: digest, notes, format: 'dmg' }
    }), transfer]);
  } catch (error) {
    if (invalid) return message('Choose a complete DMG disk image.', 400);
    throw error;
  }
  if (!object) {
    const existing = await env.RELEASES.head(key);
    return existing?.customMetadata.sha256 === digest
      ? message('This exact release is already published.', 200)
      : message('This version already has a different download. Choose a new version.', 409);
  }
  return message('Published Folders ' + version + '.', 201);
}

function escapeHtml(value) {
  const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  return String(value).replace(/[&<>"']/g, character => entities[character]);
}

async function releasePage(request, bucket, history) {
  const cursor = history ? new URL(request.url).searchParams.get('cursor') : null;
  const list = await bucket.list({ prefix: 'stable/', limit: history ? 25 : 1,
    include: ['customMetadata'], ...(cursor && { cursor }) });
  const title = history ? 'What’s new' : 'Download Folders';
  const rows = list.objects.map(object => {
    const { version, notes } = object.customMetadata;
    if (!versionPattern.test(version)) return '';
    const date = object.uploaded.toISOString().slice(0, 10);
    const changes = typeof FOLDERS_RELEASE_NOTES === 'undefined' ? [] : FOLDERS_RELEASE_NOTES[version] ?? [];
    const changelog = history && changes.length ? '<ul>' + changes.map(change => '<li>' + escapeHtml(change) + '</li>').join('') + '</ul>' : '';
    return `<article><h2>Folders ${version}</h2><p><time datetime="${date}">${date}</time></p>
      ${notes ? '<p class="release-notes">' + escapeHtml(notes) + '</p>' : ''}${changelog}
      <a class="action" href="/download/${version}?source=${history ? 'history' : 'website'}">Download v${version} · ${(object.size / 1048576).toFixed(1)} MiB ${object.customMetadata.format === 'dmg' ? 'DMG' : 'ZIP'}</a></article>`;
  }).join('');
  const next = history && list.truncated ? '<a href="/updates?cursor=' + encodeURIComponent(list.cursor) + '">Older releases →</a>' : '';
  const html = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${title} · Folders</title><link rel="stylesheet" href="/style.css">
    <header><a class="brand" href="/"><img width="38" height="38" src="/assets/macfiles.webp" alt="">Folders</a>
    <nav aria-label="Main navigation"><a href="/download">Download</a><a href="/updates">Updates</a></nav></header>
    <main class="publisher releases"><h1>${title}</h1>${rows || '<p>The first public release is on its way.</p>'}${next}<p><small>We count download requests and app update checks by day and release. These counters contain no device IDs or IP addresses.</small></p></main></html>`;
  return message(request.method === 'HEAD' ? null : html, 200, {
    'Content-Type': 'text/html; charset=utf-8',
    'Content-Security-Policy': "default-src 'none'; style-src 'self'; img-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"
  });
}

async function publicRelease(request, env, path, ctx) {
  const bucket = env.RELEASES;
  const source = new URL(request.url).searchParams.get('source');
  if (!['GET', 'HEAD'].includes(request.method)) return message('Method not allowed.', 405, { Allow: 'GET, HEAD' });
  if (path === '/updates' || path === '/download') {
    const history = path === '/updates';
    const page = await releasePage(request, bucket, history);
    countRequest(env, ctx, request, history ? 'history_page' : 'download_page', !history && source === 'homepage' ? 'homepage' : 'other');
    return page;
  }
  if (path === '/api/releases/latest') {
    const { objects } = await bucket.list({ prefix: 'stable/', limit: 1, include: ['customMetadata'] });
    if (request.headers.get('X-MacFiles-Update-Check') === 'app') {
      countRequest(env, ctx, request, 'update_check', 'updater', objects[0]?.customMetadata?.version);
    }
    if (!objects.length) return message('No release published yet.', 404);
    const { version, sha256 } = objects[0].customMetadata;
    return Response.json({ version, sha256, size: objects[0].size, download: '/download/' + version },
      { headers: { 'Cache-Control': 'no-store' } });
  }
  const version = path.slice('/download/'.length);
  if (!versionPattern.test(version)) return message('Release not found.', 404);
  const read = key => request.method === 'HEAD' ? bucket.head(key) : bucket.get(key);
  let format = 'dmg';
  let object = await read(releaseKey(version));
  if (!object) {
    format = 'zip';
    object = await read(releaseKey(version, format));
  }
  if (!object) return message('Release not found.', 404);
  const channel = ['updater', 'website', 'history'].includes(source) ? source : 'direct';
  countRequest(env, ctx, request, 'zip_request', channel, version);
  return new Response(object.body || null, { headers: {
    'Content-Type': format === 'dmg' ? 'application/x-apple-diskimage' : 'application/zip',
    'Content-Disposition': 'attachment; filename="Folders-' + version + '.' + format + '"',
    'Cache-Control': 'no-store', 'Content-Length': String(object.size), ETag: object.httpEtag, 'X-Content-Type-Options': 'nosniff'
  } });
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    let path = url.pathname.replace(/\/$/, '');
    if (path === '/new' || path === '/downlad') {
      url.pathname = path === '/new' ? '/updates' : '/download';
      return Response.redirect(url.href, 308);
    }
    if (path === '/upload' || path.startsWith('/upload/')) path = '/admin' + path.slice('/upload'.length);
    const admin = path === '/admin' || path.startsWith('/admin/');
    const release = path === '/updates' || path === '/download' || path === '/api/releases/latest' || path.startsWith('/download/');
    if (!admin && !release && path !== '/api/reports') return env.ASSETS.fetch(request);
    try {
      if (admin) {
        const denied = await authorize(request, env);
        if (denied) return denied;
      }
      if (path === '/api/reports') return await receiveReport(request, env.RELEASE_METRICS, message);
      if (path === '/admin/reports') return await reportInbox(request, env.RELEASE_METRICS, message, escapeHtml);
      if (path === '/admin/stats') {
        if (request.method !== 'GET') return message('Method not allowed.', 405, { Allow: 'GET' });
        return message(statsPage, 200, { 'Content-Type': 'text/html; charset=utf-8',
          'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'" });
      }
      if (path === '/admin/metrics') {
        if (request.method !== 'GET') return message('Method not allowed.', 405, { Allow: 'GET' });
        if (!env.RELEASE_METRICS) return message('Bind RELEASE_METRICS to enable statistics.', 503);
        return Response.json(await releaseMetrics(env.RELEASE_METRICS), { headers: adminHeaders });
      }
      if (!env.RELEASES) return message('Release storage is not configured.', 503);
      if (!admin) return await publicRelease(request, env, path, ctx);
      if (path === '/admin' || path === '/admin/') {
        if (request.method !== 'GET') return message('Method not allowed.', 405, { Allow: 'GET' });
        return message(form, 200, { 'Content-Type': 'text/html; charset=utf-8',
          'Content-Security-Policy': "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'" });
      }
      if (!path.startsWith('/admin/releases/')) return message('Not found.', 404);
      if (request.method !== 'PUT') return message('Method not allowed.', 405, { Allow: 'PUT' });
      return await publish(request, env, path.slice('/admin/releases/'.length));
    } catch {
      return message('Release storage could not complete the request. Please try again.', 503);
    }
  }
};
