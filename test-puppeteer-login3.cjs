const puppeteer = require('puppeteer');

(async () => {
  const browser = await puppeteer.launch({ args: ['--no-sandbox', '--disable-setuid-sandbox'] });
  const page = await browser.newPage();
  
  page.on('console', msg => console.log('PAGE LOG:', msg.text()));
  page.on('pageerror', err => console.log('PAGE ERROR STACK:', err.stack || err.message));
  
  try {
    const targetUrl = 'https://ais-dev-exlgjivlxgulzn22rocbbm-254989623216.europe-west2.run.app/';
    console.log("Navigating to " + targetUrl);
    await page.goto(targetUrl, { waitUntil: 'networkidle0', timeout: 15000 });
    
    // Find Staff Console button
    const buttons = await page.$$('button');
    let staffBtn = null;
    for (const btn of buttons) {
      const text = await page.evaluate(el => el.textContent, btn);
      if (text.includes('Staff Console')) {
        staffBtn = btn;
        break;
      }
    }
    
    if (staffBtn) {
      console.log("Found Staff Console button. Clicking...");
      await staffBtn.click();
      await new Promise(r => setTimeout(r, 1000)); // Wait for transition
      
      const emailInput = await page.$('input[type="email"]');
      if (emailInput) {
        console.log("Found email input. Logging in...");
        await emailInput.type('owner@example.com');
        await page.type('input[type="password"]', 'password123');
        await page.click('button[type="submit"]');
        
        await new Promise(r => setTimeout(r, 5000)); // Wait for login and load
        
        let rootHTML = await page.evaluate(() => document.getElementById('root')?.innerHTML || 'ROOT EMPTY');
        console.log('ROOT HTML CONTENT LENGTH AFTER LOGIN:', rootHTML.length);
        
        const hasErrorBoundary = await page.evaluate(() => document.body.innerHTML.includes('Something went wrong') || document.body.innerHTML.includes('Error') || document.body.innerHTML.includes('Failed to'));
        console.log('Has Error Boundary or Error Text After Login:', hasErrorBoundary);
      } else {
        console.log("Could not find email input after clicking Staff Console.");
      }
    } else {
      console.log("Could not find Staff Console button.");
    }
    
  } catch (e) {
    console.log('ERROR:', e.message);
  }
  await browser.close();
})();
