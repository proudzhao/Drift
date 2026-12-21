import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

const root = new URL('../src-tauri/', import.meta.url);
const read = path => readFileSync(new URL(path, root), 'utf8');
const { bundle } = JSON.parse(read('tauri.macos.conf.json'));
const files = new Map(Object.entries(bundle.resources).map(([source, target]) => [target, source]));
const resource = name => read(files.get(`chrome-extension/${name}`));
const manifest = JSON.parse(resource('manifest.json'));

test('Windows bundles the same local Chrome extension as macOS', () => {
  const windows = JSON.parse(read('tauri.windows.conf.json'));
  assert.deepEqual(windows.bundle.resources, bundle.resources);
});

test('macOS ships only the local extension assets and click-scoped permissions', () => {
  assert.deepEqual([...files.keys()].filter(path => path.startsWith('chrome-extension/')).sort(),
    ['capture.js', 'host.js', 'manifest.json', 'store-icon-128.png', 'worker.js'].map(name => `chrome-extension/${name}`));
  assert.deepEqual(manifest.permissions, ['activeTab', 'scripting', 'nativeMessaging']);
  assert.equal(manifest.host_permissions, undefined);
  assert.equal(manifest.content_scripts, undefined);
  assert.equal(manifest.manifest_version, 3);
  assert.equal(manifest.icons[128], 'store-icon-128.png');
  assert.ok(readFileSync(new URL(files.get('chrome-extension/store-icon-128.png'), root)).length);
  assert.equal(resource('capture.js'), read('../chrome-extension/capture.js'));
});

function extensionIdentity(load) {
  const config = JSON.parse(load('manifest.json'));
  const id = createHash('sha256').update(Buffer.from(config.key, 'base64')).digest('hex')
    .slice(0, 32).replace(/./g, digit => String.fromCharCode(97 + parseInt(digit, 16)));
  const context = {
    chrome: { action: { onClicked: { addListener() {} } } },
    importScripts: name => runInNewContext(load(name), context),
  };
  const host = runInNewContext(`${load(config.background.service_worker)}\nHOST`, context);
  return { id, host };
}

for (const [variant, load, id] of [
  ['local', resource, 'pinnmkoigljndeodpofbbhllkkafpjoa'],
  ['preview', name => read(`../chrome-extension/${name}`), 'idbahpdmejpacifalaaomehlalhceafa'],
]) {
  test(`${variant} worker and public key match the Rust host`, () => {
    const host = `app.drift.chrome_video_${variant}`;
    assert.deepEqual(extensionIdentity(load), { id, host });
    const rust = read('src/chrome_video_host.rs');
    assert.ok(rust.includes(`"chrome-extension://${id}/"`));
    assert.ok(rust.includes(`"${host}"`));
  });
}
