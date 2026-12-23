// Run with: npm install --no-save --no-package-lock playwright
// npx playwright install chromium
// node tests/workspace-layout.browser.cjs
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { mkdir } = require('node:fs/promises');
const { pathToFileURL } = require('node:url');
const path = require('node:path');

async function checkNameSearchRanking(browser) {
  const page=await browser.newPage({viewport:{width:1280,height:800}});
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  try {
    await page.goto(pathToFileURL(path.resolve(__dirname,'../Workspace.html')).href);
    await page.locator('#new-note-btn').waitFor();
    const ids=await page.evaluate(async()=>{
      function create(title,body){
        const note=newNote();note.title=title;
        const editor=paneViews.get(pane()).engine;
        editor.replace(body,{from:0,to:editor.source().length});
        return note.id;
      }
      const weak=create('Alpha n_eedle','Nothing relevant.');
      const strong=create('Needle Zulu','Nothing relevant.');
      create('Body only','needle in the body only');
      create('Not a result','Nothing matches here.');
      if(!await saveNow())throw Error('Unable to save search fixture.');
      return {weak,strong};
    });
    await page.reload();
    await page.waitForFunction(ids=>typeof storeState!=='undefined'&&!!storeState&&wsLazy.has(noteBy(ids.strong))&&wsLazy.has(noteBy(ids.weak)),ids);
    await page.locator('#search-input').fill('needle');
    await page.waitForFunction(()=>treeEntries.length===2&&!treeViewport.searching);
    assert.deepEqual(await page.evaluate(()=>treeEntries.map(row=>row.item.id)),[ids.strong,ids.weak],
      'exact name matches rank above fuzzy ones even after both notes were evicted, and body text is not searched');
    assert.equal(await page.locator('#tree .note-row').first().getAttribute('data-note'),ids.strong);
    await page.locator('#search-input').fill('Not a result');
    await page.waitForFunction(()=>treeEntries.length===1&&!treeViewport.searching&&treeEntries[0].item.title==='Not a result');
    assert.deepEqual(errors,[]);
  } finally {await page.close();}
}

async function checkCanvasCodeFolds(browser) {
  const page = await browser.newPage({viewport:{width:1360,height:900}});
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  try {
    await page.goto(pathToFileURL(path.resolve(__dirname, '../Workspace.html')).href);
    await page.locator('#new-note-btn').hover();
    await page.getByRole('menuitem',{name:'New canvas'}).click();
    const canvas=page.locator('.pane.focused .canvas-surface');
    await canvas.focus();
    await page.keyboard.press('Enter');
    const card=canvas.locator('.canvas-card-note').first();
    const editor=card.locator('.canvas-inline-editor');
    if(!await editor.isVisible()){await card.focus();await page.keyboard.press('Enter');}
    await editor.waitFor();
    const repeated=['~~~js','const token = 1;','~~~'].join('\n');
    const indented=['    ~~~py','    message = "wrap me"','    ~~~'].join('\n');
    const source=['Example','',repeated,'',indented,'',repeated].join('\n');
    const setSource=(editor,source)=>editor.evaluate((root,source)=>{
      const engine=sourceEditors.get(root);engine.replace(source,{from:0,to:engine.source().length});
    },source);
    await setSource(editor,source);
    const codeButtons=editor.locator('.code-fold');
    assert.equal(await codeButtons.count(),3);
    const toggleFold=async button=>{await button.click();await page.locator('#menu').getByText('Collapse code block',{exact:true}).click();};
    await toggleFold(codeButtons.nth(0));
    await toggleFold(codeButtons.nth(2));
    await editor.locator('.code-wrap').nth(1).click();
    assert.equal(await codeButtons.nth(2).getAttribute('aria-expanded'),'false');
    await editor.press('Escape');

    const preview=card.locator('.canvas-text-preview');
    const blocks=preview.locator('details.canvas-code-block');
    const opens=()=>blocks.evaluateAll(nodes=>nodes.map(node=>node.open));
    await blocks.nth(2).waitFor();
    assert.deepEqual(await opens(),[false,true,false],'Escape preserves each occurrence of identical fences independently');
    assert.equal(await blocks.nth(0).locator('pre').isVisible(),false);
    assert.equal(await blocks.nth(1).locator('pre').evaluate(node=>getComputedStyle(node).whiteSpace),'pre','The preview keeps the wrap setting for an indented fence');

    const firstSummary=blocks.nth(0).locator('summary');
    await firstSummary.press('Enter');
    assert.deepEqual(await opens(),[true,true,false],'Preview reopens only the selected block');
    assert.equal(await firstSummary.evaluate(node=>node===document.activeElement),true,'Preview keeps keyboard focus on the fold control');
    await card.focus();
    await page.keyboard.press('Enter');
    assert.equal(await codeButtons.nth(0).getAttribute('aria-expanded'),'true','Preview changes flow back to the editor');
    assert.equal(await codeButtons.nth(2).getAttribute('aria-expanded'),'false','Re-entering inline edit does not unfold the final block');
    await editor.press('Escape');

    await card.getByRole('button',{name:'Open full text editor'}).click();
    const full=page.locator('.canvas-text-detail .editor');
    await full.waitFor();
    assert.equal(await full.locator('.code-fold').nth(2).getAttribute('aria-expanded'),'false','The full editor also opens without unfolding the final block');
    await toggleFold(full.locator('.code-fold').nth(1));
    await page.getByRole('button',{name:'Back to canvas'}).click();
    assert.deepEqual(await opens(),[true,false,false],'Folds made in the full editor carry through to the preview');

    await page.evaluate(()=>saveNow());
    await page.reload();
    await blocks.nth(2).waitFor();
    assert.deepEqual(await opens(),[true,false,false],'Canvas folds survive saving and reloading');
    assert.equal(await blocks.nth(1).locator('pre').evaluate(node=>getComputedStyle(node).whiteSpace),'pre');
    assert.equal(await card.evaluate(card=>card._canvasItem.text),source,'Folding never changes Markdown');

    await card.focus();await page.keyboard.press('Enter');
    await setSource(editor,repeated);
    // This card now contains only one code block. Re-entering may focus its
    // toggle, but must not invent a caret inside the hidden code.
    if(await codeButtons.first().getAttribute('aria-expanded')==='true')await toggleFold(codeButtons.first());
    await editor.press('Escape');
    await card.focus();await page.keyboard.press('Enter');
    assert.equal(await codeButtons.first().getAttribute('aria-expanded'),'false','A code-only card can reopen for editing without expanding');
    await codeButtons.first().press('Escape');

    await page.locator('#new-note-btn').hover(); await page.getByRole('menuitem',{name:'New note'}).click();
    const note=page.locator('.pane.focused .document>.editor');
    await setSource(note,repeated);
    await toggleFold(note.locator('.code-fold'));
    await page.evaluate(()=>toggleNoteReading(true));
    assert.equal(await note.locator('.code-fold').getAttribute('aria-expanded'),'false','Standalone Reading mode preserves folds');
    await page.getByRole('button',{name:'View options · Read'}).click();
    await page.getByRole('menuitemcheckbox',{name:'Write',exact:true}).click();
    assert.equal(await note.locator('.code-fold').getAttribute('aria-expanded'),'false','Leaving Reading mode preserves folds');
    assert.deepEqual(errors,[]);
  } finally {
    await page.close();
  }
}

