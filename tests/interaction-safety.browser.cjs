// Run with node --test tests/interaction-safety.browser.cjs after installing Playwright.
const {test,before,after}=require('node:test');
const assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
const {resolve}=require('node:path');
const {chromium}=require('playwright');
let browser;
before(async()=>{browser=await chromium.launch();});
after(async()=>{await browser?.close();});
async function open(t,options={}){
  const context=await browser.newContext({timezoneId:'America/Chicago',...options});
  const page=await context.newPage();
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  t.after(async()=>{await context.close();assert.deepEqual(errors,[]);});
  await page.goto(pathToFileURL(resolve(__dirname,'../Workspace.html')).href);
  await page.waitForFunction(()=>typeof storeState!=='undefined'&&storeState?.workspaces?.length);
  await page.evaluate(()=>saveNow());
  return page;
}

test('number chevrons preserve input behavior, limits, events and keyboard access',async t=>{
  const page=await open(t);
  await page.evaluate(()=>{
    showDialog('Numbers','<label>Minutes<input type="number" id="step-test" name="minutes" min="15" max="60" step="15" value="30"></label><label>Disabled<input type="number" id="step-disabled" disabled value="1"></label><label>Read only<input type="number" id="step-readonly" readonly value="2"></label>');
    const input=document.querySelector('#step-test');window.stepEvents=[];
    for(const name of ['input','change'])input.addEventListener(name,()=>window.stepEvents.push(name));
  });
  const input=page.locator('#step-test'),control=input.locator('..');
  assert.equal(await input.getAttribute('type'),'number');
  assert.equal(await control.locator('button').count(),2);
  await control.locator('button').nth(0).click();
  assert.equal(await input.inputValue(),'45');
  assert.deepEqual(await page.evaluate(()=>window.stepEvents),['input','change']);
  await control.locator('button').nth(0).click();
  await control.locator('button').nth(0).click();
  assert.equal(await input.inputValue(),'60');
  await control.locator('button').nth(1).click();
  assert.equal(await input.inputValue(),'45');
  await input.focus();await page.keyboard.press('ArrowDown');
  assert.equal(await input.inputValue(),'30');
  assert.equal(await page.evaluate(()=>new FormData(document.querySelector('#dialog form')).get('minutes')),'30');
  await page.evaluate(()=>{document.querySelector('#step-disabled').parentElement.querySelector('button').click();document.querySelector('#step-readonly').parentElement.querySelector('button').click();});
  assert.equal(await page.locator('#step-disabled').inputValue(),'1');
  assert.equal(await page.locator('#step-readonly').inputValue(),'2');
  await page.evaluate(()=>{const row=document.createElement('div');row.innerHTML='<input id="dynamic-number" type="number" value="5">';document.querySelector('#dialog form').append(row);wireNumberSteppers(row);wireNumberSteppers(row);});
  const dynamic=page.locator('#dynamic-number'),dynamicButtons=dynamic.locator('..').locator('button');assert.equal(await dynamicButtons.count(),2);
  await dynamicButtons.first().click();assert.equal(await dynamic.inputValue(),'6');
  const box=await dynamicButtons.first().boundingBox();
  await page.mouse.move(box.x+box.width/2,box.y+box.height/2);await page.mouse.down();await page.waitForTimeout(650);await page.mouse.up();
  assert.ok(Number(await dynamic.inputValue())>=8);
});

test('settings number chevrons fit the field and change the text size',async t=>{
  const page=await open(t,{viewport:{width:390,height:800}});
  await page.evaluate(()=>settingsDialog());
  const input=page.locator('#font-setting'),controls=input.locator('..').locator('.number-stepper-controls');
  const bounds=await input.evaluate(el=>{const i=el.getBoundingClientRect(),b=el.parentElement.querySelector('.number-stepper-controls').getBoundingClientRect();return {inside:b.left>=i.left&&b.right<=i.right&&b.top>=i.top&&b.bottom<=i.bottom};});
  assert.equal(bounds.inside,true);
  const before=Number(await input.inputValue());
  await controls.locator('button').first().click();
  assert.equal(Number(await input.inputValue()),before+1);
  assert.equal(await page.evaluate(()=>settings().fontSize),before+1);
});

test('number controls work in image and calendar dialogs, including dynamic rows',async t=>{
  const page=await open(t,{viewport:{width:600,height:800}});
  await page.evaluate(()=>openImageRadiusDialog({initial:25}));
  const radius=page.locator('.image-radius-fields input[type=number]');
  await radius.locator('..').locator('button').first().click();
  assert.equal(await radius.inputValue(),'26');
  assert.equal(await page.locator('.image-radius-fields input[type=range]').inputValue(),'26');
  await page.evaluate(()=>calendarSettingsDialog());
  await page.locator('input[name=capacity]').check();
  const breaks=page.locator('input[name=breaks]');
  const before=Number(await breaks.inputValue());
  await breaks.locator('..').locator('button').first().click();
  assert.equal(Number(await breaks.inputValue()),before+1);
  await page.evaluate(()=>{
    const w=workspace(),key='2027-01-04';
    storeCalendarTasks(key,[{id:'stepper-task',depth:0,text:'Review',done:false,timeBlock:{start:600,end:660}}],w);
    calendarRehearsalDialog(w,key);
  });
  const duration=page.getByLabel('Duration in minutes for Review');
  assert.equal(await duration.locator('..').locator('button').count(),2);
  await duration.locator('..').locator('button').first().click();
  assert.equal(await duration.inputValue(),'61');
});

test('conflict reload offers Cancel first and retains unsaved text',async t=>{
  const page=await open(t);
  await page.evaluate(()=>{
    newNote();
    wsConcurrent=true;dirty=true;setSaveFailure(true);
    paneViews.get(pane()).engine.replace('pending',{from:0,to:0});
  });
  await page.click('[data-save-retry]');
  assert.equal(await page.locator('#dialog [data-cancel]').evaluate(b=>b===document.activeElement),true);
  await page.keyboard.press('Enter');
  assert.deepEqual(await page.evaluate(()=>[paneViews.get(pane()).engine.source(),dirty,document.querySelector('#save-warning').hidden]),['pending',true,false]);
});

test('move keeps steps and wall time across DST and refuses missing IDs',async t=>{
  const page=await open(t);
  const result=await page.evaluate(()=>{
    const w=workspace(),a='2027-03-13',b='2027-03-14';
    writeCalendarDay(a,[{id:'task',depth:0,text:'Parent',timeBlock:{start:600,end:660},reminder:{at:new Date(2027,2,13,9).getTime()}},{id:'step',depth:1,text:'Child'}],w);
    const before=JSON.stringify(w.calendar);
    const stale=calendarMoveTasks(w,a,b,new Set(['task','gone']));
    const intact=before===JSON.stringify(w.calendar);
    const moved=calendarMoveTasks(w,a,b,new Set(['task']));
    const rows=calendarTasks(b,w);
    return [stale,intact,moved,rows.map(r=>r.id),reminderDateValue(rows[0].reminder.at),rows[0].timeBlock.end];
  });
  assert.deepEqual(result,[false,true,true,['task','step'],'2027-03-14T09:00',660]);
});

test('dialog ignores duplicate submits during async work',async t=>{
  const page=await open(t);
  assert.deepEqual(await page.evaluate(async()=>{
    let calls=0,release;
    const d=showDialog('Save','',()=>{calls++;return new Promise(r=>release=r);});
    const form=d.querySelector('form');
    form.requestSubmit();form.requestSubmit();
    const busy=form.getAttribute('aria-busy');
    release();await new Promise(r=>setTimeout(r,0));
    return [calls,busy,form.hasAttribute('aria-busy')];
  }),[1,'true',false]);
});

test('long review content fits mobile in dark mode',async t=>{
  const page=await open(t,{viewport:{width:360,height:640},hasTouch:true,reducedMotion:'reduce'});
  for(const theme of ['dark']){
    assert.deepEqual(await page.evaluate(theme=>{
      settings().theme=theme;applySettings();
      const d=showDialog('Title'.repeat(40),'<div class="quiet-import-row"><div>'+('file'.repeat(60))+'</div><select><option>Replace</option></select></div>',()=>{});
      const b=d.querySelector('button.primary');
      return [d.scrollWidth<=d.clientWidth+1,b.offsetHeight>=44,getComputedStyle(b).transitionDuration,document.activeElement.tagName];
    },theme),[true,true,'0s','SELECT']);
    await page.keyboard.press('Escape');
    await page.locator('#dialog[open]').waitFor({state:'detached',timeout:2000});
  }
});

test('replacement rejects a newer note without archiving it',async t=>{
  const page=await open(t);
  const result=await page.evaluate(async()=>{
    const w=workspace(),old=newNote(),file={},n={...old,id:'incoming'},plan=new Map();
    plan.replacements=[];
    plan.set(file,{replace:old,title:old.title,folder:indexedFolderPath(old.folder,w),reviewedUpdate:old.updated});
    const size=w.notes.length;
    const commit=commitReviewedImport(w,n,file,plan);
    old.updated=(old.updated||0)+1;
    try{await commit;return false;}catch(error){
      return error.message.includes('destination changed')&&w.notes.includes(old)&&w.notes.length===size;
    }
  });
  assert.equal(result,true);
});

test('failed database write keeps text for a successful retry and reload',async t=>{
  const page=await open(t);
  const result=await page.evaluate(async()=>{
    const n=newNote(),editor=paneViews.get(pane()).engine;
    editor.replace('recover me',{from:0,to:0});
    const original=db.transaction;
    db.transaction=function(stores,mode,...args){
      if(mode==='readwrite')throw new Error('Test write failure');
      return original.call(this,stores,mode,...args);
    };
    const failed=await saveNow(),pending=dirty&&!document.querySelector('#save-warning').hidden;
    db.transaction=original;
    return [failed,pending,await saveNow(),n.id];
  });
  assert.deepEqual(result.slice(0,3),[false,true,true]);
  await page.reload();await page.waitForFunction(()=>typeof storeState!=='undefined'&&storeState?.workspaces?.length);
  assert.equal(await page.evaluate(async id=>{
    const n=noteBy(id);await wsLoadNote(n);return sourceForNote(n);
  },result[3]),'recover me');
});

test('password deletion respects only the reviewed trash state',async t=>{
  const page=await open(t);
  assert.deepEqual(await page.evaluate(()=>{
    const data=passwordData(),a={id:'a',deleted:1},b={id:'b',deleted:2};
    data.entries=[a];
    deletePasswordForever(a);a.deleted=0;
    document.querySelector('#dialog form').requestSubmit();
    const kept=data.entries.includes(a);
    a.deleted=3;emptyPasswordTrash();data.entries.push(b);
    document.querySelector('#dialog form').requestSubmit();
    const count=data.entries.length;
    emptyPasswordTrash();document.querySelector('#dialog form').requestSubmit();
    return [kept,count,data.entries.length];
  }),[true,2,0]);
});

test('a newer disk revision survives a competing tab save',async t=>{
  const first=await open(t),second=await first.context().newPage();
  await second.goto(first.url());
  await second.waitForFunction(()=>typeof storeState!=='undefined'&&storeState?.workspaces?.length);
  const update=async text=>{
    newNote();paneViews.get(pane()).engine.replace(text,{from:0,to:0});
    return await saveNow();
  };
  assert.equal(await first.evaluate(update,'winner'),true);
  assert.equal(await second.evaluate(update,'unsaved'),false);
  assert.equal(await second.evaluate(()=>wsConcurrent&&dirty),true);
  await first.reload();
  await first.waitForFunction(()=>typeof storeState!=='undefined'&&storeState?.workspaces?.length);
  const texts=await first.evaluate(async()=>{
    const w=workspace();await wsLoadMany(w.notes,w);return w.notes.map(n=>n.source);
  });
  assert.ok(texts.includes('winner')&&!texts.includes('unsaved'));
});

test('pointer cancellation restores scratchpad geometry',async t=>{
  const page=await open(t);
  await page.evaluate(()=>{
    const home=document.createElement('div'),card=document.createElement('article');
    home.style.cssText='position:fixed;inset:0;z-index:99999;background:white';
    card.style.cssText='position:absolute;width:400px;height:300px';
    card.innerHTML='<header class="scratchpad-header">Drag</header>';
    card.id='test-card';home.append(card);document.body.append(home);
    wireScratchpadMove(home,card,{});
  });
  const card=page.locator('#test-card');
  for(const selector of ['header','.scratchpad-resize-right']){
    const before=await card.boundingBox(),handle=card.locator(selector);
    await handle.hover();await page.mouse.down();
    await page.mouse.move(before.x+before.width+52,before.y+100);
    assert.notDeepEqual(await card.boundingBox(),before);
    await handle.dispatchEvent('pointercancel',{pointerId:1});
    await page.mouse.up();
    assert.deepEqual(await card.boundingBox(),before);
  }
});

test('only empty files bypass Trash even across reload',async t=>{
  const page=await open(t);
  const ids=await page.evaluate(async()=>{
    const blank=newNote(),written=newNote();
    paneViews.get(pane()).engine.replace('keep this',{from:0,to:0});
    newCanvas();
    const canvas=activeNote();
    if(canvas.type!=='canvas')throw Error('Expected a canvas');
    const ids=[blank.id,canvas.id,written.id];
    await saveNow();await trashNotes(ids);
    if(noteBy(blank.id)||noteBy(canvas.id)||!noteBy(written.id)?.deleted)throw Error('Unexpected trash state');
    undoNoteDeletion();
    while(quietTrashChecks.has(workspace()))await new Promise(resolve=>setTimeout(resolve,0));
    if(!await saveNow())throw Error('Save failed');
    return ids;
  });
  await page.reload();
  await page.waitForFunction(()=>typeof storeState!=='undefined'&&storeState?.workspaces?.length);
  assert.deepEqual(await page.evaluate(async ([blank,canvas,written])=>{
    const n=noteBy(written);await wsLoadNote(n);
    return [!!noteBy(blank),!!noteBy(canvas),!!n.deleted,sourceForNote(n)];
  },ids),[false,false,false,'keep this']);
});

test('timeline shows a provisional duration and Escape leaves storage untouched',async t=>{
  const page=await open(t);
  const before=await page.evaluate(()=>{
    const w=workspace(),date='2027-04-12';
    writeCalendarDay(date,[{id:'block',depth:0,text:'Review',timeBlock:{start:660,end:720}}],w);
    const body=document.createElement('div');
    body.style.cssText='position:fixed;inset:0;overflow:auto;background:white;z-index:40';
    document.body.append(body);
    mountCalendarTimeline(w,{date,mode:'day'},body,document.querySelector('.pane'));
    return JSON.stringify(w.calendar);
  });
  const block=page.locator('.cal-time-block[data-block-id="block"]');
  await block.scrollIntoViewIfNeeded();
  const box=await block.boundingBox();
  const x=box.x+box.width/2,y=box.y+box.height/2;
  await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x,y+30,{steps:4});
  const hint=page.locator('.cal-drag-hint');
  assert.match(await hint.innerText({timeout:2000}),/60|1h/);
  await page.keyboard.press('Escape');await page.mouse.up();
  assert.equal(await hint.count(),0);
  assert.equal(await page.evaluate(()=>JSON.stringify(workspace().calendar)),before);
});

test('table resize follows pointer displacement and Escape restores original widths',async t=>{
  const page=await open(t);
  await page.evaluate(()=>{
    newNote();
    paneViews.get(pane()).engine.replace('| First column title | Second column title |\n| --- | --- |\n| a | b |\n\nAfter the table',{from:0,to:0});
  });
  const divider=page.locator('.table-column-resize').first();
  await page.getByText("After the table",{exact:true}).click({timeout:2000});
  await divider.waitFor({timeout:3000});
  const cell=page.locator('.source-editor table th').first();
  const width=async()=>(await cell.boundingBox()).width;
  const before=await width(),box=await divider.boundingBox();
  const x=box.x+box.width/2,y=box.y+box.height/2;
  await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x+30,y,{steps:6});
  const delta=(await width())-before;
  assert.ok(Math.abs(delta-30)<6,'Expected a 30px change, got '+delta);
  await page.keyboard.press('Escape');await page.mouse.up();
  assert.ok(Math.abs((await width())-before)<1);
});

