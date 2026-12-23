const puppeteer = require('puppeteer');
(async () => {
  const browser = await puppeteer.launch({ args: ['--no-sandbox', '--disable-setuid-sandbox'] });
  const page = await browser.newPage();
  page.on('console', msg => console.log('PAGE LOG:', msg.text()));
  page.on('pageerror', err => console.log('PAGE ERROR STACK:', err.stack || err.message));
  page.on('requestfailed', request => console.log('FAILED REQUEST:', request.url()));
  page.on('response', response => {
    if (response.status() >= 400) console.log('FAILED RESPONSE HTTP', response.status(), response.url());
  });
  try {
    await page.goto('http://localhost:3000', { waitUntil: 'networkidle0', timeout: 15000 });
  } catch (e) {
    console.log('GOTO ERROR:', e.message);
  }
  await browser.close();
})();
