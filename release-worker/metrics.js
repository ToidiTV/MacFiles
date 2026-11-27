const increment = `INSERT INTO release_counts (day, event, source, version, requests)
  VALUES (strftime('%Y-%m-%d', 'now'), ?, ?, ?, 1)
  ON CONFLICT(day, event, source, version) DO UPDATE SET requests = requests + 1`;

export function countRequest(env, ctx, request, event, source, version = '') {
  if (request.method !== 'GET' || !env.RELEASE_METRICS) return;
  ctx.waitUntil(env.RELEASE_METRICS.prepare(increment).bind(event, source, version).run()
    .catch(() => console.error('Release counter write failed')));
}

export async function releaseMetrics(database) {
  const [totals, daily] = await database.batch([
    database.prepare('SELECT event, source, SUM(requests) AS requests FROM release_counts GROUP BY event, source ORDER BY event, source'),
    database.prepare(`SELECT day, event, source, version, requests FROM release_counts
      WHERE day >= date('now', '-29 days') ORDER BY day DESC, event, source, version`)
  ]);
  return { timezone: 'UTC', totals: totals.results, last30Days: daily.results };
}
