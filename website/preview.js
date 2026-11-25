const controls = document.querySelector('.controls');
const capture = document.querySelector('#capture');
const descriptions = {
  grid: 'MacFiles icon view of the sample Atlas project with a mountain illustration selected in the details pane.',
  details: 'MacFiles details view of the same Atlas project with file names, types and sizes beside the illustration preview.'
};
controls.hidden = false;
controls.addEventListener('click', event => {
  const button = event.target.closest('button[data-mode]');
  if (!button) return;
  capture.src = 'assets/' + button.dataset.mode + '.webp';
  capture.alt = descriptions[button.dataset.mode];
  for (const option of controls.querySelectorAll('button')) {
    option.setAttribute('aria-pressed', String(option === button));
  }
});

async function showDownload() {
  if (location.protocol === 'file:') return;
  try {
    const response = await fetch('/api/releases/latest');
    if (!response.ok) return;
    const release = await response.json();
    const button = document.querySelector('.intro .action');
    button.href = '/download/' + encodeURIComponent(release.version);
    button.textContent = 'Download for Mac · ' + release.version;
  } catch {
    // Keep the explorer preview available when release storage is offline.
  }
}
showDownload();
