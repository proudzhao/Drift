import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const extension = fileURLToPath(new URL('../chrome-extension/', import.meta.url));
const output = fileURLToPath(new URL('../.chrome-extension-build/', import.meta.url));
const archiveName = 'drift-chrome-web-store-draft.zip';
const icon = 'store-icon-128.png';

const manifest = JSON.parse(readFileSync(join(extension, 'manifest.json'), 'utf8'));
delete manifest.key;
manifest.name = 'Drift · B 站视频弹幕';
manifest.icons = { 128: icon };

const worker = readFileSync(join(extension, 'worker.js'), 'utf8');
const storeWorker = worker.replace(
  /^importScripts\('host\.js'\);$/m,
  "const HOST = 'app.drift.chrome_video';",
);
if (storeWorker === worker) throw new Error('The native messaging host import has changed');

mkdirSync(output, { recursive: true });
const staging = mkdtempSync(join(output, 'draft-'));
try {
  writeFileSync(join(staging, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  writeFileSync(join(staging, 'worker.js'), storeWorker);
  copyFileSync(join(extension, 'capture.js'), join(staging, 'capture.js'));
  copyFileSync(join(extension, icon), join(staging, icon));
  execFileSync('zip', ['-q', '-X', archiveName, 'manifest.json', 'worker.js', 'capture.js', icon], { cwd: staging });
  const archive = join(output, archiveName);
  renameSync(join(staging, archiveName), archive);
  console.log(archive);
} finally {
  rmSync(staging, { recursive: true, force: true });
}
