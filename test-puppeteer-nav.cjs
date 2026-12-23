const puppeteer = require('puppeteer');

(async () => {
  const browser = await puppeteer.launch({ args: ['--no-sandbox', '--disable-setuid-sandbox'] });
  const page = await browser.newPage();
  
  page.on('console', msg => console.log('PAGE LOG:', msg.text()));
  page.on('pageerror', err => console.log('PAGE ERROR STACK:', err.stack || err.message));
  
  try {
    console.log("Navigating to http://localhost:3000/");
    await page.goto('http://localhost:3000/', { waitUntil: 'networkidle0', timeout: 15000 });
    
    // Check what is rendered
    let rootHTML = await page.evaluate(() => document.getElementById('root')?.innerHTML || 'ROOT EMPTY');
    console.log('ROOT HTML CONTENT LENGTH:', rootHTML.length);
    
    // Maybe try to click around or see if error boundary is hit
    const hasErrorBoundary = await page.evaluate(() => document.body.innerHTML.includes('Something went wrong') || document.body.innerHTML.includes('Error'));
    console.log('Has Error Boundary or Error Text:', hasErrorBoundary);
    
  } catch (e) {
    console.log('ERROR:', e.message);
  }
  await browser.close();
})();
