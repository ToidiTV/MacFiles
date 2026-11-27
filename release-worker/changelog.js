import { readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const documents = fileURLToPath(new URL('../documents/', import.meta.url));
const versionFile = /^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.md$/;

async function versions(directory) {
  return (await readdir(directory)).filter(name => versionFile.test(name))
    .map(name => name.slice(0, -3)).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
}

async function bullets(directory, version) {
  const text = await readFile(join(directory, version + '.md'), 'utf8');
  const [heading, ...lines] = text.split(/\r?\n/);
  if (heading !== '# Folders ' + version) throw new Error('Incorrect heading for ' + version);
  return lines.filter(line => line.trim()).map(line => {
    if (!line.startsWith('- ') || !line.slice(2).trim()) throw new Error('Use one bullet per change in ' + version);
    return line.slice(2).trim();
  });
}

export async function releasedNotes(directory = documents) {
  const notes = {};
  for (const version of await versions(directory)) {
    const changes = await bullets(directory, version);
    if (changes.length) notes[version] = changes;
  }
  return notes;
}

export async function wrap(version, directory = documents) {
  const active = (await versions(directory)).at(-1);
  if (!active || active !== version) throw new Error('Supply the active version: ' + active);
  if (!(await bullets(directory, version)).length) throw new Error('Add changes before wrapping ' + version);
  const [major, minor, patch] = version.split('.');
  const next = [major, minor, Number(patch) + 1].join('.');
  if (!versionFile.test(next + '.md')) throw new Error('Next patch exceeds the supported version range');
  await writeFile(join(directory, next + '.md'), '# Folders ' + next + '\r\n\r\n', { flag: 'wx' });
  return next;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log('Opened patch notes for ' + await wrap(process.argv[2]));
}