async function checkCollapsedListDeletion(browser) {
  const page = await browser.newPage();
  try {
    await page.goto(pathToFileURL(path.resolve(__dirname, '../Workspace.html')).href);
    await page.locator('#new-note-btn').hover(); await page.getByRole('menuitem',{name:'New note'}).click();
    const editor = page.locator('.pane.focused .editor');
    const load = async source => {
      await editor.evaluate((root, markdown) => {
        const engine = sourceEditors.get(root);
        engine.replace(markdown, {from: 0, to: engine.source().length});
      }, source);
    };
    const source = () => editor.evaluate(root => sourceEditors.get(root).source());
    const fold = async type => {
      const toggle = editor.locator(`button[data-section-toggle^='["${type}",']`).first();
      await toggle.click();
      assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
      assert.ok(await editor.locator('.section-hidden').count() > 0);
    };
    const select = async text => {
      await editor.evaluate((root, selection) => {
        const engine = sourceEditors.get(root), from = engine.source().indexOf(selection);
        if (from < 0) throw new Error('Missing test selection: ' + selection);
        engine.setSelection({from, to: from + selection.length});
      }, text);
    };

    const nested = '- Parent item\n  - Hidden child\n    - Hidden grandchild\n- Keep sibling\n\nKeep paragraph';
    await load(nested);
    await fold('list');
    await select('Parent');
    await page.keyboard.press('Backspace');
    assert.equal(await source(), nested.replace('Parent item', ' item'), 'partial title selection only edits text');
    await page.keyboard.press('Control+z');
    assert.equal(await source(), nested);
    assert.equal(await editor.locator('button[data-section-toggle]').first().getAttribute('aria-expanded'), 'false');

    await select('Parent item');
    await page.keyboard.press('Backspace');
    assert.equal(await source(), '- Keep sibling\n\nKeep paragraph', 'Backspace removes the collapsed item and descendants, not siblings');
    await page.keyboard.press('Control+z');
    assert.equal(await source(), nested, 'one undo restores the entire list subtree');
    assert.equal(await editor.locator('button[data-section-toggle]').first().getAttribute('aria-expanded'), 'false');

    // Expanding the list keeps deletion of its title an ordinary text edit.
    await editor.locator('button[data-section-toggle]').first().click();
    await select('Parent item');
    await page.keyboard.press('Delete');
    assert.match(await source(), /Hidden child/);
    assert.match(await source(), /Keep sibling/);

    await load('First item title\n\n- Hidden one\n- Hidden two\n\nKeep paragraph');
    await fold('list');
    await select('First item title');
    await page.keyboard.press('Delete');
    assert.equal(await source(), '\nKeep paragraph', 'Delete removes a collapsed paragraph-titled list');

    await load('1. Ordered parent\n   1. Hidden ordered child\n2. Keep ordered sibling');
    await fold('list');
    await select('Ordered parent');
    const clipboard = await editor.evaluate(root => {
      const data = new DataTransfer();
      root.dispatchEvent(new ClipboardEvent('cut', {clipboardData: data, bubbles: true, cancelable: true}));
      return data.getData('text/plain');
    });
    assert.equal(clipboard, '1. Ordered parent\n   1. Hidden ordered child');
    assert.equal(await source(), '1. Keep ordered sibling', 'Cut removes the collapsed subtree and leaves the renumbered sibling');

    await load('- First row\n- Hidden peer\n- Another hidden peer\n\nKeep paragraph');
    await fold('list');
    await select('First row');
    await page.keyboard.press('Backspace');
    assert.equal((await source()).trim(), 'Keep paragraph', 'a collapsed top-level list removes all grouped rows');

    await load('# Heading\n\nHidden contents\n\n# Keep heading\n\nKeep contents');
    await fold('heading');
    await select('Heading');
    await page.keyboard.press('Backspace');
    assert.equal(await source(), '\n# Keep heading\n\nKeep contents', 'heading deletion is unchanged');
  } finally {
    await page.close();
  }
}

