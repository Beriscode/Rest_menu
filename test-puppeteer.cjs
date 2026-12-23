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
    await page.goto('http://localhost:3000/?view=CUSTOMER&table=table_1', { waitUntil: 'load', timeout: 30000 });
  } catch (e) {}
  await new Promise(r => setTimeout(r, 7000));
  try {
    const rootHTML = await page.evaluate(() => document.getElementById('root')?.innerHTML || 'ROOT EMPTY');
    console.log('ROOT HTML CONTENT:', rootHTML.substring(0, 1000));
    const debugHTML = await page.evaluate(() => document.getElementById('debug-console')?.innerHTML || 'DEBUG OVERLAY EMPTY');
    console.log('DEBUG OVERLAY CONTENT:', debugHTML.substring(0, 1000));
  } catch (e) {
    console.log('Error printing element contents:', e.message);
  }
  await browser.close();
})();
