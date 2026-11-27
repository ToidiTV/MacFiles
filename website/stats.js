const events = { zip_request: 'Downloads', update_check: 'Update checks', download_page: 'Download page views', history_page: 'Release history views' };
const channels = { website: 'Download page', updater: 'In-app updater', history: 'Release history', direct: 'Direct links' };
const $ = id => document.getElementById(id);
const format = new Intl.NumberFormat('en');
const dateLabel = new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', timeZone: 'UTC' });
let metrics;

function el(tag, text) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  return node;
}

function table(headings, rows) {
  const result = el('table');
  const head = result.createTHead().insertRow();
  for (const title of headings) head.append(el('th', title));
  const body = result.createTBody();
  for (const row of rows) {
    const tr = body.insertRow();
    for (const value of row) tr.insertCell().textContent = value;
  }
  return result;
}

function svgElement(tag, attributes, text) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  if (text !== undefined) node.textContent = text;
  return node;
}

function plot(days, event) {
  const width = Math.max(250, $('plot').clientWidth);
  const peak = Math.max(1, ...days.map(day => day[event]));
  const peakLabel = new Intl.NumberFormat('en', { notation: 'compact' }).format(peak);
  const left = 38, top = 20, bottom = 170, right = width - 22;
  const svg = svgElement('svg', { viewBox: `0 0 ${width} 204`, role: 'img', 'aria-label': events[event] + ' by day. Exact values appear in Daily counts.' });
  const x = i => left + i * (right - left) / (days.length - 1);
  const y = n => bottom - n * (bottom - top) / peak;
  for (const [height, label] of [[top, peakLabel], [bottom, '0']]) {
    svg.append(svgElement('line', { x1: left, x2: right, y1: height, y2: height, class: 'gridline' }));
    svg.append(svgElement('text', { x: left - 7, y: height + 4, 'text-anchor': 'end' }, label));
  }
  const points = days.map((d, i) => x(i) + ',' + y(d[event])).join(' ');
  svg.append(svgElement('polygon', { points: left + ',' + bottom + ' ' + points + ' ' + right + ',' + bottom, class: 'area' }));
  svg.append(svgElement('polyline', { points, class: 'trendline' }));
  days.forEach((d, i) => {
    const dot = svgElement('circle', { cx: x(i), cy: y(d[event]), r: 3, class: 'point' });
    dot.append(svgElement('title', {}, d.day + ' · ' + format.format(d[event]) + ' ' + events[event].toLowerCase()));
    svg.append(dot);
  });
  for (const i of [0, Math.floor(days.length / 2), days.length - 1]) {
    svg.append(svgElement('text', { x: x(i), y: 196, 'text-anchor': i === 0 ? 'start' : i === days.length - 1 ? 'end' : 'middle' }, dateLabel.format(new Date(days[i].day))));
  }
  $('plot').replaceChildren(svg);
}

function render() {
  if (!metrics) return;
  const event = $('metric').value, period = Number($('period').value);
  const today = new Date().toISOString().slice(0, 10);
  const days = Array.from({ length: period }, (_, i) => {
    const date = new Date(today);
    date.setUTCDate(date.getUTCDate() - period + i + 1);
    return { day: date.toISOString().slice(0, 10), zip_request: 0, update_check: 0, download_page: 0, history_page: 0 };
  });
  const dates = new Map(days.map(day => [day.day, day]));
  const sources = new Map(Object.keys(channels).map(key => [key, 0]));
  const versions = new Map();
  for (const row of metrics.last30Days) {
    const day = dates.get(row.day);
    if (!day || !Object.hasOwn(events, row.event)) continue;
    day[row.event] += row.requests;
    if (row.event === 'zip_request' && sources.has(row.source)) sources.set(row.source, sources.get(row.source) + row.requests);
    if (row.version && ['zip_request', 'update_check'].includes(row.event)) {
      const entry = versions.get(row.version) ?? { zip_request: 0, update_check: 0 };
      entry[row.event] += row.requests;
      versions.set(row.version, entry);
    }
  }
  const count = days.reduce((sum, day) => sum + day[event], 0);
  $('range-label').textContent = format.format(count) + ' ' + events[event].toLowerCase() + ' · ' + days[0].day + ' – ' + today + ' UTC';
  plot(days, event);
  $('daily-table').replaceChildren(table(['Date (UTC)', events[event]], days.slice().reverse().map(d => [d.day, format.format(d[event])])));
  const peak = Math.max(1, ...sources.values());
  $('sources').replaceChildren(...Array.from(sources, ([key, n]) => {
    const row = el('div'); row.className = 'source';
    const meter = el('progress'); meter.max = peak; meter.value = n; meter.setAttribute('aria-hidden', 'true');
    row.append(el('span', channels[key]), el('strong', format.format(n)), meter);
    return row;
  }));
  const sorted = Array.from(versions).sort(([a], [b]) => b.localeCompare(a, 'en', { numeric: true }));
  $('versions').replaceChildren(sorted.length ? table(['Version', 'Downloads', 'Checks'], sorted.map(([v, n]) => [v, format.format(n.zip_request), format.format(n.update_check)])) : el('p', 'No release activity in this period.'));
  $('totals').replaceChildren(...Object.entries(events).map(([key, label]) => {
    const group = el('div');
    group.append(el('dt', label), el('dd', format.format(metrics.totals.filter(row => row.event === key).reduce((sum, row) => sum + row.requests, 0))));
    return group;
  }));
}

async function load() {
  $('retry').hidden = true;
  $('stats-status').textContent = 'Loading statistics…';
  try {
    const res = await fetch('/upload/metrics', { cache: 'no-store' });
    if (!res.ok) throw new Error();
    metrics = await res.json();
    $('results').hidden = false;
    render();
    $('stats-status').textContent = '';
  } catch {
    metrics = undefined;
    $('results').hidden = true;
    $('stats-status').textContent = 'Couldn’t load statistics. Check your publisher sign-in and try again.';
    $('retry').hidden = false;
  }
}
for (const [value, label] of Object.entries(events)) $('metric').add(new Option(label, value));
$('metric').addEventListener('change', render);
$('period').addEventListener('change', render);
$('retry').addEventListener('click', load);
let lastWidth;
new ResizeObserver(([entry]) => {
  if (entry.contentRect.width !== lastWidth) { lastWidth = entry.contentRect.width; render(); }
}).observe($('plot'));
load();
