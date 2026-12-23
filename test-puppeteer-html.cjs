const puppeteer = require('puppeteer');
(async () => {
  const browser = await puppeteer.launch({ args: ['--no-sandbox', '--disable-setuid-sandbox'] });
  const page = await browser.newPage();
  try {
    await page.goto('http://localhost:3000/', { waitUntil: 'networkidle0', timeout: 15000 });
    let rootHTML = await page.evaluate(() => document.getElementById('root')?.innerHTML || 'ROOT EMPTY');
    console.log(rootHTML);
  } catch (e) {
  }
  await browser.close();
})();
