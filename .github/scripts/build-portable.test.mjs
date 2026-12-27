import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { fileURLToPath } from "node:url";

const script = readFileSync(
  fileURLToPath(new URL("./build-portable.ps1", import.meta.url)),
  "utf8",
);

test("portable package script keeps a strict seven-file allowlist", () => {
  for (const entry of [
    "Drift/chrome-extension/capture.js",
    "Drift/chrome-extension/host.js",
    "Drift/chrome-extension/manifest.json",
    "Drift/chrome-extension/store-icon-128.png",
    "Drift/chrome-extension/worker.js",
    "Drift/drift.exe",
    "Drift/portable.flag",
  ]) {
    assert.match(script, new RegExp(entry.replaceAll("/", "[\\\\/]")));
  }
  assert.match(script, /drift-\{0\}-windows-x64-portable\.zip/);
  assert.match(script, /Compress-Archive/);
});

test("portable package script rejects invalid versions and missing assets", () => {
  assert.match(script, /Invalid release version/);
  assert.match(script, /Missing Chrome extension asset/);
});
