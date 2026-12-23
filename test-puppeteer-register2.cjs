const puppeteer = require('puppeteer');

(async () => {
  const browser = await puppeteer.launch({ args: ['--no-sandbox', '--disable-setuid-sandbox'] });
  const page = await browser.newPage();
  
  try {
    console.log("Navigating to http://localhost:3000/");
    await page.goto('http://localhost:3000/', { waitUntil: 'networkidle0', timeout: 15000 });
    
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
          if (placeholder.includes('Full Name') || placeholder.includes('Your Name')) await input.type('Test User2');
          if (placeholder.includes('Organization') || placeholder.includes('Restaurant Name')) await input.type('Test Org2');
          if (placeholder.includes('Email')) await input.type(`testuser2_${Date.now()}@example.com`);
          if (placeholder.includes('Password')) await input.type('password123');
        }
        
        await page.click('button[type="submit"]');
        await new Promise(r => setTimeout(r, 8000)); 
        
        let rootHTML = await page.evaluate(() => document.getElementById('root')?.innerHTML || 'ROOT EMPTY');
        console.log('--- ROOT HTML ---');
        console.log(rootHTML);
      }
    }
    
  } catch (e) {
  }
  await browser.close();
})();
