// Run with: node tests/canvas-navigation.browser.cjs
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { pathToFileURL } = require('node:url');
const path = require('node:path');

(async () => {
  const browser = await chromium.launch({headless:true});
  const page = await browser.newPage({viewport:{width:1360,height:900}});
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  try {
    const file = process.env.WORKSPACE_FILE || path.resolve(__dirname, '../Workspace.html');
    await page.goto(pathToFileURL(file).href);
    await page.locator('#new-note-btn').hover();
    await page.getByRole('menuitem',{name:'New canvas'}).click();
    const canvas = page.locator('.pane.focused .canvas-surface');
    await canvas.focus();
    await page.keyboard.press('Enter');
    const card = canvas.locator('.canvas-card-note').first();
    const inline = card.locator('.canvas-inline-editor');
    if (!await inline.isVisible()) { await card.focus(); await page.keyboard.press('Enter'); }
    await inline.waitFor();
    await inline.evaluate(root => sourceEditors.get(root).replace('Canvas text', {from:0,to:0}));
    await inline.press('Escape');

    const open = card.getByRole('button',{name:'Open full text editor'});
    const full = page.locator('.canvas-text-detail .editor');
    await open.click();
    await full.waitFor();
    await full.evaluate(root => {
      const engine = sourceEditors.get(root);
      engine.replace('Updated canvas text', {from:0,to:engine.source().length});
    });
    await page.getByRole('button',{name:'Back to canvas'}).click();
    assert.equal(await full.isVisible(),false,'Back closes the full editor');
    assert.equal(await canvas.isVisible(),true,'Back restores the canvas');
    assert.equal(await open.evaluate(button => button === document.activeElement),true,'Back restores focus');
    assert.equal(await card.evaluate(node => node._canvasItem.text),'Updated canvas text','Edits remain on the card');

    await open.click();
    await full.waitFor();
    await full.press('Escape');
    assert.equal(await full.isVisible(),false,'Escape closes the reopened editor');
    assert.equal(await canvas.isVisible(),true,'Escape restores the canvas');
    assert.deepEqual(errors,[], 'No uncaught browser errors');
    console.log('Canvas navigation checks passed.');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
