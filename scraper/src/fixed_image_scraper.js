/**
 * Fixed scraper logic focused on reliable image extraction.
 * This module can be spliced into the existing scraper to ensure IMG tags
 * include base64 data when possible, and provide actionable diagnostics when not.
 */

const { chromium } = require('playwright');

/**
 * Extracts the page and embeds base64 image data when permitted by the browser.
 * @param {string} url
 * @param {import('./scraper').ExtractionOptions} [options]
 */
async function extractPageWithImages(url, options = {}) {
  const browser = await chromium.launch({
    headless: true,
    args: ['--disable-blink-features=AutomationControlled', '--disable-web-security']
  });

  const context = await browser.newContext({
    viewport: options.viewport ?? { width: 1440, height: 900 },
    deviceScaleFactor: 2
  });

  const page = await context.newPage();
  await page.goto(url, { waitUntil: 'networkidle' });
  await autoScroll(page);

  const result = await page.evaluate(async () => {
    const nodes = [];
    const generateId = () =>
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `node_${Math.random().toString(36).slice(2, 10)}`;
    const toBase64 = (blob) =>
      new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onloadend = () => resolve(reader.result);
        reader.onerror = reject;
        reader.readAsDataURL(blob);
      });

    const imageToPayload = async (img) => {
      const url = img.currentSrc || img.src || '';
      const naturalWidth = img.naturalWidth || img.width;
      const naturalHeight = img.naturalHeight || img.height;

      const payload = {
        url,
        data: null,
        naturalWidth,
        naturalHeight,
        needsProxy: false,
        extractionError: null
      };

      if (!url) {
        payload.extractionError = 'EMPTY_SRC';
        return payload;
      }

      if (url.startsWith('data:')) {
        payload.data = url;
        return payload;
      }

      if (url.startsWith('blob:')) {
        try {
          const response = await fetch(url);
          const blob = await response.blob();
          payload.data = await toBase64(blob);
          return payload;
        } catch (error) {
          payload.extractionError = error?.name || 'BLOB_FETCH_FAILED';
          payload.needsProxy = true;
          return payload;
        }
      }

      const absoluteUrl = (() => {
        try {
          return new URL(url, window.location.href);
        } catch {
          return null;
        }
      })();

      if (!absoluteUrl) {
        payload.extractionError = 'INVALID_URL';
        return payload;
      }

      const sameOrigin = absoluteUrl.origin === window.location.origin;

      // Attempt canvas-based extraction for same-origin images.
      if (sameOrigin) {
        try {
          const canvas = document.createElement('canvas');
          canvas.width = naturalWidth;
          canvas.height = naturalHeight;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            throw new Error('CANVAS_CONTEXT');
          }
          ctx.drawImage(img, 0, 0, naturalWidth, naturalHeight);
          payload.data = canvas.toDataURL('image/png');
          return payload;
        } catch (error) {
          payload.extractionError = error?.name || 'CANVAS_ERROR';
        }
      }

      // Fallback to fetch; may fail if CORS blocks us.
      try {
        const response = await fetch(absoluteUrl.href, { mode: 'cors', credentials: 'omit' });
        if (!response.ok) {
          throw new Error(`HTTP_${response.status}`);
        }
        const blob = await response.blob();
        payload.data = await toBase64(blob);
      } catch (error) {
        payload.extractionError = error?.name || error?.message || 'FETCH_ERROR';
        payload.needsProxy = true;
      }

      return payload;
    };

    const elements = Array.from(document.querySelectorAll('*'));
    for (const el of elements) {
      if (!(el instanceof HTMLElement)) continue;
      const rect = el.getBoundingClientRect();

      if (!rect.width || !rect.height) continue;
      const styles = getComputedStyle(el);
      if (styles.display === 'none' || styles.visibility === 'hidden') continue;

      const node = {
        id: generateId(),
        tag: el.tagName.toLowerCase(),
        type: 'FRAME',
        rect: {
          x: rect.x,
          y: rect.y,
          width: rect.width,
          height: rect.height
        },
        styles: {},
        text: el.children.length ? undefined : el.textContent?.trim() || undefined,
        image: undefined
      };

      if (el.tagName === 'IMG') {
        node.type = 'IMAGE';
        node.image = await imageToPayload(el);
      } else if (el.children.length === 0) {
        node.type = 'TEXT';
      }

      nodes.push(node);
    }

    return { nodes };
  });

  await browser.close();
  return result;
}

/**
 * Mimics the auto-scroll used in the main scraper to load lazy assets.
 * @param {import('playwright').Page} page
 */
async function autoScroll(page) {
  await page.evaluate(async () => {
    await new Promise((resolve) => {
      let totalHeight = 0;
      const distance = 400;
      const timer = setInterval(() => {
        window.scrollBy(0, distance);
        totalHeight += distance;

        if (totalHeight >= document.body.scrollHeight) {
          clearInterval(timer);
          window.scrollTo(0, 0);
          resolve(null);
        }
      }, 200);
    });
  });
}

module.exports = {
  extractPageWithImages
};
