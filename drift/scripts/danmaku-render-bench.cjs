const path = require('node:path');
const { buildSync } = require('esbuild');
const { chromium } = require('playwright');

const bundle = buildSync({
  entryPoints: [path.join(__dirname, 'danmaku-render-fixture.jsx')],
  bundle: true,
  write: false,
  jsx: 'automatic',
  define: { 'process.env.NODE_ENV': '"production"' },
}).outputFiles[0].text;

async function sample(browser, density, rate) {
  const page = await browser.newPage({ viewport: { width: 1136, height: 240 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error));
  try {
    await page.setContent('<div id="root"></div>');
    await page.addStyleTag({ path: path.join(__dirname, '../src/App.css') });
    await page.addScriptTag({ content: bundle });
    await page.evaluate(density => window.mountBench(density), density);
    const session = await page.context().newCDPSession(page);
    await session.send('Performance.enable');
    async function metrics() {
      const { metrics } = await session.send('Performance.getMetrics');
      return Object.fromEntries(metrics.map(({ name, value }) => [name, value]));
    }
    const before = await metrics();
    const result = await page.evaluate(rate => window.runBench(rate), rate);
    const after = await metrics();
    if (errors.length) throw errors[0];
    if (!result.started || !result.frames || result.sent !== rate * 10 || result.scStarted !== 1) {
      throw new Error(`Invalid sample: ${JSON.stringify(result)}`);
    }
    return {
      density, rate, ...result,
      mainTaskMs: Math.round((after.TaskDuration - before.TaskDuration) * 1000),
      heapDeltaKiB: Math.round((after.JSHeapUsedSize - before.JSHeapUsedSize) / 1024),
    };
  } finally {
    await page.close();
  }
}

async function main() {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    console.log(process.platform, browser.version());
    for (const [density, rate] of [['low', 5], ['medium', 50], ['high', 200]]) {
      console.log(await sample(browser, density, rate));
    }
  } finally {
    await browser.close();
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
