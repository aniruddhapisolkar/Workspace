// Run with Playwright installed: node tests/preservation.browser.cjs
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const {pathToFileURL}=require('node:url');
const path=require('node:path');

(async()=>{
 const browser=await chromium.launch(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{});
 try{
  const page=await browser.newPage({reducedMotion:'reduce'});
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.goto(pathToFileURL(process.env.WORKSPACE_FILE||path.resolve(__dirname,'../Workspace.html')).href);
  await page.waitForFunction(()=>typeof storeState!=='undefined'&&!!storeState?.workspaces?.length);
  for(const format of ['wrkspce','cnvs','cnvx']){
   const result=await page.evaluate(async format=>{
    const canvas={notes:[{id:'old',title:'Legacy '+format,text:'Preserved body'}]};
    const payload=format==='wrkspce'?{format,canvases:[canvas]}:{format,canvas};
    await importFiles([new File([JSON.stringify(payload)],'Legacy.'+format)]);
    const note=workspace().notes[0];
    return [note.title,note.source];
   },format);
   assert.deepEqual(result,['Legacy '+format,'Preserved body']);
  }
  const archive=await page.evaluate(()=>{
   const note=workspace().notes[0];
   toggleFavorite('note',note.id);
   moveArchiveItems([note.id],[],true);
   const archived=inArchive(note.folder);
   moveArchiveItems([note.id],[],false);
   return [archived,!inArchive(note.folder),!note.deleted,favoriteItems().some(item=>item.id===note.id)];
  });
  assert.deepEqual(archive,[true,true,true,true]);
  await page.evaluate(()=>{
   const w=workspace();
   w.passwordVault={version:1,iterations:600000,salt:'opaque',iv:'opaque',data:'legacy'};
   downloadBlob=(_,blob)=>{window.exported=blob;};
  });
  for(const include of [false,true]){
   await page.evaluate(async include=>{
    const w=workspace();
    if(include)delete w.passwordVault;
    w.passwordManager={version:1,folders:[],entries:[{id:'example',name:'Fixture',password:'fixture-secret'}]};
    window.exported=null;
    await exportWorkspace();
   },include);
   const checkbox=page.locator('#include-passwords');
   assert.equal(await checkbox.isChecked(),false);
   if(include){
    await checkbox.check();
    await page.locator('#password-export-warning').waitFor();
    await page.locator('#export-password').fill('test passphrase');
    await page.locator('#export-password-confirm').fill('test passphrase');
    assert.equal(await page.locator('#password-export-warning').isVisible(),false);
   }
   await page.locator('#dialog button[type=submit]').click();
   await page.waitForFunction(()=>!!window.exported);
   const result=await page.evaluate(async include=>{
    const blob=window.exported;
    const gzip=new Uint8Array(await blob.slice(0,2).arrayBuffer())[0]===31;
    const text=await (gzip?new Response(blob.stream().pipeThrough(new DecompressionStream('gzip'))):blob).text();
    const raw=JSON.parse(text);
    const data=include?await decryptPortable(raw,'test passphrase'):raw;
    const restored=importPortableWorkspace(await unpackPortableAttachments(data));
    return {format:raw.format,plain:text.includes('fixture-secret'),vault:restored.passwordVault?.data,
     included:Object.hasOwn(data.workspace,'passwordManager'),password:restored.passwordManager?.entries[0]?.password,
     title:restored.notes[0].title};
   },include);
   assert.equal(result.title,'Legacy cnvx');
   assert.equal(result.included,include);
   assert.equal(result.plain,false);
   assert.equal(result.password,include?'fixture-secret':undefined);
   assert.equal(result.format,include?'workspace-encrypted':'workspace-notes');
   if(!include)assert.equal(result.vault,'legacy');
  }
  assert.deepEqual(errors,[]);
  console.log('Legacy imports, archive, favourites and workspace export round trips passed.');
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
