import assert from 'node:assert/strict';
import { timingSafeEqual } from 'node:crypto';
import test from 'node:test';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { releasedNotes, wrap } from './changelog.js';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import worker from './worker.js';

test('publisher routes require both the designated Access identity and publisher password', async t => {
  const issuer = 'https://example.cloudflareaccess.com';
  const env = { ACCESS_ISSUER: issuer, ACCESS_AUD: 'test-audience', PUBLISHER_EMAIL: 'owner@example.org',
    RELEASE_PASSWORD: 'local-fixture-password-only', RELEASES: {} };
  const { publicKey, privateKey } = await generateKeyPair('RS256');
  const key = { ...await exportJWK(publicKey), alg: 'RS256', kid: 'local' };
  t.mock.method(globalThis, 'fetch', async url => {
    assert.equal(String(url), issuer + '/cdn-cgi/access/certs');
    return Response.json({ keys: [key] });
  });
  // workerd provides this Web Crypto extension; Node exposes it on node:crypto.
  Object.defineProperty(crypto.subtle, 'timingSafeEqual', { configurable: true, value: timingSafeEqual });
  t.after(() => { delete crypto.subtle.timingSafeEqual; });
  const now = Math.floor(Date.now() / 1000);
  const claims = { iss: issuer, aud: [env.ACCESS_AUD], exp: now + 600, sub: 'owner-id', email: env.PUBLISHER_EMAIL };
  const sign = changes => new SignJWT({ ...claims, ...changes }).setProtectedHeader({ alg: 'RS256', kid: 'local' }).sign(privateKey);
  const password = 'Basic ' + btoa('publisher:' + env.RELEASE_PASSWORD);
  const request = (path, jwt, basic = password, config = env) => {
    const headers = { Authorization: basic };
    if (jwt) headers['Cf-Access-Jwt-Assertion'] = jwt;
    return worker.fetch(new Request('https://example.org' + path, { headers,
      method: path.includes('/releases/') ? 'PUT' : 'GET' }), config);
  };
  const valid = await sign({});
  for (const path of ['/upload/stats', '/admin/stats', '/upload/metrics', '/admin/reports', '/upload/reports', '/admin', '/upload', '/admin/releases/1.0.0', '/upload/releases/1.0.0']) {
    assert.equal((await request(path)).status, 403);
    assert.equal((await request(path, valid, '')).status, 401);
    assert.equal((await request(path, valid, password, { ...env, ACCESS_AUD: '' })).status, 503);
  }
  for (const changes of [{ email: 'other@example.org' }, { aud: 'other' }, { iss: 'other' }, { exp: now - 1 }, { nbf: now + 60 }]) {
    assert.equal((await request('/upload', await sign(changes))).status, 403);
  }
  assert.equal((await request('/upload', valid)).status, 200);
  assert.equal((await request('/admin', valid)).status, 200);
  const stats = await request('/upload/stats', valid);
  assert.equal(stats.status, 200);
  assert.equal(stats.headers.get('Cache-Control'), 'no-store');
  assert.match(await stats.text(), /Daily activity/);
  assert.equal((await request('/upload/releases/1.0.0', valid)).status, 403); // Missing same-site Origin.
  globalThis.FixedLengthStream = class extends TransformStream { constructor() { super(); } };
  t.after(() => { delete globalThis.FixedLengthStream; });
  const objects = new Map();
  env.RELEASES = {
    head: async key => objects.get(key),
    get: async key => objects.get(key),
    put: async (key, stream, options) => {
      const body = await new Response(stream).arrayBuffer();
      const record = { body, size: body.byteLength, customMetadata: options.customMetadata, uploaded: new Date() };
      objects.set(key, record);
      return record;
    }
  };
  const disk = new Uint8Array(1024);
  const upload = () => worker.fetch(new Request('https://example.org/upload/releases/1.0.0', { method: 'PUT',
    headers: { Origin: 'https://example.org', Authorization: password, 'Cf-Access-Jwt-Assertion': valid,
      'Content-Type': 'application/x-apple-diskimage', 'Content-Length': String(disk.length), 'X-Content-SHA256': 'a'.repeat(64) },
    body: disk }), env);
  assert.equal((await upload()).status, 400);
  assert.equal(objects.size, 0);
  disk.set(new TextEncoder().encode('koly'), disk.length - 512);
  assert.equal((await upload()).status, 201);
  assert.equal((await upload()).status, 200);
  const download = await worker.fetch(new Request('https://example.org/download/1.0.0?source=updater'), env);
  assert.match(download.headers.get('Content-Disposition'), /Folders-1\.0\.0\.dmg/);
  assert.equal(download.headers.get('Content-Type'), 'application/x-apple-diskimage');
  assert.deepEqual(new Uint8Array(await download.arrayBuffer()), disk);

});

test('public updates display publisher notes as plain text', async () => {
  const bucket = { list: async () => ({ objects: [{ customMetadata: { version: '1.0.0', notes: 'Text <tag> & more' },
    size: 100, uploaded: new Date() }] }) };
  const result = await worker.fetch(new Request('https://example.org/updates'), { RELEASES: bucket });
  assert.equal(result.status, 200);
  assert.match(await result.text(), /Text &lt;tag&gt; &amp; more/);
  assert.match(result.headers.get('Content-Security-Policy'), /default-src 'none'/);
});

test('reports validate input and preserve one private inbox entry per receipt', async () => {
  const { DatabaseSync } = await import('node:sqlite');
  const { readFile } = await import('node:fs/promises');
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(await readFile(new URL('./migrations/0002_reports.sql', import.meta.url), 'utf8'));
  const db = { prepare(sql) {
    const stmt = sqlite.prepare(sql);
    return { bind: (...args) => ({ run: () => ({ meta: stmt.run(...args) }), first: () => stmt.get(...args),
      all: () => ({ results: stmt.all(...args) }) }) };
  } };
  const env = { RELEASE_METRICS: db };
  const url = 'https://example.org/api/reports';
  const post = body => worker.fetch(new Request(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body }), env);
  const payload = { id: crypto.randomUUID(), kind: 'crash', details: '<test> & more' };
  assert.equal((await post(JSON.stringify(payload))).status, 201);
  assert.equal((await post(JSON.stringify(payload))).status, 201);
  assert.equal((await post('{}')).status, 400);
  assert.equal((await post('x'.repeat(17000))).status, 413);
  assert.equal((await worker.fetch(new Request(url), env)).status, 405);
  assert.equal(sqlite.prepare('SELECT count(*) AS n FROM reports').get().n, 1);
  const { reportInbox } = await import('./reports.js');
  const page = await reportInbox(new Request('https://example.org/upload/reports'), db,
    (body, status) => new Response(body, { status }), text => text.replaceAll('<', '&lt;'));
  assert.match(await page.text(), /Crash report.*&lt;test>/s);
  sqlite.close();
});

test('wrapping preserves the active file and opens only the next patch', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'folders-notes-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const original = '# Folders 1.0.9\n\n- Improved selection.\n';
  const path = join(directory, '1.0.9.md');
  await writeFile(path, original);
  await assert.rejects(wrap('1.0.8', directory), /active version/);
  assert.equal(await wrap('1.0.9', directory), '1.0.10');
  assert.equal(await readFile(path, 'utf8'), original);
  await assert.rejects(wrap('1.0.9', directory), /active version/);
  await assert.rejects(wrap('1.0.10', directory), /Add changes/);
  assert.deepEqual(await releasedNotes(directory), { '1.0.9': ['Improved selection.'] });
});
