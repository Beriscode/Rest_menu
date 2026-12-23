const puppeteer = require('puppeteer');

(async () => {
  const browser = await puppeteer.launch({ args: ['--no-sandbox', '--disable-setuid-sandbox'] });
  const page = await browser.newPage();
  
  page.on('console', msg => console.log('PAGE LOG:', msg.text()));
  page.on('pageerror', err => console.log('PAGE ERROR STACK:', err.stack || err.message));
  
  try {
    console.log("Navigating to http://localhost:3000/");
    await page.goto('http://localhost:3000/', { waitUntil: 'networkidle0', timeout: 15000 });
    
    // Check if we have email input
    const emailInput = await page.$('input[type="email"]');
    if (emailInput) {
      console.log("Found email input. Logging in...");
      await emailInput.type('owner@example.com');
      await page.type('input[type="password"]', 'password123');
      await page.click('button[type="submit"]');
      
      // Wait for navigation or network idle
      await page.waitForTimeout(3000);
      
      let rootHTML = await page.evaluate(() => document.getElementById('root')?.innerHTML || 'ROOT EMPTY');
      console.log('ROOT HTML CONTENT LENGTH AFTER LOGIN:', rootHTML.length);
      
      const hasErrorBoundary = await page.evaluate(() => document.body.innerHTML.includes('Something went wrong') || document.body.innerHTML.includes('Error'));
      console.log('Has Error Boundary or Error Text After Login:', hasErrorBoundary);
    } else {
      console.log("Could not find email input.");
    }
  } catch (e) {
    console.log('ERROR:', e.message);
  }
  await browser.close();
})();
