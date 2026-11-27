import { releasedNotes } from './changelog.js';
import { build } from 'esbuild';
import { readFile, writeFile } from 'node:fs/promises';

const license = await readFile(new URL('./node_modules/jose/LICENSE.md', import.meta.url), 'utf8');
const result = await build({
  define: { FOLDERS_RELEASE_NOTES: JSON.stringify(await releasedNotes()) },
  entryPoints: ['worker.js'], bundle: true, format: 'esm', target: 'es2022', write: false,
  banner: { js: '/* Generated from release-worker/worker.js. Run npm run build there.\n\n' + license + '*/' }
});
await writeFile('../website/_worker.js', result.outputFiles[0].text.replace(/\r?\n/g, '\r\n'));
