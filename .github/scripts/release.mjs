import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { releaseAssets } from './release-assets.mjs';

export function releaseMode(env) {
  if (env.VALIDATE_ONLY === 'true' && env.REPAIR_DRAFT === 'true') {
    throw new Error('validate_only and repair_draft are mutually exclusive');
  }
  if (env.VALIDATE_ONLY === 'true') return 'validate';
  if (env.REPAIR_DRAFT === 'true') return 'repair';
  return env.DRAFT === 'false' ? 'publish' : 'draft';
}

function snapshot(release) {
  const assets = release.assets.map(({ name, apiUrl, size, updatedAt }) => ({ name, apiUrl, size, updatedAt }));
  return JSON.stringify({ ...release, assets: assets.sort((left, right) => left.name.localeCompare(right.name)) });
}

export function finalize(env, gh, directory = 'packages') {
  const mode = releaseMode(env);
  const tag = env.RELEASE_TAG;
  const plan = releaseAssets(env.GITHUB_REPOSITORY, tag);
  const view = () => JSON.parse(gh('view', tag, '--json', 'tagName,isDraft,isPrerelease,assets,body'));
  const download = () => gh('download', tag, '--pattern', 'latest.json', '--output', '-');
  const fresh = mode === 'draft' || mode === 'publish';
  const prerelease = env.PRERELEASE === 'true';
  let expectedManifest;
  let expectedBody;
  if (fresh) {
    const existing = gh('list', '--limit', '1000', '--json', 'tagName');
    if (JSON.parse(existing).some(item => item.tagName === tag)) throw new Error('Release or draft already exists');
    const notes = env.RELEASE_NOTES ?? '';
    const data = plan.manifest(notes, name => readFileSync(`${directory}/${name}`, 'utf8'));
    expectedManifest = JSON.stringify(data, null, 2);
    expectedBody = plan.notesWithDownloads(notes);
    writeFileSync(`${directory}/latest.json`, expectedManifest);
    const files = plan.names.map(name => `${directory}/${name}`);
    for (const file of files) {
      const stat = statSync(file);
      if (!stat.isFile() || !stat.size) throw new Error(`Empty package: ${file}`);
    }
    gh('create', tag, '--draft', '--target', env.GITHUB_SHA, '--title', `Drift ${tag}`,
      '--notes', expectedBody, ...(prerelease ? ['--prerelease'] : []), ...files);
  }

  const release = view();
  const original = download();
  const data = JSON.parse(original);
  const changed = plan.validate(release, data, mode);
  const assertUnchanged = () => {
    if (snapshot(view()) !== snapshot(release)) throw new Error('Release changed during validation');
  };
  if (mode === 'validate') return !release.isDraft && !release.isPrerelease;
  if (mode === 'repair') {
    assertUnchanged();
    if (changed) {
      const fixed = JSON.stringify(data, null, 2);
      mkdirSync(directory, { recursive: true });
      const path = `${directory}/latest.json`;
      writeFileSync(path, fixed);
      try {
        gh('upload', tag, path, '--clobber');
      } catch (error) {
        writeFileSync(path, original);
        gh('upload', tag, path);
        throw error;
      }
      if (download() !== fixed) throw new Error('Repaired manifest differs after upload');
    }
    const notes = plan.notesWithDownloads(release.body ?? '');
    if (notes !== release.body) gh('edit', tag, '--notes', notes);
    return false;
  }

  if (original !== expectedManifest || release.isPrerelease !== prerelease ||
      release.body.replaceAll('\r\n', '\n').trim() !== expectedBody.replaceAll('\r\n', '\n').trim()) {
    throw new Error('Draft differs from the assembled release');
  }
  if (mode === 'draft') return false;
  assertUnchanged();
  gh('edit', tag, '--draft=false');
  return !prerelease;
}

if (import.meta.main) {
  const env = process.env;
  const mode = releaseMode(env);
  const plan = releaseAssets(env.GITHUB_REPOSITORY, env.RELEASE_TAG);
  if (process.argv[2] === 'check') {
    if (mode === 'draft' || mode === 'publish') {
      const { version } = JSON.parse(readFileSync('drift/src-tauri/tauri.conf.json', 'utf8'));
      if (version !== plan.version) throw new Error(`Expected release tag v${version}`);
    }
  } else if (process.argv[2] === 'finalize') {
    const gh = (...args) => execFileSync('gh', ['release', ...args, '--repo', env.GITHUB_REPOSITORY], { encoding: 'utf8' });
    if (finalize(env, gh)) {
      const url = `https://github.com/${env.GITHUB_REPOSITORY}/releases/latest/download/latest.json`;
      try {
        const content = execFileSync('curl', ['-fsSL', '--retry', '3', '--max-time', '30', url], { encoding: 'utf8' });
        const latest = JSON.parse(content);
        if (!latest.version || (mode === 'publish' && latest.version !== plan.version)) throw new Error('Unexpected latest version');
      } catch (error) {
        console.error('::error::Release is already public, but latest.json verification failed.');
        throw error;
      }
    }
  } else {
    throw new Error('Expected check or finalize');
  }
}
