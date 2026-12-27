// Run with Playwright and Chromium installed: node tests/code-block-scroll.browser.cjs
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { pathToFileURL } = require('node:url');
const path = require('node:path');

(async () => {
  const browser = await chromium.launch({headless:true});
  const page = await browser.newPage({viewport:{width:1000,height:700}});
  const settle = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  try {
    await page.goto(pathToFileURL(path.resolve(__dirname,'../Workspace.html')).href);
    await page.locator('#new-note-btn').hover();
    await page.getByRole('menuitem',{name:'New note'}).click();
    await page.evaluate(() => {
      const engine = paneViews.get(workspace().panes[0]).engine;
      const source = 'Intro\n\n```js\n' + Array.from({length:120},(_,i) => 'line ' + i).join('\n') + '\n```\n\nEnd';
      engine.replace(source,{from:0,to:engine.source().length});
      const pos = source.indexOf('line 20') + 3;
      engine.setSelection({from:pos,to:pos});
    });
    await settle();
    await page.evaluate(() => {
      const engine = paneViews.get(workspace().panes[0]).engine, scroll = engine.root.closest('.document-scroll');
      scroll.scrollTop += getSelection().getRangeAt(0).getBoundingClientRect().top - scroll.getBoundingClientRect().top - 180;
    });
    await settle();
    const measure = () => page.evaluate(() => {
      const engine = paneViews.get(workspace().panes[0]).engine, scroll = engine.root.closest('.document-scroll');
      return {top:scroll.scrollTop, caret:getSelection().getRangeAt(0).getBoundingClientRect().top, selection:engine.selection(), source:engine.source()};
    });
    let before = await measure();
    await page.keyboard.insertText('X');
    await settle();
    let after = await measure();
    assert.ok(Math.abs(after.top-before.top)<3 && Math.abs(after.caret-before.caret)<3, 'typing preserves the visible caret position');
    assert.equal(after.source.slice(before.selection.from,before.selection.from+1),'X');
    before = after;
    await page.evaluate(() => {
      const root = paneViews.get(workspace().panes[0]).engine.root, clipboard = new DataTransfer();
      clipboard.setData('text/plain','pasted text');
      root.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:clipboard}));
    });
    await settle();
    after = await measure();
    assert.ok(Math.abs(after.top-before.top)<3 && Math.abs(after.caret-before.caret)<3, 'pasting preserves the visible caret position');
    assert.equal(after.source.slice(before.selection.from,before.selection.from+11),'pasted text');
    // Exercise the missing collapsed-range geometry path (e.g. at a syntax
    // span boundary). A tall block's bounding box is never a caret rectangle.
    await page.evaluate(() => {
      const original=Range.prototype.getBoundingClientRect;
      Range.prototype.getBoundingClientRect=function(){return this.collapsed?new DOMRect():original.call(this);};
    });
    before=after;
    await page.keyboard.insertText('Y');
    await settle();
    after=await measure();
    assert.ok(Math.abs(after.top-before.top)<3,'missing caret geometry must not scroll to the bottom of a tall code block');
    assert.equal(after.selection.from,before.selection.from+1);
    console.log('Code block typing and paste preserve scroll and caret.');
  } finally { await browser.close(); }
})().catch(error => {console.error(error);process.exitCode=1;});
