// Run with: node tests/canvas-note-upload.browser.cjs
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { gzipSync } = require('node:zlib');
const { pathToFileURL } = require('node:url');
const path = require('node:path');

(async () => {
  const browser = await chromium.launch({ headless: true, ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}) });
  const page = await browser.newPage({ viewport: { width: 1360, height: 900 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  try {
    await page.goto(pathToFileURL(process.env.WORKSPACE_FILE || path.resolve(__dirname, '../Workspace.html')).href);
    await page.locator('#new-note-btn').hover();
    await page.getByRole('menuitem', { name: 'New canvas' }).click();
    const surface = page.locator('.pane.focused .canvas-surface');
    const upload = page.locator('.pane.focused .canvas-upload');
    assert.match(await upload.getAttribute('title'), /\.note/);
    assert.match(await page.locator('.pane.focused .canvas-input').getAttribute('accept'), /\.note/);
    const portable = await page.evaluate(async () => {
      const w = workspace();
      const id = 'original-asset';
      w.assets[id] = { id, name: 'tiny.png', mime: 'image/png', data: new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'image/png' }), size: 4 };
      const html = '<p>Legacy fallback</p>';
      const note = { id: 'original-note', title: 'A preserved title', html, sourceHtmlHash: sourceHash(html), source: '# Heading\n\n**bold** ![image](cnvx:original-asset)', imageWidths: { 'cnvx:original-asset': 271 }, marginalia: [{ id: 'margin', from: 2, to: 9, text: 'comment', quote: 'Heading' }] };
      return JSON.stringify(await portableNote(note));
    });
    await page.locator('.pane.focused .canvas-input').setInputFiles({ name: 'export.NOTE', mimeType: 'application/octet-stream', buffer: gzipSync(Buffer.from(portable)) });
    const card = surface.locator('.canvas-card-note').first();
    await card.waitFor();
    const actual = await card.evaluate(async node => {
      const item = node._canvasItem, ids = [...canvasItemAssetIds(item)], asset = workspace().assets[ids[0]];
      return { item, title: node.querySelector('.canvas-note-title').textContent, bytes: Array.from(new Uint8Array(await asset.data.arrayBuffer())) };
    });
    assert.equal(actual.title, 'A preserved title');
    assert.match(actual.item.text, /^# Heading\n\n\*\*bold\*\*/);
    assert.doesNotMatch(actual.item.text, /original-asset/);
    assert.equal(actual.item.formatting.marginalia[0].text, 'comment');
    assert.equal(Object.values(actual.item.formatting.imageWidths)[0], 271);
    assert.deepEqual(actual.bytes, [1, 2, 3, 4]);
    const roundtrip = await page.evaluate(() => {
      const canvas = activeNote(), item = canvas.canvas.items[0];
      const id = [...canvasItemAssetIds(item)][0];
      const copy = importCanvasItems({ canvas: { items: [item] } }, { [id]: 'remapped' }, { remapped: workspace().assets[id] })[0];
      return { title: copy.noteTitle, text: copy.text, formatting: copy.formatting };
    });
    assert.equal(roundtrip.title, 'A preserved title');
    assert.match(roundtrip.text, /cnvx:remapped/);
    assert.equal(roundtrip.formatting.imageWidths['cnvx:remapped'], 271);
    assert.equal(await page.evaluate(() => undoCanvasChange(activeNote())), true);
    assert.equal(await surface.locator('.canvas-card-note').count(), 0);
    assert.equal(await page.evaluate(() => undoCanvasChange(activeNote(), true)), true);
    assert.equal(await surface.locator('.canvas-card-note').count(), 1);
    await surface.click({ button: 'right', position: { x: 30, y: 30 } });
    await page.getByText('Upload file…', { exact: true }).click();
    await page.locator('.pane.focused input[type=file]').last().setInputFiles({ name: 'context.note', mimeType: 'application/json', buffer: Buffer.from(portable) });
    await page.waitForFunction(() => activeNote().canvas.items.length === 2);
    assert.equal(await surface.locator('.canvas-card-note').count(), 2, 'Context upload supports .note files');
    await surface.evaluate((element, content) => {
      const transfer = new DataTransfer();
      transfer.items.add(new File([content], 'dropped.note', { type: 'application/json' }));
      const rect = element.getBoundingClientRect();
      element.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: transfer, clientX: rect.left + 100, clientY: rect.top + 100 }));
    }, portable);
    await page.waitForFunction(() => activeNote().canvas.items.length === 3);
    assert.equal(await page.evaluate(() => saveNow()), true);
    await page.reload();
    await page.waitForFunction(() => typeof storeState !== 'undefined' && storeState?.workspaces?.length && activeNote()?.canvas?.items?.length === 3);
    assert.equal(await surface.locator('.canvas-note-title').first().textContent(), 'A preserved title');
    const saved = await page.evaluate(async () => {
      const item = activeNote().canvas.items[0], asset = workspace().assets[[...canvasItemAssetIds(item)][0]];
      return { title: item.noteTitle, marginalia: item.formatting.marginalia[0].text, bytes: Array.from(new Uint8Array(await (await attachmentBlob(asset)).arrayBuffer())) };
    });
    assert.deepEqual(saved, { title: 'A preserved title', marginalia: 'comment', bytes: [1, 2, 3, 4] });
    await page.locator('.pane.focused .canvas-input').setInputFiles({ name: 'invalid.note', mimeType: 'application/octet-stream', buffer: Buffer.from('{"format":"workspace-note","note":{"html":""},"assets":{"bad":{}}}') });
    await page.waitForTimeout(150);
    assert.equal(await surface.locator('.canvas-card-note').count(), 3, 'Invalid notes must not create a card');
    assert.deepEqual(errors, []);
    console.log('Canvas note upload checks passed.');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
