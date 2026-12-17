'use strict';

const assert = require('node:assert/strict');
const {runBrowserTest, openPreview, screenshotPath} = require('./ui.cjs');

const duration = 1798780800 - 1797436800;
const naturalReset = 1797894027 - 1797436800;

function measure(slider) {
  const bar = document.querySelector('#strip .bar');
  const bounds = bar.getBoundingClientRect();
  const rail = document.querySelector('#rail').getBoundingClientRect();
  const thumb = document.querySelector('#thumb').getBoundingClientRect();
  const cells = Array.from(bar.children);
  return {
    value: Number(slider.value),
    max: Number(slider.max),
    thumb: thumb.x + thumb.width / 2 - rail.x,
    width: bounds.width,
    span: cells[0].getBoundingClientRect().width,
    labels: cells.map(cell => {
      const label = cell.firstElementChild.getBoundingClientRect();
      return [label.left - bounds.left, label.right - bounds.left];
    }),
    scroll: bar.scrollWidth - bar.clientWidth
  };
}

runBrowserTest('bidirectional drag and proportional width', async page => {
  await openPreview(page);
  const slider = page.locator('#slider');
  for (const width of [1200, 320, 390, 940]) {
    await page.setViewportSize({width, height: 600});
    await slider.evaluate(element => {
      element.value = 45240;
      element.dispatchEvent(new Event('input'));
    });
    await page.locator('#plan').screenshot({path: screenshotPath(`prop-${width}.png`)});
    await page.locator('[data-view=compare]').click();
    await page.locator('#compare').screenshot({path: screenshotPath(`prop-compare-${width}.png`)});
    await page.locator('[data-view=plan]').click();
    const rail = await page.locator('#rail').boundingBox();
    const mouseY = rail.y + 5;
    await page.mouse.move(rail.x, mouseY);
    await page.mouse.down();
    for (let step = 0; step <= 80; step++) {
      const fraction = step <= 40 ? step / 40 : (80 - step) / 40;
      await page.mouse.move(rail.x + rail.width * fraction, mouseY);
      const state = await slider.evaluate(measure);
      const context = `${width}px step ${step}: ${JSON.stringify(state)}`;
      assert(Math.abs(state.value / state.max - fraction) * rail.width < 1.6, context);
      assert(Math.abs(state.thumb - rail.width * fraction) < 1.7, context);
      assert.equal(state.scroll, 0, context);
      if (state.value > 0 && state.value < naturalReset) {
        assert(Math.abs(state.span - state.width * state.value / duration) < 0.05, context);
      }
      if (step % 40 === 0) assert.equal(state.value, state.max * fraction, context);
      for (const [index, [left, right]] of state.labels.entries()) {
        assert(left >= 0 && right <= state.width + 1 && (!index || left >= state.labels[index - 1][1]), context);
      }
    }
    await page.mouse.up();
    console.log(`${width}px: 81 drag positions`);
  }
});