test('table edits and full-length resize grips highlight only their borders',async t=>{
  const page=await open(t,{reducedMotion:'reduce'});
  page.setDefaultTimeout(5000);
  await page.evaluate(()=>{
    newNote();
    paneViews.get(pane()).engine.replace('Before\n\n| First | Second | Third |\n| --- | --- | --- |\n| Apple | Banana | Cherry |\n| Pear | Peach | Plum |\n\nAfter',{from:0,to:0});
  });
  await page.getByText('Before',{exact:true}).click();
  const table=page.locator('.md-table-preview table');
  await page.waitForFunction(()=>document.querySelector('.md-table-preview table')?.style.getPropertyValue('--table-grid-height'));
  await page.locator('#sidebar-resizer').hover();
  const sidebarEdge=await page.locator('#sidebar').evaluate(el=>getComputedStyle(el).borderRightColor);
  const column=table.locator('.table-column-resize').first(),row=table.locator('.table-row-resize').nth(1);
  let grid=await table.boundingBox();
  const colBox=await column.boundingBox(),rowBox=await row.boundingBox();
  assert.ok(Math.abs(colBox.height-grid.height)<2);
  assert.ok(Math.abs(rowBox.width-grid.width)<2);

  async function dragEdge(handle,x,y,dx,dy,width,height){
    await page.mouse.move(x,y);
    assert.ok(await handle.evaluate((el,[x,y])=>document.elementFromPoint(x,y)===el,[x,y]));
    const line=await handle.evaluate(el=>{
      const line=getComputedStyle(el,'::after'),style=getComputedStyle(el);
      return {color:line.backgroundColor,width:parseFloat(line.width),height:parseFloat(line.height),shadow:style.boxShadow,fill:style.backgroundImage};
    });
    assert.equal(line.color,sidebarEdge);
    assert.equal(line.shadow,'none');
    assert.equal(line.fill,'none');
    assert.ok(Math.abs(line.width-width)<.1&&Math.abs(line.height-height)<.1);
    await page.mouse.down();
    await page.mouse.move(x+dx,y+dy,{steps:4});
    assert.equal(await handle.getAttribute('data-resizing'),'');
    await page.mouse.up();
    assert.equal(await handle.getAttribute('data-resizing'),null);
  }
  const first=table.locator('th').first(),firstBox=await first.boundingBox();
  assert.ok(Math.abs(colBox.x+colBox.width-firstBox.x-firstBox.width)<1.5);
  await dragEdge(column,colBox.x+colBox.width/2,grid.y+grid.height-14,32,0,1,colBox.height);
  assert.ok((await first.boundingBox()).width>firstBox.width+25);
  grid=await table.boundingBox();
  const newRowBox=await row.boundingBox();
  assert.ok(Math.abs(newRowBox.width-grid.width)<2);
  const bodyRow=table.locator('tbody tr').first(),bodyBox=await bodyRow.boundingBox();
  assert.ok(Math.abs(newRowBox.y+newRowBox.height-bodyBox.y-bodyBox.height)<1.5);
  await dragEdge(row,grid.x+grid.width-18,newRowBox.y+newRowBox.height/2,0,36,newRowBox.width,1);
  assert.ok((await bodyRow.boundingBox()).height>bodyBox.height+28);
  grid=await table.boundingBox();
  assert.ok(Math.abs((await column.boundingBox()).height-grid.height)<2);

  const cell=table.locator('tbody tr').first().locator('td').first();
  const apple=cell.locator('.table-cell-content');
  const before=await cell.boundingBox();
  await apple.click();
  const editor=cell.getByRole('textbox');
  assert.equal(await editor.inputValue(),'Apple');
  assert.deepEqual(await cell.boundingBox(),before);
  assert.deepEqual(await editor.evaluate(el=>{
    const style=getComputedStyle(el),edge=getComputedStyle(el.closest('td'),'::after');
    return [style.backgroundColor,style.outlineStyle,style.boxShadow,edge.borderTopWidth,edge.borderTopColor,el.selectionStart===el.selectionEnd];
  }),['rgba(0, 0, 0, 0)','none','none','1px',sidebarEdge,true]);
  await editor.press('Escape');
  assert.equal(await apple.textContent(),'Apple');
});

test('table rows and columns resize independently and equalize below the grid',async t=>{
  const page=await open(t);
  page.setDefaultTimeout(5000);
  await page.evaluate(()=>{
    newNote();
    paneViews.get(pane()).engine.replace('Before\n\n| First column | Second column |\n| --- | --- |\n| a | b |\n| c | d |\n\nAfter',{from:0,to:0});
  });
  await page.getByText('Before',{exact:true}).click();
  const preview=page.locator('.md-table-preview'),rows=preview.locator('tr');
  const columns=rows.first().locator('th');
  async function drag(handle,dx,dy,cancel=false){
    const box=await handle.boundingBox(),x=box.x+box.width/2,y=box.y+box.height/2;
    await page.mouse.move(x,y);
    await page.mouse.down();
    await page.mouse.move(x+dx,y+dy,{steps:6});
    if(cancel)await page.keyboard.press('Escape');
    await page.mouse.up();
  }
  const otherWidth=(await columns.nth(1).boundingBox()).width;
  const columnHandle=preview.locator('.table-column-resize').first();
  await drag(columnHandle,-(await columnHandle.boundingBox()).x+5,0);
  assert.ok(Math.abs((await columns.first().boundingBox()).width-24)<2);
  assert.ok(Math.abs((await columns.nth(1).boundingBox()).width-otherWidth)<2);
  const otherHeight=(await rows.nth(2).boundingBox()).height;
  const height=(await rows.nth(1).boundingBox()).height;
  const rowHandle=preview.locator('.table-row-resize').nth(1);
  await drag(rowHandle,0,50,true);
  assert.equal((await rows.nth(1).boundingBox()).height,height);
  await drag(rowHandle,0,50);
  assert.ok(Math.abs((await rows.nth(1).boundingBox()).height-height-50)<2);
  assert.ok(Math.abs((await rows.nth(2).boundingBox()).height-otherHeight)<2);
  const equal=page.getByRole('button',{name:'Equal Widths & Heights'});
  assert.ok((await equal.boundingBox()).y>=(await preview.boundingBox()).y+(await preview.boundingBox()).height);
  await equal.click();
  assert.ok(Math.abs((await columns.first().boundingBox()).width-(await columns.nth(1).boundingBox()).width)<2);
  const heights=await rows.evaluateAll(elements=>elements.map(el=>el.offsetHeight));
  assert.ok(heights.every(value=>Math.abs(value-heights[0])<=1));
  await page.evaluate(()=>saveNow());
  await page.reload();
  await page.waitForFunction(()=>typeof storeState!=='undefined'&&storeState?.workspaces?.length);
  await preview.waitFor();
  assert.deepEqual(await rows.evaluateAll(elements=>elements.map(el=>el.offsetHeight)),heights);
});

test('custom table sizes survive header edits and insertion alongside a table with matching headers',async t=>{
  const page=await open(t);
  page.setDefaultTimeout(5000);
  await page.evaluate(()=>{
    newNote();
    const source=['Before','','| Product | Price |','| --- | --- |','| Apple | 5 |','','Middle','','| Product | Price |','| --- | --- |','| Pear | 7 |','','After'].join('\n');
    paneViews.get(pane()).engine.replace(source,{from:0,to:0});
  });
  const before=page.getByText('Before',{exact:true});
  await before.click();
  const tables=page.locator('.md-table-preview table'),first=tables.nth(0),second=tables.nth(1);
  await first.locator('.table-column-resize').first().press('Shift+ArrowRight');
  await first.locator('.table-row-resize').nth(1).press('Shift+ArrowDown');
  await second.locator('.table-column-resize').nth(1).press('Shift+ArrowRight');
  await second.locator('.table-row-resize').nth(1).press('Shift+ArrowDown');
  await second.locator('.table-row-resize').nth(1).press('Shift+ArrowDown');
  const sizes=table=>table.evaluate(el=>({
    columns:[...el.querySelectorAll('col')].map(col=>col.style.width),
    rows:[...el.rows].map(row=>row.style.getPropertyValue('--table-row-height'))
  }));
  const original=await sizes(first),other=await sizes(second);
  assert.ok(original.columns[0]&&original.rows[1]&&other.columns[0]&&other.rows[1]);
  assert.notDeepEqual(original,other);

  const firstHeader=first.locator('th').first().locator('.table-cell-content');
  await firstHeader.click();
  await first.getByRole('textbox').fill('Name');
  await first.getByRole('textbox').press('Enter');
  assert.equal(await firstHeader.textContent(),'Name');
  assert.deepEqual(await sizes(first),original);
  assert.deepEqual(await sizes(second),other);

  // The Markdown editing path must carry over the same metadata.
  await firstHeader.dblclick();
  await page.evaluate(()=>{
    const engine=paneViews.get(pane()).engine;
    const from=engine.source().indexOf('Price');
    engine.setSelection({from,to:from+5});
  });
  await page.keyboard.insertText('Cost');
  await before.click();
  await first.getByText('Cost',{exact:true}).waitFor();
  assert.deepEqual(await sizes(first),original);

  const block=page.locator('.editor-block.md-table').first();
  await first.hover();
  await block.getByRole('button',{name:'Add row',exact:true}).click();
  assert.deepEqual(await sizes(first),{columns:original.columns,rows:[...original.rows,'']});
  await first.hover();
  await block.getByRole('button',{name:'Add column',exact:true}).click();
  const grown={columns:[...original.columns,original.columns[1]],rows:[...original.rows,'']};
  assert.deepEqual(await sizes(first),grown);
  assert.deepEqual(await sizes(second),other);
  await page.evaluate(()=>paneViews.get(pane()).engine.undo(false));
  await before.click();
  assert.deepEqual(await sizes(first),{columns:original.columns,rows:[...original.rows,'']});
  await page.evaluate(()=>paneViews.get(pane()).engine.undo(true));
  await before.click();
  assert.deepEqual(await sizes(first),grown);

  // Inserting in the middle keeps the old measurements attached to their cells.
  await firstHeader.click({button:'right'});
  await page.locator('#menu').getByText('Add row below',{exact:true}).click();
  await before.click();
  assert.deepEqual(await sizes(first),{columns:grown.columns,rows:[original.rows[0],'',original.rows[1],'']});
  await firstHeader.click({button:'right'});
  await page.locator('#menu').getByText('Add column right',{exact:true}).click();
  await before.click();
  const final={columns:[original.columns[0],...grown.columns],rows:[original.rows[0],'',original.rows[1],'']};
  assert.deepEqual(await sizes(first),final);
  await firstHeader.dblclick();
  await page.evaluate(()=>{
    const engine=paneViews.get(pane()).engine;
    const at=engine.source().lastIndexOf('\n',engine.source().indexOf('Apple'))+1;
    engine.setSelection({from:at,to:at});
  });
  await page.keyboard.insertText('| Inserted | | | |\n');
  await before.click();
  const withSourceRow={columns:final.columns,rows:[...final.rows.slice(0,2),'',...final.rows.slice(2)]};
  assert.deepEqual(await sizes(first),withSourceRow);
  await page.evaluate(()=>saveNow());
  await page.reload();
  await page.waitForFunction(()=>typeof storeState!=='undefined'&&storeState?.workspaces?.length);
  await first.waitFor();
  assert.deepEqual(await sizes(first),withSourceRow);
  assert.deepEqual(await sizes(second),other);
});

test('resize lines fade in and out and stay visible all the way through a drag',async t=>{
  const page=await open(t,{reducedMotion:'no-preference'});
  page.setDefaultTimeout(5000);
  await page.evaluate(()=>{
    newNote();
    paneViews.get(pane()).engine.replace('Before\n\n| One | Two |\n| --- | --- |\n| A | B |\n\nAfter',{from:0,to:0});
  });
  await page.getByText('Before',{exact:true}).click();
  const handle=page.locator('.table-column-resize').first(),selector='.table-column-resize';
  const opacity=()=>handle.evaluate(el=>getComputedStyle(el,'::after').opacity);
  const waitForOpacity=value=>page.waitForFunction(([selector,value])=>getComputedStyle(document.querySelector(selector),'::after').opacity===value,[selector,value]);
  assert.equal(await opacity(),'0');
  assert.equal(await handle.evaluate(el=>getComputedStyle(el,'::after').transitionProperty),'opacity');
  assert.ok(await handle.evaluate(el=>parseFloat(getComputedStyle(el,'::after').transitionDuration)>.1));
  await handle.hover();
  await waitForOpacity('1');
  const box=await handle.boundingBox();
  await page.mouse.down();
  await page.mouse.move(box.x+box.width/2,box.y+box.height+15);
  assert.equal(await handle.getAttribute('data-resizing'),'');
  await waitForOpacity('1');
  await page.mouse.up();
  assert.equal(await handle.getAttribute('data-resizing'),null);
  await waitForOpacity('0');
});

test('arrows move between table cells and enter and leave through the surrounding lines',async t=>{
  const page=await open(t);
  page.setDefaultTimeout(5000);
  await page.evaluate(()=>{
    newNote();
    paneViews.get(pane()).engine.replace('Before\n\n| A | B |\n| --- | --- |\n| first | second |\n| third | fourth |\n\nAfter',{from:0,to:0});
  });
  await page.getByText('Before',{exact:true}).click();
  const active=()=>page.evaluate(()=>document.activeElement.matches('th,td')?document.activeElement.textContent:null);
  const line=()=>page.evaluate(()=>getSelection().focusNode?.parentElement?.closest('[data-md-block]')?.textContent);
  await page.getByText('Before',{exact:true}).evaluate(el=>getSelection().collapse(el.firstChild,0));
  await page.keyboard.press('ArrowDown');
  assert.equal(await active(),'A');
  await page.keyboard.press('ArrowRight');
  assert.equal(await active(),'B');
  await page.keyboard.press('ArrowUp');
  assert.equal(await line(),'Before');
  await page.keyboard.press('ArrowDown');
  assert.equal(await active(),'B');
  await page.keyboard.press('ArrowDown');
  assert.equal(await active(),'second');
  await page.keyboard.press('ArrowLeft');
  assert.equal(await active(),'first');
  await page.keyboard.press('Enter');
  await page.locator('.table-cell-editor').fill('edited');
  await page.keyboard.press('ArrowDown');
  assert.equal(await active(),'third');
  assert.ok(await page.locator('.md-table-preview').getByText('edited',{exact:true}).isVisible());
  await page.keyboard.press('ArrowDown');
  assert.equal(await line(),'After');
  await page.keyboard.press('ArrowUp');
  assert.equal(await active(),'third');
  assert.equal(await page.locator('.md-table-source').isVisible(),false);
});

test('canvas search does not move the camera for a fully visible hit',async t=>{
  const page=await open(t);
  await page.evaluate(()=>{
    newCanvas();
    const view=paneViews.get(pane()),n=activeNote();
    n.canvas.items.push({id:'match',type:'text',x:-60,y:-60,width:200,text:'Needle'});
    view.refreshCanvas();
    view.openCanvasFind();
  });
  const input=page.locator('.canvas-find input');
  const card=page.locator('.canvas-card').first();
  await card.waitFor({timeout:2500});
  const before=await card.boundingBox();
  await input.fill('Needle');
  assert.equal(await card.getAttribute('data-selected'),'true');
  assert.deepEqual(await card.boundingBox(),before);
  await input.press('Escape');
  assert.ok(await page.locator('.canvas-surface').evaluate(el=>document.activeElement===el));
});

test('day checklist creates tasks without a dialog and retains the detailed form',async t=>{
  const page=await open(t);
  await page.evaluate(()=>{
    const host=document.createElement('div');
    host.style.cssText='position:fixed;inset:0;z-index:60;background:white';document.body.append(host);
    mountCalendarDay(workspace(),'2028-09-12',host,document.querySelector('.pane'),()=>{});
  });
  const input=page.getByRole('textbox',{name:'New task',exact:true});
  await input.click();
  assert.ok(await input.evaluate(el=>el===document.activeElement));
  assert.deepEqual(await input.evaluate(el=>{
    const style=getComputedStyle(el);
    return [style.borderTopWidth,style.borderBottomWidth,style.backgroundColor];
  }),['0px','0px','rgba(0, 0, 0, 0)']);
  await input.press('Escape');
  assert.equal(await input.inputValue(),'');
  assert.equal(await page.getByRole('button',{name:'+ Add task',exact:true}).count(),0);
  await input.fill('Buy paper');
  const first=page.locator('.cal-task-text').first();
  assert.equal(await first.evaluate(el=>getComputedStyle(el).borderBottomWidth),'0px');
  await first.press('Enter');
  await input.fill('Buy ink');await page.locator('.cal-task-text').last().press('Enter');
  assert.equal(await input.getAttribute('placeholder'),'Type another task…');
  assert.equal(await page.evaluate(()=>calendarTasks('2028-09-12')[0].text),'Buy paper');
  assert.equal(await page.locator('#dialog[open]').count(),0);
  await page.locator('.cal-day-actions').getByRole('button',{name:'New task with time, steps or a reminder',exact:true}).click();
  assert.ok(await page.locator('#task-editor-name').isVisible());
});

test('step completion refreshes its parent and reminder bell opens the correct editor',async t=>{
  const page=await open(t);
  await page.evaluate(()=>{
    const w=workspace(),key='2029-07-10',host=document.createElement('div');
    host.style.cssText='position:fixed;inset:0;z-index:60;background:white';document.body.append(host);
    writeCalendarDay(key,[{id:'p',depth:0,text:'Work',reminder:{at:Date.now()+3600000}},{id:'c',depth:1,text:'Step'}],w);
    mountCalendarDay(w,key,host,document.querySelector('.pane'),()=>{});
  });
  const steps=page.locator('.cal-step-toggle').first();
  await steps.click();await page.locator('.cal-task-step input[type=checkbox]').click();
  assert.equal(await steps.textContent(),'1/1');
  await page.locator('.cal-direct-reminder').first().click();
  assert.ok(await page.locator('#reminder-at').isVisible());
});

