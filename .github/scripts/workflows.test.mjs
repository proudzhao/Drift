import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';

const workflows = new URL('../workflows/', import.meta.url);
const read = file => readFileSync(new URL(file, workflows), 'utf8');

test('four read-only builds and one release are the only manual entries', () => {
  const builds = ['build-all.yml', 'build-macos.yml', 'build-windows-portable.yml', 'build-windows.yml'];
  assert.deepEqual(readdirSync(workflows).filter(name => /\.ya?ml$/.test(name)).sort(), [...builds, 'release.yml']);
  for (const file of builds) {
    const source = read(file);
    assert.match(source, /workflow_dispatch:/);
    assert.match(source, /run_tests:\s+description: .*\s+type: boolean\s+default: true/);
    assert.match(source, /contents: read/);
    assert.doesNotMatch(source, /secrets\.|contents: write|gh release/);
    assert.match(source, /uses: .\/\.github\/actions\/desktop-build/);
    assert.match(source, /run_tests: \$\{\{ inputs.run_tests \}\}/);
  }
});

test('portable is a single ZIP, and all daily packages expire in 14 days', () => {
  const action = read('../actions/desktop-build/action.yml');
  assert.match(action, /--no-bundle/);
  assert.match(action, /build-portable\.ps1/);
  assert.match(action, /archive: false/);
  assert.match(action, /retention-days: 14/);
  assert.match(action, /test:chrome-app/);
  assert.match(read('build-windows-portable.yml'), /target: portable/);
  assert.match(read('build-macos.yml'), /options: \[all, aarch64, x86_64\]/);
});

test('release cannot opt out of tests or default to public', () => {
  const source = read('release.yml');
  assert.match(source, /\n      draft:\s+description: .*\s+type: boolean\s+default: true/);
  assert.doesNotMatch(source, /inputs.run_tests/);
  assert.match(source, /run_tests: 'true'/);
  assert.match(source, /concurrency:/);
  assert.match(source, /needs.build.result == 'success'/);
});
