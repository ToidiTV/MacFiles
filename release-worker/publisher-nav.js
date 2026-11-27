const pages = [
  ['/upload', 'Upload'],
  ['/upload/stats', 'Statistics'],
  ['/upload/reports', 'Reports']
];

export function publisherNav(currentPath) {
  const links = pages.map(([path, label]) =>
    `<a href="${path}"${currentPath === path ? ' aria-current="page"' : ''}>${label}</a>`
  ).join('');
  return `<header class="publisher-header"><a class="brand" href="/" aria-label="Folders homepage"><img src="/assets/macfiles.webp" alt="" width="34" height="34">Folders Publisher</a>
    <nav aria-label="Publisher">${links}</nav></header>`;
}
