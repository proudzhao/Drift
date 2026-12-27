import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../src-tauri/', import.meta.url));
const portable = process.env.DRIFT_TEST_PORTABLE === '1';
const windowsRoot = portable ? join(process.env.RUNNER_TEMP, 'Drift test', 'Drift') : join(root, 'target/release');
const bundle = join(root, 'target/release/bundle/macos/drift.app');
const name = 'app.drift.chrome_video_local';
const origin = 'chrome-extension://pinnmkoigljndeodpofbbhllkkafpjoa/';

test('Windows release host rejects other origins and returns a framed error when Drift is closed', {
  skip: process.platform !== 'win32',
}, () => {
  const executable = join(windowsRoot, 'drift.exe');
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

const startupMarkers = [
  'logging initialized', 'starting desktop windows', 'startup windows created',
  'recording setup failed', 'window or shortcut setup failed', 'tray setup failed', 'tray initialized',
];

function startupStatus(log, elapsed, exit, stderr = '') {
  const output = `${log}\n${stderr}`;
  const seen = startupMarkers.filter(marker => output.includes(marker));
  const details = `${Math.round(elapsed)}ms; log chars: ${log.length}; stderr chars: ${stderr.length}; startup markers: ${seen.join(', ') || 'none'}`;
  if (exit) throw new Error(`Drift exited during startup (code ${exit[0]}, signal ${exit[1]}); ${details}`);
  const ready = seen.includes('startup windows created') && seen.includes('tray initialized');
  if (!ready && elapsed >= 30000) throw new Error(`Drift startup timed out; ${details}`);
  return ready && elapsed >= 8000;
}

test('Windows startup check distinguishes cold starts, early exits and missing markers', () => {
  const starting = 'starting desktop windows';
  const windows = `${starting}\nstartup windows created`;
  const ready = `${windows}\ntray initialized`;
  assert.equal(startupStatus(ready, 4000), false);
  assert.equal(startupStatus(ready, 8000), true);
  assert.equal(startupStatus(starting, 8000), false);
  assert.equal(startupStatus(ready, 10000), true);
  assert.equal(startupStatus('', 10000, undefined, ready), true);
  assert.throws(() => startupStatus(ready, 4000, [0, null]), /exited during startup/);
  assert.throws(() => startupStatus('', 30000), /startup markers: none/);
  assert.throws(() => startupStatus(windows, 30000), /timed out.*startup windows created/);
  assert.throws(() => startupStatus('tray initialized', 30000), /timed out/);
});

test('Windows desktop reaches tray setup and survives the first 8 seconds', {
  skip: process.platform !== 'win32' || process.env.GITHUB_ACTIONS !== 'true',
  timeout: 35000,
}, async context => {
  const logs = portable ? join(windowsRoot, 'data/logs') : join(process.env.LOCALAPPDATA, 'com.proudzhao.drift', 'logs');
  const readLogs = () => existsSync(logs) ? readdirSync(logs).sort()
    .filter(file => file.startsWith('drift.log.'))
    .map(file => readFileSync(join(logs, file), 'utf8')).join('') : '';
  const offset = readLogs().length;
  const started = performance.now();
  const child = spawn(join(windowsRoot, 'drift.exe'), [], { stdio: ['ignore', 'ignore', 'pipe'] });
  let stderr = '';
  child.stderr.setEncoding('utf8').on('data', chunk => { stderr += chunk; });
  const exited = once(child, 'exit');
  context.after(() => {
    if (child.exitCode === null && child.signalCode === null && !child.killed) child.kill();
  });
  while (true) {
    const exit = await Promise.race([exited, delay(250)]);
    const output = readLogs().slice(offset);
    if (startupStatus(output, performance.now() - started, exit, stderr)) break;
  }
  assert.ok(child.kill(), 'Drift exited before the startup check finished');
  await exited;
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
