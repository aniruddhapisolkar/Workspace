// Run with: node tests/pdf-toolbar.browser.cjs
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const {pathToFileURL}=require('node:url');
const path=require('node:path');
function samplePdf(){
 const objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R 4 0 R 5 0 R 6 0 R] /Count 4 >>',...Array.from({length:4},()=> '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 400] /Resources << >> >>')];
 let pdf='%PDF-1.4\n',offsets=[0];for(let i=0;i<objects.length;i++){offsets.push(Buffer.byteLength(pdf));pdf+=`${i+1} 0 obj\n${objects[i]}\nendobj\n`;}
 const xref=Buffer.byteLength(pdf);pdf+=`xref\n0 ${objects.length+1}\n0000000000 65535 f \n`+offsets.slice(1).map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')+`trailer\n<< /Size ${objects.length+1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;return Buffer.from(pdf).toString('base64');
}
(async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{})});
 const page=await browser.newPage({viewport:{width:1400,height:800},reducedMotion:'no-preference'}),errors=[];page.on('pageerror',e=>errors.push(e.message));
 try{
  await page.goto(pathToFileURL(process.env.WORKSPACE_FILE||path.resolve(__dirname,'../Workspace.html')).href);
  await page.evaluate(encoded=>{const bytes=Uint8Array.from(atob(encoded),x=>x.charCodeAt(0)),w=workspace(),id=uid(),asset={id,name:'Test.pdf',mime:'application/pdf',data:new Blob([bytes],{type:'application/pdf'}),size:bytes.length};w.assets[id]=asset;const note=createMediaFile(asset,null);openNote(note.id);changed(note);},samplePdf());
  const viewer=page.locator('.pane.focused .pdf-reader'),button=viewer.locator('[data-viewer=numbering]');await button.waitFor();await page.waitForFunction(()=>{const b=document.querySelector('.pane.focused [data-viewer=numbering]');return b&&!b.disabled;});
  await button.click();const panel=page.getByRole('dialog',{name:'PDF page numbering'});await panel.waitFor();
  await page.waitForFunction(()=>{const el=document.querySelector('.pdf-numbering-menu');return el&&!el.classList.contains('pane-menu-entering');});
  const animation=await panel.evaluate(el=>({transition:getComputedStyle(el).transitionDuration,position:getComputedStyle(el).position}));
  assert.equal(animation.position,'fixed');assert.ok(animation.transition.includes('0.14s'), 'dropdown uses the sidebar reveal timing');
  assert.equal(await button.getAttribute('aria-expanded'),'true');assert.equal(await page.locator('#dialog').evaluate(el=>el.open),false,'page numbering is not a modal');
  const input=panel.locator('input[name=start]');assert.equal(await input.evaluate(el=>el===document.activeElement),true);
  await input.fill('2');await panel.getByRole('button',{name:'Save'}).click();await page.waitForFunction(()=>document.querySelector('.pane.focused [data-viewer=numbering]').getAttribute('aria-expanded')==='false');
  assert.equal(await viewer.locator('.file-page-input').inputValue(),'#1','custom numbering is applied');
  await button.click();await panel.waitFor();assert.equal(await input.inputValue(),'2');
  await panel.getByRole('button',{name:'Use automatic'}).click();await page.waitForFunction(()=>document.querySelector('.pane.focused [data-viewer=numbering]').getAttribute('aria-expanded')==='false');
  assert.equal(await viewer.locator('.file-page-input').inputValue(),'1','automatic numbering is restored');
  await button.click();await panel.waitFor();await input.press('Escape');await page.waitForFunction(()=>document.querySelector('.pane.focused [data-viewer=numbering]').getAttribute('aria-expanded')==='false');assert.equal(await button.evaluate(el=>el===document.activeElement),true);
  await button.click();await panel.waitFor();await button.click();await page.waitForFunction(()=>document.querySelector('.pane.focused [data-viewer=numbering]').getAttribute('aria-expanded')==='false');
  await button.click();await panel.waitFor();await page.locator('.pane.focused .file-stage').click({position:{x:20,y:20}});await page.waitForFunction(()=>document.querySelector('.pane.focused [data-viewer=numbering]').getAttribute('aria-expanded')==='false');
  await viewer.locator('.file-page-input').fill('2');await viewer.locator('.file-page-input').press('Enter');
  for(const action of ['prev','next','out','in','export-pages','bookmarks']){
   const control=viewer.locator(`[data-viewer=${action}]`);assert.ok(await control.getAttribute('aria-label'),`${action} keeps its accessible name`);
   assert.equal(await control.getAttribute('title'),null,`${action} has no native tooltip`);await control.hover();await page.waitForTimeout(150);
   assert.equal(await page.locator('.workspace-tooltip').evaluate(el=>el.hidden),true,`${action} has no custom tooltip`);
  }
  await viewer.locator('[data-viewer=thumbnails]').click();const thumb=viewer.locator('.pdf-thumbnail').first();await thumb.waitFor();await thumb.click({modifiers:['Meta']});
  const exportButton=viewer.locator('[data-viewer=export-pages]');assert.match(await exportButton.getAttribute('aria-label'),/^Export pages/);
  assert.equal(await exportButton.getAttribute('title'),null,'selection changes do not restore the Export tooltip');await exportButton.hover();await page.waitForTimeout(150);
  assert.equal(await page.locator('.workspace-tooltip').evaluate(el=>el.hidden),true);
  await viewer.locator('[data-viewer=bookmark]').click();
  const bookmarks=viewer.locator('[data-viewer=bookmarks]');assert.match(await bookmarks.getAttribute('aria-label'),/1/);
  assert.equal(await bookmarks.getAttribute('title'),null,'bookmark changes do not restore the chevron tooltip');
  await bookmarks.hover();await page.waitForTimeout(150);assert.equal(await page.locator('.workspace-tooltip').evaluate(el=>el.hidden),true);
  const graphics=await viewer.evaluate(root=>Object.fromEntries(['facing','scroll','thumbnails','compare'].map(action=>[action,root.querySelector(`[data-viewer=${action}] svg`).innerHTML])));
  assert.equal(new Set(Object.values(graphics)).size,4,'view controls use distinct icons');
  assert.equal(await viewer.locator('[data-viewer=thumbnails]').getAttribute('aria-pressed'),'true');
  await viewer.locator('[data-viewer=scroll]').click();assert.equal(await viewer.locator('[data-viewer=scroll]').getAttribute('aria-pressed'),'true');
  await viewer.locator('[data-viewer=facing]').click();assert.equal(await viewer.locator('[data-viewer=facing]').getAttribute('aria-pressed'),'true');
  const controlsMenu=page.locator('.pane.focused [data-action=note-menu]');await controlsMenu.click();
  const menu=page.locator('#menu');await menu.waitFor();assert.equal(await menu.getByRole('menuitem',{name:'Archive',exact:true}).count(),0,'PDF viewer menu omits Archive');
  const archiveElsewhere=await page.evaluate(()=>{const n=activeNote();return {sidebar:fileActionItems(n,[n.id],'sidebar').some(item=>item.text==='Archive'),image:fileActionItems({id:'image-test',type:'image',asset:'image-asset',folder:null},['image-test'],'sidebar').some(item=>item.text==='Archive')};});
  assert.deepEqual(archiveElsewhere,{sidebar:true,image:true},'other file menus retain Archive');
  await page.keyboard.press('Escape');await page.emulateMedia({reducedMotion:'reduce'});await button.click();await panel.waitFor();
  assert.equal(await panel.evaluate(el=>getComputedStyle(el).transitionDuration),'0s','reduced motion disables the dropdown animation');
  await input.fill('5');await panel.getByRole('button',{name:'Save'}).click();assert.equal(await panel.isVisible(),true,'out-of-range numbering is not saved');
  await input.press('Escape');assert.equal(await panel.isHidden(),true,'reduced-motion close is immediate');
  assert.equal(await viewer.getAttribute('role'),'tabpanel');
  for(const mode of ['facing','scroll']){
   const toggle=viewer.locator('[data-viewer='+mode+']');
   const pressed=await toggle.getAttribute('aria-pressed');
   await toggle.click();
   assert.equal(await toggle.getAttribute('aria-pressed'),String(pressed!=='true'),mode);
   await toggle.click();
   assert.equal(await toggle.getAttribute('aria-pressed'),pressed,mode);
  }
  const rotate=viewer.locator('[data-viewer=rotate]');
  await rotate.click();
  assert.match(await rotate.getAttribute('aria-label'),/90°/);
  await exportButton.click();
  await page.locator('#pdf-export-range').waitFor();
  await page.keyboard.press('Escape');
  assert.deepEqual(errors,[]);console.log('PDF toolbar checks passed.');
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
