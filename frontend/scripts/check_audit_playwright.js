const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch({ args: ['--no-sandbox', '--disable-setuid-sandbox'] });
  const context = await browser.newContext();
  const page = await context.newPage();

  page.on('console', msg => {
    try {
      const args = msg.args();
      const vals = args.map(a => a.jsonValue ? a.jsonValue().catch(() => '<unserializable>') : Promise.resolve(a.toString()));
      Promise.all(vals).then(vs => console.log('PAGE_CONSOLE:', msg.type(), ...vs));
    } catch (e) {
      console.log('PAGE_CONSOLE_ERR', msg.text());
    }
  });

  page.on('pageerror', err => console.log('PAGE_ERROR', err.toString()));
  page.on('requestfinished', async (req) => {
    try {
      const url = req.url();
      if (url.includes('/api/admin/audit/logs')) {
        const res = req.response();
        const status = res ? res.status() : 'no-response';
        let body = null;
        try { body = await res.json(); } catch (e) { body = await res.text().catch(()=>'<unreadable>'); }
        console.log('NETWORK_API', url, status, body);
      }
    } catch (e) { console.error('requestfinished err', e); }
  });

  const url = process.env.AUDIT_URL || 'http://localhost:3001/admin/audit';
  console.log('Opening', url);
  try {
    const resp = await page.goto(url, { waitUntil: 'networkidle' , timeout: 30000});
    console.log('Navigation status', resp && resp.status());
    // wait a bit for client-side logs
    await page.waitForTimeout(3000);
  } catch (e) {
    console.error('Goto error', e);
  }

  // take screenshot
  try {
    await page.screenshot({ path: 'audit_page.png', fullPage: true });
    console.log('Saved screenshot: audit_page.png');
  } catch (e) { console.error('screenshot error', e); }

  await browser.close();
})();
