const puppeteer = require('puppeteer');

(async () => {
  const browser = await puppeteer.launch({ args: ['--no-sandbox', '--disable-setuid-sandbox'] });
  const page = await browser.newPage();
  
  page.on('console', msg => console.log('PAGE LOG:', msg.text()));
  page.on('pageerror', err => console.log('PAGE ERROR STACK:', err.stack || err.message));
  
  try {
    const targetUrl = 'https://ais-dev-exlgjivlxgulzn22rocbbm-254989623216.europe-west2.run.app/';
    console.log("Navigating to " + targetUrl);
    await page.goto(targetUrl, { waitUntil: 'load', timeout: 15000 });
    
    await new Promise(r => setTimeout(r, 2000));
    let rootHTML = await page.evaluate(() => document.body.innerHTML);
    console.log("BODY HTML:", rootHTML.substring(0, 500));
    
  } catch (e) {
    console.log('ERROR:', e.message);
  }
  await browser.close();
})();
