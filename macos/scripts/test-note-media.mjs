// Run node macos/scripts/test-note-media.mjs and open the printed URL in a fresh browser profile with persistent storage.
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
 const output=document.createElement('section');output.style.cssText='position:fixed;pointer-events:none;bottom:0;left:0;background:black;color:white;z-index:100000;font:14px monospace;padding:12px';document.body.append(output);
 const log=text=>{const d=document.createElement('div');d.textContent=text;output.append(d)};
 const ok=(value,msg)=>{if(!value)throw Error(msg)};
 try{
 const a=activeSourceEditor(),el=a.root;
 const c=document.createElement('canvas');c.width=220;c.height=110;c.getContext('2d').fillStyle='#'+uid().slice(0,6);c.getContext('2d').fillRect(0,0,220,110);
 const pic=await assetForFile(new File([await new Promise(r=>c.toBlob(r))],'sample.png',{type:'image/png'}));
 let raw='%PDF-1.4\n%'+uid()+'\n',offsets=[];
 for(const part of ['<</Type /Catalog /Pages 2 0 R>>','<</Type /Pages /Count 1 /Kids [3 0 R]>>','<</Type /Page /Parent 2 0 R /MediaBox [0 0 300 150] /Resources <<>>>>']){
 offsets.push(raw.length);raw+=offsets.length+' 0 obj\n'+part+'\nendobj\n';
 }
 raw+='xref\n0 4\n0000000000 65535 f \n'+offsets.map(o=>String(o).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<</Size 4 /Root 1 0 R>>\nstartxref\n'+raw.length+'\n%%EOF';
 const pdf=await assetForFile(new File([raw],'sample.pdf',{type:'application/pdf'}));
 const image='![Photo](cnvx:'+pic.id+')',doc='[Sample](cnvx:'+pdf.id+')';
 const set=src=>{
  for(const asset of [pic,pdf])if(src.includes(asset.id))workspace().assets[asset.id]??=asset;
  a.replace(src,{from:0,to:a.source().length});
 };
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
 for(const [before,at,expected,caret] of [['One\n\nTwo',4,'One\nTwo',3],['One\n\n\nTwo',5,'One\n\nTwo',4],['One\n   ',6,'One',3],['\nTwo',0,'Two',0],['One\n'+image+'\n\nTwo',5+image.length,'One\n'+image+'\nTwo',3]]){
  set(before);const [handled,pos]=key(at,'Backspace');
  ok(handled&&pos===caret&&a.source()===expected,'backspace '+pos+' '+a.source());
  a.undo(false);ok(a.source()===before,'undo line');
 }
 log('PASS empty line Backspace + undo');
 const w=workspace();
 for(const [asset,token] of [[pic,image],[pdf,doc]]){
  const src='One\n'+token+'\nTwo',ref='cnvx:'+asset.id;
  set(src);a.model.imageWidths??={};a.model.imageWidths[ref]=222;
  ok(await saveNow(),"save failed");
  const stored=()=>request(db.transaction('assets').objectStore('assets').get(w.id+':'+asset.id));
  const record=await stored();ok(record,'missing saved fixture');
  const diskData=await request(db.transaction('attachment-blobs').objectStore('attachment-blobs').get(record.contentHash));
  storedAttachmentRecords.add(diskData);
  w.assets[asset.id].data=diskData;
  a.removeMedia(el.querySelector('.media'));
  ok(!w.assets[asset.id]&&a.source()==='One\nTwo'&&!a.model.imageWidths[ref]&&!a.model.html.includes(asset.id),'remove '+asset.name+' '+a.source());
  ok(await saveNow(),"save failed");ok(!await stored(),'asset persisted');
  ok(!await request(db.transaction('attachment-blobs').objectStore('attachment-blobs').get(record.contentHash)),'blob persisted');
  el.dispatchEvent(new KeyboardEvent('keydown',{key:'z',metaKey:asset===pic,ctrlKey:asset===pdf,bubbles:true,cancelable:true}));
  ok(w.assets[asset.id]&&a.source()===src&&a.model.imageWidths[ref]===222&&el.querySelector('.media'),'undo asset');
  ok(await saveNow(),"save failed");ok((await stored())?.contentHash===record.contentHash,'restored bytes');
  a.undo(true);ok(!w.assets[asset.id]&&!a.source().includes(asset.id),'redo');
  a.undo(false);log('PASS '+asset.name+' storage, restore, redo');
 }
 set(image+'\n'+image);a.removeMedia(el.querySelector('.media'));ok(w.assets[pic.id]&&a.source()===image,'duplicate retained');
 log('PASS shared image');
 const other={...pic,id:uid(),name:'second.png'};w.assets[other.id]=other;
 const second='![Second](cnvx:'+other.id+')';
 const ref1='cnvx:'+pic.id,ref2='cnvx:'+other.id;
 a.model.imageAlignments??={};a.model.imageAlignments[ref1]='right';a.model.imageAlignments[ref2]='center';
 a.model.imageWidths[ref1]=242;a.model.imageWidths[ref2]=318;
 set(image+'\n  '+second);
 const wait=ms=>new Promise(r=>setTimeout(r,ms));
 await wait(450);
 const pointer=(node,type,x,y)=>node.dispatchEvent(new PointerEvent(type,{pointerId:8,pointerType:'mouse',isPrimary:true,button:0,buttons:type==='pointerup'?0:1,bubbles:true,cancelable:true,clientX:x,clientY:y}));
 const [m1,m2]=el.querySelectorAll('.media');
 const r1=m1.getBoundingClientRect(),r2=m2.getBoundingClientRect();
 const x=r1.left+8,y=r1.top+r1.height/2;
 pointer(m2,'pointerdown',r2.left+30,r2.top+20);
 pointer(window,'pointermove',x,y);await new Promise(requestAnimationFrame);
 const bar=document.querySelector('.image-drop-line');
 ok(bar&&bar.offsetWidth===4&&getComputedStyle(bar).boxShadow==='none','divider '+JSON.stringify([x,y,r1.height,r2.top,bar?.offsetWidth]));
 ok(m1.getBoundingClientRect().width===r1.width&&m2.getBoundingClientRect().top===r2.top,'movement before release');
 pointer(window,'pointerup',x,y);await wait(320);
 ok(a.source()===second+' '+image&&el.querySelector('.image-row'),'join '+a.source());
 const checkResize=async()=>{
  const row=el.querySelector('.image-row'),bar=row.querySelector('.column-divider'),rect=bar.getBoundingClientRect();
  const widths=()=>[...el.querySelectorAll('.media')].map(m=>m.getBoundingClientRect().width);
  const original=widths(),x=rect.left+6,y=rect.top+15;
  pointer(bar,'pointerdown',x,y);pointer(bar,'pointermove',x+50,y);
  const now=widths();
  ok(Math.abs(now[0]-original[0]-50)<2&&Math.abs(now[1]-original[1]+50)<2,'divider '+original+' -> '+now);
  pointer(bar,'pointercancel',x+50,y);await wait(200);
  ok(Math.abs(widths()[0]-original[0])<2,'divider cancel');
  const handle=el.querySelector('.column-divider');
  pointer(handle,'pointerdown',x,y);pointer(handle,'pointermove',x-40,y);pointer(handle,'pointerup',x-40,y);await wait(250);
  ok(Math.abs(widths()[0]-original[0]+40)<2,'divider commit '+widths());
  a.undo(false);await wait(250);ok(Math.abs(widths()[0]-original[0])<2,'divider undo');
  log('PASS pair resize '+[...el.querySelectorAll('.media')].map(m=>m.dataset.kind).join('/'));
 };
 await checkResize();
 const row=el.querySelector('.image-row'),box=row.getBoundingClientRect(),first=row.querySelector('.media'),r=first.getBoundingClientRect();
 pointer(first,'pointerdown',r.left+20,r.top+20);pointer(window,'pointermove',r.left+40,box.bottom-3);await new Promise(requestAnimationFrame);
 ok(document.querySelector('.image-drop-line')?.offsetHeight===4,'horizontal divider');
 pointer(window,'pointerup',r.left+40,box.bottom-3);await wait(300);
 ok(a.source()===image+'\n  '+second,'separate '+a.source());
 const checkSizes=()=>{
  const [one,two]=el.querySelectorAll('.media');
  ok(a.model.imageWidths[ref1]===242&&a.model.imageWidths[ref2]===318,'remember both standalone widths '+JSON.stringify(a.model.imageWidths));
  ok(one.dataset.align==='right'&&two.dataset.align==='center','original alignments');
  ok(Math.abs(one.getBoundingClientRect().left-r1.left)<1&&Math.abs(two.getBoundingClientRect().left-r2.left)<1,'original horizontal positions');
  ok(Math.abs(one.getBoundingClientRect().width-r1.width)<1&&Math.abs(two.getBoundingClientRect().width-r2.width)<1,'restore rendered widths');
 };
 checkSizes();
 a.undo(false);ok(a.source()===second+' '+image,'undo split');
 a.undo(true);checkSizes();a.undo(false);
 log('PASS distinct standalone sizes and split redo');
 log('PASS stationary drag, column join, split and undo');
 a.equalImages(el.querySelector('.image-row'));
 const layout=JSON.stringify(a.model.imageRows),widths=JSON.stringify(a.model.imageWidths);
 const checkSurvivor=()=>{
  const m=el.querySelector('.media');
  ok(+m.dataset.width===242&&m.dataset.align==='right'&&a.model.imageWidths[ref1]===242,'survivor size and alignment '+m.dataset.width+' '+m.dataset.align);
 };
 a.removeMedia(el.querySelector('.image-row .media'));
 ok(!w.assets[other.id]&&a.source()===image,'remove column');
 checkSurvivor();
 el.dispatchEvent(new KeyboardEvent('keydown',{key:'z',metaKey:true,bubbles:true,cancelable:true}));
 ok(JSON.stringify(a.model.imageWidths)===widths,'undo restores both column widths');
 ok(w.assets[other.id]&&a.source()===second+' '+image&&JSON.stringify(a.model.imageRows)===layout,'restore column position');
 log('PASS column deletion and exact layout restore');
 a.undo(true);checkSurvivor();a.undo(false);
 const pos=a.source().length;
 a.setSelection({from:pos,to:pos});
 el.dispatchEvent(new InputEvent('beforeinput',{inputType:'deleteContentBackward',bubbles:true,cancelable:true}));
 ok(a.source()==='  '+second&&+el.querySelector('.media').dataset.width===318&&el.querySelector('.media').dataset.align==='center','keyboard removal of right column '+a.source());
 a.undo(false);
 ok(a.source()===second+' '+image&&JSON.stringify(a.model.imageRows)===layout,'keyboard undo');
 a.alignRowImage(el.querySelector('.image-row .media'),'left');
 ok(a.model.imageAlignments[ref2]==='left'&&a.model.imageAlignments[ref1]==='right','explicit alignment');
 a.undo(false);
 ok(a.model.imageAlignments[ref2]==='center'&&JSON.stringify(a.model.imageRows)===layout,'undo explicit alignment');
 log('PASS deletion from either side, redo and explicit alignment');
 const pdfRef='cnvx:'+pdf.id;
 a.model.imageWidths[pdfRef]=300;a.model.imageAlignments[pdfRef]='right';
 a.model.pdfEmbeds??={};a.model.pdfEmbeds[pdfRef]={page:1,zoom:1.5,rotation:0};
 const prose='  Indented text',mixed=prose+'\n  '+doc+'\n  '+image+'\nEnd';
 set(mixed);
 const pdfBox=()=>el.querySelector('.media[data-kind=pdf]').getBoundingClientRect().left;
 const left=pdfBox(),img=el.querySelector('.media[data-kind=image]'),item2=a.imageItem(img);
 a.separateImage({item:item2,width:img.offsetWidth,source:mixed},{from:0,to:0});
 ok(a.source()==='  '+image+'\n'+prose+'\n  '+doc+'\nEnd','indent and spacing '+a.source());
 ok(a.model.imageAlignments[ref1]==='right'&&el.querySelector('.media[data-kind=pdf]').dataset.align==='right'&&Math.abs(pdfBox()-left)<1,'text and PDF alignment');
 a.undo(false);ok(a.source()===mixed,'undo across PDF');
 log('PASS move across indented text and PDF');
 const pdfNode=el.querySelector('.media[data-kind=pdf]'),stage=pdfNode.querySelector('.pdf-stage');
 const page=stage.querySelector('canvas');
 for(let i=0;i<100&&stage.querySelector('.pdf-error:not([hidden])');i++)await wait(40);
 ok(!stage.querySelector('.pdf-error:not([hidden])'),'PDF render '+stage.textContent);
 stage.scrollLeft=38;
 ok(stage.scrollLeft>0&&+pdfNode.dataset.zoom===1.5,'zoomed viewport');
 const view=()=>[pdfNode.dataset.width,pdfNode.dataset.align,pdfNode.dataset.page,pdfNode.dataset.zoom,pdfNode.dataset.rotation,stage.scrollTop,stage.scrollLeft].join('/');
 const original=view(),pdfRect=pdfNode.getBoundingClientRect(),pageRect=page.getBoundingClientRect();
 const sx=pdfRect.left+60,sy=pageRect.top+25,top=el.firstElementChild.getBoundingClientRect(),dx=top.left+40,dy=top.top+3;
 const startDrag=node=>{pointer(node,'pointerdown',sx,sy);pointer(window,'pointermove',dx,dy);};
 for(const control of [pdfNode.querySelector('.pdf-toolbar button'),pdfNode.querySelector('.resize-handle')]){
  pointer(control,'pointerdown',sx,sy);
  pointer(window,'pointermove',dx,dy);await wait(45);
  ok(!document.querySelector('.pdf-drag-preview'),'control started a drag');
  pointer(window,'pointercancel',dx,dy);
 }
 startDrag(page);await new Promise(requestAnimationFrame);
 ok(document.querySelector('.pdf-drag-preview canvas')&&document.querySelector('.image-drop-line')?.offsetHeight===4,'PDF preview and divider '+JSON.stringify([sx,sy,dx,dy]));
 el.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
 ok(a.source()===mixed&&!document.querySelector('.pdf-drag-preview'),'cancel PDF move');
 const idle=[];
 for(let j=0;j<31;j++)idle.push(await new Promise(requestAnimationFrame));
 startDrag(page);await new Promise(requestAnimationFrame);
 const preview=document.querySelector('.pdf-drag-preview');
 const times=[],costs=[];
 for(let j=0;j<60;j++){
  const prior=preview.style.transform,now=performance.now();
  pointer(window,'pointermove',dx+(j+1)*3,dy);
  costs.push(performance.now()-now);
  ok(preview.style.transform!==prior,'pointer preview lagged');
  times.push(await new Promise(requestAnimationFrame));
  ok(document.querySelector('.pdf-drag-preview')===preview&&pdfNode.getBoundingClientRect().top===pdfRect.top&&a.source()===mixed,'unstable PDF drag');
 }
 pointer(window,'pointerup',dx,dy);await wait(250);
 const moved='  '+doc+'\n'+prose+'\n  '+image+'\nEnd';
 ok(a.source()===moved,'PDF drop '+a.source());
 const checkViewer=()=>{
  ok(el.querySelector('.media[data-kind=pdf]')===pdfNode&&stage.querySelector('canvas')===page&&view()===original,'viewer was reset '+view()+' versus '+original);
  const box=pdfNode.getBoundingClientRect();
  ok(Math.abs(box.left-pdfRect.left)<1&&Math.abs(box.width-pdfRect.width)<1,'PDF dimensions or alignment changed');
 };
 checkViewer();
 a.undo(false);ok(a.source()===mixed,'undo PDF move');checkViewer();
 a.undo(true);ok(a.source()===moved,'redo PDF move');checkViewer();
 const scrollArea=el.closest(".document-scroll"),edge=scrollArea.getBoundingClientRect().bottom;
 pointer(pdfNode.querySelector('figcaption'),'pointerdown',sx,pdfNode.getBoundingClientRect().bottom-3);
 pointer(window,'pointermove',dx,edge-1);
 for(let i=0;i<50&&el.lastElementChild.getBoundingClientRect().bottom>edge-4;i++)await new Promise(requestAnimationFrame);
 const end=el.lastElementChild.getBoundingClientRect();
 ok(end.bottom<edge,'edge scrolling '+end.bottom+' / '+edge);
 pointer(window,'pointermove',dx,end.bottom-2);await new Promise(requestAnimationFrame);
 pointer(window,'pointerup',dx,end.bottom-2);await wait(260);
 ok(a.source()===prose+'\n  '+image+'\nEnd\n  '+doc,'PDF move to end '+JSON.stringify([end.bottom,document.elementFromPoint(dx,end.bottom-2)?.className,a.source()]));
 checkViewer();
 ok(await saveNow(),'save PDF move');
 const intervals=times.slice(1).map((time,i)=>time-times[i]).sort((a,b)=>a-b);
 const idleMedian=idle.slice(1).map((time,i)=>time-idle[i]).sort((a,b)=>a-b)[15];
 log('PASS idle median '+idleMedian.toFixed(1)+' ms, pointer p95 '+costs.sort((a,b)=>a-b)[56].toFixed(2)+' ms');
 log('PASS 60 drag frames, median '+intervals[29].toFixed(1)+' ms, p95 '+intervals[56].toFixed(1)+' ms');
 log('PASS PDF drag, preview reuse, controls, cancel, live viewer, alignment and undo/redo');
 const secondPdf={...pdf,id:uid(),name:'other.pdf'},pdf2='[Other](cnvx:'+secondPdf.id+')';
 const pdf2Ref='cnvx:'+secondPdf.id;
 const dragTo=async(media,x,y)=>{
  const start=media.querySelector('.pdf-stage')||media,rect=start.getBoundingClientRect();
  pointer(start,'pointerdown',rect.left+24,rect.top+24);
  pointer(window,'pointermove',x,y);await new Promise(requestAnimationFrame);
  const indicator=document.querySelector('.image-drop-line'),axis=indicator?.dataset.axis;
  ok(indicator&&getComputedStyle(indicator).boxShadow==='none','missing divider at '+x+' '+y);
  pointer(window,'pointerup',x,y);await wait(330);
  return axis;
 };
 for(const [firstToken,secondToken,firstRef,secondRef] of [[image,doc,ref1,pdfRef],[doc,image,pdfRef,ref1],[doc,pdf2,pdfRef,pdf2Ref]]){
  const src=firstToken+'\n'+secondToken;
  w.assets[secondPdf.id]??=secondPdf;
  a.model.imageWidths[firstRef]=260;a.model.imageWidths[secondRef]=310;
  a.model.imageAlignments[firstRef]='center';a.model.imageAlignments[secondRef]='right';
  a.model.pdfEmbeds[pdfRef]={page:1,zoom:1,rotation:0};
  set(src);scrollArea.scrollTop=0;await wait(450);
  const [leftNode,rightNode]=el.querySelectorAll('.media'),r=leftNode.getBoundingClientRect();
  const verifyStandalone=()=>{
   const [l,r]=el.querySelectorAll('.media');
   ok(a.source()===src&&!el.querySelector('.image-row'),'separate mixed '+a.source());
   ok(+l.dataset.width===260&&+r.dataset.width===310&&l.dataset.align==='center'&&r.dataset.align==='right','standalone widths and alignments '+[l.dataset.width,r.dataset.width,l.dataset.align,r.dataset.align]);
  };
  verifyStandalone();
  ok(await dragTo(rightNode,r.right-8,r.top+r.height/2)==='y','vertical PDF divider');
  const joined=firstToken+' '+secondToken;
  const verifyJoined=()=>{
   const row=el.querySelector('.image-row'),cells=row?.querySelectorAll('.media');
   ok(a.source()===joined&&cells?.length===2,'join PDF '+a.source());
   const [l,r]=Array.from(cells,m=>m.getBoundingClientRect());
   ok(Math.abs(l.width-r.width)<2&&r.left>l.right&&Math.abs(l.top-r.top)<1,'column geometry '+JSON.stringify([l.left,l.top,l.width,r.left,r.top,r.width]));
  };
  verifyJoined();await checkResize();
  ok(await saveNow()&&a.model.html.includes('image-row-export'),'save mixed row '+a.model.html.slice(0,90));
  const row=el.querySelector('.image-row'),bounds=row.getBoundingClientRect();
  ok(await dragTo(row.querySelectorAll('.media')[1],bounds.left+32,bounds.bottom-2)==='x','horizontal PDF divider');
  verifyStandalone();a.undo(false);await wait(350);verifyJoined();a.undo(true);await wait(350);verifyStandalone();a.undo(false);
  a.removeMedia(el.querySelectorAll('.media')[1]);
  ok(a.source()===firstToken&&+el.querySelector('.media').dataset.width===260&&el.querySelector('.media').dataset.align==='center','survivor layout');
  a.undo(false);await wait(350);verifyJoined();
  log('PASS '+[...el.querySelectorAll('.media')].map(m=>m.dataset.kind).join(' + ')+' drag, save, split, delete, undo');
 }
 const hoverCheck=async button=>{
  const menu=document.querySelector('#menu');
  ok(button.hasAttribute('data-pane-hover-menu'),'Align trigger');
  // Synthetic pointer events do not set the browser's CSS :hover state.
  const simulate=(node,state)=>{
   if(state)node.matches=selector=>selector===':hover'||Element.prototype.matches.call(node,selector);
   else node.matches=selector=>selector!==':hover'&&Element.prototype.matches.call(node,selector);
  };
  const move=(node,type,relatedTarget=null)=>node.dispatchEvent(new PointerEvent(type,{pointerType:'mouse',bubbles:type!=='pointerenter',relatedTarget}));
  try{
   simulate(button,true);simulate(menu,false);move(button,'pointerover');await wait(hoverWidgetOpenDelay-100);
   ok(menu.hidden,'opened too soon');await wait(200);
   ok(!menu.hidden&&currentMenuButton===button&&button.getAttribute('aria-expanded')==='true','hover open');
   simulate(button,false);move(button,'pointerout');await wait(60);
   simulate(menu,true);move(menu,'pointerenter');await wait(hoverWidgetCloseDelay+240);
   ok(!menu.hidden,'crossing gap');
   simulate(menu,false);move(menu,'pointerout');await wait(60);
   simulate(button,true);move(button,'pointerover');await wait(hoverWidgetCloseDelay+240);
   ok(!menu.hidden,'return to button');
   simulate(button,false);move(button,'pointerout');await wait(hoverWidgetCloseDelay+300);
   ok(menu.hidden&&button.getAttribute('aria-expanded')==='false','hover close');
  }finally{delete menu.matches;delete button.matches;}
 };
 await hoverCheck(el.querySelector('[data-media-action=align]'));
 set(image);await wait(150);
 await hoverCheck(el.querySelector('[data-media-action=align]'));
 log('PASS PDF and image Align hover open, gap, hold and close');
 const transfer=new DataTransfer();
 transfer.items.add(new File([raw],'Drop.pdf',{type:'application/pdf'}));
 const target=el.querySelector('.media'),box2=target.getBoundingClientRect();
 for(const type of ['dragover','drop']){
  const event=new Event(type,{bubbles:true,cancelable:true});
  Object.assign(event,{dataTransfer:transfer,clientX:box2.right-4,clientY:box2.top+box2.height/2});
  target.dispatchEvent(event);
 }
 for(let n=0;n<50&&!el.querySelector('.image-row');n++)await wait(40);
 ok(el.querySelector('.image-row .media[data-kind=pdf]'),'file drop into image row');
 const added=el.querySelector('.image-row .media[data-kind=pdf]');
 ok(a.alignRowImage(added,'right'),'PDF explicit alignment');
 ok(!el.querySelector('.image-row')&&added.dataset.align==='right'&&+added.dataset.width===650,'new PDF separate and align');
 a.undo(false);ok(el.querySelector('.image-row .media[data-kind=pdf]'),'undo PDF alignment');
 log('PASS external PDF file drop and explicit alignment');
 const board=newCanvas();
 const card={type:'text',id:uid(),text:'Sample **body**',x:0,y:0,width:320,height:240};
 const graphic={type:'image',id:uid(),asset:pic.id,x:400,y:0,width:230};
 const paper={type:'pdf',id:uid(),asset:pdf.id,x:700,y:0,width:260};
 w.assets[pic.id]=pic;w.assets[pdf.id]=pdf;
 board.canvas.items.push(card,graphic,paper);
 await wait(200);
 const v=paneViews.get(pane());v.refreshCanvas();await wait(120);
 const menuText=fn=>{
  fn(v.el.querySelector('.pane-view-trigger'),currentPane,{focus:false});
  const labels=$('#menu').textContent;closeMenu();return labels;
 };
 const exportItems=[card,graphic,paper];
 exportCanvasSelectionDialog(w,board,exportItems);
 ok($('#canvas-note-format')?.options.length===3,'format picker');
 $('#dialog').close();
 for(const type of ['md','note','txt']){
  const files=await unzip(await exportCanvasSelectionZip(snapshotCanvasSelection(w,board,exportItems,{}),type));
  ok(files.length===3&&files.some(f=>f.name.endsWith('.'+type))&&files.some(f=>f.name.endsWith('.png'))&&files.some(f=>f.name.endsWith('.pdf')),'export '+type+' '+files.map(f=>f.name));
 }
 log('PASS three Canvas ZIP formats');
 v.el.querySelector('.canvas-text-full').click();
 ok(menuText(paneMenu).includes('Write')&&menuText(documentMenu).includes('Export note'),'card menus');
 setPaneViewMode('read');ok(v.canvasDetail.engine.isReadOnly(),'read');setPaneViewMode('write');
 v.canvasDetail.close();
 for(const item of [graphic,paper]){
  openCanvasAttachment(w.assets[item.asset],item.type,v,item.id,v.el);
  ok(menuText(paneMenu).includes('Standard')&&menuText(documentMenu).includes(item.type==='pdf'?'Export file':'Export image'),'viewer '+item.type);
  v.embeddedViewer.close();
 }
 ok(menuText(documentMenu).includes('Export canvas'),'canvas menu restored');
 log('PASS Canvas note, image and PDF menu switching');
 const beforeCount=w.notes.length;
 await importFiles([new File(['<h1>Bad</h1>'],'Blocked.html',{type:'text/html'})]);
 ok(w.notes.length===beforeCount,'HTML blocked');
 const dropped=new DataTransfer();
 dropped.items.add(new File(['Imported'],'Dropped.txt',{type:'text/plain'}));
 dropped.items.add(new File(['# Imported'],'Dropped.md',{type:'text/markdown'}));
 dropped.items.add(new File([JSON.stringify(await portableNote({...board,title:"Imported Board"}))],'Board.cnvs'));
 dropped.items.add(new File([JSON.stringify(await portableNote(canvasExportNote(card)))],'Card.note'));
 dropped.items.add(new File([raw],'Paper.pdf',{type:'application/pdf'}));
 dropped.items.add(new File([await new Promise(r=>c.toBlob(r))],'Photo.png',{type:'image/png'}));
 const dropEvent=new Event('drop',{bubbles:true,cancelable:true});
 Object.assign(dropEvent,{dataTransfer:dropped});
 document.body.dispatchEvent(dropEvent);
 for(let i=0;i<120&&w.notes.length<beforeCount+6;i++)await wait(50);
 ok(w.notes.length===beforeCount+6,'drop count '+(w.notes.length-beforeCount));
 log('PASS six file drops and HTML blocked');
 log('ALL PASSED');
 }catch(e){log('FAIL '+e.message+' '+e.stack?.slice(0,160))}
}
