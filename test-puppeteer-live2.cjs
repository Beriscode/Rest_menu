const puppeteer = require('puppeteer');
(async () => {
  const browser = await puppeteer.launch({ args: ['--no-sandbox'] });
  const page = await browser.newPage();
  page.on('console', msg => console.log('PAGE LOG:', msg.text()));
  page.on('pageerror', err => console.log('PAGE ERROR STACK:', err.stack || err.message));
  page.on('requestfailed', request => console.log('FAILED REQUEST:', request.url(), request.failure()?.errorText || request.response()?.status()));
  page.on('response', response => {
    if (response.status() >= 400) console.log('FAILED RESPONSE HTTP', response.status(), response.url());
  });
  try {
    await page.goto('https://ais-dev-exlgjivlxgulzn22rocbbm-254989623216.europe-west2.run.app', { waitUntil: 'load', timeout: 30000 });
  } catch (e) {}
  await new Promise(r => setTimeout(r, 7000));
  try {
    const rootHTML = await page.evaluate(() => document.documentElement.innerHTML);
    console.log('HTML CONTENT:', rootHTML.substring(0, 1500));
  } catch (e) {
    console.log('Error printing element contents:', e.message);
  }
  await browser.close();
})();
