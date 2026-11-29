// Run with: npm install --no-save --no-package-lock playwright
// npx playwright install chromium
// node tests/workspace-layout.browser.cjs
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { mkdir } = require('node:fs/promises');
const { pathToFileURL } = require('node:url');
const path = require('node:path');

async function main() {
  const output = path.resolve('test-results/workspace-layout');
  await mkdir(output, { recursive: true });
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1280, height: 850 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const settle = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const shot = async name => { await settle(); await page.screenshot({ path: path.join(output, name + '.png'), animations: 'disabled' }); };
  async function checkTabs() {
    await settle();
    const problems = await page.locator('.tabs').evaluateAll(bars => bars.flatMap(bar => {
      const r = bar.getBoundingClientRect();
      const list = bar.querySelector('.tab-list');
      const boxes = [...list.querySelectorAll('.tab')].map(tab => tab.getBoundingClientRect());
      const issues = [];
      if (boxes.some(box => box.height > 26 || box.width > 153)) issues.push('oversized tab');
      if (boxes.some((box, i) => i && boxes[i - 1].right > box.left + 1)) issues.push('overlapping tabs');
      const active = list.querySelector('.tab.active');
      if (active) {
        const a = active.getBoundingClientRect(), l = list.getBoundingClientRect();
        if (l.width >= a.width + 4 && (a.left < l.left - 1 || a.right > l.right + 1)) issues.push('active tab clipped');
      }
      const controls = [...bar.children].filter(el => el.matches('button') && el.getClientRects().length);
      for (const control of controls) {
        const box = control.getBoundingClientRect();
        if (box.right > r.right + 1 || box.left < r.left - 1) issues.push('clipped tab-strip action');
        if (list.getBoundingClientRect().right > box.left + 1 && list.getBoundingClientRect().left < box.right - 1) issues.push('action overlaps tab list');
      }
      return issues;
    }));
    assert.deepEqual(problems, []);
  }
  async function checkOrnaments() {
    await settle();
    const problems = await page.locator('.ws-control-track').evaluateAll(tracks => tracks.flatMap(track => {
      const a = track.getBoundingClientRect(), b = track.parentElement.getBoundingClientRect();
      if (!a.width || !a.height) return [];
      return a.left < b.left - 1 || a.top < b.top - 1 || a.right > b.right + 1 || a.bottom > b.bottom + 1 ? [track.parentElement.className] : [];
    }));
    assert.deepEqual(problems, [], 'segment tracks stay inside their own container');
  }
  try {
    await page.goto(pathToFileURL(path.resolve(__dirname, '../Workspace.html')).href);
    await page.locator('.pane .tab-list').waitFor({ state: 'attached' });
    const handle = await page.locator('#sidebar-resizer').boundingBox();
    await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
    await page.mouse.down();
    await page.mouse.move(160, handle.y + handle.height / 2);
    await page.mouse.up();
    await settle();
    const selectorBounds = await page.locator('.search-tree-actions').evaluate(group => {
      const sidebar = group.closest('#sidebar').getBoundingClientRect(), track = group.getBoundingClientRect();
      return {sidebar: {left:sidebar.left,right:sidebar.right}, track:{left:track.left,right:track.right}, buttons:[...group.querySelectorAll('button')].map(button=>{const r=button.getBoundingClientRect();return {left:r.left,right:r.right,clipped:button.scrollWidth>button.clientWidth+1};})};
    });
    assert.ok(selectorBounds.track.left >= selectorBounds.sidebar.left && selectorBounds.track.right <= selectorBounds.sidebar.right, 'tree selector stays inside minimum-width sidebar');
    assert.ok(selectorBounds.buttons.every(button => button.left >= selectorBounds.track.left && button.right <= selectorBounds.track.right && !button.clipped), 'tree labels fit inside selector');
    for (const [button,tree] of [['#files-nav','Files'],['#trash-toggle','Trash'],['#archive-nav','Archive'],['#files-nav','Files'],['#archive-nav','Archive'],['#trash-toggle','Trash'],['#files-nav','Files']]) {
      await page.locator(button).click();
      await page.locator(button).click();
      const selected = await page.locator('.search-tree-actions button[aria-pressed=true]').allTextContents();
      assert.deepEqual(selected, [tree], 'reselecting a tree keeps it selected');
    }
    await settle();
    assert.equal(await page.locator('.search-tree-actions .ws-control-thumb.is-visible').count(), 1, 'tree selector uses the shared animated indicator');
    await shot('00-file-tree-selector');
    const titles = ['Inbox', 'Reading', 'Project plan', 'Ideas', 'A very long note title to verify truncation', 'Today'];
    for (let i = 0; i < titles.length; i++) {
      if (i) await page.locator('.pane.focused [data-action=new-tab]').click();
      await page.locator('#new-note-btn').click();
      await page.locator('.pane.focused .note-title').fill(titles[i]);
    }
    await page.locator('.tab').first().waitFor();
    await checkTabs(); await checkOrnaments(); await shot('01-dark-tabs');
    await page.locator('.pane.focused .pane-view-trigger').click();
    await page.locator('#menu').waitFor({ state: 'visible' });
    const keyboardRows = await page.locator('#menu .ws-key-chips').evaluateAll(groups => groups.map(group => new Set([...group.querySelectorAll('kbd')].map(chip => Math.round(chip.getBoundingClientRect().top))).size));
    assert.ok(keyboardRows.length && keyboardRows.every(rows => rows === 1), 'desktop menu shortcut combinations fit on one line');
    await shot('02-dark-menu');
    await page.locator('#menu').getByText('Split right', { exact: true }).click();
    await page.locator('.pane').nth(1).waitFor();
    await page.setViewportSize({ width: 920, height: 750 });
    await checkTabs(); await checkOrnaments(); await shot('03-split-narrow');
    await page.locator('#settings-btn').click();
    await page.locator('#workspace-appearance').selectOption('light');
    await page.locator('#settings-shortcuts').click();
    await page.locator('.help-grid').waitFor();
    await page.setViewportSize({ width: 390, height: 760 });
    await settle();
    const overflow = await page.locator('.help-grid').evaluate(grid => grid.scrollWidth > grid.clientWidth + 1);
    assert.equal(overflow, false, 'shortcut help must wrap on narrow displays');
    const shiny = await page.locator('.ws-key-chip').evaluateAll(chips => chips.some(chip => getComputedStyle(chip).boxShadow !== 'none' || getComputedStyle(chip).backgroundImage !== 'none'));
    assert.equal(shiny, false, 'keyboard chips must be matte');
    await shot('04-shortcuts-mobile-light');
    await page.keyboard.press('Escape');
    await page.setViewportSize({ width: 1280, height: 850 });
    await checkTabs(); await checkOrnaments(); await shot('05-light-split');
    assert.deepEqual(errors, [], 'uncaught browser errors');
    console.log('Workspace browser layout checks passed.');
  } finally {
    await shot('last-state').catch(() => {});
    await browser.close();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
