// Run node macos/scripts/test-note-media.mjs and open the printed URL in a fresh private window.
// The fixture uses a separate origin and replaces the sample note there.
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';

const app = readFileSync(new URL('../app/index.html', import.meta.url), 'utf8');
const startup = 'init().then(checkTaskReminders)';
if (!app.includes(startup)) throw new Error('Workspace startup has changed');
const html = app.replace(startup, () => checkMedia.toString() + '\n\ninit().then(checkMedia)');
const server = createServer((req, res) => {
  if (req.url !== '/') return res.writeHead(404).end();
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(html);
});
server.listen(0, '127.0.0.1', () => console.log('http://127.0.0.1:' + server.address().port + '/'));

async function checkMedia(){
 const output=document.createElement('section');output.style.cssText='position:fixed;bottom:0;left:0;background:black;color:white;z-index:100000;font:14px monospace;padding:12px';document.body.append(output);
 const log=text=>{const d=document.createElement('div');d.textContent=text;output.append(d)};
 const ok=(value,msg)=>{if(!value)throw Error(msg)};
 try{
 const a=activeSourceEditor(),el=a.root;
 const c=document.createElement('canvas');c.width=220;c.height=110;c.getContext('2d').fillRect(0,0,220,110);
 const pic=await assetForFile(new File([await new Promise(r=>c.toBlob(r))],'sample.png',{type:'image/png'}));
 let raw='%PDF-1.4\n',offsets=[];
 for(const part of ['<</Type /Catalog /Pages 2 0 R>>','<</Type /Pages /Count 1 /Kids [3 0 R]>>','<</Type /Page /Parent 2 0 R /MediaBox [0 0 300 150] /Resources <<>>>>']){
 offsets.push(raw.length);raw+=offsets.length+' 0 obj\n'+part+'\nendobj\n';
 }
 raw+='xref\n0 4\n0000000000 65535 f \n'+offsets.map(o=>String(o).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<</Size 4 /Root 1 0 R>>\nstartxref\n'+raw.length+'\n%%EOF';
 const pdf=await assetForFile(new File([raw],'sample.pdf',{type:'application/pdf'}));
 const image='![Photo](cnvx:'+pic.id+')',doc='[Sample](cnvx:'+pdf.id+')';
 const set=src=>a.replace(src,{from:0,to:a.source().length});
 const key=(pos,k)=>{a.setSelection({from:pos,to:pos});const event=new KeyboardEvent('keydown',{key:k,bubbles:true,cancelable:true});el.dispatchEvent(event);return [event.defaultPrevented,a.selection().to]};
 for(const media of [image,doc,image+'\n'+doc,image+' '+image]){
  const src='Above\n'+media+'\nBelow';set(src);
  ok(a.source()===src,'source');
  for(const wrapper of el.querySelectorAll('.md-image-inline')){
   a.setSelection({from:8,to:8});
   ok(!wrapper.isContentEditable&&!wrapper.querySelector('.md-marker').getClientRects().length,'visible markup');
   ok(!el.innerText.includes('cnvx:'),'visible ID');
  }
  const below=src.indexOf('Below');
  for(const [pos,k,expected] of [[below+2,'ArrowUp',2],[2,'ArrowDown',below+2],[below,'ArrowLeft',5],[5,'ArrowRight',below]]){
   const [handled,to]=key(pos,k);
   ok(handled&&to===expected,k+' from '+pos+' got '+to+' expected '+expected+' handled '+handled+' '+el.children[1].outerHTML.slice(0,180));
  }
  ok(a.source()===src,'source changed');
  log('PASS '+(media.includes('\n')?'consecutive':media===doc?'PDF':media===image?'image':'row')+' navigation');
 }
 const src='Above\n'+image+'\nBelow';set(src);
 const item=a.imageItem(el.querySelector('.media'));
 ok(item.raw===image,'drag source');
 a.separateImage({item,width:200,source:src},{from:src.length,to:src.length});
 ok(a.source().indexOf(image)>a.source().indexOf('Below')&&!el.innerText.includes('cnvx:'),'move');
 a.undo(false);ok(a.source()===src,'undo move');
 log('PASS move and undo');
 set('Left '+doc+' Right');const after=5+doc.length;
 a.setSelection({from:after,to:after});
 el.dispatchEvent(new InputEvent('beforeinput',{inputType:'deleteContentBackward',bubbles:true,cancelable:true}));
 ok(a.source()==='Left  Right','delete '+a.source());a.undo(false);ok(a.source()==='Left '+doc+' Right','undo delete');
 log('PASS atomic PDF deletion and undo');
 set(image+'\nBelow');ok(key(a.source().length,'ArrowUp')[1]===a.source().length,'first edge');
 set('Above\n'+doc);ok(key(0,'ArrowDown')[1]===0,'last edge');
 const text='Regular text '.repeat(70);set(text+'\n'+doc+'\nBelow');ok(!key(1,'ArrowDown')[0],'wrapped text');
 set('Above\n'+image+'\n'+doc+'\nBelow');log('PASS note edges and wrapped text');
 log('ALL PASSED');
 }catch(e){log('FAIL '+e.message+' '+e.stack?.slice(0,160))}
}