test('a table cell edits in place and a double-click opens the Markdown source',async t=>{
  const page=await open(t);
  page.setDefaultTimeout(5000);
  const before=await page.evaluate(()=>{
    newNote();
    const editor=paneViews.get(pane()).engine;
    editor.replace(['| **Item**  | Count |','| --- | ---: |','| **Apple** | 5 |','| Plum |','','After'].join('\n'),{from:0,to:0});
    return editor.source();
  });
  const after=page.getByText('After',{exact:true});
  const inline=page.locator('.md-table-source'),preview=page.locator('.md-table-preview'),input=preview.locator('.table-cell-editor');
  const firstCell=preview.locator('tbody tr').nth(0).locator('td').nth(0);
  const countCell=preview.locator('tbody tr').nth(0).locator('td').nth(1);
  const emptyCell=preview.locator('tbody tr').nth(1).locator('td').nth(1);
  const read=()=>page.evaluate(()=>paneViews.get(pane()).engine.source());
  await after.click();
  await firstCell.locator('strong').click();
  assert.equal(await input.inputValue(),'**Apple**');
  assert.equal(await inline.isVisible(),false);
  assert.equal(await preview.isVisible(),true);
  assert.equal(await page.locator('#dialog[open]').count(),0);
  await input.fill('Pear | fresh');
  await countCell.click();
  assert.equal(await input.inputValue(),'5');
  await input.fill('99');
  await input.press('Escape');
  const updated=before.replace('**Apple**','Pear \\| fresh');
  assert.equal(await read(),updated);
  assert.equal(await firstCell.textContent(),'Pear | fresh');
  await emptyCell.click();
  await input.fill('8');
  await input.press('Enter');
  assert.equal(await emptyCell.textContent(),'8');
  await page.evaluate(()=>paneViews.get(pane()).engine.undo(false));
  assert.equal(await read(),updated);
  await after.click();
  await inline.waitFor({state:'hidden'});
  await preview.locator('th strong').dblclick();
  await inline.waitFor({state:'visible'});
  assert.equal(await input.count(),0);
  assert.equal(await preview.isVisible(),false);
  assert.equal(await page.locator('#dialog[open]').count(),0);
  assert.equal(await inline.evaluate(el=>el.isContentEditable&&el.contains(getSelection().anchorNode)),true);
  await after.click();
  await inline.waitFor({state:'hidden'});
  await countCell.click();
  await input.fill('12');
  await after.click();
  assert.equal(await read(),updated.replace('| 5 |','| 12 |'));
  await page.evaluate(()=>saveNow());
  await page.reload();
  await page.waitForFunction(()=>typeof storeState!=='undefined'&&storeState?.workspaces?.length);
  await preview.getByText('Pear | fresh',{exact:true}).waitFor();
});

test('selected list items stay nested through Tab and undo',async t=>{
  const page=await open(t);
  const original=await page.evaluate(()=>{
    newNote();const engine=paneViews.get(pane()).engine;
    const source=['- First','- Second','  - Nested'].join(String.fromCharCode(10));
    engine.replace(source,{from:0,to:0});engine.root.focus();engine.setSelection({from:8,to:source.length});
    return source;
  });
  await page.keyboard.press('Tab');
  const read=()=>page.evaluate(()=>paneViews.get(pane()).engine.source());
  const indented=await read();
  assert.deepEqual(indented.split(String.fromCharCode(10)),['- First','  - Second','    - Nested']);
  await page.evaluate(()=>paneViews.get(pane()).engine.undo(false));
  assert.equal(await read(),original);
  await page.evaluate(()=>paneViews.get(pane()).engine.undo(true));
  assert.equal(await read(),indented);
});

test('canvas Edit text opens inline, Escape returns to the card, arrows stay in tools',async t=>{
  const page=await open(t);
  await page.evaluate(()=>{
    newCanvas();activeNote().canvas.items.push({id:'n',type:'text',x:-80,y:-50,width:300,text:'Draft'});
    paneViews.get(pane()).refreshCanvas();
  });
  const card=page.locator('.canvas-card').first();
  await card.click();
  const action=page.locator('.canvas-primary-action');
  assert.equal(await action.innerText(),'Edit text');
  await action.click();
  await page.locator('.canvas-inline-editor').waitFor({timeout:1800});
  await page.keyboard.press('Escape');
  assert.ok(await card.evaluate(el=>document.activeElement===el));
  await action.waitFor({state:"visible"});await action.focus();await page.keyboard.press('ArrowRight');
  assert.ok(await page.evaluate(()=>!!document.activeElement.closest('.canvas-floating-bar')&&!document.activeElement.matches('.canvas-primary-action')));
});

test('large note editing and offline reload',async t=>{
  const page=await open(t);
  await page.context().setOffline(true);
  const result=await page.evaluate(async()=>{
    const n=newNote(),engine=paneViews.get(pane()).engine;
    const start=performance.now();
    engine.replace('A paragraph of text. '.repeat(10).concat(String.fromCharCode(10,10)).repeat(500),{from:0,to:0});
    const ready=performance.now(),end=engine.source().length;
    engine.replace('Last word',{from:end,to:end});
    const edit=performance.now()-ready;
    if(!await saveNow())throw Error('write failed');
    return {id:n.id,length:engine.source().length,load:Math.round(ready-start),edit:Math.round(edit)};
  });
  console.log('Large note, milliseconds',result.load,result.edit);
  await page.reload();await page.waitForFunction(()=>typeof storeState!=='undefined'&&storeState?.workspaces?.length);
  const text=await page.evaluate(async id=>{const n=noteBy(id);await wsLoadNote(n);return sourceForNote(n);},result.id);
  assert.ok(text.length===result.length&&text.endsWith('Last word'));
});

test('500 calendar rows retain edits and completion',async t=>{
  const page=await open(t);
  const ms=await page.evaluate(()=>{
    const w=workspace(),key='2029-03-05',host=document.createElement('div');
    host.style.cssText='position:fixed;inset:0;overflow:auto;z-index:60;background:white';document.body.append(host);
    writeCalendarDay(key,Array.from({length:500},(_,i)=>({id:'r'+i,text:'Item '+i,depth:0,done:false})),w);
    const start=performance.now();
    mountCalendarDay(w,key,host,document.querySelector('.pane'),()=>{});
    return Math.round(performance.now()-start);
  });
  console.log('500 task day mount, milliseconds',ms);
  await page.locator('[data-calendar-task-id=r499] .cal-task-text').fill('Last item');
  await page.locator('[data-calendar-task-id=r499] input[type=checkbox]').check();
  assert.deepEqual(await page.evaluate(()=>{const tasks=calendarTasks('2029-03-05');return [tasks.length,tasks[499].text,tasks[499].done];}),[500,'Last item',true]);
});

test('1000 canvas cards support search across the whole scene',async t=>{
  const page=await open(t,{reducedMotion:'reduce'});
  const result=await page.evaluate(()=>{
    newCanvas();const view=paneViews.get(pane()),n=activeNote();
    for(let i=0;i<1000;i++)n.canvas.items.push({id:'card'+i,type:'text',text:'Entry '+i,width:240,x:(i%40)*320,y:Math.floor(i/40)*240});
    const start=performance.now();view.refreshCanvas();
    const rendered=performance.now();view.openCanvasFind();
    const input=document.querySelector('.canvas-find input');input.value='Entry 999';input.dispatchEvent(new Event('input'));
    return [Math.round(rendered-start),Math.round(performance.now()-rendered),view.canvasSelectionCount()];
  });
  console.log('1000 cards mount and search, milliseconds',result[0],result[1]);
  assert.equal(result[2],1);
  await page.locator('.canvas-card[data-selected=true]').waitFor({timeout:3000});
});

test('attachment cleanup protects Markdown links in archived notes and can relink a missing file',async t=>{
  const page=await open(t,{viewport:{width:730,height:880}});
  page.setDefaultTimeout(7000);
  const id=await page.evaluate(async()=>{
    const w=workspace(),id=crypto.randomUUID();
    const bytes=Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGN4l9bxHwAG/gLcnhA37wAAAABJRU5ErkJggg=='),c=>c.charCodeAt(0));
    for(const assetId of ['keep-png','orphan-png']){
      w.assets[assetId]={id:assetId,name:assetId+'.png',mime:'image/png',size:bytes.length,data:new Blob([bytes],{type:'image/png'})};
    }
    newNote();
    const note=activeNote();
    note.folder=w.archiveFolder;
    note.title='Cabin Plan';
    setSourceNote(note,'[Original](cnvx:keep-png)\n\n![Missing](cnvx:'+id+')');
    changed(note);
    await saveNow();
    newNote();
    await saveNow();
    return id;
  });
  await page.reload();
  await page.waitForFunction(()=>typeof storeState!=='undefined'&&storeState?.workspaces?.length);
  assert.deepEqual(await page.evaluate(()=>{
    const w=workspace(),note=w.notes.find(n=>n.title==='Cabin Plan'),ref=wsRef.get(note);
    // Simulate a summary written by an older version that only indexed rendered HTML.
    ref.assets=[];
    delete ref.assetIndexVersion;
    return [wsLazy.has(note),unusedAttachmentAssets(w).length];
  }),[true,0]);
  await page.evaluate(()=>cleanUpWorkspaceDialog());
  const issue=page.locator('.clean-integrity-row[data-asset-id="'+id+'"]');
  await issue.locator('.clean-relink-btn').waitFor();
  for(const width of [730,430]){
    await page.setViewportSize({width,height:880});
    assert.ok(await issue.evaluate(row=>{
      const badge=row.querySelector('.clean-integrity-status').getBoundingClientRect();
      const button=row.querySelector('.clean-relink-btn').getBoundingClientRect();
      return badge.right<=button.left||badge.bottom<=button.top;
    }));
  }
  page.once('dialog',d=>d.accept());
  await page.locator('.clean-auto-btn').click();
  await page.waitForFunction(()=>!workspace().assets['orphan-png']);
  assert.ok(await page.evaluate(()=>!!workspace().assets['keep-png']));
  const chooser=page.waitForEvent('filechooser');
  await issue.locator('.clean-relink-btn').click();
  await (await chooser).setFiles({
    name:'replacement.png',mimeType:'image/png',
    buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGN4l9bxHwAG/gLcnhA37wAAAABJRU5ErkJggg==','base64')
  });
  await issue.waitFor({state:'detached'});
  await page.waitForFunction(()=>document.querySelector('[data-clean-count="integrity"]').textContent==='All readable');
  await page.evaluate(()=>saveNow());
  await page.reload();
  await page.waitForFunction(()=>typeof storeState!=='undefined'&&storeState?.workspaces?.length);
  assert.ok(await page.evaluate(async()=>{
    const w=workspace(),note=w.notes.find(n=>n.title==='Cabin Plan');
    await wsLoadNote(note,w);
    return [...noteAssetIds(note)].every(id=>Object.hasOwn(w.assets,id));
  }));
});

test('leaving the clock preview drops an unsaved task draft and keeps submitted tasks',async t=>{
  const page=await open(t);
  page.setDefaultTimeout(7000);
  const clock=page.locator('#sidebar-clock'),agenda=page.locator('#today-agenda'),input=agenda.getByRole('textbox',{name:'New task for today'});
  await clock.hover();
  await agenda.hover();
  assert.equal(await agenda.getByRole('button',{name:/add task/i}).count(),0);
  await input.fill('Discard this draft');
  assert.deepEqual(await input.evaluate(el=>{
    const style=getComputedStyle(el);
    return [style.borderBottomWidth,style.backgroundColor];
  }),['0px','rgba(0, 0, 0, 0)']);
  await page.mouse.move(750,60,{steps:10});
  await page.waitForFunction(()=>document.querySelector('#today-agenda').inert);
  await clock.hover();
  await agenda.hover();
  await input.waitFor();
  assert.equal(await input.inputValue(),'');
  await input.fill('Keep this task');
  await input.press('Enter');
  await page.getByText('Keep this task',{exact:true}).waitFor();
  await page.mouse.move(750,60,{steps:10});
  await page.waitForFunction(()=>document.querySelector('#today-agenda').inert);
  await clock.hover();
  await agenda.hover();
  await input.waitFor();
  assert.equal(await page.getByText('Keep this task',{exact:true}).count(),1);
  assert.equal(await page.getByText('Discard this draft',{exact:true}).count(),0);
});

test('delete all tasks unlocks in both Today views and preserves other dates and future repeats',async t=>{
  const page=await open(t);
  await page.evaluate(()=>sidebarClock.click());
  const clock=page.locator('#sidebar-clock'),agenda=page.locator('#today-agenda');
  const calendar=page.locator('.cal-day'),dayDelete=calendar.getByRole('button',{name:'Delete all tasks'});
  const hoverDelete=agenda.getByRole('button',{name:'Delete all tasks'});
  await clock.hover();
  await agenda.hover();
  assert.equal(await dayDelete.isVisible(),false);
  assert.equal(await hoverDelete.isVisible(),false);
  await page.evaluate(()=>{
    const w=workspace(),key=calendarKey(),date=calendarDate(key);
    const previous=new Date(date),next=new Date(date);
    previous.setDate(date.getDate()-1);
    next.setDate(date.getDate()+1);
    const yesterday=calendarKey(previous),tomorrow=calendarKey(next);
    storeCalendarTasks(yesterday,[{id:'past',text:'Past task',depth:0,done:true}],w);
    storeCalendarTasks(key,[
      {id:'parent',text:'Finished task',depth:0,done:true},
      {id:'step',text:'Finish this step',depth:1,done:false}
    ],w);
    storeCalendarTasks(tomorrow,[{id:'future',text:'Future task',depth:0,done:false}],w);
    calendarData(w).repeats=[{id:'daily',text:'Daily task',start:key,frequency:'daily',
      states:{[key]:'done',[tomorrow]:'done'},occurrences:{[key]:{text:'Daily today'},[tomorrow]:{text:'Daily tomorrow'}}}];
    changed(null,false);
    refreshCalendarViews(w,key);
  });
  assert.equal(await dayDelete.isVisible(),false);
  assert.equal(await hoverDelete.isVisible(),false);
  await agenda.getByRole('checkbox',{name:'Finish this step'}).check();
  await hoverDelete.waitFor({state:'visible'});
  await dayDelete.waitFor({state:'visible'});
  assert.equal(await hoverDelete.getAttribute('title'),'Delete all tasks');
  assert.equal(await dayDelete.getAttribute('title'),'Delete all tasks');
  await hoverDelete.click();
  await page.getByText("Today's tasks deleted.",{exact:false}).waitFor();
  assert.equal(await dayDelete.isVisible(),false);
  assert.equal(await hoverDelete.isVisible(),false);
  await page.locator('#toast').getByRole('button',{name:'Undo'}).click();
  await dayDelete.waitFor({state:'visible'});
  await page.locator('[data-cal-nav="-1"]').click();
  assert.equal(await dayDelete.isVisible(),false);
  await page.locator('[data-cal-nav="1"]').click();
  await dayDelete.click();
  await page.evaluate(()=>saveNow());
  await page.reload();
  await page.waitForFunction(()=>typeof storeState!=='undefined'&&storeState?.workspaces?.length);
  assert.deepEqual(await page.evaluate(()=>{
    const w=workspace(),key=calendarKey(),date=calendarDate(key);
    const previous=new Date(date),next=new Date(date);
    previous.setDate(date.getDate()-1);
    next.setDate(date.getDate()+1);
    return {
      today:calendarTimeTasks(key,w).map(task=>task.text),
      yesterday:calendarTimeTasks(calendarKey(previous),w).map(task=>task.text),
      tomorrow:calendarTimeTasks(calendarKey(next),w).map(task=>[task.text,task.done]),
      occurrence:w.calendar.repeats[0].states[key]
    };
  }),{today:[],yesterday:['Past task'],tomorrow:[['Future task',false],['Daily tomorrow',true]],occurrence:'skipped'});
});

test('Enter followed by immediate reload preserves the submitted Calendar task',async t=>{
  const page=await open(t);
  await page.evaluate(async()=>{openCalendar();await saveNow();});
  await page.fill('.cal-task-text','Buy paper');
  await page.press('.cal-task-text','Enter');
  await page.reload();
  await page.waitForFunction(()=>typeof storeState!=='undefined'&&storeState?.workspaces?.length);
  assert.deepEqual(await page.evaluate(()=>calendarTasks(calendarKey()).map(t=>t.text)),['Buy paper']);
});

