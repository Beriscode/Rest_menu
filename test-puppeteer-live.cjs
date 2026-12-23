const puppeteer = require('puppeteer');
(async () => {
  const browser = await puppeteer.launch({ args: ['--no-sandbox', '--disable-setuid-sandbox'] });
  const page = await browser.newPage();
  page.on('console', msg => console.log('PAGE LOG:', msg.text()));
  page.on('pageerror', err => console.log('PAGE ERROR STACK:', err.stack || err.message));
  try {
    await page.goto('http://localhost:3000', { waitUntil: 'networkidle0', timeout: 15000 });
  } catch (e) {
    console.log('GOTO ERROR:', e.message);
  }
  try {
    const rootHTML = await page.evaluate(() => document.getElementById('root')?.innerHTML || 'ROOT EMPTY');
    console.log('ROOT HTML CONTENT LENGTH:', rootHTML.length);
    console.log('ROOT HTML CONTENT:', rootHTML.substring(0, 1000));
  } catch (e) {
    console.log('Error printing element contents:', e.message);
  }
  await browser.close();
})();
