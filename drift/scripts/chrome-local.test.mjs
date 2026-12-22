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

test('follow BV, episode and season pages only on the expected origin', () => {
  const pattern = runInNewContext(`${resource('worker.js')}\nVIDEO_URL`, {
    chrome: { action: { onClicked: { addListener() {} } } }, importScripts() {},
  });
  for (const path of ['video/BV15es76gEgL/?p=2', 'bangumi/play/ep21265', 'bangumi/play/ss1172?from=home']) {
    assert.ok(pattern.test(`https://www.bilibili.com/${path}`));
  }
  for (const url of ['https://example.org/bangumi/play/ep21265', 'https://www.bilibili.com/bangumi/play/ep0',
    'https://www.bilibili.com/bangumi/play/ss1172/other']) assert.ok(!pattern.test(url));
});

test('capture ignores stale episode data and invalidates on season CID changes', () => {
  let connect, inspect;
  const messages = [];
  const video = Object.assign(new EventTarget(), {
    getClientRects: () => [1], currentTime: 1, playbackRate: 1, readyState: 4, seeking: false,
  });
  const document = Object.assign(new EventTarget(), { querySelectorAll: () => [video] });
  const location = { origin: 'https://www.bilibili.com', pathname: '/bangumi/play/ss1172' };
  const info = { episode_info: { ep_id: 21265, cid: 91549662 }, season_info: { season_id: 1172 } };
  const window = { __playinfo__: { result: { play_view_business_info: info } } };
  window.top = window;
  const context = {
    window, location, document, Event, CustomEvent, performance, URLSearchParams,
    chrome: { action: { onClicked: { addListener() {} } }, runtime: {
      onConnect: { addListener(callback) { connect = callback; } },
    } },
    importScripts() {}, setInterval(callback) { inspect = callback; },
  };
  runInNewContext(`${resource('worker.js')}\nreadPageCid()`, context);
  runInNewContext(resource('capture.js'), context);
  connect({ name: 'drift-video-preview', onDisconnect: { addListener() {} }, postMessage: msg => messages.push(msg) });
  assert.equal(messages.at(-1).sample.identity.cid, 91549662);
  window.player = { getManifest: () => ({ seasonId: 1172, episodeId: 21266, cid: 91549734 }) };
  inspect();
  assert.equal(messages.at(-2).kind, 'invalidate');
  assert.equal(messages.at(-1).sample.identity.cid, 91549734);
  location.pathname = '/bangumi/play/ep21265';
  inspect();
  assert.equal(messages.at(-2).kind, 'invalidate');
  assert.equal(messages.at(-1).sample.identity.cid, null);
  location.pathname = '/bangumi/play/ep21266';
  inspect();
  assert.equal(messages.at(-1).sample.mediaId, 'ep21266');
  assert.equal(messages.at(-1).sample.identity.cid, 91549734);
  location.pathname = '/video/BV15es76gEgL';
  inspect();
  assert.equal(messages.at(-1).kind, 'leave');
});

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
