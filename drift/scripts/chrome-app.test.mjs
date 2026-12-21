import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../src-tauri/', import.meta.url));
const bundle = join(root, 'target/release/bundle/macos/drift.app');
const name = 'app.drift.chrome_video_local';
const origin = 'chrome-extension://pinnmkoigljndeodpofbbhllkkafpjoa/';

test('Windows release host rejects other origins and returns a framed error when Drift is closed', {
  skip: process.platform !== 'win32',
}, () => {
  const executable = join(root, 'target/release/drift.exe');
  const run = caller => {
    const result = spawnSync(executable, [caller, '--parent-window=0'], {
      windowsHide: true, input: '', timeout: 5000,
    });
    if (result.error) throw result.error;
    return result;
  };
  assert.equal(run(`${origin}other`).status, 1);
  const { status, stdout } = run(origin);
  assert.equal(status, 0);
  assert.equal(stdout.readUInt32LE(), stdout.length - 4);
  assert.deepEqual(JSON.parse(stdout.subarray(4)), { kind: 'receiver-unavailable' });
});

test('Windows desktop reaches tray setup and survives the first 8 seconds', {
  skip: process.platform !== 'win32' || process.env.GITHUB_ACTIONS !== 'true',
  timeout: 15000,
}, async context => {
  const logs = join(process.env.LOCALAPPDATA, 'com.proudzhao.drift', 'logs');
  const readLogs = () => existsSync(logs) ? readdirSync(logs).sort()
    .filter(file => file.startsWith('drift.log.'))
    .map(file => readFileSync(join(logs, file), 'utf8')).join('') : '';
  const offset = readLogs().length;
  const child = spawn(join(root, 'target/release/drift.exe'), [], { stdio: 'ignore' });
  const exited = once(child, 'exit');
  const timer = setTimeout(() => child.kill(), 8000);
  context.after(() => {
    clearTimeout(timer);
    if (child.exitCode === null && !child.killed) child.kill();
  });
  const [code] = await exited;
  assert.ok(child.killed, `Drift exited during startup (code ${code})`);
  const output = readLogs().slice(offset);
  assert.ok(output.includes('startup windows created'), 'Startup did not finish creating windows');
  assert.ok(output.includes('tray initialized'), 'Startup did not reach the tray');
});

test('macOS release app ships the extension and registers only its own host', {
  skip: process.platform !== 'darwin',
}, async context => {
  const appResources = join(bundle, 'Contents/Resources');
  const { resources } = JSON.parse(readFileSync(join(root, 'tauri.macos.conf.json'))).bundle;
  const assets = Object.entries(resources).filter(([, target]) => target.startsWith('chrome-extension/'));
  assert.deepEqual(readdirSync(join(appResources, 'chrome-extension')).sort(),
    assets.map(([, target]) => target.slice('chrome-extension/'.length)).sort());
  for (const [source, target] of assets) {
    assert.deepEqual(readFileSync(join(appResources, target)), readFileSync(join(root, source)), target);
  }

  const temp = realpathSync(mkdtempSync(join(tmpdir(), 'Drift Chrome ')));
  context.after(() => rmSync(temp, { recursive: true, force: true }));
  const app = join(temp, 'drift.app');
  const executable = join(app, 'Contents/MacOS/drift');
  const profile = join(temp, 'Chrome Data');
  const file = join(profile, 'NativeMessagingHosts', `${name}.json`);
  cpSync(bundle, app, { recursive: true });

  function run(args, status = 0) {
    const result = spawnSync(executable, args, {
      env: { ...process.env, HOME: temp }, input: '', timeout: 5000,
    });
    if (result.error) throw result.error;
    assert.equal(result.status, status, result.stderr.toString());
    return result;
  }
  const register = (action, status) => run([`--${action}-chrome-video-host`, '--user-data-dir', profile], status);
  const check = () => assert.deepEqual(JSON.parse(readFileSync(file)), {
    name, description: 'Drift Chrome video', path: executable, type: 'stdio', allowed_origins: [origin],
  });

  register('install');
  check();
  register('install');
  check();
  renameSync(app, join(temp, 'previous.app'));
  cpSync(bundle, app, { recursive: true });
  check();
  register('install');
  check();
  for (const invalid of ['chrome-extension://idbahpdmejpacifalaaomehlalhceafa/', `${origin}other`]) {
    assert.match(run([invalid], 1).stderr.toString(), /unexpected Chrome extension origin/);
  }
  await context.test('returns a framed error when Drift is closed', {
    skip: existsSync(`/tmp/drift-chrome-video-local-${process.geteuid()}/preview.sock`),
  }, () => {
    const { stdout } = run([origin]);
    assert.equal(stdout.readUInt32LE(), stdout.length - 4);
    assert.deepEqual(JSON.parse(stdout.subarray(4)), { kind: 'receiver-unavailable' });
  });
  register('uninstall');
  assert.ok(!existsSync(file));
  register('uninstall');
  register('install');
  check();
  const conflict = JSON.stringify({ ...JSON.parse(readFileSync(file)), path: '/other/drift' });
  writeFileSync(file, conflict);
  for (const action of ['install', 'uninstall']) {
    assert.match(register(action, 1).stderr.toString(), /conflicting Chrome host registration/);
    assert.equal(readFileSync(file, 'utf8'), conflict);
  }
});
