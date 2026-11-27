import { publisherNav } from './publisher-nav.js';
export const statsPage = `<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>Release statistics · Folders</title>
<link rel="stylesheet" href="/style.css"><link rel="stylesheet" href="/stats.css">
<body class="stats publisher-shell">${publisherNav('/upload/stats')}
<main><div class="stats-heading"><h1>Release statistics</h1><a href="/upload/metrics">View JSON ↗</a></div>
<p id="stats-status" role="status">Loading statistics…</p><button id="retry" hidden>Try again</button>
<div id="results" hidden>
<section aria-labelledby="trend-heading"><div class="stats-controls"><h2 id="trend-heading">Daily activity</h2>
<div><label>Metric <select id="metric"></select></label><label>Period <select id="period"><option value="7">7 days</option><option value="30" selected>30 days</option></select></label></div></div>
<p id="range-label"></p><div id="plot"></div><details><summary>Daily counts</summary><div id="daily-table"></div></details></section>
<div class="breakdowns"><section><h2>Download sources</h2><p>Download requests in the selected period</p><div id="sources"></div></section>
<section><h2>Activity by release</h2><p>Downloads and update checks in the selected period</p><div id="versions"></div></section></div>
<section><h2>All-time totals</h2><dl id="totals"></dl></section>
<p class="stats-note">All dates use UTC. Counts include repeat requests. A download counts when the server starts sending the file.</p></div></main>
<script type="module" src="/stats.js"></script></body></html>`;
