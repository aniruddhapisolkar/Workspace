// Run with: node tests/selection-highlights.browser.cjs
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { pathToFileURL } = require('node:url');
const path = require('node:path');

(async () => {
 const browser = await chromium.launch({ headless: true, ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}) });
 const page = await browser.newPage({ viewport: { width: 1200, height: 720 } });
 const errors=[]; page.on('pageerror', error=>errors.push(error.message));
 const source = Array.from({length:45}, (_,i)=>`Paragraph ${i+1} with short text.`).join('\n\n');
 const frames=()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
 async function selectAndInspect(editor, scroller, label){
  await editor.evaluate((root,text)=>{const engine=sourceEditors.get(root);engine.replace(text,{from:0,to:engine.source().length});root.focus();engine.setSelection({from:0,to:text.length});},source);
  await frames();
  let initial=await page.evaluate(()=>[...document.querySelectorAll('.selection-mark')].map(mark=>({width:mark.getBoundingClientRect().width,code:mark.classList.contains('code-selection')})));
  assert.ok(initial.length>0, `${label}: selected text is highlighted`);
  assert.ok(initial.every(mark=>mark.width<320), `${label}: highlights follow text rather than full-width blocks: ${JSON.stringify(initial.slice(0,3))}`);
  await scroller.evaluate(el=>{el.scrollTop=el.scrollHeight/2;});
  await frames();
  const geometry=await page.evaluate(el=>{
   const b=el.getBoundingClientRect();
   return {clip:{left:b.left+el.clientLeft,top:b.top+el.clientTop,right:b.left+el.clientLeft+el.clientWidth,bottom:b.top+el.clientTop+el.clientHeight},marks:[...document.querySelectorAll('.selection-mark')].map(mark=>{const r=mark.getBoundingClientRect();return {left:r.left,top:r.top,right:r.right,bottom:r.bottom,code:mark.classList.contains('code-selection')};})};
  },await scroller.elementHandle());
  assert.ok(geometry.marks.length>0, `${label}: highlights follow scrolling`);
  assert.ok(geometry.marks.every(r=>r.left>=geometry.clip.left-1&&r.right<=geometry.clip.right+1&&r.top>=geometry.clip.top-1&&r.bottom<=geometry.clip.bottom+1), `${label}: highlights stay inside the editor scrollport: ${JSON.stringify(geometry)}`);
  await editor.evaluate(root=>{const engine=sourceEditors.get(root),text='Before\n\n```js\nconst answer = 42;\n```\n\nAfter';engine.replace(text,{from:0,to:engine.source().length});root.focus();engine.setSelection({from:0,to:text.length});});
  await scroller.evaluate(el=>{el.scrollTop=0;});await frames();
  assert.ok(await page.locator('.selection-mark.code-selection').count(), `${label}: code selections keep their distinct color`);
  await editor.evaluate(root=>{
   const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);let node;
   while((node=walker.nextNode()))if(node.data.includes('Before'))break;
   const offset=node.data.indexOf('Before'),range=document.createRange();range.setStart(node,offset);range.setEnd(node,offset+3);
   const selection=getSelection();selection.removeAllRanges();selection.addRange(range);
  });await frames();
  assert.equal(await page.locator('.selection-mark').count(),1,`${label}: a partial selection inside one text node is highlighted`);
  await page.evaluate(()=>getSelection().removeAllRanges()); await frames();
  assert.equal(await page.locator('.selection-mark').count(),0,`${label}: clearing the selection clears highlights`);
 }
 try {
  await page.goto(pathToFileURL(process.env.WORKSPACE_FILE || path.resolve(__dirname,'../Workspace.html')).href);
  await page.locator('#new-note-btn').hover();
  await page.getByRole('menuitem',{name:'New note'}).click();
  await selectAndInspect(page.locator('.pane.focused .editor'),page.locator('.pane.focused .document-scroll'),'note editor');
  await page.evaluate(()=>splitPane(undefined,'right'));
  await selectAndInspect(page.locator('.pane.focused .editor'),page.locator('.pane.focused .document-scroll'),'split note editor');
  await page.evaluate(()=>closeSplit());
  await page.locator('#new-note-btn').hover();
  await page.getByRole('menuitem',{name:'New canvas'}).click();
  const canvas=page.locator('.pane.focused .canvas-surface');await canvas.focus();await page.keyboard.press('Enter');
  const card=canvas.locator('.canvas-card-note').first();
  const inline=card.locator('.canvas-inline-editor');
  if(!await inline.isVisible()){await card.focus();await page.keyboard.press('Enter');}
  await inline.waitFor();await inline.press('Escape');
  await card.getByRole('button',{name:'Open full text editor'}).click();
  const full=page.locator('.canvas-text-detail .editor');await full.waitFor();
  const scroll=page.locator('.canvas-text-detail .document-scroll');
  await selectAndInspect(full,scroll,'canvas editor');
  for(const tag of ['input','textarea']){
   await page.evaluate(tag=>{
    const clip=document.createElement('div');clip.id='selection-test-clip';clip.style.cssText='position:fixed;top:80px;left:80px;width:120px;height:50px;overflow:hidden;z-index:100';
    const field=document.createElement(tag);field.style.cssText='width:400px;height:40px;margin-left:-45px';field.value='A long field selection that extends past the clipping container';clip.append(field);document.body.append(clip);
    field.focus();field.setSelectionRange(0,field.value.length);
   },tag);await frames();
   const clip=await page.locator('#selection-test-clip').boundingBox();
   const marks=await page.locator('.selection-mark').evaluateAll(nodes=>nodes.map(n=>{const r=n.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom};}));
   assert.ok(marks.length,`${tag}: selection is visible`);
   assert.ok(marks.every(r=>r.left>=clip.x-1&&r.right<=clip.x+clip.width+1&&r.top>=clip.y-1&&r.bottom<=clip.y+clip.height+1),`${tag}: highlight respects ancestor clipping`);
   await page.locator('#selection-test-clip').evaluate(el=>el.remove());
  }
  assert.deepEqual(errors,[]);
  console.log('Selection highlight checks passed.');
 } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
