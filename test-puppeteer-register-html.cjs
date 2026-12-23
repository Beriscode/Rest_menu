const puppeteer = require('puppeteer');

(async () => {
  const browser = await puppeteer.launch({ args: ['--no-sandbox', '--disable-setuid-sandbox'] });
  const page = await browser.newPage();
  
  try {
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
        
        await page.type('input[type="email"]', `testuser_${Date.now()}@example.com`);
        await page.type('input[type="password"]', 'password123');
        
        await page.click('button[type="submit"]');
        await new Promise(r => setTimeout(r, 8000)); 
        
        let rootHTML = await page.evaluate(() => document.getElementById('root')?.innerHTML || 'ROOT EMPTY');
        console.log(rootHTML);
      }
    }
  } catch (e) {
  }
  await browser.close();
})();
