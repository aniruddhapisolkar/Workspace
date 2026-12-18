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
  const page=await browser.newPage({timezoneId:'America/Chicago',...options});
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  t.after(async()=>{await page.close();assert.deepEqual(errors,[]);});
  await page.goto(pathToFileURL(resolve(__dirname,'../Workspace.html')).href);
  await page.locator('#new-note-btn').waitFor();
  await page.evaluate(()=>saveNow());
  return page;
}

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