test('dragging the image itself positions it, joins a row, and reorders without a bar',async t=>{
  const page=await open(t,{reducedMotion:'reduce'});
  page.setDefaultTimeout(3000);
  await page.evaluate(()=>{
    newNote();
    const n=activeNote();
    n.imageWidths={'cnvx:aa':140,'cnvx:bb':140};
    const bytes=Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGN4l9bxHwAG/gLcnhA37wAAAABJRU5ErkJggg=='),c=>c.charCodeAt(0));
    for(const id of ['aa','bb'])workspace().assets[id]={id,name:id+'.png',mime:'image/png',size:bytes.length,data:new Blob([bytes],{type:'image/png'})};
    paneViews.get(pane()).engine.replace('![](cnvx:aa)\n\n![](cnvx:bb)\n\nEnd',{from:0,to:0});
  });
  const img=id=>page.locator('.source-editor .media[data-asset="'+id+'"]>img');
  await page.waitForFunction(()=>[...document.querySelectorAll('.source-editor .media>img')].filter(i=>i.naturalWidth).length===2);
  async function dragTo(x,y){
    const box=await img('aa').boundingBox();
    await page.mouse.move(box.x+34,box.y+40);
    await page.mouse.down();
    await page.mouse.move(x,y,{steps:12});
    await page.mouse.move(x+1,y);
    assert.equal(await page.locator('.image-row-newline-marker,[data-image-drag],.image-parking-spot').count(),0);
    await page.mouse.up();
  }
  const a=await img('aa').boundingBox();
  await dragTo(a.x+188,a.y+60);
  assert.ok((await img('aa').boundingBox()).x>a.x+110);
  let b=await img('bb').boundingBox();
  await dragTo(b.x+125,b.y+55);
  await page.locator('.image-row').waitFor();
  const order=()=>page.locator('.image-row .media').evaluateAll(els=>els.map(el=>el.dataset.asset));
  assert.deepEqual(await order(),['bb','aa']);
  b=await img('bb').boundingBox();
  await dragTo(b.x+10,b.y+55);
  assert.deepEqual(await order(),['aa','bb']);
  await page.evaluate(()=>paneViews.get(pane()).engine.undo(false));
  assert.deepEqual(await order(),['bb','aa']);
  assert.equal(await page.locator('.image-drop-overlay').count(),0);
});

test('new notes and two successive pending edits survive reload',async t=>{
  const page=await open(t);
  const ids=await page.evaluate(async()=>{
    const first=activeNote().id;
    newNote();
    const second=activeNote().id;
    paneViews.get(pane()).engine.replace('Second draft',{from:0,to:0});
    writeRecoveryJournal();
    await openNote(first);
    paneViews.get(pane()).engine.replace('First draft',{from:0,to:0});
    writeRecoveryJournal();
    return [first,second];
  });
  await page.reload();
  await page.waitForFunction(()=>typeof storeState!=='undefined'&&storeState?.workspaces?.length);
  assert.deepEqual(await page.evaluate(async ids=>{
    const rows=ids.map(id=>noteBy(id));
    await wsLoadMany(rows,workspace());
    return rows.map(n=>sourceForNote(n).startsWith(n.id===ids[0]?'First draft':'Second draft'));
  },ids),[true,true]);
});

test('vault change survives a short reload without entering the note journal',async t=>{
  const page=await open(t);
  await page.evaluate(async()=>{openPasswordManager();addPasswordEntry();await saveNow();});
  await page.fill('[data-password-field=password]','dummy-vault-value');
  await page.waitForTimeout(200);
  assert.equal(await page.evaluate(()=>JSON.stringify({...localStorage,...sessionStorage}).includes('dummy-vault-value')),false);
  await page.reload();
  await page.waitForFunction(()=>typeof storeState!=='undefined'&&storeState?.workspaces?.length);
  assert.equal(await page.evaluate(()=>passwordData().entries[0].password==='dummy-vault-value'),true);
});

test('shared tooltip fades on entry and exit without waiting for native title',async t=>{
  const page=await open(t,{reducedMotion:'no-preference'});
  await page.evaluate(()=>{
    const button=document.createElement('button');button.id='probe-tip';button.title='Probe title';
    button.style.cssText='position:fixed;top:20px;left:100px;z-index:2000;width:50px;height:50px';
    document.body.append(button);
  });
  await page.hover('#probe-tip');
  const tip=page.locator('.workspace-tooltip');
  await page.waitForFunction(()=>getComputedStyle(document.querySelector('.workspace-tooltip')).opacity==='1');
  assert.equal(await tip.evaluate(el=>getComputedStyle(el).transitionDuration),'0.09s');
  await page.mouse.move(300,400);
  assert.equal(await tip.evaluate(el=>el.hidden),false);
  await tip.waitFor({state:'hidden',timeout:1200});
});


test('calendar period heading shows no tooltip',async t=>{
  const page=await open(t);
  await page.evaluate(()=>openCalendar());
  const heading=page.locator('.cal-toolbar .cal-period');
  await heading.waitFor();
  assert.equal(await heading.getAttribute('title'),null,'the date heading starts without a title');
  await heading.hover();
  await page.waitForTimeout(150);
  assert.equal(await page.locator('.workspace-tooltip').isVisible(),false,'hovering the date heading shows no tooltip');
  assert.equal(await heading.getAttribute('title'),null,'hovering leaves no title attribute behind');
});

test('menus and text fields show no focus ring or glow',async t=>{
  const page=await open(t,{viewport:{width:1280,height:900}});
  const read=locator=>locator.evaluate(el=>{const cs=getComputedStyle(el);return {focusVisible:el.matches(':focus-visible'),outline:cs.outlineStyle,shadow:cs.boxShadow,border:cs.borderColor};});
  const search=page.locator('#search-input'),searchBase=await read(search);
  await search.click();
  const searchFocus=await read(search);
  assert.equal(searchFocus.focusVisible,true);
  assert.equal(searchFocus.outline,'none','the sidebar text field has no focus outline');
  assert.equal(searchFocus.shadow,'none','the sidebar text field has no focus glow');
  assert.equal(searchFocus.border,searchBase.border,'focus keeps the field border in its resting colour');
  await page.evaluate(()=>calendarManagementDialog(workspace(),'series'));
  const series=page.locator('[data-series-search]'),seriesBase=await read(series);
  await series.click();
  const seriesFocus=await read(series);
  assert.equal(seriesFocus.focusVisible,true);
  assert.equal(seriesFocus.outline,'none','the Manage calendar search field has no focus outline');
  assert.equal(seriesFocus.shadow,'none','the Manage calendar search field has no focus glow');
  assert.equal(seriesFocus.border,seriesBase.border,'the search field border keeps its resting colour');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(100);
  await page.evaluate(()=>showDialog('Focus check','<label>Notes<textarea id="glow-area" rows="3">hello</textarea></label>',()=>{}));
  const area=page.locator('#glow-area'),areaBase=await read(area);
  await area.click();
  const areaFocus=await read(area);
  assert.equal(areaFocus.focusVisible,true);
  assert.equal(areaFocus.outline,'none','dialog textareas show no focus outline');
  assert.equal(areaFocus.shadow,'none','dialog textareas show no focus glow');
  assert.equal(areaFocus.border,areaBase.border,'the textarea border keeps its resting colour');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(100);
  await page.evaluate(()=>settingsDialog());
  const select=page.locator('#dialog select').first();
  await select.focus();
  const selectFocus=await read(select);
  assert.equal(selectFocus.focusVisible,true);
  assert.equal(selectFocus.outline,'none','dialog selects show no focus outline');
  assert.equal(selectFocus.shadow,'none','dialog selects show no focus glow');
  assert.notEqual(selectFocus.border,'rgb(216, 203, 168)','dialog selects no longer take the accent focus border');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(100);
  await page.evaluate(()=>document.querySelector('#files-menu-btn').focus());
  await page.keyboard.press('Enter');
  await page.waitForFunction(()=>!document.querySelector('#menu').hidden);
  await page.waitForTimeout(150);
  const item=page.locator('#menu button:focus');
  assert.equal(await item.count(),1,'the keyboard-opened menu focuses an item');
  const itemFocus=await read(item);
  assert.equal(itemFocus.focusVisible,true);
  assert.equal(itemFocus.outline,'none','focused menu blocks show no focus outline');
  assert.equal(itemFocus.shadow,'none','focused menu blocks show no focus glow');
  await page.keyboard.press('Escape');
});

test('Month scrolls between compact grids with complete borders on blank cells',async t=>{
  const page=await open(t,{viewport:{width:1440,height:900},locale:'en-US',reducedMotion:'reduce'});
  page.setDefaultTimeout(5000);
  await page.evaluate(()=>{calendarState().mode='month';calendarState().date='2026-02-01';openCalendar();});
  const body=page.locator('.cal-body[data-cal-view=month]');
  const heading=page.locator('.cal-toolbar .cal-period');
  async function assertMonth(month,count,leading,weeks){
    const grid=body.locator('[data-cal-period="'+month+'-01"] .cal-month-grid');
    assert.deepEqual(await grid.locator('button[data-cal-date]').evaluateAll(days=>days.map(day=>day.dataset.calDate)),
      Array.from({length:count},(_,i)=>month+'-'+String(i+1).padStart(2,'0')));
    assert.equal(await grid.locator(':scope > *').count(),weeks*7);
    assert.equal(await grid.locator(':scope > .cal-month-blank').count(),weeks*7-count);
    assert.deepEqual(await grid.evaluate((el,leading)=>{
      const children=[...el.children];
      return [
        children.slice(0,leading).every(child=>child.classList.contains('cal-month-blank')),
        children.slice(leading).findIndex(child=>child.matches('button')),
        children.filter(child=>child.matches('.cal-month-blank')).every(cell=>{
          const i=children.indexOf(cell);
          const style=getComputedStyle(cell);
          return cell.getAttribute('aria-hidden')==='true'&&cell.textContent===''&&
            style.borderBottomWidth==='1px'&&style.borderRightWidth===(i%7===6?'0px':'1px');
        })
      ];
    },leading),[true,0,true]);
    assert.equal(await grid.evaluate(el=>getComputedStyle(el).gridTemplateRows.split(' ').length),weeks);
  }
  await heading.getByText('February 2026',{exact:true}).waitFor();
  await assertMonth('2026-02',28,0,4);
  await assertMonth('2026-12',31,2,5);
  await assertMonth('2026-05',31,5,6);
  const height=await body.evaluate(el=>el.clientHeight);
  await body.hover();
  await page.mouse.wheel(0,height);
  await heading.getByText('March 2026',{exact:true}).waitFor();
  await page.mouse.wheel(0,-height);
  await heading.getByText('February 2026',{exact:true}).waitFor();
  await page.getByRole('button',{name:'Next period',exact:true}).click();
  await heading.getByText('March 2026',{exact:true}).waitFor();
  await page.getByRole('button',{name:'Previous period',exact:true}).click();
  await heading.getByText('February 2026',{exact:true}).waitFor();
  await page.getByRole('button',{name:'Go to date…',exact:true}).click();
  await page.locator('#dialog input[type=date]').fill('2024-02-01');
  await page.locator('#dialog button[type=submit]').click();
  await heading.getByText('February 2024',{exact:true}).waitFor();
  await assertMonth('2024-02',29,4,5);
  await page.getByRole('button',{name:'Split calendar view',exact:true}).click();
  await body.locator('[data-cal-date="2024-02-29"]').click();
  assert.equal(await page.evaluate(()=>calendarState().date),'2024-02-29');
  await page.locator('.cal-toolbar').getByRole('button',{name:'Close split view',exact:true}).click();
  await heading.getByText('February 2024',{exact:true}).waitFor();
});


test('note toolbar menus follow mouse hover without showing tooltips or stealing focus',async t=>{
  const page=await open(t,{viewport:{width:1280,height:800}});
  page.setDefaultTimeout(3500);
  await page.evaluate(()=>newNote());
  const body=page.getByRole('textbox',{name:'Note body'});
  await body.focus();
  const view=page.getByRole('button',{name:'View options · Write',exact:true});
  const doc=page.getByRole('button',{name:'Document options',exact:true});
  const menu=page.locator('#menu');
  const controls=page.locator('.pane.focused .pane-menu-controls');
  const waitForControls=opacity=>page.waitForFunction(opacity=>{
    const buttons=[...document.querySelectorAll('.pane.focused .pane-menu-controls button')];
    return buttons.length===2&&buttons.every(button=>getComputedStyle(button).opacity===opacity);
  },opacity);
  const assertOpen=async(trigger,option)=>{
    await option.waitFor();
    await waitForControls('1');
    assert.equal(await trigger.getAttribute('aria-expanded'),'true');
    assert.equal(await trigger.getAttribute('title'),null);
    assert.equal(await page.locator('.workspace-tooltip').isVisible(),false);
  };

  await body.hover();
  await waitForControls('0');
  const viewBox=await view.boundingBox();
  const controlsBox=await controls.boundingBox();
  assert.ok(viewBox.x-controlsBox.x>=24);
  await page.mouse.move(viewBox.x-20,viewBox.y+viewBox.height/2);
  await waitForControls('1');
  assert.equal(await menu.isVisible(),false);
  await view.hover();
  const read=menu.getByRole('menuitemcheckbox',{name:'Read',exact:true});
  await assertOpen(view,read);
  for(const element of [view,doc,menu]){
    assert.equal(await element.evaluate(el=>getComputedStyle(el).transitionDuration),'0.28s');
  }
  assert.equal(await body.evaluate(el=>el===document.activeElement),true);
  const buttonBox=await view.boundingBox(),menuBox=await menu.boundingBox();
  await page.mouse.move(buttonBox.x+buttonBox.width/2,(buttonBox.y+buttonBox.height+menuBox.y)/2);
  await read.hover();
  await page.waitForTimeout(250);
  assert.equal(await read.isVisible(),true);
  await waitForControls('1');
  await view.hover();
  await doc.hover();
  const outline=menu.getByRole('menuitem',{name:'Outline',exact:true});
  await assertOpen(doc,outline);
  assert.equal(await view.getAttribute('aria-expanded'),'false');
  assert.equal(await read.count(),0);
  await outline.hover();
  await page.waitForTimeout(250);
  assert.equal(await outline.isVisible(),true);
  await waitForControls('1');
  await view.hover();
  await assertOpen(view,read);
  assert.equal(await doc.getAttribute('aria-expanded'),'false');
  await body.hover();
  await page.waitForFunction(()=>{
    const menu=document.querySelector('#menu.is-closing');
    const control=document.querySelector('.pane.focused [data-action=pane-menu]');
    const partiallyVisible=el=>{const opacity=Number(getComputedStyle(el).opacity);return opacity>0&&opacity<1;};
    return menu&&!menu.hidden&&partiallyVisible(menu)&&partiallyVisible(control);
  });
  await read.hover();
  await waitForControls('1');
  assert.equal(await menu.isVisible(),true);
  await body.hover();
  await menu.waitFor({state:'hidden'});
  assert.equal(await view.getAttribute('aria-expanded'),'false');
  await waitForControls('0');

  await page.keyboard.press('Tab');
  await view.focus();
  await waitForControls('1');
  await view.press('ArrowDown');
  await assertOpen(view,read);
  assert.equal(await menu.evaluate(el=>el.contains(document.activeElement)),true);
  await page.keyboard.press('Escape');
  await menu.waitFor({state:'hidden'});
  assert.equal(await view.evaluate(el=>el===document.activeElement),true);

  await doc.hover();
  await doc.click();
  assert.equal(await menu.evaluate(el=>el.contains(document.activeElement)),true);
  await body.hover();
  await menu.waitFor({state:'hidden'});
  await doc.hover();
  await outline.click();
  await page.locator('.document-outline').waitFor();
});

test('touch still opens note toolbar menus by tapping',async t=>{
  const page=await open(t,{viewport:{width:760,height:840},hasTouch:true});
  await page.evaluate(()=>newNote());
  const doc=page.getByRole('button',{name:'Document options',exact:true});
  assert.equal(await doc.evaluate(button=>getComputedStyle(button).opacity),'1');
  await doc.tap();
  await page.getByRole('menuitem',{name:'Outline',exact:true}).waitFor();
  await doc.tap();
  await page.locator('#menu').waitFor({state:'hidden'});
});


test('mouse movement enables the toolbar reveal on a touch-first device',async t=>{
  const page=await open(t,{viewport:{width:760,height:840},hasTouch:true,reducedMotion:'reduce'});
  page.setDefaultTimeout(4500);
  await page.evaluate(()=>newNote());
  const doc=page.getByRole('button',{name:'Document options',exact:true});
  const view=page.getByRole('button',{name:'View options · Write',exact:true});
  const note=page.getByRole('textbox',{name:'Note body'});
  const opacity=locator=>locator.evaluate(button=>getComputedStyle(button).opacity);

  assert.equal(await page.evaluate(()=>matchMedia('(any-hover:hover)').matches),false);
  assert.equal(await opacity(doc),'1');
  await note.hover();
  assert.deepEqual(await Promise.all([opacity(view),opacity(doc)]),['0','0']);
  await doc.hover();
  const outline=page.getByRole('menuitem',{name:'Outline',exact:true});
  await outline.hover();
  assert.deepEqual(await Promise.all([opacity(view),opacity(doc)]),['1','1']);
  await page.mouse.move(50,700);
  await page.locator('#menu').waitFor({state:'hidden'});
  assert.equal(await opacity(doc),'0');

  await doc.tap();
  await outline.waitFor();
  await doc.tap();
  await page.locator('#menu').waitFor({state:'hidden'});
  assert.equal(await opacity(doc),'1');
});

