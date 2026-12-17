'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {chromium} = require('playwright-core');

const root = path.resolve(__dirname, '..');
const screenshotPath = name => path.join(root, 'dist', 'screenshots', name);

async function runBrowserTest(name, test) {
  let browser;
  try {
    browser = await chromium.launch({executablePath: process.env.CHROMIUM_PATH || undefined});
    const page = await browser.newPage({timezoneId: 'Asia/Shanghai', reducedMotion: 'reduce'});
    const errors = [];
    page.on('pageerror', error => errors.push(error));
    page.on('request', request => {
      if (!request.url().startsWith('file:')) errors.push(request.url());
    });
    await test(page);
    assert.deepEqual(errors, [], 'Unexpected page errors or external requests');
    console.log(`PASS ${name}`);
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  } finally {
    await browser?.close();
  }
}

async function openPreview(page) {
  await page.goto(pathToFileURL(path.join(root, 'dist', 'reset-planner-preview.html')).href);
  await page.locator('#slider').waitFor({state: 'visible'});
  assert.match(await page.locator('#when').innerText(), /22:10/);
}

async function checkSandbox(page, html, demo, width, height) {
  await page.setViewportSize({width, height});
  await page.setContent(`<style>body{margin:0}iframe{border:0;width:100%;display:block;height:${height}px}</style>
    <iframe sandbox="allow-scripts"></iframe>`);
  const host = `<style>html{overflow:hidden}body{min-height:var(--plugin-viewport-height);display:flow-root}</style>
    <script>
      document.documentElement.style.setProperty('--plugin-viewport-height', '${height}px');
      ${demo}
      delete window.plannerDemo;
      window.calls = [];
      const request = window.codexProxyPlugin.request;
      window.codexProxyPlugin.request = options => {
        window.calls.push(options);
        return request(options);
      };
    </script>`;
  await page.locator('iframe').evaluate((frame, source) => {
    frame.srcdoc = source;
  }, html.replace('<head>', () => `<head>${host}`));
  const frame = page.frameLocator('iframe');
  const find = selector => frame.locator(selector);
  await find('#slider').waitFor({state: 'visible'});
  assert.match(await find('#when').innerText(), /22:10/);
  let maxHeight = 0;
  async function checkLayout(view) {
    const size = await find('body').evaluate(body => ({
      height: Math.ceil(body.getBoundingClientRect().height),
      width: body.scrollWidth,
      main: body.querySelector('main').offsetHeight
    }));
    assert(size.height <= height && size.width <= width,
      `${width}x${height} ${view} overflow: ${JSON.stringify(size)}`);
    maxHeight = Math.max(maxHeight, size.main);
    return size.main;
  }

  const start = await checkLayout('plan');
  if ([1100, 360, 940].includes(width)) await page.screenshot({path: screenshotPath(`${width}.png`)});
  assert.match(await find('#strip').innerText(), /7天/);
  assert.match(await find('#numbers').textContent(), /1天15小时/);
  await find('#slider').evaluate(slider => {
    slider.value = 107 * 3600;
    slider.dispatchEvent(new Event('input'));
  });
  assert.match(await find('#strip').innerText(), /4天11小时/);
  assert.match(await find('#note').textContent(), /4天11小时/);
  assert(await find('#strip .bar').evaluate(bar => bar.scrollWidth <= bar.clientWidth + 1));

  await find('#best').click();
  const rail = await find('#rail').boundingBox();
  const moods = new Set();
  await page.mouse.move(rail.x + rail.width * 0.8, rail.y + 5);
  await page.mouse.down();
  for (const fraction of [0.04, 0.08, 0.3, 0.63, 0.69, 0.78, 0.87, 0.99]) {
    await page.mouse.move(rail.x + rail.width * fraction, rail.y + 4);
    moods.add(await find('body').getAttribute('data-mood'));
  }
  await page.mouse.up();
  assert(moods.size >= 4);
  await find('#none').click();
  assert.equal(await find('body').getAttribute('data-mood'), 'quiet');
  await find('#best').click();
  await find('#precise').click();
  await checkLayout('adjust');
  assert.equal(await find('[data-hours="36"]').textContent(), '1天12小时');
  await find('[data-hours="36"]').click();
  assert.match(await find('.range').innerText(), /19:00:27/);
  await find('#pick').fill('2026-12-25T13:19:59');
  await find('#usePick').click();
  assert.match(await find('#numbers').innerText(), /1秒/);
  await find('#slider').press('Shift+ArrowRight');
  assert.equal(await find('body').getAttribute('data-mood'), 'rose');
  await find('#best').click();

  for (const view of ['compare', 'facts']) {
    await find(`[data-view=${view}]`).click();
    await checkLayout(view);
  }
  assert.equal(await find('nav button').count(), 3);
  await find('#pool').click();
  await checkLayout('pool');
  await find('#accounts').selectOption('acct_demo1');
  assert.match(await find('#numbers').innerText(), /4次/);
  await checkLayout('multi');
  await find('#which').selectOption('1');
  assert.match(await find('#when').innerText(), /11:13/);
  await find('#howmany').selectOption('1');
  await find('[data-view=facts]').click();
  await checkLayout('more');
  await find('#export').click();
  await checkLayout('export');
  const exported = JSON.parse(await find('#payload').inputValue());
  assert.deepEqual(Object.keys(exported).sort(), ['format', 'scenario', 'times', 'utcOffset']);
  assert.deepEqual(Object.keys(exported.scenario).sort(), ['end', 'expiries', 'natural', 'period', 'start']);
  assert.equal(exported.utcOffset, 480);
  await find('#import').click();
  await find('#slider').waitFor({state: 'visible'});
  await find('[data-view=facts]').click();
  await find('#manual').click();
  await checkLayout('manual');
  await find('#simulate').click();
  await find('#slider').waitFor({state: 'visible'});
  await find('#accounts').selectOption('acct_demo2');
  assert.match(await find('#when').innerText(), /暂无/);
  await find('#accounts').selectOption('acct_demo3');
  assert.match(await find('#when').innerText(), /未知/);
  await find('#accounts').selectOption('acct_demo0');
  const calls = await find('body').evaluate(() => window.calls);
  assert(calls.every(call => call.method === 'GET' && ['snapshot', 'accounts'].includes(call.path)));
  assert.equal(calls.filter(call => call.path === 'accounts').length, 1);
  const snapshots = calls.filter(call => call.path === 'snapshot');
  assert.deepEqual(snapshots.map(call => new URLSearchParams(call.query).get('id')).sort(),
    ['acct_demo0', 'acct_demo1', 'acct_demo2', 'acct_demo3']);
  console.log(`${width}x${height}: main=${start} max=${maxHeight}`);
}

async function testUI(page) {
  const html = fs.readFileSync(path.join(root, 'assets', 'planner.html'), 'utf8');
  const demo = fs.readFileSync(path.join(root, 'web', 'demo.js'), 'utf8');
  const viewports = [
    [1100, 562], [360, 530], [320, 460], [1366, 620], [768, 465], [940, 400],
    [390, 690], [390, 420], [670, 480], [355, 545], [840, 492]
  ];
  for (const [width, height] of viewports) await checkSandbox(page, html, demo, width, height);
  await openPreview(page);
}

module.exports = {runBrowserTest, openPreview, screenshotPath};
if (require.main === module) runBrowserTest('sandbox layout, GET bridge, slider, accounts, export/import and preview', testUI);
