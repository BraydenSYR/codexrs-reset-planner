'use strict';

const assert = require('node:assert/strict');
const {runBrowserTest, openPreview, screenshotPath} = require('./ui.cjs');

const duration = 1798780800 - 1797436800;
const cases = [
  [45240, '12小时34分'], [1, '1秒'], [59, '59秒'], [3600, '1小时'], [107 * 3600, '4天11小时']
];

runBrowserTest('40 bar cases: short/long labels and click details', async page => {
  await openPreview(page);
  for (const width of [1200, 390, 320, 940]) {
    await page.setViewportSize({width, height: 600});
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
        const bar = page.locator(`${selector} .bar`);
        const first = bar.locator('button').first();
        const context = `${width}px ${selector} ${seconds}s`;
        assert.equal((await first.textContent()).trim(), text, context);
        const box = await bar.boundingBox();
        const segment = await first.boundingBox();
        assert(Math.abs(segment.width - box.width * seconds / duration) < 0.05, context);
        assert(await bar.evaluate(element => {
          const bounds = element.getBoundingClientRect();
          let left = bounds.left;
          return Array.from(element.querySelectorAll('span')).every(label => {
            const rect = label.getBoundingClientRect();
            const fits = rect.width > 0 && rect.left >= left - 0.5 && rect.right <= bounds.right + 0.5;
            left = rect.right;
            return fits;
          });
        }), context);
        await first.locator('span').click({force: true});
        assert((await page.locator(detail).textContent()).includes(text), context);
        assert(await page.locator('body').evaluate(body => body.scrollWidth <= innerWidth), context);
      }
      await page.locator('[data-view=plan]').click();
    }
  }
});
