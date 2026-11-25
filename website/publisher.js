const form = document.querySelector('form');
const statusLine = document.querySelector('[role=status]');
const publishButton = form.querySelector('button');

form.addEventListener('submit', async event => {
  event.preventDefault();
  publishButton.disabled = true;
  try {
    const file = form.elements.archive.files[0];
    const version = form.elements.version.value.trim();
    if (!file || file.size > 95 * 1024 * 1024) throw new Error('Choose a ZIP file up to 95 MiB.');
    const signature = new Uint8Array(await file.slice(0, 4).arrayBuffer());
    if (signature.join(',') !== '80,75,3,4') throw new Error('Choose a ZIP containing MacFiles.app.');
    statusLine.textContent = 'Checking the ZIP…';
    const hash = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
    const checksum = Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('');
    statusLine.textContent = 'Uploading MacFiles ' + version + '…';
    const response = await fetch('/admin/releases/' + encodeURIComponent(version), {
      method: 'PUT', headers: { 'Content-Type': 'application/zip', 'X-Content-SHA256': checksum }, body: file
    });
    statusLine.textContent = await response.text();
  } catch (error) {
    statusLine.textContent = error.message;
  } finally {
    publishButton.disabled = false;
  }
});