test('switching the note toolbar menus crossfades without leaving clickable copies',async t=>{
  const page=await open(t,{viewport:{width:1280,height:800}});
  page.setDefaultTimeout(4500);
  await page.evaluate(()=>newNote());
  const view=page.getByRole('button',{name:'View options · Write',exact:true});
  const doc=page.getByRole('button',{name:'Document options',exact:true});
  const menu=page.locator('#menu');
  const outgoing=page.locator('.pane-menu-outgoing');
  const viewBox=await view.boundingBox();
  const docBox=await doc.boundingBox();
  const moveTo=box=>page.mouse.move(box.x+box.width/2,box.y+box.height/2);

  await moveTo(viewBox);
  await page.waitForFunction(()=>getComputedStyle(document.querySelector('#menu')).opacity==='1');
  await moveTo(docBox);
  await page.waitForFunction(()=>{
    const oldMenu=document.querySelector('.pane-menu-outgoing'),live=document.querySelector('#menu');
    if(!oldMenu||!live.textContent.includes('Outline'))return false;
    const fading=element=>{const opacity=Number(getComputedStyle(element).opacity);return opacity>0&&opacity<1;};
    return fading(oldMenu)&&fading(live);
  });
  assert.deepEqual(await outgoing.evaluate(el=>[
    el.inert,el.getAttribute('aria-hidden'),getComputedStyle(el).pointerEvents
  ]),[true,'true','none']);
  assert.equal(await page.getByRole('menu').count(),1);
  assert.equal(await menu.getByRole('menuitemcheckbox',{name:'Read',exact:true}).count(),0);

  await moveTo(viewBox);
  await moveTo(docBox);
  await moveTo(viewBox);
  assert.equal(await menu.getByRole('menuitemcheckbox',{name:'Read',exact:true}).count(),1);
  assert.equal(await view.getAttribute('aria-expanded'),'true');
  assert.equal(await doc.getAttribute('aria-expanded'),'false');
  await outgoing.waitFor({state:'detached'});

  await page.emulateMedia({reducedMotion:'reduce'});
  await moveTo(docBox);
  assert.equal(await outgoing.count(),0);
  assert.equal(await menu.getByRole('menuitem',{name:'Outline',exact:true}).count(),1);
});

test('Home controls reveal in their own areas and follow their menu or scratchpad independently',async t=>{
  const page=await open(t,{viewport:{width:1200,height:800}});
  page.setDefaultTimeout(5000);
  await page.evaluate(()=>{
    const w=workspace(),bytes=Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGN4l9bxHwAG/gLcnhA37wAAAABJRU5ErkJggg=='),c=>c.charCodeAt(0));
    w.assets.wallpaper={id:'wallpaper',name:'wallpaper.png',mime:'image/png',size:bytes.length,data:new Blob([bytes],{type:'image/png'})};
    w.wallpaper='wallpaper';
    openNewTab();
  });
  const home=page.locator('.pane.focused .pane-home'),scratch=home.locator('.home-scratch-trigger'),fullscreen=home.locator('.home-fullscreen'),wallpaper=home.locator('.home-wallpaper-upload'),menu=page.locator('#menu');
  const waitOpacity=(locator,expected)=>page.waitForFunction(({selector,expected})=>{
    const nodes=[...document.querySelectorAll(selector)];
    return nodes.length>0&&nodes.every(el=>getComputedStyle(el).opacity===expected);
  },{selector:locator,expected});
  const all='.pane.focused .home-actions button';
  await page.locator('#sidebar').hover();
  await waitOpacity(all,'0');
  await home.hover({position:{x:200,y:200}});
  await waitOpacity(all,'1');
  assert.equal(await scratch.getAttribute('title'),null);
  await scratch.hover();
  await page.waitForTimeout(320);
  assert.equal(await page.locator('.workspace-tooltip').isVisible(),false);
  await scratch.click();
  await home.locator('.scratchpad').waitFor();
  await waitOpacity(all,'1');
  await wallpaper.click();
  await menu.getByRole('menuitem',{name:'Replace wallpaper…'}).hover();
  await waitOpacity(all,'1');
  await page.locator('#sidebar').click({position:{x:10,y:100}});
  await menu.waitFor({state:'hidden'});
  await waitOpacity(all,'0');
  assert.equal(await home.locator('.scratchpad').count(),1);
});

test('Focus menu combines writing focus with the former settings effects',async t=>{
  const page=await open(t);
  await page.evaluate(()=>{
    newNote();
    paneViews.get(pane()).engine.replace('First paragraph.\n\nSecond paragraph.',{from:0,to:0});
    Object.assign(settings(),{focusMode:true,adaptiveInterface:true,paragraphSpotlight:true});
    applySettings();
  });
  const effects=()=>page.evaluate(()=>['writing-focus','focus-mode','adaptive-interface','paragraph-spotlight'].map(name=>document.body.classList.contains(name)));
  assert.deepEqual(await effects(),[false,false,false,false]);
  await page.evaluate(()=>settingsDialog());
  const settings=page.locator('#dialog');
  assert.equal(await settings.getByText('Focus Mode',{exact:true}).count(),0);
  assert.equal(await settings.getByLabel('Sticky note headings').count(),0);
  assert.equal(await settings.getByLabel('Subtle state contrast').count(),1);
  await settings.locator('.dialog-close').click();
  const view=page.getByRole('button',{name:'View options · Write',exact:true});
  await view.click();
  const focus=page.locator('#menu [role=menuitemcheckbox]').filter({hasText:'Focus'});
  await focus.click();
  assert.deepEqual(await effects(),[true,true,true,true]);
  assert.equal(await focus.getAttribute('aria-checked'),'true');
  await focus.click();
  assert.deepEqual(await effects(),[false,false,false,false]);
  assert.equal(await focus.getAttribute('aria-checked'),'false');
  await page.keyboard.press('Escape');
  await page.keyboard.press(process.platform==='darwin'?'Meta+Shift+Enter':'Control+Shift+Enter');
  assert.deepEqual(await effects(),[true,true,true,true]);
  await page.keyboard.press('Escape');
  assert.deepEqual(await effects(),[false,false,false,false]);
});

test('Settings removes sticky headings and uses 80 percent of the standard dialog width',async t=>{
  const page=await open(t);
  for(const width of [1100,390]){
    await page.setViewportSize({width,height:800});
    const result=await page.evaluate(()=>{
      Object.assign(settings(),{stickyNoteHeadings:true,subtleHierarchy:false});
      applySettings();
      newNote();
      paneViews.get(pane()).engine.replace('# Heading\n\n'+'Content\n\n'.repeat(100),{from:0,to:0});
      const scroll=paneViews.get(pane()).scroll;
      scroll.scrollTop=300;
      showDialog('Standard','<p>Standard dialog</p>');
      const standard=document.querySelector('#dialog').getBoundingClientRect().width;
      settingsDialog();
      const dialog=document.querySelector('#dialog');
      const data={standard,width:dialog.getBoundingClientRect().width,overflow:dialog.scrollWidth-dialog.clientWidth,
        headings:dialog.querySelectorAll('h3.settings-group').length,
        appearance:[...dialog.querySelectorAll('h3')].some(h=>h.textContent==='Appearance'),
        stickyOption:dialog.textContent.includes('Sticky note headings'),
        stickyElements:document.querySelectorAll('.note-sticky-heading').length,
        legacy:'stickyNoteHeadings' in settings(),contrast:!!dialog.querySelector('#subtle-hierarchy')};
      dialog.querySelector('#subtle-hierarchy').click();
      data.contrastWorks=settings().subtleHierarchy&&document.body.classList.contains('subtle-hierarchy');
      showDialog('Standard again','<p>Standard dialog</p>');
      data.restored=document.querySelector('#dialog').getBoundingClientRect().width;
      return data;
    });
    assert.ok(Math.abs(result.width/result.standard-.8)<.005,JSON.stringify(result));
    assert.ok(result.overflow<=1,JSON.stringify(result));
    assert.deepEqual([result.appearance,result.stickyOption,result.stickyElements,result.legacy,result.contrast,result.contrastWorks],[false,false,0,false,true,true]);
    assert.ok(Math.abs(result.restored-result.standard)<.1,JSON.stringify(result));
  }
});

test('Settings dialog is opaque so background content cannot show through',async t=>{
  const page=await open(t);
  await page.evaluate(()=>settingsDialog());
  const surface=await page.locator('#dialog').evaluate(el=>{const style=getComputedStyle(el);return {background:style.backgroundColor,backdrop:style.backdropFilter};});
  assert.match(surface.background,/^rgb\(\d+, \d+, \d+\)$/);
  assert.equal(surface.backdrop,'none');
});

test('storage segments share one gray top glow with no border ring or bottom shadow',async t=>{
  const page=await open(t);
  await page.evaluate(()=>{
    const w=workspace();
    w.notes.push({id:'storage-note',type:'note',title:'Storage note',source:'x'.repeat(520000),created:Date.now(),updated:Date.now()});
    w.notes.push({id:'storage-canvas',type:'canvas',title:'Storage canvas',html:'y'.repeat(220000),canvas:{items:[],guides:true},created:Date.now(),updated:Date.now()});
    w.assets=w.assets||{};
    w.assets.storagePdf={id:'storagePdf',name:'book.pdf',mime:'application/pdf',size:410000,data:'data:application/pdf;base64,AA=='};
    w.assets.storageImage={id:'storageImage',name:'photo.png',mime:'image/png',size:290000,data:'data:image/png;base64,AA=='};
    w.passwordManager={entries:[{id:'storageLogin',name:'a',password:'z'.repeat(110000)}]};
    settingsDialog();
    document.querySelector('.storage-breakdown').scrollIntoView({block:'center'});
  });
  const segments=page.locator('.storage-segment');
  assert.equal(await segments.count(),5,'the seeded workspace fills every storage category');
  const read=index=>segments.nth(index).evaluate(el=>{const cs=getComputedStyle(el),glow=getComputedStyle(el,'::after');return {outline:cs.outlineStyle,shadow:cs.boxShadow,opacity:Number(glow.opacity),background:glow.backgroundImage,transition:glow.transitionDuration,glowVar:cs.getPropertyValue('--storage-glow').trim(),backgroundValue:cs.backgroundColor,bottom:cs.getPropertyValue('--storage-glow-bottom').trim()};});
  const gray=value=>{const m=value.match(/color\(srgb ([^)]+)\)/);const c=m?m[1].split(/[ /]+/).filter(Boolean).map(Number):value.match(/[\d.]+/g).slice(0,3).map(Number);return c.length>=3&&c[0]===c[1]&&c[1]===c[2];};
  const rest=await read(0);
  assert.equal(rest.outline,'none');
  assert.equal(rest.shadow,'none');
  assert.ok(Math.abs(rest.opacity-.38)<.02,'a faint top glow rests on each segment');
  assert.ok(gray(rest.backgroundValue)&&gray(rest.background),'the resting fill and glow are grayscale');
  assert.ok(rest.background.startsWith('linear-gradient(')&&rest.background.split('linear-gradient(').length===2,'the glow is one soft top gradient, not a two-layer effect');
  assert.equal(rest.glowVar,'#FFFFFF','every segment uses the same neutral glow colour');
  assert.equal(rest.bottom,'','no separate bottom tone exists');
  assert.equal(rest.transition,'0.38s');
  for(let i=1;i<5;i++){
    const other=await read(i);
    assert.equal(other.backgroundValue,rest.backgroundValue,'segment '+(i+1)+' has the same resting gray fill');
    assert.equal(other.background,rest.background,'segment '+(i+1)+' has the same top glow');
    assert.equal(other.glowVar,rest.glowVar,'segment '+(i+1)+' uses the same glow colour');
  }
  await segments.nth(1).hover();
  await page.waitForTimeout(500);
  const hovered=await read(1);
  assert.equal(hovered.opacity,1,'hover fades the segment glow in');
  assert.equal(hovered.outline,'none','hover shows no outline ring');
  assert.equal(hovered.shadow,'none','hover shows no box-shadow ring');
  assert.ok(gray(hovered.backgroundValue),'hover brightens to another neutral gray');
  assert.notEqual(hovered.backgroundValue,rest.backgroundValue,'hover changes the segment fill');
  await page.mouse.move(2,2);
  await page.waitForTimeout(500);
  const faded=await read(1);
  assert.ok(Math.abs(faded.opacity-.38)<.02,'leaving fades the glow gently back');
  await page.locator('.dialog-close').focus();
  let focused=false;
  for(let i=0;i<40;i++){await page.keyboard.press('Tab');if(await page.evaluate(()=>document.activeElement.classList.contains('storage-segment')&&document.activeElement.matches(':focus-visible'))){focused=true;break;}}
  assert.ok(focused,'Tab reaches a storage segment with :focus-visible');
  await page.waitForTimeout(500);
  const lit=await page.evaluate(()=>{const el=document.activeElement,cs=getComputedStyle(el),glow=getComputedStyle(el,'::after');return {outline:cs.outlineStyle,shadow:cs.boxShadow,opacity:Number(glow.opacity)};});
  assert.equal(lit.outline,'none','keyboard focus uses the glow, not an outline');
  assert.equal(lit.shadow,'none','keyboard focus has no box-shadow ring');
  assert.equal(lit.opacity,1,'keyboard focus lights the glow fully');
});

test('text selection uses a rounded #242424 highlight in the editor and fields',async t=>{
  const page=await open(t);
  await page.evaluate(()=>newNote());
  await page.waitForTimeout(150);
  const editor=page.locator('.pane.focused .editor');
  await editor.click();
  await page.keyboard.type('Lorem ipsum dolor sit amet, consectetur adipiscing elit.');
  await page.waitForTimeout(100);
  await page.evaluate(()=>{
    const ed=document.querySelector('.pane.focused .editor'),node=document.createTreeWalker(ed,NodeFilter.SHOW_TEXT).nextNode(),range=document.createRange();
    range.setStart(node,0);range.setEnd(node,21);
    const selection=getSelection();selection.removeAllRanges();selection.addRange(range);
  });
  await page.waitForFunction(()=>document.querySelectorAll('.selection-mark').length>0);
  const mark=await page.evaluate(()=>{
    const el=document.querySelector('.selection-mark'),cs=getComputedStyle(el),r=el.getBoundingClientRect();
    const native=getComputedStyle(document.querySelector('.pane.focused .editor'),'::selection');
    return {text:getSelection().toString(),background:cs.backgroundColor,radius:cs.borderRadius,mix:cs.mixBlendMode,z:cs.zIndex,width:r.width,height:r.height,nativeBackground:native.backgroundColor,nativeColor:native.color};
  });
  assert.equal(mark.text,'Lorem ipsum dolor sit');
  assert.equal(mark.background,'rgb(36, 36, 36)','the highlight uses #242424');
  assert.equal(mark.radius,'4px','selection corners are visibly rounded without being large');
  assert.equal(mark.mix,'lighten','dark theme keeps light text readable over the gray');
  assert.equal(mark.z,'31');
  assert.ok(mark.width>50&&mark.height>10,'the highlight covers the selected line fragment');
  assert.equal(mark.nativeBackground,'rgba(0, 0, 0, 0)','native square selection background is transparent');
  assert.equal(mark.nativeColor,'rgb(255, 255, 255)');
  const search=page.locator('#search-input');
  await search.click();
  await search.fill('workspace search terms');
  await search.evaluate(el=>el.setSelectionRange(10,16));
  await page.waitForTimeout(120);
  const field=await page.evaluate(()=>{
    const marks=[...document.querySelectorAll('.selection-mark')],mark=marks[0],r=mark.getBoundingClientRect(),input=document.querySelector('#search-input').getBoundingClientRect();
    return {count:marks.length,background:getComputedStyle(mark).backgroundColor,radius:getComputedStyle(mark).borderRadius,inside:r.left>=input.left&&r.right<=input.right&&r.top>=input.top&&r.bottom<=input.bottom};
  });
  assert.deepEqual(field,{count:1,background:'rgb(36, 36, 36)',radius:'4px',inside:true},'input selections get the same rounded gray highlight');
  await page.evaluate(()=>{showDialog('Selection check','<label>Annotation<textarea id="sel-field" rows="4">The quick brown fox jumps over the lazy dog.</textarea></label>',()=>{});});
  await page.waitForTimeout(150);
  await page.locator('#sel-field').click();
  await page.locator('#sel-field').evaluate(el=>el.setSelectionRange(4,38));
  await page.waitForTimeout(120);
  const area=await page.evaluate(()=>{
    const marks=[...document.querySelectorAll('.selection-mark')],mark=marks[0],r=mark.getBoundingClientRect(),ta=document.querySelector('#sel-field').getBoundingClientRect();
    return {count:marks.length,host:mark.parentElement.id,background:getComputedStyle(mark).backgroundColor,radius:getComputedStyle(mark).borderRadius,mix:getComputedStyle(mark).mixBlendMode,inside:r.left>=ta.left&&r.right<=ta.right&&r.top>=ta.top&&r.bottom<=ta.bottom,left:r.left,inputLeft:ta.left};
  });
  assert.equal(area.count,1);
  assert.equal(area.host,'dialog','the highlight is layered inside the top-layer dialog');
  assert.equal(area.background,'rgb(36, 36, 36)');
  assert.equal(area.radius,'4px');
  assert.equal(area.mix,'darken');
  assert.ok(area.inside,'textarea selection highlight stays within the field');
  assert.ok(area.left>area.inputLeft+10,'the highlight starts after the unselected prefix');
  await page.locator('#sel-field').evaluate(el=>el.setSelectionRange(0,0));
  await page.waitForTimeout(120);
  assert.equal(await page.locator('.selection-mark').count(),0,'collapsing the selection clears the highlight');
});

