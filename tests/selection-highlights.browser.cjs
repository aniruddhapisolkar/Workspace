// Run with: node tests/selection-highlights.browser.cjs
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { pathToFileURL } = require('node:url');
const path = require('node:path');

(async () => {
 const browser = await chromium.launch({ headless: true, ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}) });
 const page = await browser.newPage({ viewport: { width: 1200, height: 720 } });
 const errors=[];page.on('pageerror',error=>errors.push(error.message));
 const source=Array.from({length:45},(_,i)=>i===20?'```js\nconst answer = 42;\n```':`Paragraph ${i+1} with short text.`).join('\n\n');
 const frames=()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
 async function selectAndScroll(editor,scroller,label){
  await editor.evaluate((root,text)=>{const engine=sourceEditors.get(root);engine.replace(text,{from:0,to:engine.source().length});root.focus();engine.setSelection({from:0,to:text.length});},source);
  await frames();
  let result=await editor.evaluate(root=>({selection:getSelection().toString(),color:getComputedStyle(root,'::selection').backgroundColor,overlays:document.querySelectorAll('.selection-mark').length}));
  assert.ok(result.selection.includes('Paragraph 1')&&result.selection.includes('Paragraph 45'),`${label}: text is selected`);
  assert.equal(result.color,'rgb(36, 36, 36)',`${label}: browser paints the selection background`);
  assert.equal(result.overlays,0,`${label}: no detached highlight overlays can lag behind scrolling`);
  for(const fraction of [.15,.4,.7,1,.3,0]){
   await scroller.evaluate((el,f)=>{el.scrollTop=(el.scrollHeight-el.clientHeight)*f;},fraction);await frames();
   result=await editor.evaluate(root=>({selection:getSelection().toString(),overlays:document.querySelectorAll('.selection-mark').length,code:root.querySelector('.md-code,pre')}));
   assert.ok(result.selection.includes('Paragraph 1')&&result.selection.includes('Paragraph 45'),`${label}: selection remains intact while scrolling`);
   assert.equal(result.overlays,0,`${label}: no detached highlights during scrolling`);
  }
  const codeColor=await editor.locator('.md-code,pre').first().evaluate(el=>getComputedStyle(el,'::selection').backgroundColor);
  assert.equal(codeColor,'rgb(128, 128, 128)',`${label}: code keeps its distinct selection color`);
  await editor.evaluate(root=>{
   const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);let node;
   while((node=walker.nextNode()))if(node.data.includes('Paragraph'))break;
   const offset=node.data.indexOf('Paragraph'),range=document.createRange();range.setStart(node,offset);range.setEnd(node,offset+4);
   const selection=getSelection();selection.removeAllRanges();selection.addRange(range);
  });await frames();
  assert.equal(await page.evaluate(()=>getSelection().toString()),'Para',`${label}: partial text selection works`);
  await page.evaluate(()=>getSelection().removeAllRanges());
 }
 try{
  await page.goto(pathToFileURL(process.env.WORKSPACE_FILE||path.resolve(__dirname,'../Workspace.html')).href);
  await page.locator('#new-note-btn').hover();await page.getByRole('menuitem',{name:'New note'}).click();
  await selectAndScroll(page.locator('.pane.focused .editor'),page.locator('.pane.focused .document-scroll'),'note editor');
  await page.evaluate(()=>splitPane(undefined,'right'));
  await selectAndScroll(page.locator('.pane.focused .editor'),page.locator('.pane.focused .document-scroll'),'split note editor');
  await page.evaluate(()=>closeSplit());
  await page.locator('#new-note-btn').hover();await page.getByRole('menuitem',{name:'New canvas'}).click();
  const canvas=page.locator('.pane.focused .canvas-surface');await canvas.focus();await page.keyboard.press('Enter');
  const card=canvas.locator('.canvas-card-note').first(),inline=card.locator('.canvas-inline-editor');
  if(!await inline.isVisible()){await card.focus();await page.keyboard.press('Enter');}
  await inline.waitFor();await inline.press('Escape');await card.getByRole('button',{name:'Open full text editor'}).click();
  const full=page.locator('.canvas-text-detail .editor');await full.waitFor();
  await selectAndScroll(full,page.locator('.canvas-text-detail .document-scroll'),'canvas editor');
  for(const tag of ['input','textarea']){
   const field=await page.evaluateHandle(tag=>{
    const el=document.createElement(tag);el.value='A long field selection that extends past the visible area';el.style.cssText='position:fixed;top:80px;left:80px;width:120px;z-index:100';document.body.append(el);el.focus();el.setSelectionRange(0,el.value.length);el.scrollLeft=el.scrollWidth;return el;
   },tag);await frames();
   const selected=await field.evaluate(el=>({start:el.selectionStart,end:el.selectionEnd,length:el.value.length,color:getComputedStyle(el,'::selection').backgroundColor,overlays:document.querySelectorAll('.selection-mark').length}));
   assert.equal(selected.start,0);assert.equal(selected.end,selected.length);
   assert.equal(selected.color,'rgb(36, 36, 36)',`${tag}: browser paints the selection`);
   assert.equal(selected.overlays,0,`${tag}: no detached highlights`);
   await field.evaluate(el=>el.remove());
  }
  assert.deepEqual(errors,[]);
  console.log('Selection highlight checks passed.');
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