async function checkCalendarTaskEditor(browser) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 850 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  try {
    await page.goto(pathToFileURL(path.resolve(__dirname, '../Workspace.html')).href);
    await page.waitForFunction(() => typeof workspace === 'function' && !!workspace());
    await page.evaluate(() => openCalendar());
    const dialog = page.locator('#dialog');
    const openNew = () => page.locator('.cal-day-actions').getByRole('button', { name: 'New task with time, steps or a reminder',exact:true }).click();
    const save = () => dialog.locator('button[type=submit]').click();
    const rows = () => page.evaluate(() => calendarTasks(calendarState().date, workspace()));

    await openNew();
    await dialog.getByLabel('Task', { exact: true }).fill('Study physics');
    assert.equal(await dialog.locator('.cal-editor-time').isVisible(), false);
    assert.equal(await dialog.locator('.duration-presets').isVisible(), false);
    await dialog.locator('[name=timeMode]').selectOption('scheduled');
    assert.equal(await dialog.locator('.cal-editor-time > .duration-presets').isVisible(), true);
    await dialog.locator('[name=start]').fill('08:00');
    await dialog.locator('[name=duration]').fill('90');
    await dialog.locator('summary').filter({ hasText: /^Task details$/ }).click();
    await dialog.locator('summary').filter({ hasText: /^Steps/ }).click();
    await dialog.getByRole('button', { name: '+ Add step' }).click();
    await dialog.getByLabel('New step').fill('Solve problems');
    await dialog.locator('summary').filter({ hasText: /^Reminder/ }).click();
    await dialog.getByLabel('Remind me').check();
    await dialog.getByRole('button', { name: 'In 1 hour' }).click();
    await dialog.locator('summary').filter({ hasText: /^Color/ }).click();
    await dialog.locator('.calendar-color-field button[data-color]:not([data-color=""])').first().click();
    await save();
    assert.equal(await dialog.isVisible(), false);
    let [parent, step] = await rows();
    assert.equal(parent.text, 'Study physics');
    assert.deepEqual(parent.timeBlock, { start: 480, end: 570 });
    assert.ok(parent.color && parent.reminder.at > Date.now());
    assert.deepEqual([step.text, step.depth], ['Solve problems', 1]);

    await page.getByRole('button', { name: 'Task actions for Study physics' }).click();
    await page.getByRole('menuitem', { name: 'More actions…' }).click();
    await page.getByRole('menuitem', { name: 'Lock against dragging' }).click();
    await page.getByRole('button', { name: 'Edit time block for Study physics' }).click();
    await dialog.locator('[name=duration]').fill('60');
    await save();
    [parent] = await rows();
    assert.deepEqual(parent.timeBlock, { start: 480, end: 540, locked: true });
    assert.ok(parent.reminder && parent.color);

    await page.getByRole('button', { name: 'Edit time block for Study physics' }).click();
    await dialog.locator('[name=timeMode]').selectOption('flexible');
    await save();
    assert.equal((await rows())[0].timeBlock, undefined);
    assert.equal(await page.getByRole('button', { name: 'Schedule Study physics' }).count(), 0);
    await page.getByRole('button', { name: 'Task actions for Study physics' }).click();
    await page.getByRole('menuitem', { name: 'Schedule…', exact:true }).click();
    assert.equal(await dialog.locator('[name=timeMode]').inputValue(), 'scheduled');
    await dialog.getByRole('button', { name: 'Cancel' }).click();

    const key = await page.evaluate(() => calendarState().date);
    await page.evaluate(key => {
      const w = workspace();
      w.calendar.repeats = [{ id: 'browser-repeat', text: 'Daily practice', start: key, frequency: 'daily', states: {}, schedule: { mode: 'same', range: { start: 600, end: 660 } } }];
      refreshCalendarViews(w, key);
    }, key);
    const centers = await page.locator('.cal-repeat-row').evaluate(row => [...row.querySelectorAll('input[type=checkbox],.cal-repeat-text,.cal-repeat-mark,.cal-task-time,.cal-task-options')].map(el => { const rect = el.getBoundingClientRect(); return rect.top + rect.height / 2; }));
    assert.ok(Math.max(...centers) - Math.min(...centers) < 1, 'recurring task row controls share one centerline');
    await page.getByRole('button', { name: 'Edit time block for Daily practice' }).click();
    await save();
    assert.equal(await page.evaluate(key => Object.hasOwn(workspace().calendar.days[key]?.blocks || {}, 'repeat:browser-repeat'), key), false);
    await page.getByRole('button', { name: 'Task actions for Daily practice' }).click();
    await page.getByRole('menuitem', { name: 'Edit task…' }).click();
    assert.equal(await dialog.locator('[name=timeMode]').inputValue(), 'inherit');
    await dialog.getByLabel('Task', { exact: true }).fill('Special practice');
    await save();
    assert.deepEqual(await page.evaluate(key => [calendarTaskFor(workspace(), key, 'repeat:browser-repeat').text, workspace().calendar.repeats[0].text], key), ['Special practice', 'Daily practice']);
    assert.deepEqual(errors, [], 'uncaught Calendar browser errors');
  } finally {
    await page.close();
  }
}