test('workspace switcher keeps only centered Rename/Export actions and reveals each row trash can on hover',async t=>{
  const page=await open(t,{viewport:{width:1280,height:900}});
  await page.evaluate(()=>workspaceDialog());
  const layout=await page.evaluate(()=>{
    const d=document.querySelector('#dialog'),box=el=>{const r=el.getBoundingClientRect();return {x:r.x,width:r.width,center:r.x+r.width/2};};
    return {dialogCenter:box(d).center,deleteButton:!!d.querySelector('#delete-workspace'),actions:[...d.querySelectorAll('.workspace-actions button')].map(b=>({id:b.id,...box(b)})),rowBackground:getComputedStyle(d.querySelector('.workspace-open.current')).backgroundColor,trashOpacity:getComputedStyle(d.querySelector('.workspace-delete')).opacity};
  });
  assert.equal(layout.deleteButton,false,'the standalone Delete workspace button is gone');
  assert.deepEqual(layout.actions.map(a=>a.id),['rename-workspace','export-workspace'],'Rename and Export are the only workspace actions');
  assert.ok(Math.abs((layout.actions[0].x+layout.actions[1].x+layout.actions[1].width)/2-layout.dialogCenter)<1,'the two remaining buttons are centered together');
  assert.ok(Math.abs(layout.actions[0].width-layout.actions[1].width)<1&&layout.actions[0].width<220,'the remaining buttons keep equal shorter widths');
  assert.equal(layout.rowBackground,'rgba(0, 0, 0, 0)','the selected workspace row stays transparent');
  assert.equal(layout.trashOpacity,'0','the row trash can is hidden at rest');
  const row=page.locator('.workspace-row').first();
  await row.hover();
  await page.waitForTimeout(180);
  const restColor=await page.locator('.workspace-delete').evaluate(el=>getComputedStyle(el).color);
  const hovered=await page.locator('.workspace-delete').evaluate(el=>getComputedStyle(el).opacity);
  assert.equal(hovered,'1','hovering the row reveals its trash can');
  await page.locator('.workspace-delete').hover();
  await page.waitForTimeout(180);
  const dangerColor=await page.locator('.workspace-delete').evaluate(el=>getComputedStyle(el).color);
  assert.notEqual(dangerColor,restColor,'hovering the revealed trash can changes its color normally');
  assert.notEqual(dangerColor,'rgb(170, 168, 160)');
  await page.mouse.move(2,2);
  await page.waitForTimeout(180);
  assert.equal(await page.locator('.workspace-delete').evaluate(el=>getComputedStyle(el).opacity),'0','leaving the row hides the trash can again');
});

test('exporting an unencrypted workspace with saved passwords warns instead of failing on confirm',async t=>{
  const page=await open(t,{viewport:{width:1280,height:900}});
  await page.evaluate(()=>{
    window.__download=null;window.__confirms=[];
    window.downloadBlob=(name,blob)=>{window.__download={name,size:blob.size};};
    workspace().passwordManager={entries:[{id:'login1',name:'Account',password:'secret'}]};
    window.confirm=message=>{window.__confirms.push(message);return true;};
    workspaceDialog();
  });
  await page.locator('#export-workspace').click();
  await page.waitForFunction(()=>document.querySelector('#dialog')?.open&&document.querySelector('#export-password'));
  await page.locator('#dialog button[type=submit]').click();
  await page.waitForFunction(()=>window.__download||document.querySelector('.crypto-error')?.textContent);
  const result=await page.evaluate(()=>({download:window.__download,confirms:window.__confirms,error:document.querySelector('#dialog .crypto-error')?.textContent||'',open:document.querySelector('#dialog').open}));
  assert.equal(result.error,'','a blank-password workspace export must not throw confirm is not a function');
  assert.deepEqual(result.confirms,['This file includes passwords without encryption. Anyone with the file can read them. Export without encryption?'],'the plaintext warning asks for confirmation');
  assert.equal(result.download.name,'My Workspace.notespace','confirming the warning downloads the workspace file');
  assert.ok(result.download.size>0);
  assert.equal(result.open,false,'the export dialog closes after downloading');
});

test('sidebar Workspace and Settings buttons show no hover tooltip',async t=>{
  const page=await open(t,{viewport:{width:1280,height:900}});
  const attributes=await page.evaluate(()=>({workspace:{title:document.querySelector('.sidebar-footer .workspace-button').getAttribute('title'),label:document.querySelector('.sidebar-footer .workspace-button').getAttribute('aria-label')},settings:{title:document.querySelector('#settings-btn').getAttribute('title'),label:document.querySelector('#settings-btn').getAttribute('aria-label')}}));
  assert.equal(attributes.workspace.title,null,'the Workspace button has no title tooltip');
  assert.equal(attributes.settings.title,null,'the Settings button has no title tooltip');
  assert.equal(attributes.settings.label,'Settings','the Settings button keeps its accessible name');
  await page.locator('.sidebar-footer .workspace-button').hover();
  await page.waitForTimeout(150);
  await page.locator('#settings-btn').hover();
  await page.waitForTimeout(150);
  assert.equal(await page.locator('body').evaluate(()=>document.querySelectorAll('.workspace-tooltip:not([hidden])').length),0,'hovering neither button opens the shared tooltip');
});

test('pane Back and Forward arrow buttons show no hover tooltip',async t=>{
  const page=await open(t,{viewport:{width:1280,height:900}});
  const buttons=await page.evaluate(()=>['back','forward'].map(action=>{const button=document.querySelector('.pane-top [data-action="'+action+'"]');return {action,title:button?.getAttribute('title')??null,label:button?.getAttribute('aria-label')??null,disabled:button?.disabled};}));
  for(const button of buttons){
    assert.equal(button.title,null,'the '+button.action+' arrow has no title tooltip');
    assert.ok(button.label&&button.label.length>0,'the '+button.action+' arrow keeps its accessible label');
  }
  for(const action of ['back','forward']){
    const button=page.locator('.pane.focused .pane-top [data-action="'+action+'"]');
    await button.hover();
    await page.waitForTimeout(150);
    assert.equal(await page.locator('body').evaluate(()=>document.querySelectorAll('.workspace-tooltip:not([hidden])').length),0,'hovering the '+action+' arrow opens no tooltip');
  }
});

test('chevron and sidebar options are visible and their menus open on direct hover',async t=>{
  const page=await open(t,{viewport:{width:1280,height:800}});
  await page.evaluate(()=>newNote());
  const menu=page.locator('#menu'),chevron=page.locator('.pane.focused [data-action=pane-menu]'),sidebar=page.locator('#files-menu-btn');
  await page.getByRole('textbox',{name:'Note body'}).hover();
  assert.equal(await chevron.evaluate(el=>getComputedStyle(el).opacity),'1');
  assert.equal(await page.locator('.pane.focused [data-action=note-menu]').evaluate(el=>getComputedStyle(el).opacity),'1');
  assert.equal(await sidebar.evaluate(el=>getComputedStyle(el).opacity),'1');
  assert.equal(await menu.isVisible(),false);
  await chevron.hover();
  await menu.waitFor({state:'visible'});
  await page.getByRole('textbox',{name:'Note body'}).hover();
  await menu.waitFor({state:'hidden'});
  await sidebar.hover();
  await menu.waitFor({state:'visible'});
  assert.equal(await sidebar.getAttribute('aria-expanded'),'true');
  await menu.getByRole('menuitem',{name:'Collapse all folders'}).hover();
  assert.equal(await menu.isVisible(),true);
  await page.getByRole('textbox',{name:'Note body'}).hover();
  await menu.waitFor({state:'hidden'});
  assert.equal(await sidebar.getAttribute('aria-expanded'),'false');
});


test('note breadcrumb Files and New Note labels show no tooltip',async t=>{
  const page=await open(t,{viewport:{width:1280,height:800}});
  await page.evaluate(()=>newNote());
  const nav=page.locator('.pane.focused .workspace-breadcrumb');
  await nav.waitFor();
  const attributes=await nav.evaluate(el=>({title:el.getAttribute('title'),buttons:[...el.querySelectorAll('button')].map(button=>button.getAttribute('title'))}));
  assert.equal(attributes.title,null,'the breadcrumb path itself has no title tooltip');
  assert.deepEqual(attributes.buttons,[null,null],'Files and the current note name carry no title tooltips');
  for(const label of ['Files','New Note']){
    await nav.getByRole('button',{name:label,exact:true}).hover();
    await page.waitForTimeout(180);
    assert.equal(await page.locator('.workspace-tooltip:not([hidden])').count(),0,'hovering '+label+' opens no tooltip');
  }
});

test('new-tab plus and sidebar collapse and expand icons show no hover tooltip',async t=>{
  const page=await open(t,{viewport:{width:1280,height:800}});
  await page.evaluate(()=>newNote());
  const noTooltip=async()=>{
    assert.equal(await page.locator('.workspace-tooltip:not([hidden])').count(),0,'no shared tooltip is visible');
    assert.equal(await page.evaluate(()=>document.querySelectorAll('[title]').length>0&&[...document.querySelectorAll('.tabs [data-action=new-tab],#sidebar-toggle-fixed,.show-sidebar')].some(el=>el.hasAttribute('title'))),false,'none of these controls keeps a native title tooltip');
  };
  const plus=page.locator('.pane.focused .tabs [data-action=new-tab]');
  assert.equal(await plus.getAttribute('title'),null,'the plus icon has no title');
  assert.equal(await plus.getAttribute('aria-label'),'Open Home in a new tab','the plus icon keeps its accessible name');
  await plus.hover();
  await page.waitForTimeout(160);
  await noTooltip();
  const collapse=page.locator('#sidebar-toggle-fixed');
  assert.equal(await collapse.getAttribute('title'),null,'the sidebar collapse icon has no title');
  assert.equal(await collapse.getAttribute('aria-label'),'Hide sidebar','the collapse icon keeps its accessible name');
  await collapse.hover();
  await page.waitForTimeout(160);
  await noTooltip();
  await page.evaluate(()=>setSidebarHidden(true));
  await page.waitForTimeout(350);
  const expand=page.locator('.pane.focused .show-sidebar');
  assert.equal(await expand.isVisible(),true,'the sidebar expand icon appears when the sidebar is hidden');
  assert.equal(await expand.getAttribute('title'),null,'the sidebar expand icon has no title');
  assert.equal(await expand.getAttribute('aria-label'),'Toggle sidebar','the expand icon keeps its accessible name');
  await expand.hover();
  await page.waitForTimeout(160);
  await noTooltip();
  await expand.click();
  await page.waitForTimeout(350);
  assert.equal(await page.evaluate(()=>document.querySelector('#sidebar').classList.contains('sidebar-hidden')),false,'the expand icon still reopens the sidebar');
});

test('code block selections use gray while mixed and ordinary selections keep their colors',async t=>{
  const page=await open(t);
  const result=await page.evaluate(()=>{
    const fixture=document.createElement('div');
    fixture.innerHTML='<p>before text</p><pre><code>code text</code></pre><p>after text</p>';
    document.body.append(fixture);
    const before=fixture.querySelector('p').firstChild,code=fixture.querySelector('code').firstChild,after=fixture.querySelectorAll('p')[1].firstChild;
    const select=(start,end)=>{
      const range=document.createRange();range.setStart(start,0);range.setEnd(end,end.length);
      const selection=getSelection();selection.removeAllRanges();selection.addRange(range);
      updateSelectionMarks();
      return [...document.querySelectorAll('.selection-mark')].map(mark=>({code:mark.classList.contains('code-selection'),color:getComputedStyle(mark).backgroundColor}));
    };
    const ordinary=select(before,before),onlyCode=select(code,code),mixed=select(before,after);
    getSelection().removeAllRanges();clearSelectionMarks();fixture.remove();
    return {ordinary,onlyCode,mixed};
  });
  assert.ok(result.ordinary.length&&result.ordinary.every(mark=>!mark.code&&mark.color==='rgb(36, 36, 36)'));
  assert.ok(result.onlyCode.length&&result.onlyCode.every(mark=>mark.code&&mark.color==='rgb(128, 128, 128)'));
  assert.ok(result.mixed.some(mark=>mark.code&&mark.color==='rgb(128, 128, 128)'));
  assert.ok(result.mixed.some(mark=>!mark.code&&mark.color==='rgb(36, 36, 36)'));
});

test('legacy light preference is migrated and settings offer no light mode',async t=>{
  const page=await open(t);
  const result=await page.evaluate(()=>{
    settings().theme='light';document.body.classList.add('light');applySettings();
    settingsDialog();
    return {theme:settings().theme,light:document.body.classList.contains('light'),appearance:!!document.querySelector('#workspace-appearance')};
  });
  assert.deepEqual(result,{theme:'dark',light:false,appearance:false});
});

test('code blocks and callouts have no colored edge accents',async t=>{
  const page=await open(t);
  const styles=await page.evaluate(()=>{
    const editor=document.createElement('div');editor.className='source-editor';
    editor.innerHTML='<div class="editor-block md-code md-active">code</div><div class="editor-block" data-callout="head">callout</div><details class="workspace-callout"><summary>callout</summary></details>';
    document.body.append(editor);
    const result=[...editor.children].map(el=>({shadow:getComputedStyle(el).boxShadow,border:getComputedStyle(el).borderLeftWidth}));
    editor.remove();return result;
  });
  assert.equal(styles[0].shadow,'none');
  assert.equal(styles[1].border,'0px');
  assert.equal(styles[2].border,'0px');
});

test('callout selection uses gray without changing surrounding text',async t=>{
  const page=await open(t);
  const result=await page.evaluate(()=>{
    const fixture=document.createElement('div');
    fixture.innerHTML='<p>before</p><div data-callout="head">callout title</div><div data-callout="body">callout body</div><p>after</p>';
    document.body.append(fixture);
    const first=fixture.firstChild.firstChild,last=fixture.lastChild.firstChild;
    const range=document.createRange();range.setStart(first,0);range.setEnd(last,last.length);
    const selection=getSelection();selection.removeAllRanges();selection.addRange(range);updateSelectionMarks();
    const colors=[...document.querySelectorAll('.selection-mark')].map(mark=>({special:mark.classList.contains('code-selection'),color:getComputedStyle(mark).backgroundColor}));
    selection.removeAllRanges();clearSelectionMarks();fixture.remove();return colors;
  });
  assert.ok(result.filter(mark=>mark.special&&mark.color==='rgb(128, 128, 128)').length>=2);
  assert.ok(result.some(mark=>!mark.special&&mark.color==='rgb(36, 36, 36)'));
});

test('image toolbar zoom animates and Fit returns to the fitted size',async t=>{
  const page=await open(t,{viewport:{width:1100,height:760},reducedMotion:'no-preference'});
  await page.evaluate(()=>{
    const w=workspace(),svg='<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800"></svg>';
    w.assets.zoomtest={id:'zoomtest',name:'test.svg',mime:'image/svg+xml',data:new Blob([svg],{type:'image/svg+xml'}),size:svg.length};
    const n=newNote();n.type='image';n.asset='zoomtest';renderPanes();
  });
  const image=page.locator('.pane.focused .image-stage .file-page'),toolbar=page.locator('.pane.focused .file-toolbar');
  await image.waitFor();await page.waitForFunction(()=>document.querySelector('.pane.focused .image-stage .file-page')?.naturalWidth>0);
  const width=()=>image.evaluate(el=>el.getBoundingClientRect().width),before=await width();
  await toolbar.getByRole('button',{name:'Zoom in'}).click();await page.waitForTimeout(50);
  const middle=await width();await page.waitForTimeout(600);const end=await width();
  assert.ok(middle>before&&middle<end);assert.ok(end>before*1.15);
  await toolbar.getByRole('button',{name:'Fit to pane'}).click();await page.waitForTimeout(600);
  assert.ok(Math.abs(await width()-before)<2);
});

