const form = document.querySelector('form');
const statusLine = document.querySelector('[role=status]');
const publishButton = form.querySelector('button');

form.addEventListener('submit', async event => {
  event.preventDefault();
  publishButton.disabled = true;
  try {
    const file = form.elements.archive.files[0];
    const version = form.elements.version.value.trim();
    if (!file || file.size < 512 || file.size > 95 * 1024 * 1024) throw new Error('Choose a DMG file up to 95 MiB.');
    const signature = new Uint8Array(await file.slice(-512, -508).arrayBuffer());
    if (String.fromCharCode(...signature) !== 'koly') throw new Error('Choose a DMG containing Folders.app.');
    statusLine.textContent = 'Checking the DMG…';
    const hash = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
    const checksum = Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('');
    statusLine.textContent = 'Uploading Folders ' + version + '…';
    const response = await fetch('/upload/releases/' + encodeURIComponent(version), {
      method: 'PUT', headers: { 'Content-Type': 'application/x-apple-diskimage', 'X-Content-SHA256': checksum, 'X-Release-Notes': encodeURIComponent(form.elements.notes.value.trim()) }, body: file
    });
    statusLine.textContent = await response.text();
  } catch (error) {
    statusLine.textContent = error.message;
  } finally {
    publishButton.disabled = false;
  }
});
