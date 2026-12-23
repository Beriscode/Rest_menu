const puppeteer = require('puppeteer');

(async () => {
  const browser = await puppeteer.launch({ args: ['--no-sandbox', '--disable-setuid-sandbox'] });
  const page = await browser.newPage();
  
  try {
    const targetUrl = 'https://ais-dev-exlgjivlxgulzn22rocbbm-254989623216.europe-west2.run.app/';
    console.log("Navigating to " + targetUrl);
    await page.goto(targetUrl, { waitUntil: 'networkidle0', timeout: 15000 });
    
    let rootHTML = await page.evaluate(() => document.getElementById('root')?.innerHTML || 'ROOT EMPTY');
    console.log(rootHTML);
    
  } catch (e) {
    console.log('ERROR:', e.message);
  }
  await browser.close();
})();