async function checkCrossTreeDrags(browser) {
  const page = await browser.newPage({viewport:{width:1280,height:800}});
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  try {
    await page.goto(pathToFileURL(path.resolve(__dirname, '../Workspace.html')).href);
    await page.locator('#new-note-btn').waitFor();
    await page.evaluate(async () => {
      const w = workspace();
      showArchiveTree(false);
      const arch = ensureArchive(w);
      w.folders.push(
        {id:'ct-files', name:'CT Files Folder', parent:null, closed:false},
        {id:'ct-archsub', name:'CT Archive Folder', parent:arch, closed:false},
      );
      const stamp = Date.now();
      w.notes.push(
        {id:'ct-a', title:'CT Archive Note', folder:'ct-archsub', html:'<p>Keep me</p>', source:'Keep me', tags:[], created:stamp, updated:stamp},
        {id:'ct-b', title:'CT Files Note', folder:'ct-files', html:'<p>Keep me</p>', source:'Keep me', tags:[], created:stamp, updated:stamp},
      );
      invalidateWorkspaceIndex(w);
      changed();
      await saveNow();
      renderTree();
    });
    const state = () => page.evaluate(() => ({
      archiveMode, trashMode, archRoot: archiveRoot(),
      aFolder: noteBy('ct-a').folder, aDeleted: noteBy('ct-a').deleted || 0,
      bFolder: noteBy('ct-b').folder, bDeleted: noteBy('ct-b').deleted || 0,
      filesParent: workspace().folders.find(f => f.id === 'ct-files').parent,
    }));
    const newTransfer = () => page.evaluateHandle(() => new DataTransfer());
    const startDrag = async (locator, transfer) => { await locator.dispatchEvent('dragstart', {dataTransfer: transfer}); };
    const dropOnRow = async (locator, transfer) => {
      const r = await locator.boundingBox();
      await locator.dispatchEvent('drop', {dataTransfer: transfer, clientX: r.x + 20, clientY: r.y + r.height / 2});
    };
    const endDrag = async transfer => { await page.locator('#tree').dispatchEvent('dragend', {dataTransfer: transfer}); await transfer.dispose(); };

    // Files -> Archive: hovering Archive switches trees mid-drag, then drop on a folder inside Archive.
    let transfer = await newTransfer();
    await startDrag(page.locator('#tree [data-note="ct-b"]'), transfer);
    await page.locator('#archive-nav').dispatchEvent('dragover', {dataTransfer: transfer});
    await page.waitForFunction(() => archiveMode === true);
    await dropOnRow(page.locator('#tree [data-folder="ct-archsub"]'), transfer);
    await page.waitForFunction(() => noteBy('ct-b').folder === 'ct-archsub');
    await endDrag(transfer);
    assert.equal((await state()).bFolder, 'ct-archsub', 'Files note dropped into chosen Archive folder');

    // Archive -> Files: hovering Files switches back, then drop on a folder inside Files.
    transfer = await newTransfer();
    await startDrag(page.locator('#tree [data-note="ct-b"]'), transfer);
    await page.locator('#files-nav').dispatchEvent('dragover', {dataTransfer: transfer});
    await page.waitForFunction(() => archiveMode === false && trashMode === false);
    await dropOnRow(page.locator('#tree [data-folder="ct-files"]'), transfer);
    await page.waitForFunction(() => noteBy('ct-b').folder === 'ct-files');
    await endDrag(transfer);

    // Folder button drops land at the other tree top level, in both directions.
    transfer = await newTransfer();
    await startDrag(page.locator('#tree [data-folder="ct-files"]'), transfer);
    await page.locator('#archive-nav').dispatchEvent('drop', {dataTransfer: transfer});
    await page.waitForFunction(() => workspace().folders.find(f => f.id === 'ct-files').parent === archiveRoot());
    await endDrag(transfer);
    await page.locator('#archive-nav').click();
    transfer = await newTransfer();
    await startDrag(page.locator('#tree [data-folder="ct-files"]'), transfer);
    await page.locator('#files-nav').dispatchEvent('drop', {dataTransfer: transfer});
    await page.waitForFunction(() => workspace().folders.find(f => f.id === 'ct-files').parent === null);
    await endDrag(transfer);
    assert.equal((await state()).filesParent, null, 'Archive folder dropped back to Files top level');

    // Archive -> Trash and Files -> Trash: straight dump on the Trash button, no tree switch.
    await page.locator('#archive-nav').click();
    transfer = await newTransfer();
    await startDrag(page.locator('#tree [data-note="ct-a"]'), transfer);
    await page.locator('#trash-toggle').dispatchEvent('drop', {dataTransfer: transfer});
    await page.waitForFunction(() => !!noteBy('ct-a').deleted);
    await endDrag(transfer);
    assert.equal((await state()).archiveMode, true, 'Archive -> Trash does not switch trees');
    await page.locator('#files-nav').click();
    transfer = await newTransfer();
    await startDrag(page.locator('#tree [data-note="ct-b"]'), transfer);
    await page.locator('#trash-toggle').dispatchEvent('drop', {dataTransfer: transfer});
    await page.waitForFunction(() => !!noteBy('ct-b').deleted);
    await endDrag(transfer);
    assert.equal((await state()).trashMode, false, 'Files -> Trash does not switch trees');

    // Trash -> Files: trashed rows drag, hovering Files switches, drop restores into the chosen folder.
    await page.locator('#trash-toggle').click();
    assert.equal(await page.locator('#tree [data-note="ct-a"]').getAttribute('draggable'), 'true', 'trashed notes are draggable');
    transfer = await newTransfer();
    await startDrag(page.locator('#tree [data-note="ct-a"]'), transfer);
    await page.locator('#files-nav').dispatchEvent('dragover', {dataTransfer: transfer});
    await page.waitForFunction(() => trashMode === false && archiveMode === false);
    await dropOnRow(page.locator('#tree [data-folder="ct-files"]'), transfer);
    await page.waitForFunction(() => !noteBy('ct-a').deleted && noteBy('ct-a').folder === 'ct-files');
    await endDrag(transfer);

    // Trash -> Archive: dropping on the Archive button restores to the Archive top level without switching.
    await page.locator('#trash-toggle').click();
    transfer = await newTransfer();
    await startDrag(page.locator('#tree [data-note="ct-b"]'), transfer);
    await page.locator('#archive-nav').dispatchEvent('drop', {dataTransfer: transfer});
    await page.waitForFunction(() => !noteBy('ct-b').deleted && noteBy('ct-b').folder === archiveRoot());
    await endDrag(transfer);
    const end = await state();
    assert.equal(end.bDeleted, 0, 'Trash -> Archive button drop restores the note');
    assert.equal(end.bFolder, end.archRoot, 'Trash -> Archive button drop lands at Archive top level');
    assert.deepEqual(errors, [], 'uncaught cross-tree drag errors');
  } finally { await page.close(); }
}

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
    // Measure only once the embedded fonts are decoded and the first paint settled.
    await page.evaluate(() => document.fonts.ready);
    await settle();
    const handle = await page.locator('#sidebar-resizer').boundingBox();
    await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
    await page.mouse.down();
    await page.mouse.move(160, handle.y + handle.height / 2);
    await page.mouse.up();
    // The sidebar animates down to its 200px minimum; measure after the width stops changing.
    await page.waitForFunction(() => document.querySelector('#sidebar').getBoundingClientRect().width === 200, null, { timeout: 4000 });
    await settle();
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
      await page.locator('#new-note-btn').hover(); await page.getByRole('menuitem',{name:'New note'}).click();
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
    const overflowButton=page.locator('.pane').first().locator('.tab-overflow');
    await overflowButton.waitFor({state:'visible'});
    await overflowButton.click();
    assert.ok(await page.locator('#menu button').count()>0,'hidden tabs are accessible');
    await page.keyboard.press('Escape');
    await page.locator('#settings-btn').click();
    assert.equal(await page.locator('#workspace-appearance').count(),0);
    assert.equal(await page.locator('#settings-shortcuts').count(), 0);
    await page.keyboard.press('Escape');
    await page.locator('[data-action="files-menu"]').click();
    await page.locator('#menu').getByText('Keyboard shortcuts', { exact: true }).click();
    await page.locator('.help-grid').waitFor();
    await page.setViewportSize({ width: 390, height: 760 });
    await settle();
    const overflow = await page.locator('.help-grid').evaluate(grid => grid.scrollWidth > grid.clientWidth + 1);
    assert.equal(overflow, false, 'shortcut help must wrap on narrow displays');
    const shiny = await page.locator('.ws-key-chip').evaluateAll(chips => chips.some(chip => getComputedStyle(chip).boxShadow !== 'none' || getComputedStyle(chip).backgroundImage !== 'none'));
    assert.equal(shiny, false, 'keyboard chips must be matte');
    await shot('04-shortcuts-mobile-dark');
    await page.keyboard.press('Escape');
    await page.setViewportSize({ width: 1280, height: 850 });
    await checkTabs(); await checkOrnaments(); await shot('05-dark-split');
    // Exercise the actual virtualized tree with enough children to scroll.
    await page.evaluate(()=>{
      const w=workspace();showArchiveTree(false);
      w.folders.push({id:'qa-folder',name:'00 QA folder',parent:null,closed:true});
      for(let i=0;i<72;i++)w.notes.push({id:'qa-'+i,title:'QA '+String(i).padStart(2,'0'),folder:'qa-folder',html:'',source:'',tags:[],created:Date.now(),updated:Date.now()});
      invalidateWorkspaceIndex(w);changed();renderTree();
    });
    const folder=page.locator('#tree [data-folder="qa-folder"]');
    await folder.focus();await page.keyboard.press('ArrowRight');
    assert.equal(await folder.getAttribute('aria-expanded'),'true');
    await page.keyboard.press('ArrowDown');
    assert.equal(await page.evaluate(()=>document.activeElement.dataset.note),'qa-0');
    await page.keyboard.press('ArrowLeft');
    assert.equal(await page.evaluate(()=>document.activeElement.dataset.folder),'qa-folder');
    await page.keyboard.press('ArrowLeft');
    assert.equal(await folder.getAttribute('aria-expanded'),'false');
    const transfer=await page.evaluateHandle(()=>{const value=new DataTransfer();value.setData('text/workspace-notes',JSON.stringify({ids:[],folder:null}));return value;});
    const folderRect=await folder.boundingBox();
    await folder.dispatchEvent('dragover',{dataTransfer:transfer,clientX:folderRect.x+20,clientY:folderRect.y+folderRect.height/2});
    await page.waitForFunction(()=>document.querySelector('#tree [data-folder="qa-folder"]')?.getAttribute('aria-expanded')==='true');
    await page.locator('#tree').dispatchEvent('dragend',{dataTransfer:transfer});await transfer.dispose();
    assert.equal(await folder.getAttribute('aria-expanded'),'false','canceling drag restores the original fold state');
    await page.evaluate(()=>{workspace().folders.push({id:'qa-child',name:'00 Nested',parent:'qa-folder',closed:true});invalidateWorkspaceIndex();renderTree();});
    const nestedTransfer=await page.evaluateHandle(()=>{const value=new DataTransfer();value.setData('text/workspace-notes',JSON.stringify({ids:['qa-71'],folder:null}));return value;});
    const hoverFolder=async locator=>{const r=await locator.boundingBox();await locator.dispatchEvent('dragover',{dataTransfer:nestedTransfer,clientX:r.x+25,clientY:r.y+r.height/2});await page.waitForFunction(id=>document.querySelector('#tree [data-folder="'+id+'"]')?.getAttribute('aria-expanded')==='true',await locator.getAttribute('data-folder'));};
    await hoverFolder(folder);const nested=page.locator('#tree [data-folder="qa-child"]');await hoverFolder(nested);
    const nestedRect=await nested.boundingBox();
    await nested.dispatchEvent('drop',{dataTransfer:nestedTransfer,clientX:nestedRect.x+25,clientY:nestedRect.y+nestedRect.height/2});
    await page.waitForFunction(()=>noteBy('qa-71').folder==='qa-child');
    assert.equal(await folder.getAttribute('aria-expanded'),'true');assert.equal(await nested.getAttribute('aria-expanded'),'true');
    await nestedTransfer.dispose();
    await page.evaluate(()=>{selectedFolders.add('qa-folder');selectedFolders.add('qa-child');activeFolder='qa-child';renderTree();});
    await page.locator('#tree').dispatchEvent('click');
    assert.equal(await page.evaluate(()=>selectedFolders.size+selected.size),0,'blank tree click clears selection');
    await page.locator('#tree').evaluate(tree=>tree.scrollTop=560);
    await settle();
    assert.ok(await page.locator('.tree-sticky-path').isVisible(),'sticky parent path appears during scroll');
    const before=await page.locator('#tree').evaluate(tree=>tree.scrollTop);
    await page.locator('#archive-nav').click();await page.locator('#files-nav').click();
    assert.ok(Math.abs(await page.locator('#tree').evaluate(tree=>tree.scrollTop)-before)<3,'Files scroll position restored');
    await page.evaluate(()=>{openNote('qa-0',0,{local:true});});
    await page.locator('.pane').first().locator('.workspace-breadcrumb [aria-current=page]').click();
    await page.locator('#menu').getByRole('menuitem',{name:'QA 01',exact:true}).click();
    // The outgoing title can remain visible during a lazy IndexedDB read.
    await page.locator('.pane').first().locator('.note-title').filter({hasText:'QA 01'}).waitFor({timeout:3000});
    assert.equal(await page.locator('.pane').first().locator('.note-title').innerText(),'QA 01');
    const other=await page.evaluate(()=>workspace().panes[1]?.active);
    await page.locator('.pane').first().locator('[data-action=back]').click();
    assert.equal(await page.evaluate(()=>workspace().panes[0].active),'qa-0');
    assert.equal(await page.evaluate(()=>workspace().panes[1]?.active),other,'other pane history is unaffected');
    await shot('06-tree-navigation');
    // Formatting and reading position stay within the current document.
    await page.evaluate(()=>{const engine=paneViews.get(workspace().panes[0]).engine;engine.replace('# First\n\nExample words\n\n'+('Long paragraph.\n\n'.repeat(50))+'# Second\n\n'+('End paragraph.\n\n'.repeat(35)), {from:0,to:engine.source().length});const from=engine.source().indexOf('Example words');engine.setSelection({from,to:from+13});showSelectionToolbar();});
    await page.locator('#selection-toolbar [data-format=bold]').click();
    assert.ok(await page.evaluate(()=>{const e=paneViews.get(workspace().panes[0]).engine;const s=e.selection();return s.from<s.to&&e.source().includes('**Example words**');}),'formatting preserves the selection');
    await page.locator('#selection-toolbar [data-format=bold]').click();
    assert.ok(await page.evaluate(()=>{const e=paneViews.get(workspace().panes[0]).engine;const s=e.selection();return s.from<s.to&&e.source().includes('Example words')&&!e.source().includes('**Example words**');}),'clicking the same formatting button again removes it');
    await page.locator('#selection-toolbar [data-format=bold]').click();
    await page.locator('#selection-toolbar [data-format=italic]').click();
    await page.locator('#selection-toolbar [data-format=strikeThrough]').click();
    assert.ok((await page.evaluate(()=>paneViews.get(workspace().panes[0]).engine.source())).includes('***~~Example words~~***'),'multiple formats stack');
    assert.equal(await page.locator('#selection-toolbar [data-format=bold]').getAttribute('aria-pressed'),'true');
    assert.equal(await page.locator('#selection-toolbar [data-format=italic]').getAttribute('aria-pressed'),'true');
    assert.equal(await page.locator('#selection-toolbar [data-format=strikeThrough]').getAttribute('aria-pressed'),'true');
    await page.locator('#selection-toolbar [data-format=strikeThrough]').click();
    assert.ok((await page.evaluate(()=>paneViews.get(workspace().panes[0]).engine.source())).includes('***Example words***'),'nested strikethrough toggles off');
    await page.locator('#selection-toolbar [data-format=bold]').click();
    assert.ok((await page.evaluate(()=>paneViews.get(workspace().panes[0]).engine.source())).includes('*Example words*'),'nested bold toggles off');
    await page.locator('#selection-toolbar [data-format=italic]').click();
    assert.ok(!(await page.evaluate(()=>paneViews.get(workspace().panes[0]).engine.source())).includes('*Example words*'),'nested italic toggles off');
    await page.locator('#format-heading').click();
    await page.locator('#format-menu-panel button',{hasText:'Heading 2'}).click();
    assert.match(await page.evaluate(()=>paneViews.get(workspace().panes[0]).engine.source()),/## Example words/);
    assert.ok(await page.locator('#format-menu-panel').isVisible(),'heading panel stays open');
    await page.locator('#format-menu-panel button',{hasText:'Heading 2'}).click();
    assert.ok(!(await page.evaluate(()=>paneViews.get(workspace().panes[0]).engine.source())).includes('## Example words'),'heading toggles off');
    await page.locator('#format-list').click();
    await page.locator('#format-menu-panel button',{hasText:'Bulleted list'}).click();
    assert.match(await page.evaluate(()=>paneViews.get(workspace().panes[0]).engine.source()),/- Example words/);
    assert.ok(await page.locator('#format-menu-panel').isVisible(),'list panel stays open');
    await page.locator('#format-menu-panel button',{hasText:'Bulleted list'}).click();
    assert.ok(!(await page.evaluate(()=>paneViews.get(workspace().panes[0]).engine.source())).includes('- Example words'),'list toggles off');
    await page.locator('.pane').first().locator('.note-title').click();
    assert.ok(!(await page.locator('#format-menu-panel').isVisible()),'clicking away closes the panel');
    await page.keyboard.press('Escape');
    await page.locator('.pane').first().getByRole('button',{name:'Document options'}).click();
    await page.getByRole('menuitem',{name:'Outline',exact:true}).click();
    await page.mouse.move(10,100);await page.waitForTimeout(300);
    assert.ok(await page.locator('.pane').first().locator('.document-outline').isVisible(),'outline stays open after leaving its button');
    await page.locator('.pane').first().locator('.document-scroll').evaluate(el=>{el.scrollTop=el.scrollHeight;});
    await settle();
    assert.equal(await page.locator('.document-outline [aria-current=location]').innerText(),'Second');
    await page.keyboard.press('Escape');
    await page.evaluate(()=>{focusPane(0);newCanvas();});
    const canvas=page.locator('.pane').first().locator('.canvas-surface');
    await canvas.waitFor();await canvas.focus();await page.keyboard.press('Enter');
    const canvasRect=await canvas.boundingBox();
    const pointer={x:canvasRect.x+canvasRect.width*.65,y:canvasRect.y+canvasRect.height*.6};
    await page.mouse.move(pointer.x,pointer.y);
    const cameraAnchor=()=>page.evaluate(({x,y})=>{const p=workspace().panes[0],cam=p.fileViews[p.active],el=document.querySelector('.pane[data-pane="0"] .canvas-surface'),r=el.getBoundingClientRect();return {x:cam.x+(x-r.left-el.clientLeft-el.clientWidth/2)/cam.zoom,y:cam.y+(y-r.top-el.clientTop-el.clientHeight/2)/cam.zoom,zoom:cam.zoom};},pointer);
    const start=await cameraAnchor();await page.keyboard.down('Control');await page.mouse.wheel(0,-100);await page.keyboard.up('Control');await settle();
    const zoomed=await cameraAnchor();assert.ok(zoomed.zoom>start.zoom&&Math.abs(start.x-zoomed.x)<1&&Math.abs(start.y-zoomed.y)<1,'zoom keeps the pointer anchored');
    const card=page.locator('.pane').first().locator('.canvas-card').first();await card.waitFor();
    const cardBox=await card.boundingBox(),x=Math.min(canvasRect.x+canvasRect.width-30,cardBox.x+20),y=cardBox.y+8;
    await page.mouse.move(x,y);await page.mouse.down();
    await page.mouse.move(canvasRect.x+canvasRect.width-5,y,{steps:8});
    const panStart=await cameraAnchor();
    await page.waitForFunction(({startX,x,y})=>{const p=workspace().panes[0],cam=p.fileViews[p.active],el=document.querySelector('.pane[data-pane="0"] .canvas-surface'),r=el.getBoundingClientRect();return cam.x+(x-r.left-el.clientLeft-el.clientWidth/2)/cam.zoom>startX+12;},{startX:panStart.x,...pointer},{timeout:2500});
    await page.mouse.up();
    await shot('07-canvas');
    // Mixed selection keeps the clicked card selected and applies supported
    // toggles as one Canvas undo step, leaving PDFs untouched.
    await page.evaluate(()=>{
      const w=workspace(),p=w.panes[0],view=paneViews.get(p),n=view.note;
      w.assets['test-image']={id:'test-image',name:'Example.png',mime:'image/png',data:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII='};
      n.canvas.items.splice(0,n.canvas.items.length,{id:'test-note',type:'text',x:0,y:0,text:'A note'}, {id:'test-image-card',type:'image',asset:'test-image',x:370,y:0}, {id:'test-pdf',type:'pdf',asset:'missing-test-pdf',x:740,y:0});
      view.refreshCanvas();
    });
    await page.locator('.pane').first().locator('.canvas-fit-all').click();await settle();
    const noteCard=page.locator('.pane').first().locator('.canvas-card-note').first();
    const imageCard=page.locator('.pane').first().locator('.canvas-card[data-image-card=true]').first();
    const pdfCard=page.locator('.pane').first().locator('.canvas-card-pdf').first();
    await noteCard.click();
    await imageCard.click({modifiers:[process.platform==='darwin'?'Meta':'Control']});
    await pdfCard.click({modifiers:[process.platform==='darwin'?'Meta':'Control']});
    assert.equal(await page.locator('.pane').first().locator('.canvas-card[data-selected=true]').count(),3,'modifier selection includes every clicked card');
    await pdfCard.click({button:'right'});
    assert.equal(await page.locator('.pane').first().locator('.canvas-card[data-selected=true]').count(),3,'right click preserves the selection');
    const frameless=page.locator('#menu [role=menuitemcheckbox]').filter({hasText:'Frameless'});
    assert.equal(await frameless.getAttribute('aria-checked'),'false');await frameless.click();
    assert.deepEqual(await page.evaluate(()=>workspace().panes[0].active&&paneViews.get(workspace().panes[0]).note.canvas.items.map(item=>!!item.frameless)),[true,true,false]);
    await page.keyboard.press('Escape');await page.keyboard.press('Control+z');
    assert.deepEqual(await page.evaluate(()=>paneViews.get(workspace().panes[0]).note.canvas.items.map(item=>!!item.frameless)),[false,false,false],'one undo restores all compatible cards');
    await imageCard.click({button:'right'});
    assert.equal(await page.locator('.pane').first().locator('.canvas-card[data-selected=true]').count(),3,'right click works on any selected type');
    assert.equal(await page.locator('#menu [role=menuitemcheckbox]').filter({hasText:'Frameless'}).count(),1);
    assert.equal(await page.locator('#menu button').filter({hasText:'Collapse note cards'}).count(),1);
    assert.equal(await page.locator('#menu button').filter({hasText:'Edit captions'}).count(),1);
    assert.equal(await page.locator('#menu button').filter({hasText:'Crop image'}).count(),1);
    await shot('08-canvas-mixed-selection');
    assert.deepEqual(errors, [], 'uncaught browser errors');
    await checkNameSearchRanking(browser);
    await checkCanvasCodeFolds(browser);
    await checkCollapsedListDeletion(browser);
    await checkCalendarTaskEditor(browser);
    await checkCrossTreeDrags(browser);
    console.log('Workspace browser layout, saved name search, Canvas code folds, collapsed list deletion, and cross-tree drag checks passed.');
  } finally {
    await shot('last-state').catch(() => {});
    await browser.close();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
