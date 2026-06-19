import { chromium } from 'playwright';

/**
 * Load a URL in a real browser, wait for it to settle, and capture both the
 * fully-rendered HTML and every asset the page requested.
 */
export async function scrape(url, { timeout = 60000, settle = 1500 } = {}) {
  const browser = await chromium.launch();
  const context = await browser.newContext({
    userAgent:
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 ' +
      '(KHTML, like Gecko) Chrome/124.0 Safari/537.36',
    viewport: { width: 1440, height: 900 },
  });
  const page = await context.newPage();

  const assets = new Map(); // absoluteUrl -> { buffer, contentType, resourceType }

  page.on('response', async (response) => {
    try {
      const rurl = response.url();
      const status = response.status();
      if (rurl === url || (status >= 300 && status < 400)) return;

      const resourceType = response.request().resourceType();
      if (!['image', 'font', 'stylesheet', 'media', 'other'].includes(resourceType)) return;

      const contentType = (response.headers()['content-type'] || '').split(';')[0].trim();
      const buffer = await response.body();
      assets.set(rurl, { buffer, contentType, resourceType });
    } catch {
      // Some responses (redirects, opaque, aborted) have no retrievable body.
    }
  });

  await page.goto(url, { waitUntil: 'networkidle', timeout });
  // Trigger lazy content and let late requests resolve.
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await page.waitForTimeout(settle);
  await page.evaluate(() => window.scrollTo(0, 0));

  const html = await page.content();
  const baseUrl = page.url();
  await browser.close();

  return { html, baseUrl, assets };
}
