const { chromium, devices } = require('C:/Users/vishn/AppData/Local/npm-cache/_npx/e41f203b7505f1fb/node_modules/playwright');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

(async () => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'pgbuddy-browser-check-'));
  const context = await chromium.launchPersistentContext(profile, {
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: false,
    ...devices['Pixel 7'],
    viewport: { width: 320, height: 642 },
    deviceScaleFactor: 2,
    args: ['--remote-debugging-address=127.0.0.1', '--remote-debugging-port=9223'],
  });
  const page = context.pages()[0] || await context.newPage();
  await page.goto('http://localhost:3000/?compressorDebug=1', { waitUntil: 'domcontentloaded' });
  console.log('Opened actual local app. Browser control: 127.0.0.1:9223');
  console.log('Page title:', await page.title());
  context.on('close', () => process.exit(0));
})().catch(error => { console.error(error.message); process.exitCode = 1; });
