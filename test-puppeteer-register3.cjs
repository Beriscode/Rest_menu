const puppeteer = require('puppeteer');

(async () => {
  const browser = await puppeteer.launch({ args: ['--no-sandbox', '--disable-setuid-sandbox'] });
  const page = await browser.newPage();
  
  page.on('console', msg => console.log('PAGE LOG:', msg.text()));
  page.on('pageerror', err => console.log('PAGE ERROR STACK:', err.stack || err.message));
  
  try {
    console.log("Navigating to http://localhost:3000/");
    await page.goto('http://localhost:3000/', { waitUntil: 'networkidle0', timeout: 15000 });
    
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
      await staffBtn.click();
      await new Promise(r => setTimeout(r, 1000));
      
      const links = await page.$$('a, button');
      let registerBtn = null;
      for (const btn of links) {
        const text = await page.evaluate(el => el.textContent, btn);
        if (text.includes('Need a crew account?')) {
          registerBtn = btn;
          break;
        }
      }
      
      if (registerBtn) {
        await registerBtn.click();
        await new Promise(r => setTimeout(r, 1000));
        
        const inputs = await page.$$('input');
        for (const input of inputs) {
          const placeholder = await page.evaluate(el => el.placeholder, input);
          if (placeholder.includes('Email')) await input.type(`testuser3_${Date.now()}@example.com`);
          if (placeholder.includes('Password') || placeholder.includes('••••••••')) await input.type('password123');
        }
        
        console.log("Submitting form...");
        await page.click('button[type="submit"]');
        await new Promise(r => setTimeout(r, 5000)); 
      }
    }
    
  } catch (e) {
  }
  await browser.close();
})();
