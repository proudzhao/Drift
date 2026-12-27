import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { packageFiles, stage } from './stage-packages.mjs';
import { releaseAssets } from './release-assets.mjs';
import { finalize, releaseMode } from './release.mjs';

const env = { GITHUB_REPOSITORY: 'example/Drift', RELEASE_TAG: 'v1.2.3', RELEASE_NOTES: '测试更新', GITHUB_SHA: '123' };
const plan = releaseAssets(env.GITHUB_REPOSITORY, env.RELEASE_TAG);

function temp(context) {
  const path = mkdtempSync(join(tmpdir(), 'drift-build-'));
  context.after(() => rmSync(path, { recursive: true, force: true }));
  return path;
}

test('daily packages match all five downloads without updater archives or signatures', () => {
  const names = target => [...packageFiles(target, plan.version, false).values()];
  assert.deepEqual(names('windows'), [...names('installers'), ...names('portable')]);
  assert.deepEqual(names('portable'), ['drift-1.2.3-windows-x64-portable.zip']);
  const all = [...names('windows'), ...names('aarch64'), ...names('x86_64')];
  assert.deepEqual(all.sort(), plan.names.filter(name => !name.endsWith('.gz') && name !== 'latest.json').sort());
  assert.throws(() => names('unknown'), /Unknown target/);
});

test('missing or empty files fail even without running app tests', context => {
  const dir = temp(context);
  const files = new Map([['test.exe', 'out.exe']]);
  assert.throws(() => stage(files, dir, join(dir, 'missing')), /ENOENT/);
  writeFileSync(join(dir, 'test.exe'), '');
  assert.throws(() => stage(files, dir, join(dir, 'empty')), /Invalid package/);
});

function fixture(context) {
  const dir = temp(context);
  for (const target of ['windows', 'aarch64', 'x86_64']) {
    for (const file of packageFiles(target, plan.version, true).values()) writeFileSync(join(dir, file), file);
  }
  const state = {
    calls: [], existing: [], data: plan.manifest(env.RELEASE_NOTES, name => name),
    release: {
      tagName: env.RELEASE_TAG, isDraft: true, isPrerelease: false, body: env.RELEASE_NOTES,
      assets: plan.names.map(name => ({ name, size: 1, apiUrl: `https://api.example/${name}` })),
    },
  };
  function gh(command, ...args) {
    state.calls.push(command);
    if (command === 'list') return JSON.stringify(state.existing);
    if (command === 'create') {
      assert.ok(args.includes('--draft'));
      assert.deepEqual(args.slice(-8), plan.names.map(name => `${dir}/${name}`));
      state.release.body = args[args.indexOf('--notes') + 1];
      state.release.isPrerelease = args.includes('--prerelease');
      state.data = JSON.parse(readFileSync(join(dir, 'latest.json')));
    } else if (command === 'download') return JSON.stringify(state.data, null, 2);
    else if (command === 'view') return JSON.stringify(state.release);
    else if (command === 'upload') state.data = JSON.parse(readFileSync(args[1]));
    else if (command === 'edit' && args.includes('--draft=false')) state.release.isDraft = false;
    else if (command === 'edit' && args.includes('--notes')) state.release.body = args[2];
    else assert.fail(`Unexpected command ${command}`);
  }
  state.run = options => finalize({ ...env, ...options }, gh, dir);
  return state;
}

test('default creates a draft with 8 assets, 5 links and 7 updater aliases, never a portable updater', context => {
  const state = fixture(context);
  assert.equal(state.run(), false);
  assert.deepEqual(state.calls, ['list', 'create', 'view', 'download']);
  assert.equal(state.release.body.match(/\]\(https:/g).length, 5);
  assert.equal(state.data.notes, env.RELEASE_NOTES);
  assert.equal(Object.keys(state.data.platforms).length, 7);
  assert.doesNotMatch(JSON.stringify(state.data), /portable/);
});

test('only explicit publication edits a validated draft; prereleases skip latest', context => {
  for (const prerelease of [false, true]) {
    const state = fixture(context);
    assert.equal(state.run({ DRAFT: 'false', PRERELEASE: String(prerelease) }), !prerelease);
    assert.deepEqual(state.calls, ['list', 'create', 'view', 'download', 'view', 'edit']);
  }
});

test('existing drafts and published tags cannot be overwritten', context => {
  const state = fixture(context);
  state.existing.push(state.release);
  assert.throws(() => state.run(), /already exists/);
  assert.deepEqual(state.calls, ['list']);
});

test('missing assets prevent publishing, and a published release cannot be repaired', context => {
  const state = fixture(context);
  state.release.assets[4].size = 0;
  assert.throws(() => state.run({ DRAFT: 'false' }), /empty asset/);
  state.release.isDraft = false;
  assert.throws(() => state.run({ REPAIR_DRAFT: 'true' }), /published/);
  assert.ok(!state.calls.includes('edit'));
});

test('validation is read-only and rejects bad signatures, targets and URLs', context => {
  for (const change of [
    platforms => { platforms['windows-x86_64'].signature = ' '; },
    platforms => { platforms['windows-x86_64-nsis'].signature = 'wrong'; },
    platforms => { platforms.portable = {}; },
    platforms => { platforms['darwin-aarch64'].url = 'https://example.org/other'; },
  ]) {
    const state = fixture(context);
    change(state.data.platforms);
    assert.throws(() => state.run({ VALIDATE_ONLY: 'true', DRAFT: 'false' }));
    assert.deepEqual(state.calls, ['view', 'download']);
  }
  assert.throws(() => releaseMode({ REPAIR_DRAFT: 'true', VALIDATE_ONLY: 'true' }), /mutually exclusive/);
});

test('repair only accepts exact matching API URLs and never publishes', context => {
  const state = fixture(context);
  const entry = state.data.platforms['windows-x86_64'];
  const direct = entry.url;
  entry.url = state.release.assets[1].apiUrl;
  const repair = { REPAIR_DRAFT: 'true', DRAFT: 'false' };
  assert.throws(() => state.run(repair), /Unexpected URL/);
  entry.url = state.release.assets[0].apiUrl;
  state.run(repair);
  assert.equal(state.data.platforms['windows-x86_64'].url, direct);
  assert.equal(state.release.isDraft, true);
  const body = state.release.body;
  assert.ok(body.endsWith(env.RELEASE_NOTES));
  state.run(repair);
  assert.equal(state.release.body, body);
});
