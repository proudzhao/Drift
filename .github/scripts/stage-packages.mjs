import { copyFileSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

export function packageFiles(target, version, release) {
  const files = new Map();
  const add = (path, suffix, signed = false) => {
    const name = `drift-${version}-${suffix}`;
    files.set(path, name);
    if (signed && release) files.set(`${path}.sig`, `${name}.sig`);
  };
  if (target === 'windows' || target === 'installers') {
    add(`release/bundle/nsis/drift_${version}_x64-setup.exe`, 'windows-x64-setup.exe', true);
    add(`release/bundle/msi/drift_${version}_x64_en-US.msi`, 'windows-x64.msi', true);
  }
  if (target === 'windows' || target === 'portable') {
    add(`release/bundle/portable/drift-${version}-windows-x64-portable.zip`, 'windows-x64-portable.zip');
  }
  if (target === 'aarch64' || target === 'x86_64') {
    const arch = target === 'aarch64' ? target : 'x64';
    const base = `${target}-apple-darwin/release/bundle`;
    add(`${base}/dmg/drift_${version}_${arch}.dmg`, `darwin-${arch}.dmg`);
    if (release) add(`${base}/macos/drift.app.tar.gz`, `darwin-${arch}.app.tar.gz`, true);
  }
  if (!files.size) throw new Error(`Unknown target: ${target}`);
  return files;
}

export function stage(files, root, output) {
  mkdirSync(output);
  for (const [path, name] of files) {
    const source = join(root, path);
    const stat = statSync(source);
    if (!stat.isFile() || !stat.size) throw new Error(`Invalid package: ${name}`);
    copyFileSync(source, join(output, name));
  }
}

if (import.meta.main) {
  const { version } = JSON.parse(readFileSync('drift/src-tauri/tauri.conf.json', 'utf8'));
  const files = packageFiles(process.env.TARGET, version, process.env.RELEASE === 'true');
  stage(files, 'drift/src-tauri/target', 'packages');
}
