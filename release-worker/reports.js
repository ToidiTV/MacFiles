import { publisherNav } from './publisher-nav.js';
const limit = 16 * 1024;

export async function receiveReport(request, db, message) {
  if (request.method !== 'POST') return message('Use POST.', 405, { Allow: 'POST' });
  if (!db) return message('Reporting is unavailable.', 503);
  const origin = request.headers.get('Origin');
  if (origin && origin !== new URL(request.url).origin) return message('Invalid origin.', 403);
  if (request.headers.get('Content-Type')?.split(';')[0].trim() !== 'application/json') return message('JSON required.', 415);
  if (!request.body) return message('Missing report.', 400);
  const reader = request.body.getReader();
  const bytes = new Uint8Array(limit);
  let count = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    if (count + value.length > limit) {
      await reader.cancel();
      return message('Report too large.', 413);
    }
    bytes.set(value, count);
    count += value.length;
  }
  let data;
  try { data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, count))); }
  catch { return message('Invalid report.', 400); }
  if (!['bug', 'crash'].includes(data?.kind) || typeof data.id !== 'string' ||
      !/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(data.id) ||
      typeof data.details !== 'string' || !data.details.trim() || data.details.length > 3000) {
    return message('Invalid report.', 400);
  }
  const receipt = data.id.toLowerCase();
  const result = await db.prepare(`INSERT INTO reports(receipt,kind,details)
    SELECT ?,?,? WHERE (SELECT COUNT(*) FROM reports WHERE received >= datetime('now','start of day')) < 2000
    ON CONFLICT(receipt) DO NOTHING`).bind(receipt, data.kind, data.details.trim()).run();
  if (!result.meta.changes && !await db.prepare('SELECT 1 FROM reports WHERE receipt=?').bind(receipt).first()) {
    return message('Please try again later.', 429);
  }
  return message('Received.', 201);
}

export async function reportInbox(request, db, message, escape) {
  if (request.method !== 'GET') return message('Use GET.', 405, { Allow: 'GET' });
  if (!db) return message('Reporting is unavailable.', 503);
  const cursor = Number(new URL(request.url).searchParams.get('before') ?? Number.MAX_SAFE_INTEGER);
  if (!Number.isSafeInteger(cursor) || cursor <= 0) return message('Invalid page.', 400);
  const { results } = await db.prepare('SELECT sequence,kind,details,received FROM reports WHERE sequence < ? ORDER BY sequence DESC LIMIT 51').bind(cursor).all();
  const rows = results.slice(0, 50);
  const cards = rows.map(r => `<article><h2>${r.kind === 'bug' ? 'Bug report' : 'Crash report'}</h2><small>${escape(r.received)} UTC</small><pre style="white-space:pre-wrap;overflow-wrap:anywhere">${escape(r.details)}</pre></article>`).join('');
  return message(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Reports · Folders</title><link rel="stylesheet" href="/style.css"><body class="publisher-shell">${publisherNav('/upload/reports')}<main class="publisher releases"><h1>Reports</h1>${cards || '<p>No reports received yet.</p>'}${results.length > 50 ? '<a href="?before=' + rows.at(-1).sequence + '">Older reports</a>' : ''}</main></html>`, 200,
    { 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': "default-src 'none'; style-src 'self' 'unsafe-inline'; img-src 'self'; frame-ancestors 'none'; base-uri 'none'" });
}
