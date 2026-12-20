'use strict';

const assert = require('node:assert/strict');
const {runBrowserTest, openPreview, screenshotPath} = require('./ui.cjs');

const duration = 16 * 86400;
const cases = [
  [45240, '12小时34分'], [1, '1秒'], [59, '59秒'], [3600, '1小时'], [107 * 3600, '4天11小时']
];

runBrowserTest('40 bar cases: short/long labels and click details', async page => {
  await openPreview(page);
  for (const width of [1200, 390, 320, 940]) {
    await page.setViewportSize({width, height: 600});
    // The resize handler rebuilds the bars before the next animation frame.
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(resolve)));
    for (const [seconds, text] of cases) {
      await page.locator('#slider').evaluate((slider, value) => {
        slider.value = value;
        slider.dispatchEvent(new Event('input'));
      }, seconds);
      if (width === 1200 && seconds === 45240) {
        await page.locator('#plan').screenshot({path: screenshotPath('segment-case.png')});
      }
      for (const [selector, detail] of [['#strip', '#note'], ['#compare .line:last-child', '#event']]) {
        if (detail === '#event') await page.locator('[data-view=compare]').click();
        const bar = `${selector} .bar`;
        const context = `${width}px ${selector} ${seconds}s`;
        // Resolve and measure in one browser task, never across two DOM generations.
        const snapshot = await page.evaluate(selector => {
          const element = document.querySelector(selector);
          const first = element?.querySelector('button');
          if (!first) return null;
          const bounds = element.getBoundingClientRect();
          const segment = first.getBoundingClientRect();
          const labels = element.querySelectorAll('span');
          let left = bounds.left;
          const fits = Array.from(labels).every(label => {
            const rect = label.getBoundingClientRect();
            const inside = rect.width > 0 && rect.left >= left - 0.5 && rect.right <= bounds.right + 0.5;
            left = rect.right;
            return inside;
          });
          return {width: bounds.width, segment: segment.width, height: segment.height,
            text: first.textContent.trim(), fits: labels.length === element.childElementCount && fits};
        }, bar);
        // A one-second segment may round to zero pixels; its floating label must still fit.
        assert(snapshot && snapshot.width > 0 && snapshot.height > 0, `${context}: missing or hidden bar`);
        assert.equal(snapshot.text, text, context);
        assert(Math.abs(snapshot.segment - snapshot.width * seconds / duration) < 0.05, `${context}: width`);
        assert(snapshot.fits, `${context}: labels`);
        await page.locator(`${bar} button`).first().locator('span').click({force: true});
        assert((await page.locator(detail).textContent()).includes(text), context);
        assert(await page.locator('body').evaluate(body => body.scrollWidth <= innerWidth), context);
      }
      await page.locator('[data-view=plan]').click();
    }
  }
});
