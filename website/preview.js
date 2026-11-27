const controls = document.querySelector('.controls');
const capture = document.querySelector('#capture');
const descriptions = {
  grid: 'Folders icon view of the sample Atlas project with a mountain illustration selected in the details pane.',
  details: 'Folders details view of the same Atlas project with file names, types and sizes beside the illustration preview.'
};
controls.hidden = false;
controls.addEventListener('click', event => {
  const button = event.target.closest('button[data-mode]');
  if (!button) return;
  capture.src = 'assets/' + button.dataset.mode + '.webp';
  document.querySelector('#full-capture').href = capture.src;
  document.querySelector('#full-link').href = capture.src;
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
    button.href = '/download?source=homepage';
    const size = Number.isSafeInteger(release.size) && release.size > 0
      ? ' · ' + (release.size / 1048576).toFixed(1) + ' MiB' : '';
    button.textContent = 'Download for Mac · v' + release.version + size;
  } catch {
    // The static download link also works before a release is published.
  }
}
showDownload();
