const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { pathToFileURL } = require('node:url');
const path = require('node:path');

(async () => {
  const browser = await chromium.launch({headless:true});
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  try {
    await page.goto(pathToFileURL(path.resolve(__dirname, '../Workspace.html')).href);
    await page.locator('#new-note-btn').hover();
    await page.getByRole('menuitem',{name:'New note'}).click();
    const editor = page.locator('.pane.focused .editor');
    await editor.evaluate(root => sourceEditors.get(root).replace('- [ ] First\n- [x] Second', {from:0,to:0}));
    await editor.locator('.md-task-line').first().click({button:'right'});
    const menu = page.locator('#menu');
    assert.equal(await menu.getByText('Schedule task…',{exact:true}).count(),0);
    assert.equal(await menu.getByText('Check all',{exact:true}).count(),1);
    await menu.getByText('Check all',{exact:true}).click();
    assert.match(await editor.evaluate(root=>sourceEditors.get(root).source()), /- \[x\] First/i);
    assert.deepEqual(errors,[]);
    console.log('Checklist menu checks passed.');
  } finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