test('code toolbar separates language, copy and soft wrap controls',async t=>{
  const page=await open(t);await page.evaluate(()=>{newNote();paneViews.get(pane()).engine.replace('```\nhello!\n```',{from:0,to:0});});
  const block=page.locator('.pane.focused .md-code'),toolbar=block.locator('.code-toolbar');
  await block.hover();await toolbar.waitFor();
  assert.equal(await toolbar.getByRole('button',{name:/Code language/}).count(),1);
  assert.equal(await toolbar.getByRole('button',{name:'Copy code'}).count(),1);
  const wrap=toolbar.getByRole('button',{name:'Soft wrap'});
  assert.equal(await wrap.getAttribute('aria-pressed'),'true');
  await wrap.click();assert.equal(await wrap.getAttribute('aria-pressed'),'false');
  await toolbar.getByRole('button',{name:/Code language/}).click();
  assert.equal(await page.locator('#menu').getByText('Soft wrap',{exact:true}).count(),0);
  assert.equal(await block.evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(31, 31, 31)');
});

test('code toolbar appears on hover or while editing and stays hidden otherwise',async t=>{
  const page=await open(t,{reducedMotion:'reduce'});
  await page.evaluate(()=>{newNote();paneViews.get(pane()).engine.replace('```\nhello\n```',{from:0,to:0});});
  const block=page.locator('.pane.focused .md-code'),toolbar=block.locator('.code-toolbar');
  await page.locator('#sidebar').click({position:{x:10,y:100}});
  assert.equal(await toolbar.evaluate(el=>getComputedStyle(el).opacity),'0');
  await block.hover();assert.equal(await toolbar.evaluate(el=>getComputedStyle(el).opacity),'1');
  await block.click({position:{x:40,y:55}});
  await page.mouse.move(0,0);
  assert.equal(await toolbar.evaluate(el=>getComputedStyle(el).opacity),'1');
  await page.locator('#sidebar').click({position:{x:10,y:100}});
  assert.equal(await toolbar.evaluate(el=>getComputedStyle(el).opacity),'0');
});

test('deleting a callout body marker removes its whole callout',async t=>{
 const page=await open(t);await page.evaluate(()=>{
  newNote();const engine=paneViews.get(pane()).engine,source='Before\n\n> [!callout]\n> one\n> two\n\nAfter';
  engine.replace(source,{from:0,to:0});const marker=source.indexOf('> two');engine.setSelection({from:marker,to:marker+1});
 });
 await page.keyboard.press('Backspace');
 assert.equal(await page.evaluate(()=>paneViews.get(pane()).engine.source()),'Before\n\n\n\nAfter');
 await page.keyboard.press('ControlOrMeta+z');
 assert.match(await page.evaluate(()=>paneViews.get(pane()).engine.source()),/> \[!callout\]/);
});

test('untitled callouts expose their body without a title or fold control',async t=>{
 const page=await open(t);await page.evaluate(()=>{
  newNote();paneViews.get(pane()).engine.replace('> [!callout]\n> Test text',{from:0,to:0});
 });
 const editor=page.locator('.pane.focused .editor'),head=editor.locator('[data-callout=head]'),body=editor.locator('[data-callout=body]');
 assert.equal(await head.isVisible(),false);
 assert.equal(await body.isVisible(),true);
 assert.equal(await editor.locator('[data-callout=head] .section-toggle').count(),0);
 assert.equal(await body.evaluate(el=>getComputedStyle(el).paddingTop),'16px');
});

test('backspace at the start of an empty callout removes its hidden header',async t=>{
 const page=await open(t);await page.evaluate(()=>{
  newNote();const engine=paneViews.get(pane()).engine,source='> [!callout]\n> ';
  engine.replace(source,{from:0,to:0});engine.setSelection({from:source.length,to:source.length});
 });
 await page.keyboard.press('Backspace');
 assert.equal(await page.evaluate(()=>paneViews.get(pane()).engine.source()),'');
 await page.keyboard.type('/');
 assert.equal(await page.evaluate(()=>paneViews.get(pane()).engine.source()),'/');
});

test('callouts hide quote markers and support multiline exit and undo',async t=>{
 const page=await open(t);await page.evaluate(()=>{
  newNote();const engine=paneViews.get(pane()).engine,source='> [!callout]\n> hello';
  engine.replace(source,{from:0,to:0});engine.setSelection({from:source.length,to:source.length});
 });
 const body=page.locator('.pane.focused .editor [data-callout=body]');
 assert.equal(await body.locator(':scope > .md-marker').first().evaluate(el=>getComputedStyle(el).display),'none');
 await page.keyboard.press('Enter');assert.equal(await body.count(),2);
 await page.keyboard.press('Enter');
 assert.equal(await page.evaluate(()=>paneViews.get(pane()).engine.source()),'> [!callout]\n> hello\n\n');
 await page.keyboard.type('outside');
 assert.equal(await page.evaluate(()=>paneViews.get(pane()).engine.source()),'> [!callout]\n> hello\n\noutside');
 await page.evaluate(()=>{
  const engine=paneViews.get(pane()).engine,source='> [!callout]\n> ';
  engine.replace(source,{from:0,to:engine.source().length});engine.setSelection({from:source.length,to:source.length});
 });
 await page.keyboard.press('Backspace');
 assert.equal(await page.evaluate(()=>paneViews.get(pane()).engine.source()),'');
 await page.keyboard.press('ControlOrMeta+z');
 assert.equal(await page.evaluate(()=>paneViews.get(pane()).engine.source()),'> [!callout]\n> ');
});

test('callouts exit when empty and support editable code and centered block math', async t => {
  const page = await open(t);
  await page.evaluate(() => newNote());
  const setSource = (source, at = source.length) => page.evaluate(({source, at}) => {
    const editor = paneViews.get(pane()).engine;
    editor.replace(source, {from:0, to:editor.source().length});
    editor.setSelection({from:at, to:at});
  }, {source, at});
  const source = () => page.evaluate(() => paneViews.get(pane()).engine.source());
  await setSource('> [!callout]\n> ');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await page.keyboard.type('outside');
  assert.equal(await source(), 'outside');

  const fence = String.fromCharCode(96).repeat(3);
  const note = '> [!callout]\n> $$\n> y=2\n> $$\n> '+fence+'js\n> let n = 2;\n> '+fence+'\n\nOutside';
  await setSource(note, note.indexOf('let n') + 5);
  const code = page.locator('.pane.focused .md-code[data-callout=body]');
  const math = page.locator('.pane.focused .md-displayMath[data-callout=body]');
  assert.equal(await code.count(), 1);
  assert.equal(await math.count(), 1);
  await page.keyboard.type('x');
  assert.equal(await source(), note.replace('let n','let nx'));
  await page.keyboard.press('Enter');
  assert.match(await source(), /let nx\n>  = 2;/);
  await setSource(note, note.indexOf('y=2') + 1);
  assert.equal(await math.evaluate(el => getComputedStyle(el).textAlign), 'center');
  await page.keyboard.type('x');
  assert.equal(await source(), note.replace('y=2','yx=2'));
  assert.equal(await math.locator('.math-widget').count(), 1);

  await setSource('> [!callout]\n> ');
  await page.keyboard.type('/code');
  await page.getByRole('option',{name:/Code block/}).click();
  assert.equal(await code.count(), 1);
  await setSource('> [!callout]\n> ');
  await page.keyboard.type('/equation');
  await page.getByRole('option',{name:/Equation/}).click();
  await page.locator('#math-source').fill('x^2');
  await page.locator('input[name=display]').check();
  await page.locator('#dialog button[type=submit]').click();
  assert.equal(await math.count(), 1);
});

test('Mermaid diagrams render and update inline offline',async t=>{
 const page=await open(t,{offline:true});
 await page.evaluate(()=>newNote());
 const editor=page.locator('.pane.focused .editor');
 await editor.focus();
 await page.keyboard.type('/diagram');
 await page.getByRole('option',{name:/Diagram/}).click();
 const image=editor.locator('.diagram-output .diagram-viewport > svg');
 await page.waitForFunction(()=>document.querySelector('.pane.focused .diagram-output .diagram-viewport > svg')?.getBoundingClientRect().width>0);
 assert.equal(await page.locator('#dialog[open]').count(),0);
 const keyword=editor.locator('.diagram-token-keyword'),arrow=editor.locator('.diagram-token-operator');
 assert.equal(await keyword.textContent(),'graph');
 assert.equal(await arrow.textContent(),'-->');
 assert.notEqual(await keyword.evaluate(el=>getComputedStyle(el).color),await arrow.evaluate(el=>getComputedStyle(el).color));
 const original=await image.textContent();
 await page.evaluate(()=>{
  const engine=paneViews.get(pane()).engine,at=engine.source().indexOf('Diagram');
  engine.setSelection({from:at,to:at+7});
 });
 await page.keyboard.type('Workspace');
 await page.waitForFunction(previous=>{
  const preview=document.querySelector('.pane.focused .diagram-output .diagram-viewport > svg');
  return preview?.textContent.includes('Workspace')&&preview.textContent!==previous;
 },original);
 assert.match(await page.evaluate(()=>paneViews.get(pane()).engine.source()),/Mermaid --> Workspace/);
 const fence=String.fromCharCode(96).repeat(3);
 await page.evaluate(text=>{
  const engine=paneViews.get(pane()).engine;
  engine.replace(text,{from:0,to:engine.source().length});
 },fence+'mermaid\ninvalid diagram\n'+fence);
 await editor.getByText(/Diagram preview unavailable/).waitFor();
 assert.equal(await page.locator('#dialog[open]').count(),0);
});

test('a cleared Mermaid block stays editable and adjacent fences accept input',async t=>{
 const page=await open(t);
 await page.evaluate(()=>newNote());
 const fence=String.fromCharCode(96).repeat(3);
 const opening=fence+'mermaid\n';
 const replace=source=>page.evaluate(source=>{
  const editor=paneViews.get(pane()).engine;
  editor.replace(source,{from:0,to:editor.source().length});
 },source);
 const source=()=>page.evaluate(()=>paneViews.get(pane()).engine.source());
 await replace(opening+'graph TD\nA --> B\n'+fence);
 const from=opening.length,to=(await source()).lastIndexOf('\n');
 await page.evaluate(range=>paneViews.get(pane()).engine.setSelection(range),{from,to});
 await page.keyboard.press('Backspace');
 await page.getByText('Add Mermaid source above to preview the diagram.').waitFor();
 await page.keyboard.type('graph LR');
 assert.equal(await source(),opening+'graph LR\n'+fence);

 await replace(opening+fence);
 await page.locator('.pane.focused .code-fold-content').click();
 await page.keyboard.type('graph TD');
 assert.equal(await source(),opening+'graph TD\n'+fence);
});

test('Mermaid previews scroll at natural width and show math, icons and links',async t=>{
 const page=await open(t,{offline:true,viewport:{width:390,height:750}});
 await page.evaluate(()=>newNote());
 const fence=String.fromCharCode(96).repeat(3);
 const show=body=>page.evaluate(({fence,body})=>{
  const editor=paneViews.get(pane()).engine;
  editor.replace(fence+'mermaid\n'+body+'\n'+fence,{from:0,to:editor.source().length});
 },{fence,body});
 await show('gantt\n tickInterval 1week\n weekday monday');
 await page.getByText(/Add at least one task/).waitFor();

 const nodes=Array.from({length:30},(_,i)=>'A'+i+'[A wide label '+i+'] --> Hub');
 await show('flowchart TD\n'+nodes.join('\n'));
 const preview=page.locator('.diagram-viewport');
 await preview.waitFor();
 assert.ok(await preview.evaluate(el=>{
  const svg=el.querySelector('svg');
  return el.scrollWidth>el.clientWidth&&Math.abs(svg.getBoundingClientRect().width-Number(svg.getAttribute('width')))<2;
 }));

 await show('flowchart TD\n A["$$x^2$$"] --> B["fa:fa-car Car"]\n click A "https://example.com"');
 await preview.locator('foreignObject math').waitFor();
 assert.equal(await preview.locator('.pele-icon path').count(),1);
 assert.equal(await preview.locator('a').getAttribute('href'),'https://example.com/');
 assert.equal(await preview.locator('a').getAttribute('rel'),'noopener noreferrer');
});

test('Mermaid editing keeps arrows literal, preserves empty-block geometry, and unwraps pasted fences',async t=>{
 const page=await open(t,{offline:true});
 await page.evaluate(()=>newNote());
 const fence=String.fromCharCode(96).repeat(3);
 const replace=(source,selection=null)=>page.evaluate(({source,selection})=>{
  const editor=paneViews.get(pane()).engine;
  editor.replace(source,{from:0,to:editor.source().length});
  if(selection)editor.setSelection(selection);
 },{source,selection});
 const source=()=>page.evaluate(()=>paneViews.get(pane()).engine.source());
 const selection=()=>page.evaluate(()=>paneViews.get(pane()).engine.selection());

 // Typing ASCII arrows inside Mermaid must stay literal.
 await replace(fence+'mermaid\ngraph TD\n  A \n'+fence,{from:fence.length+21,to:fence.length+21});
 await page.keyboard.type('--> B');
 await page.keyboard.press('Enter');
 await page.keyboard.type('B -> C');
 await page.keyboard.press('Enter');
 await page.keyboard.type('C <-> D');
 assert.equal(await source(),fence+'mermaid\ngraph TD\n  A --> B\nB -> C\nC <-> D\n'+fence);

 // Non-Mermaid code blocks also exempt arrow conversion, while normal prose and blockquotes still convert.
 await replace(fence+'js\n\n'+fence,{from:fence.length+3,to:fence.length+3});
 await page.keyboard.type('a -> b <- c <-> d');
 assert.equal(await source(),fence+'js\na -> b <- c <-> d\n'+fence);
 await replace('',{from:0,to:0});
 await page.keyboard.type('a -> b <- c <-> d');
 assert.equal(await source(),'a → b ← c ↔ d');
 await replace('> ',{from:2,to:2});
 await page.keyboard.type('a -> b <- c <-> d');
 assert.equal(await source(),'> a → b ← c ↔ d');

 // Empty code block must allow selecting the language and placing caret after the closing fence.
 await replace(fence+'mermaid\n'+fence,{from:3,to:10});
 assert.deepEqual(await selection(),{from:3,to:10});
 const end=fence.length+'mermaid\n'.length+fence.length;
 await page.evaluate(pos=>paneViews.get(pane()).engine.setSelection({from:pos,to:pos}),end);
 assert.deepEqual(await selection(),{from:end,to:end});
 await page.keyboard.press('Enter');
 await page.keyboard.type('Below');
 assert.equal(await source(),fence+'mermaid\n'+fence+'\nBelow');

 // Forward Delete inside an empty block removes the block instead of corrupting the closing fence.
 await replace('Top\n\n'+fence+'mermaid\n'+fence+'\n\nBottom');
 await page.locator('.pane.focused .code-fold-content').click();
 await page.keyboard.press('Delete');
 assert.equal(await source(),'Top\n\n\n\nBottom');

 // Indented empty block preserves opening fence indentation when typing.
 await replace('- item\n  '+fence+'mermaid\n  '+fence);
 await page.locator('.pane.focused .code-fold-content').click();
 await page.keyboard.type('graph TD');
 assert.equal(await source(),'- item\n  '+fence+'mermaid\n  graph TD\n  '+fence);

 // Empty Mermaid blocks inside callouts stay intact on typing, clearing, and Backspace.
 await replace('> [!callout]\n> '+fence+'mermaid\n> '+fence);
 await page.locator('.pane.focused .code-fold-content').click();
 await page.keyboard.type('graph TD');
 assert.equal(await source(),'> [!callout]\n> '+fence+'mermaid\n> graph TD\n> '+fence);
 await page.keyboard.press('Enter');
 await page.keyboard.type('A --> B');
 assert.equal(await source(),'> [!callout]\n> '+fence+'mermaid\n> graph TD\n> A --> B\n> '+fence);
 await page.locator('.pane.focused .diagram-viewport > svg').waitFor();

 await replace('> [!callout]\n> '+fence+'mermaid\n> \n> '+fence);
 await page.locator('.pane.focused .code-fold-content').click();
 await page.keyboard.type('graph LR');
 assert.equal(await source(),'> [!callout]\n> '+fence+'mermaid\n> graph LR\n> '+fence);

 await replace('> [!callout]\n> '+fence+'mermaid\n> '+fence);
 await page.locator('.pane.focused .code-fold-content').click();
 await page.keyboard.press('Backspace');
 assert.equal(await source(),'> [!callout]\n> ');

 // Pasting plain or fenced Mermaid into an empty block preserves arrows and unwraps outer fences.
 await replace(fence+'mermaid\n'+fence);
 await page.locator('.pane.focused .code-fold-content').click();
 await page.evaluate(text=>{
  const dt=new DataTransfer();dt.setData('text/plain',text);
  document.querySelector('.pane.focused .editor').dispatchEvent(new ClipboardEvent('paste',{clipboardData:dt,bubbles:true,cancelable:true}));
 },'graph LR\n  One --> Two');
 assert.equal(await source(),fence+'mermaid\ngraph LR\n  One --> Two\n'+fence);

 await replace(fence+'mermaid\n'+fence);
 await page.locator('.pane.focused .code-fold-content').click();
 await page.evaluate(text=>{
  const dt=new DataTransfer();dt.setData('text/plain',text);
  document.querySelector('.pane.focused .editor').dispatchEvent(new ClipboardEvent('paste',{clipboardData:dt,bubbles:true,cancelable:true}));
 },fence+'mermaid\ngraph TD\n  Copied --> Diagram\n'+fence);
 assert.equal(await source(),fence+'mermaid\ngraph TD\n  Copied --> Diagram\n'+fence);
 await page.locator('.pane.focused .diagram-viewport > svg').waitFor();

 // Canvas inline editor converts prose arrows but preserves Mermaid arrows.
 await page.evaluate(()=>{
  const n=newCanvas();
  n.canvas.items.push({id:uid(),type:'text',x:-165,y:-150,width:330,height:320,text:''});
  changed();const p=pane();paneViews.get(p)?.dispose?.();paneViews.delete(p);renderPanes();
 });
 await page.locator('.canvas-card').waitFor();
 await page.locator('.canvas-card').dblclick();
 await page.waitForSelector('.canvas-card.editing-text .source-editor');
 await page.keyboard.type('a -> b <- c <-> d');
 await page.keyboard.press('Enter');
 await page.keyboard.type(fence+'mermaid');
 await page.keyboard.press('Enter');
 await page.keyboard.type('A --> B <-> C <- D');
 assert.equal(await page.evaluate(()=>noteBy(pane().active).canvas.items[0].text),'a → b ← c ↔ d\n'+fence+'mermaid\nA --> B <-> C <- D\n'+fence);
});

test('Mermaid math styling, empty-state detection, print CSS, highlighting, Canvas scrolling, and labels work',async t=>{
 const page=await open(t,{offline:true,viewport:{width:1000,height:800}});
 await page.evaluate(()=>newNote());
 const fence=String.fromCharCode(96).repeat(3);
 const show=(body,lang='mermaid')=>page.evaluate(({fence,body,lang})=>{
  const editor=paneViews.get(pane()).engine;
  editor.replace(fence+lang+'\n'+body+'\n'+fence,{from:0,to:editor.source().length});
 },{fence,body,lang});

 // Math preserves node color/opacity, strips raw annotation text, and rejects untrusted commands.
 await show('flowchart TD\n  A["$$\\frac{a}{b}$$"] --> B["$$\\href{javascript:alert(1)}{x}$$"]\n  style A fill:#ffffff,color:#000000');
 await page.locator('.pane.focused foreignObject math').waitFor();
 const mathState=await page.evaluate(()=>{
  const math=document.querySelector('.pane.focused foreignObject math');
  const out=document.querySelector('.pane.focused .diagram-output');
  return {
   color:getComputedStyle(math).color,
   text:math.textContent,
   hrefCount:out.querySelectorAll('a[href]').length,
   merrorColor:out.innerHTML.includes('#cc0000'),
  };
 });
 assert.equal(mathState.color,'rgb(0, 0, 0)');
 assert.equal(mathState.text,'ab');
 assert.equal(mathState.hrefCount,0);
 assert.equal(mathState.merrorColor,false);

 // Title-only gantt, pie, and timeline show empty-state prompts instead of bare titles/circles.
 await show('gantt\n  title Empty');
 await page.getByText(/Add at least one task/).waitFor();
 await show('pie title Empty');
 await page.getByText(/Add diagram content/).waitFor();
 await show('timeline\n  title Empty');
 await page.getByText(/Add diagram content/).waitFor();

 // mmd alias, prototype safety, and expanded highlighting tokens work.
 assert.equal(await page.evaluate(()=>typeof normalizedCodeLanguage('constructor')),'string');
 assert.equal(await page.evaluate(()=>normalizedCodeLanguage('mmd')),'mermaid');
 await show('classDiagram\n  A <|-- B\n  C *-- D\n  E o--o F','mmd');
 await page.locator('.pane.focused .diagram-viewport > svg[role="img"]').waitFor();
 assert.deepEqual(await page.evaluate(()=>[...document.querySelectorAll('.pane.focused .diagram-token-operator')].map(el=>el.textContent)),['<|--','*--','o--o']);
 await show('agentflow-beta\n  user([U]) --> agent[A]');
 assert.equal(await page.locator('.pane.focused .diagram-token-keyword').textContent(),'agentflow-beta');
 assert.match(await page.locator('.pane.focused .diagram-viewport').getAttribute('aria-label'),/agentflow/i);

 // Print styles keep diagrams block-displayed, unclipped, light-colored, and hide interactive buttons.
 await show('flowchart TD\n  A@{ img: "https://example.com/pic.png", label: "Pic", w: 40, h: 40 } --> B');
 await page.locator('.pane.focused .diagram-viewport').waitFor();
 await page.emulateMedia({media:'print'});
 const print=await page.evaluate(()=>{
  const out=document.querySelector('.pane.focused .diagram-output');
  const vp=out.querySelector('.diagram-viewport');
  const btn=out.querySelector('button');
  const svg=vp.querySelector('svg');
  return {
   outDisplay:getComputedStyle(out).display,
   vpOverflow:getComputedStyle(vp).overflow,
   vpMaxH:getComputedStyle(vp).maxHeight,
   btnDisplay:getComputedStyle(btn).display,
   peleFg:getComputedStyle(svg).getPropertyValue('--pele-fg').trim(),
  };
 });
 assert.equal(print.outDisplay,'block');
 assert.equal(print.vpOverflow,'visible');
 assert.equal(print.vpMaxH,'none');
 assert.equal(print.btnDisplay,'none');
 assert.equal(print.peleFg,'#1f1f1f');
 await page.emulateMedia({media:'screen'});

 // Canvas cards let wheel events scroll overflowing diagram viewports instead of panning the canvas.
 await page.evaluate(fence=>{
  const n=newCanvas();
  const nodes=Array.from({length:12},(_,i)=>'N'+i+'[Wide Node '+i+'] --> Hub').join('\n');
  n.canvas.items.push({id:uid(),type:'text',x:-165,y:-150,width:330,height:320,text:fence+'mermaid\nflowchart TD\n'+nodes+'\n'+fence});
  changed();
  const p=pane();paneViews.get(p)?.dispose?.();paneViews.delete(p);renderPanes();
 },fence);
 const canvasVp=page.locator('.canvas-card .diagram-viewport');
 await canvasVp.waitFor();
 await canvasVp.click({position:{x:20,y:20}});
 assert.equal(await page.locator('.canvas-card').getAttribute('data-selected'),'true');
 const wheel=await page.evaluate(()=>{
  const vp=document.querySelector('.canvas-card .diagram-viewport');
  const ev=new WheelEvent('wheel',{deltaX:40,deltaY:0,bubbles:true,cancelable:true});
  vp.dispatchEvent(ev);
  return {scrollW:vp.scrollWidth,clientW:vp.clientWidth,defaultPrevented:ev.defaultPrevented};
 });
 assert.ok(wheel.scrollW>wheel.clientW);
 assert.equal(wheel.defaultPrevented,false);
});

test('Mermaid left-only hover handle resizes symmetrically in Readable Width and Full View',async t=>{
 const page=await open(t,{offline:true,viewport:{width:1280,height:800}});
 const fence=String.fromCharCode(96).repeat(3);
 await page.evaluate(fence=>{
  newNote();
  settings().narrow=true;
  renderPanes();
  const editor=paneViews.get(pane()).engine;
  editor.replace(fence+'mermaid\ngraph TD\n  Mermaid --> Diagram\n'+fence,{from:0,to:editor.source().length});
 },fence);
 const block=page.locator('.pane.focused .md-code.workspace-diagram');
 const handle=block.locator('.diagram-resize');
 await block.locator('.diagram-viewport > svg').waitFor();

 // Hidden by default, single handle on the left only.
 assert.equal(await handle.count(),1);
 assert.equal(await handle.evaluate(el=>getComputedStyle(el).opacity),'0');
 const b0=await block.boundingBox(),center0=b0.x+b0.width/2;
 await page.mouse.move(center0,b0.y+b0.height/2);
 await page.waitForTimeout(150);
 const hover=await handle.evaluate(el=>({opacity:getComputedStyle(el).opacity,left:getComputedStyle(el).left,border:getComputedStyle(el,'::before').borderColor}));
 assert.equal(hover.opacity,'1');
 assert.equal(hover.left,'0px');
 assert.equal(hover.border,'rgba(255, 255, 255, 0.16)');

 // Readable Width: expand past 720px and shrink symmetrically around center.
 const scroller=page.locator('.pane.focused .document-scroll');
 const h0=await handle.boundingBox();
 await page.mouse.move(h0.x+h0.width/2,h0.y+h0.height/2);
 await page.mouse.down();
 await page.mouse.move(h0.x-100,h0.y+h0.height/2,{steps:6});
 await page.mouse.up();
 const bWide=await block.boundingBox();
 assert.ok(bWide.width>b0.width+150);
 assert.ok(Math.abs((bWide.x+bWide.width/2)-center0)<2);
 assert.equal(await scroller.evaluate(el=>el.scrollWidth>el.clientWidth),false);

 const h1=await handle.boundingBox();
 await page.mouse.move(h1.x+h1.width/2,h1.y+h1.height/2);
 await page.mouse.down();
 await page.mouse.move(center0,h1.y+h1.height/2,{steps:6});
 await page.mouse.up();
 const bMin=await block.boundingBox();
 assert.equal(Math.round(bMin.width),240);
 assert.ok(Math.abs((bMin.x+bMin.width/2)-center0)<2);

 // Editing source preserves custom width; double-click resets it.
 await page.evaluate(()=>{
  const editor=paneViews.get(pane()).engine,at=editor.source().indexOf('Diagram');
  editor.setSelection({from:at,to:at+7});
 });
 await page.keyboard.type('Canvas');
 assert.equal(Math.round((await block.boundingBox()).width),240);
 await handle.dblclick();
 assert.ok(Math.abs((await block.boundingBox()).width-b0.width)<2);

 // Full View: shrink inward and expand outward to pane edge symmetrically.
 await page.evaluate(()=>{settings().narrow=false;renderPanes();});
 const scrollerBox=await scroller.boundingBox(),bf0=await block.boundingBox(),cf0=bf0.x+bf0.width/2;
 const hf0=await handle.boundingBox();
 await page.mouse.move(hf0.x+hf0.width/2,hf0.y+hf0.height/2);
 await page.mouse.down();
 await page.mouse.move(hf0.x+200,hf0.y+hf0.height/2,{steps:6});
 await page.mouse.up();
 const bfSmall=await block.boundingBox();
 assert.ok(bfSmall.width<bf0.width-300);
 assert.ok(Math.abs((bfSmall.x+bfSmall.width/2)-cf0)<2);

 const hf1=await handle.boundingBox();
 await page.mouse.move(hf1.x+hf1.width/2,hf1.y+hf1.height/2);
 await page.mouse.down();
 await page.mouse.move(scrollerBox.x+2,hf1.y+hf1.height/2,{steps:6});
 await page.mouse.up();
 const bfMax=await block.boundingBox();
 assert.ok(bfMax.width>bf0.width);
 assert.ok(Math.abs(bfMax.width-(scrollerBox.width-24))<=4);

 // Keyboard resize and Escape cancellation.
 await handle.focus();
 await page.keyboard.press('ArrowRight');
 const bfKey=await block.boundingBox();
 assert.ok(bfKey.width<bfMax.width-20);
 await page.keyboard.press('ArrowLeft');
 assert.ok((await block.boundingBox()).width>bfKey.width+20);
 const beforeEsc=(await block.boundingBox()).width;
 const hf2=await handle.boundingBox();
 await page.mouse.move(hf2.x+hf2.width/2,hf2.y+hf2.height/2);
 await page.mouse.down();
 await page.mouse.move(hf2.x+150,hf2.y+hf2.height/2,{steps:4});
 await page.keyboard.press('Escape');
 await page.mouse.up();
 assert.ok(Math.abs((await block.boundingBox()).width-beforeEsc)<2);

 // Print hides handle and resets width; mobile clamps without horizontal overflow.
 await page.emulateMedia({media:'print'});
 assert.equal(await handle.evaluate(el=>getComputedStyle(el).display),'none');
 await page.emulateMedia({media:'screen'});
 await page.setViewportSize({width:390,height:750});
 await page.waitForTimeout(150);
 assert.equal(await scroller.evaluate(el=>el.scrollWidth>el.clientWidth),false);

 // Callout Mermaid blocks omit the document-width resize handle.
 await page.evaluate(fence=>{
  const editor=paneViews.get(pane()).engine;
  editor.replace('> [!callout]\n> '+fence+'mermaid\n> graph TD\n> A --> B\n> '+fence,{from:0,to:editor.source().length});
 },fence);
 await page.locator('.pane.focused .diagram-viewport > svg').waitFor();
 assert.equal(await page.locator('.pane.focused .diagram-resize').count(),0);
});

test('image Fit animates zoom and position together from a panned view',async t=>{
 const page=await open(t,{viewport:{width:1100,height:760},reducedMotion:'no-preference'});
 await page.evaluate(()=>{
  const svg='<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800"></svg>';
  const pane=document.createElement('div');
  pane.className='pane focused';pane.style.cssText='position:fixed;inset:0;display:flex;flex-direction:column';
  document.body.append(pane);
  createStandaloneViewer(pane,{id:'testimage',title:'Test',type:'image',asset:'missing'},{},{imageSource:{url:'data:image/svg+xml,'+encodeURIComponent(svg)}});
 });
 await page.waitForFunction(()=>document.querySelector('.image-stage .file-page')?.naturalWidth>0);
 const stage=page.locator('.image-stage'),toolbar=page.locator('.file-toolbar');
 const metrics=()=>stage.evaluate(el=>{
  const v=el.getBoundingClientRect(),r=el.querySelector('img').getBoundingClientRect();
  return {x:r.left+r.width/2-v.left,y:r.top+r.height/2-v.top,w:r.width,vx:el.clientWidth/2,vy:el.clientHeight/2};
 });
 const initial=await metrics();
 for(let i=0;i<5;i++)await toolbar.getByRole('button',{name:'Zoom in'}).click();
 await page.waitForTimeout(1500);
 await stage.evaluate(el=>{el.scrollLeft=el.scrollWidth;el.scrollTop=el.scrollHeight;});
 const before=await metrics();
 await toolbar.getByRole('button',{name:'Fit to pane'}).click();
 await page.waitForTimeout(60);const middle=await metrics();
 await page.waitForTimeout(1500);const end=await metrics();
 assert.ok(middle.w<before.w&&middle.w>end.w);
 assert.ok(Math.abs(middle.x-middle.vx)<Math.abs(before.x-before.vx));
 assert.ok(Math.abs(middle.y-middle.vy)<Math.abs(before.y-before.vy));
 assert.ok(Math.abs(end.x-end.vx)<2&&Math.abs(end.y-end.vy)<2);
 assert.ok(Math.abs(end.w-initial.w)<2);
});

test('PDF zoom and Fit animate across page layouts and honor reduced motion',async t=>{
 const page=await open(t,{viewport:{width:1100,height:760},reducedMotion:'no-preference'});
 await page.evaluate(()=>{
  const doc={pages:Array.from({length:4},()=>({width:600,height:800})),pdf:{getPage:async()=>({getViewport:()=>({width:600,height:800})})}};
  pdfEngine.acquire=async()=>doc;pdfEngine.render=async canvas=>{canvas.width=600;canvas.height=800;};
  pdfEngine.cancel=()=>{};pdfEngine.release=()=>{};pdfPageLabels=async()=>null;
  workspace().assets.pdftest={id:'pdftest',name:'sample.pdf',mime:'application/pdf',data:new Blob(['test']),size:4};
  const pane=document.createElement('div');
  pane.className='pane focused';pane.style.cssText='position:fixed;z-index:999;inset:0;display:flex;flex-direction:column';
  document.body.append(pane);
  createStandaloneViewer(pane,{id:'pdftest',title:'Test',type:'pdf',asset:'pdftest'},{});
 });
 const stage=page.locator('.pdf-reader .file-stage'),toolbar=page.locator('.pdf-reader .file-toolbar');
 await page.waitForFunction(()=>document.querySelector('.pdf-reader .file-page')?.style.width);
 const button=name=>toolbar.getByRole('button',{name,exact:true});
 const run=async mode=>{
  const host=stage.locator(mode==='single'?'.file-sheet>.file-page':mode==='facing'?'.file-facing-sheet':'.pdf-page-stack');
  const width=()=>host.evaluate(el=>el.getBoundingClientRect().width);
  const initial=await width();await button('Zoom in').click();await page.waitForTimeout(90);
  const middle=await width();await page.waitForTimeout(1400);const enlarged=await width();
  assert.ok(middle>initial&&middle<enlarged,mode+' zoom animates');
  await stage.evaluate(el=>{el.scrollLeft=el.scrollWidth;el.scrollTop=el.scrollHeight/2;});
  await button('Fit to pane').click();await page.waitForTimeout(90);
  const duringFit=await width();await page.waitForTimeout(1600);const fitted=await width();
  assert.ok(duringFit<enlarged&&duringFit>fitted,mode+' fit animates');
  assert.ok(Math.abs(fitted-initial)<3,mode+' returns to fit');
 };
 await run('single');
 await toolbar.locator('[data-viewer=facing]').click();await page.waitForSelector('.file-facing-sheet');
 await run('facing');
 await toolbar.locator('[data-viewer=scroll]').click();await page.waitForSelector('.pdf-page-stack');
 await run('continuous');
 await toolbar.locator('[data-viewer=scroll]').click();await page.waitForTimeout(200);
 const pdf=stage.locator('.file-sheet>.file-page'),before=await pdf.evaluate(el=>el.getBoundingClientRect().width);
 for(let i=0;i<3;i++)await button('Zoom in').click();
 await page.waitForTimeout(1700);
 assert.ok(Math.abs((await pdf.evaluate(el=>el.getBoundingClientRect().width))/before-Math.pow(1.2,3))<.03);
 await page.emulateMedia({reducedMotion:'reduce'});
 await button('Fit to pane').click();await page.waitForTimeout(200);
 assert.ok(Math.abs(await pdf.evaluate(el=>el.getBoundingClientRect().width)-before)<3);
});
