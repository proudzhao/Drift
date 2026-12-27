export function releaseAssets(repo, tag) {
  if (!/^v\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/.test(tag)) throw new Error('Invalid release tag');
  const version = tag.slice(1);
  const base = `https://github.com/${repo}/releases/download/${tag}`;
  const file = suffix => `drift-${version}-${suffix}`;
  const exe = file('windows-x64-setup.exe');
  const msi = file('windows-x64.msi');
  const portable = file('windows-x64-portable.zip');
  const apple = file('darwin-aarch64.dmg');
  const intel = file('darwin-x64.dmg');
  const updates = new Map([
    [exe, ['windows-x86_64', 'windows-x86_64-nsis']],
    [msi, ['windows-x86_64-msi']],
    [file('darwin-aarch64.app.tar.gz'), ['darwin-aarch64', 'darwin-aarch64-app']],
    [file('darwin-x64.app.tar.gz'), ['darwin-x86_64', 'darwin-x86_64-app']],
  ]);
  const names = [...updates.keys(), portable, apple, intel, 'latest.json'];
  const downloads = [
    '## 📦 下载安装', '', '| 操作系统 | 安装包 |', '| --- | --- |',
    `| Windows x64 | [EXE（推荐）](${base}/${exe}) · [MSI](${base}/${msi}) |`,
    `| Windows x64 便携版 | [下载 ZIP](${base}/${portable}) |`,
    `| macOS Apple Silicon | [下载 DMG](${base}/${apple}) |`,
    `| macOS Intel | [下载 DMG](${base}/${intel}) |`, '',
    '> `.app.tar.gz` 和 `latest.json` 用于应用内更新，无需手动下载。',
  ].join('\n');

  function notesWithDownloads(notes = '') {
    if (notes.replaceAll('\r\n', '\n').startsWith(downloads)) return notes;
    return notes.trim() ? `${downloads}\n\n${notes}` : downloads;
  }

  function manifest(notes, readSignature) {
    const platforms = {};
    for (const [name, aliases] of updates) {
      const signature = readSignature(`${name}.sig`).trim();
      if (!signature) throw new Error(`Missing signature: ${name}`);
      for (const alias of aliases) platforms[alias] = { url: `${base}/${name}`, signature };
    }
    return { version, notes, pub_date: new Date().toISOString(), platforms };
  }

  function validate(release, data, mode) {
    const { assets, isDraft, tagName } = release;
    if (tagName !== tag || String(data.version).replace(/^v/, '') !== version) throw new Error('Version mismatch');
    if (mode !== 'validate' && !isDraft) throw new Error('Refusing to modify a published release');
    if (mode !== 'validate' && assets.length !== names.length) throw new Error('Unexpected asset count');
    for (const name of names) {
      if (!assets.some(asset => asset.name === name && asset.size > 0)) throw new Error(`Missing or empty asset: ${name}`);
    }
    const platforms = data.platforms ?? {};
    if (Object.keys(platforms).length !== 7) throw new Error('Unexpected updater targets');
    let changed = false;
    for (const [name, aliases] of updates) {
      const file = assets.find(asset => asset.name === name);
      const signature = platforms[aliases[0]]?.signature;
      if (typeof signature !== 'string' || !signature.trim()) throw new Error(`Missing signature: ${name}`);
      for (const alias of aliases) {
        const entry = platforms[alias];
        if (entry?.signature !== signature) throw new Error(`Missing entry or mismatched signature: ${alias}`);
        const url = `${base}/${name}`;
        if (entry.url === url) continue;
        if (mode !== 'repair' || !file.apiUrl || entry.url !== file.apiUrl) throw new Error(`Unexpected URL: ${alias}`);
        entry.url = url;
        changed = true;
      }
    }
    return changed;
  }

  return { version, names, notesWithDownloads, manifest, validate };
}
