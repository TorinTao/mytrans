/* Browser integration with real arXiv PDFs. --real uses the ignored test key.
 * API calls go through the production background.js, not a separate client.
 */
const fs=require('fs'),path=require('path'),os=require('os'),http=require('http'),vm=require('vm');
const {spawn}=require('child_process');
const assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'), real=process.argv.includes('--real');
const extension=process.argv.includes('--extension');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const calls=[], errors=[];
let failNext=false, delayNext=false, longSelection=false;
const sandbox={fetch,AbortController,setTimeout,clearTimeout,console,chrome:{
 storage:{local:{get:(defaults,cb)=>cb({...defaults,apiKey:real?(process.env.DEEPSEEK_API_KEY||fs.readFileSync(path.join(root,'.test-key.txt'),'utf8')).trim():'mock'})}},
 runtime:{onMessage:{addListener(){}},onInstalled:{addListener(){}}}
}};
vm.createContext(sandbox);sandbox.importScripts=file=>vm.runInContext(fs.readFileSync(path.join(root,file),'utf8'),sandbox);
vm.runInContext(fs.readFileSync(path.join(root,'background.js'),'utf8'),sandbox);
const STUB=`window.chrome={runtime:{lastError:null,sendMessage:(msg,cb)=>fetch('/api/chat',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(msg)}).then(r=>r.json()).then(cb).catch(e=>cb({ok:false,error:e.message}))},storage:{local:{get:async defaults=>({...defaults,apiKey:'configured-for-test',autoTranslateOnOpen:false})}}};`;
function cdp(url) {
 return new Promise((resolve,reject)=>{
  const ws=new WebSocket(url),pending=new Map();let id=0;
  ws.onopen=()=>resolve({send(method,params={}){return new Promise((res,rej)=>{const n=++id;pending.set(n,{res,rej});ws.send(JSON.stringify({id:n,method,params}));});},close(){ws.close();}});
  ws.onerror=reject;
  ws.onmessage=event=>{const msg=JSON.parse(event.data);if(msg.method==='Runtime.exceptionThrown') errors.push(msg.params.exceptionDetails.text+': '+(msg.params.exceptionDetails.exception?.description||''));if(pending.has(msg.id)){const p=pending.get(msg.id);pending.delete(msg.id);msg.error?p.rej(new Error(msg.error.message)):p.res(msg.result);}};
 });
}
async function evaluate(page,expression) {
 const r=await page.send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});
 if(r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);
 return r.result?.value;
}
async function until(page,expression,timeout=20000) {
 const start=Date.now();while(Date.now()-start<timeout){if(await evaluate(page,expression))return;await sleep(150);}throw new Error('Timeout: '+expression+'; '+await evaluate(page,'document.querySelector("#status")?.textContent'));
}
async function main(){
 const server=http.createServer(async(req,res)=>{
  if(req.url==='/api/chat' || req.url==='/api/chat/completions') {
   let body='';for await(const chunk of req)body+=chunk;
   try {
    const msg=JSON.parse(body),payload=JSON.parse(msg.messages.at(-1).content);
    calls.push({task:payload.task,blocks:payload.blocks||[],page:payload.page,scope:payload.scope,pages:payload.pages,chars:payload.text?.length||0,references:/References|Bibliography/.test(payload.text||'')});
    if(delayNext){delayNext=false;await sleep(1400);}
    if(failNext){failNext=false;throw new Error('API 429：测试限流');}
    let content;
    if(real) content=await sandbox.callChat(msg.messages,msg);
    else if(payload.task==='paper-context')content=JSON.stringify({topic:'机器学习论文',glossary:{attention:'注意力',Transformer:'Transformer'}});
    else if(payload.task==='translate')content=JSON.stringify({translations:Object.fromEntries(payload.blocks.map(b=>[b.id,'译文：'+b.text]))});
    else if(payload.task==='formula')content=JSON.stringify({formulas:Object.fromEntries(payload.formulas.map(f=>[f.id,'\\frac{1}{G}\\sum_{i=1}^{G}\\pi_\\theta(o_i|q)']))});
    else if(payload.task==='summary')content=JSON.stringify({summary:'本文提出了一种基于注意力的序列转换模型，覆盖方法、实验与结论。'});
    else content='划词译文：'+(longSelection?payload.selection.repeat(50):payload.selection);
    res.setHeader('Content-Type','application/json');res.end(JSON.stringify(req.url.endsWith('/completions')?{choices:[{message:{content}}]}:{ok:true,content}));
   }catch(e){res.end(JSON.stringify({ok:false,error:e.message}));}return;
  }
  const rel=decodeURIComponent(new URL(req.url,'http://localhost').pathname).replace(/^\//,''),file=path.resolve(root,rel);
  if(!file.startsWith(root+path.sep) || rel.startsWith('.')){res.writeHead(403);res.end();return;}
  const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.css':'text/css','.svg':'image/svg+xml','.pdf':'application/pdf'};
  try{res.setHeader('Content-Type',mime[path.extname(file)]||'application/octet-stream');res.end(fs.readFileSync(file));}catch{res.writeHead(404);res.end();}
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const port=server.address().port;
 const profileRoot=path.join(__dirname,'fixtures');
 const profile=fs.mkdtempSync(path.join(profileRoot,'ctx-pdf-'));
 fs.mkdirSync(path.join(profile,'Crashpad'),{recursive:true});
 const chrome=spawn(process.env.BROWSER_PATH||process.env.CHROME_PATH||'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',['--headless=new','--disable-crashpad-for-testing','--disable-crash-reporter','--disable-breakpad','--disable-gpu','--no-sandbox','--no-first-run','--remote-debugging-port=0','--user-data-dir='+profile,...(extension?['--enable-unsafe-extension-debugging']:[]),'about:blank'],{stdio:['ignore','ignore','pipe'],windowsHide:true});
 let launchError='';chrome.stderr.on('data',data=>{launchError=(launchError+data).slice(-2000);});
 chrome.on('error',error=>{launchError=error.message;});
 let page;
 try {
  for(let i=0;i<100 && !fs.existsSync(path.join(profile,'DevToolsActivePort'));i++)await sleep(100);
  if(!fs.existsSync(path.join(profile,'DevToolsActivePort'))) throw new Error('Browser startup failed: '+launchError+'; exit='+chrome.exitCode);
  const debug=fs.readFileSync(path.join(profile,'DevToolsActivePort'),'utf8').split('\n')[0];
  let targets=await(await fetch('http://127.0.0.1:'+debug+'/json/list')).json();
  let appBase=`http://127.0.0.1:${port}`;
  if(extension) {
    const info=await(await fetch('http://127.0.0.1:'+debug+'/json/version')).json();
    const browser=await cdp(info.webSocketDebuggerUrl);
    const loaded=await browser.send('Extensions.loadUnpacked',{path:root});
    assert.ok(loaded.id);
    await browser.send('Target.createTarget',{url:'chrome-extension://'+loaded.id+'/options.html'});
    browser.close();
    for(let i=0;i<60 && !targets.some(t=>t.url==='chrome-extension://'+loaded.id+'/background.js');i++){await sleep(200);targets=await(await fetch('http://127.0.0.1:'+debug+'/json/list')).json();}
    const options=targets.find(t=>t.url==='chrome-extension://'+loaded.id+'/options.html');
    const sw=targets.find(t=>options && t.type==='service_worker'&&t.url===options.url.replace('options.html','background.js'));
    if(!sw) console.log('Extension load diagnostics',loaded,targets.map(t=>({type:t.type,url:t.url,title:t.title})));
    assert.ok(sw,'Browser did not load the unpacked extension');
    appBase=new URL(sw.url).origin;
    if(appBase==='null') appBase=sw.url.slice(0,-'/background.js'.length);
    const worker=await cdp(sw.webSocketDebuggerUrl);
    await worker.send('Runtime.enable');
    for(let i=0;i<60 && !await evaluate(worker,'!!globalThis.chrome?.storage?.local');i++) await sleep(100);
    assert.equal(await evaluate(worker,'chrome.runtime.getManifest().name'),'语境翻译 · Context Translate');
    // Manual-action regressions opt out; --auto separately checks the default automatic flow.
    await evaluate(worker,`chrome.storage.local.set({apiKey:'mock',baseUrl:'http://127.0.0.1:${port}/api',model:'mock',settingsVersion:2,autoTranslateOnOpen:false})`);worker.close();
    console.log('PASS actual MV3 service worker loaded');
  }
  page=await cdp(targets.find(t=>t.type==='page').webSocketDebuggerUrl);
  await page.send('Page.enable');await page.send('Runtime.enable');
  if(!extension) await page.send('Page.addScriptToEvaluateOnNewDocument',{source:STUB});
  await page.send('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false});
  const go=async(name)=>{
   await page.send('Page.navigate',{url:appBase+'/pdf.html?src='+encodeURIComponent(`http://127.0.0.1:${port}/test/fixtures/${name}.pdf`)});
   await until(page,'document.querySelector("#source-page .textLayer span") && !document.querySelector("#translate-page").disabled');
  };
  const screenshot=async(name)=>{const s=await page.send('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(__dirname,name+'.png'),Buffer.from(s.data,'base64'));};
  const translate=async()=>{
   await evaluate(page,'document.querySelector("#translate-page").click()');
   await until(page,'document.querySelector("#stop").hidden',240000);
   assert.equal(await evaluate(page,'document.querySelector("#status").classList.contains("error")'),false,await evaluate(page,'document.querySelector("#status").textContent'));
   assert.ok(await evaluate(page,'document.querySelectorAll(".translated-block:not(.source-text)").length>0'));
  };
  const jump=async(number)=>{
   await evaluate(page,`document.querySelector('#page-number').value=${number};document.querySelector('#page-number').dispatchEvent(new Event('change'))`);
   await until(page,`document.querySelector('#status').textContent.startsWith('第 ${number} 页')`);
  };
  if(process.argv.includes('--auto')) {
    assert.ok(extension && !real,'--auto requires --extension and the mock API');
    await require('./pdf-auto-test.js')({page,evaluate,until,go,calls,sleep,appBase,port,delay:()=>{delayNext=true;}});
    assert.equal(errors.length,0,errors.join('\n'));return;
  }
  if(process.argv.includes('--tree')) {
    assert.ok(extension && !real,'--tree requires --extension and the mock API');
    await require('./pdf-tree-test.js')({page,evaluate,until,go,translate,screenshot,calls});
    assert.equal(errors.length,0,errors.join('\n'));return;
  }
  if(process.argv.includes('--ux')) {
    assert.ok(extension && !real);
    await go('attention');delayNext=true;
    await evaluate(page,'document.querySelector("#translate-page").click()');
    await until(page,'!document.querySelector("#stop").hidden');
    await evaluate(page,'document.querySelector("#tab-summary").click()');
    assert.match(await evaluate(page,'document.querySelector("#summary").textContent'),/翻译完成后/);
    await until(page,'document.querySelector("#status").textContent==="全文小结已生成"',120000);
    const summaryCalls=calls.filter(c=>c.task==='summary');
    assert.equal(summaryCalls.length,1);
    assert.equal(summaryCalls[0].scope,'document');
    assert.equal(summaryCalls[0].page,undefined);
    assert.ok(summaryCalls[0].chars>5000,'Full-paper summary must read the whole body, not the current page');
    assert.equal(summaryCalls[0].references,false,'Full-paper summary must stop before the reference list');
    assert.equal(summaryCalls[0].pages,15);
    const firstSummary=await evaluate(page,'document.querySelector("#summary").textContent');
    assert.ok(firstSummary.length>15);
    await evaluate(page,'document.querySelector("#page-number").value=3;document.querySelector("#page-number").dispatchEvent(new Event("change"))');
    await until(page,'document.querySelector("#source-page")?.dataset.pageNumber==="3"');
    assert.equal(await evaluate(page,'document.querySelector("#summary").textContent'),firstSummary);
    assert.equal(calls.filter(c=>c.task==='summary').length,1,'Changing pages must not regenerate a full-paper summary');
    console.log('PASS queued full-paper summary reuses the document text and stays stable across pages');
    assert.equal(errors.length,0,errors.join('\n'));return;
  }
  for(const name of ['attention','bert']) {
   await go(name);console.log('PASS PDF/text layer loaded:',name);
   assert.equal(await evaluate(page,'document.querySelectorAll("#translation .translated-block, #translation .original-block").length'),0,'An untranslated page should not duplicate English text and image strips');
   await screenshot(`pdf-${name}-idle`);
   assert.ok(await evaluate(page,'document.querySelector("#source-scroll").scrollWidth<=document.querySelector("#source-scroll").clientWidth'),'PDF should fit without horizontal overflow');
   if(name==='attention') {
    const before=await evaluate(page,'(()=>{const p=document.querySelector(".reader-panes").getBoundingClientRect(),d=document.querySelector("#pane-divider").getBoundingClientRect();return {left:document.querySelector("#source-scroll").clientWidth,right:document.querySelector("#result-scroll").clientWidth,divider:d.x,width:p.width};})()');
    const y=await evaluate(page,'document.querySelector("#pane-divider").getBoundingClientRect().top+180');
    const x=before.divider+3;
    await page.send('Input.dispatchMouseEvent',{type:'mousePressed',x,y,button:'left',clickCount:1});
    await page.send('Input.dispatchMouseEvent',{type:'mouseMoved',x:x-170,y,button:'left',buttons:1});
    await page.send('Input.dispatchMouseEvent',{type:'mouseReleased',x:x-170,y,button:'left',clickCount:1});
    await sleep(500);
    const after=await evaluate(page,'(()=>{const d=document.querySelector("#pane-divider").getBoundingClientRect();return {left:document.querySelector("#source-scroll").clientWidth,right:document.querySelector("#result-scroll").clientWidth,divider:d.x};})()');
    assert.ok(after.left<before.left-100,'Dragging the divider must narrow the source pane');
    assert.ok(after.right>before.right+100,'Dragging the divider must widen the translation pane');
    assert.ok(after.divider<before.divider-100,'The divider must follow the pointer');
    await until(page,'document.querySelector("#source-scroll").scrollWidth<=document.querySelector("#source-scroll").clientWidth+1',10000);
    await evaluate(page,'document.querySelector("#pane-divider").dispatchEvent(new MouseEvent("dblclick",{bubbles:true}))');
    await sleep(500);
    assert.ok(await evaluate(page,`Math.abs(document.querySelector('#source-scroll').clientWidth-${before.left})<8`),'Double-click should restore the centered split');
    console.log('PASS draggable pane divider resizes the PDF and translation panes');
    const tabOrder=()=>evaluate(page,'[...document.querySelectorAll("#tab-translation,#tab-summary,#tab-notes")].map(tab=>tab.id)');
    const tabBox=id=>evaluate(page,`(()=>{const r=document.querySelector("#${id}").getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2,left:r.left,right:r.right};})()`);
    const dragTab=async(from,to,after=false)=>{
      const a=await tabBox(from),b=await tabBox(to),x=after?b.right-4:b.left+4;
      await page.send('Input.dispatchMouseEvent',{type:'mouseMoved',x:a.x,y:a.y});
      await page.send('Input.dispatchMouseEvent',{type:'mousePressed',x:a.x,y:a.y,button:'left',clickCount:1});
      await page.send('Input.dispatchMouseEvent',{type:'mouseMoved',x:a.x+10,y:a.y,button:'left',buttons:1});
      await page.send('Input.dispatchMouseEvent',{type:'mouseMoved',x,y:b.y,button:'left',buttons:1});
      await page.send('Input.dispatchMouseEvent',{type:'mouseReleased',x,y:b.y,button:'left',clickCount:1});
      await sleep(150);
    };
    assert.deepEqual(await tabOrder(),['tab-translation','tab-summary','tab-notes']);
    await dragTab('tab-notes','tab-translation');
    assert.deepEqual(await tabOrder(),['tab-notes','tab-translation','tab-summary'],'Dragging a tab must move it in the tab strip');
    assert.deepEqual(await evaluate(page,'JSON.parse(localStorage.getItem("context-translate:tabs:right"))'),['tab-notes','tab-translation','tab-summary'],'Tab order must persist');
    await go('attention');
    assert.deepEqual(await tabOrder(),['tab-notes','tab-translation','tab-summary'],'Reloading must restore the saved tab order');
    await dragTab('tab-notes','tab-summary',true);
    assert.deepEqual(await tabOrder(),['tab-translation','tab-summary','tab-notes'],'A dragged tab must be movable back');
    await evaluate(page,'document.activeElement?.blur()');
    console.log('PASS browser-style draggable tabs');
   }
   // Inspect every page using real PDF.js operator lists and text/fonts.
   const report=await evaluate(page,`(async()=>{
    const lib=await import('/vendor/pdfjs/build/pdf.mjs'),engine=await import('/pdf-layout.mjs');
    const pdf=await lib.getDocument({url:'/test/fixtures/${name}.pdf',isEvalSupported:false}).promise;
    const rows=[];
    for(let n=1;n<=pdf.numPages;n++){
      const p=await pdf.getPage(n),v=p.getViewport({scale:1}),t=await p.getTextContent(),ops=await p.getOperatorList();
      const graphics=engine.graphicsRegions(ops,v,lib);
      const l=engine.analyzeLayout(t,v,graphics,k=>{try{return p.commonObjs.get(k)?.name||'';}catch{return '';}},{pageNumber:n});
      rows.push({page:n,width:v.width,text:l.blocks.filter(b=>b.kind==='text').length,original:l.blocks.filter(b=>b.kind==='original').length,twoColumns:l.twoColumns,chars:l.text.length,graphics:graphics.length,overlap:l.blocks.filter(b=>b.kind==='text' && !b.caption).some(b=>graphics.filter(g=>g.kind!=='rule').some(g=>engine.intersects(b,g))),blocks:l.blocks,supplements:l.supplements?.length||0});
    }await pdf.destroy();return rows;
   })()`);
   assert.ok(report.length>10);assert.ok(report.some(r=>r.chars>500));assert.ok(report.every(r=>!r.overlap));
   assert.ok(report[0].blocks.some(b=>b.role==='title'),'Paper title should be editable text, not a cropped image');
   assert.ok(report[0].supplements>0,'Metadata should be separated from reading content');
   assert.ok(!report[0].blocks.filter(b=>b.kind==='text').some(b=>/@|Provided proper attribution|Equal contribution/.test(b.text)),'Author email, license and credits must not become translated prose');
   if(name==='attention') {
     assert.equal(report[0].original,0,'No separator or margin stamp image strips on title page');
     const abstract=report[0].blocks.find(b=>b.text?.startsWith('The dominant sequence'));
     assert.ok(abstract?.text.endsWith('training data.'),'Keep the whole abstract together');
     const intro=report[1].blocks.find(b=>b.text?.startsWith('Recurrent neural networks'));
     assert.ok(intro?.text.includes('Numerous efforts have since continued'),'Do not cut the introduction at a wrapped citation');
     assert.ok(intro?.text.includes('architectures [38, 24, 15].'),'Translate the citation-heavy last line as part of the paragraph');
     assert.ok(intro?.text.endsWith('architectures [38, 24, 15].'),'Preserve the introduction paragraph break');
     assert.ok(report[1].blocks.some(b=>b.text?.startsWith('Recurrent models typically')),'Keep the next paragraph separate');
   }
   fs.writeFileSync(path.join(__dirname,`pdf-layout-${name}.json`),JSON.stringify(report,null,2));
   console.log('PASS all-page graphics exclusion:',name,report.length,'pages;',report.map(r=>`${r.page}:${r.text}/${r.original}`).join(' '));
   await translate();console.log('PASS contextual page translation:',name);
   await evaluate(page,'document.activeElement?.blur()');
   await screenshot(`pdf-${name}-${real?'real':'mock'}`);
   await evaluate(page,'document.querySelector("#tab-summary").click()');await until(page,'document.querySelector("#status").textContent==="全文小结已生成"',240000);
   assert.ok(await evaluate(page,'document.querySelector("#summary").textContent.length>15'));
   assert.equal(await evaluate(page,'document.querySelector("#status").classList.contains("error")'),false);
   const summaryCall=calls.filter(c=>c.task==='summary').at(-1);
   assert.equal(summaryCall.scope,'document');assert.ok(summaryCall.chars>5000);assert.equal(summaryCall.references,false);
   console.log('PASS contextual full-paper summary:',name);
   // Releasing a PDF selection automatically translates it without a button click.
   const selectionsBefore=calls.filter(c=>c.task==='selection').length;
   await evaluate(page,`(()=>{const spans=[...document.querySelectorAll('#source-page .textLayer span')].filter(s=>s.textContent.length>20);const range=document.createRange();const first=spans.findIndex(s=>/The dominant|We introduce/.test(s.textContent));const index=Math.max(0,first);range.setStartBefore(spans[index]);range.setEndAfter(spans[Math.min(index+4,spans.length-1)]);const sel=getSelection();sel.removeAllRanges();sel.addRange(range);const source=document.querySelector('#source-page');source.dispatchEvent(new MouseEvent('mouseup',{bubbles:true}));source.dispatchEvent(new KeyboardEvent('keyup',{key:'Shift',bubbles:true}));})()`);
   await until(page,'!document.querySelector("#selection-translate").disabled',180000);
   assert.ok(await evaluate(page,'document.querySelector("#selection-result").textContent.length>5'));
   assert.equal(calls.filter(c=>c.task==='selection').length,selectionsBefore+1,'Selection must automatically translate exactly once');
   assert.ok(await evaluate(page,`(()=>{const p=document.querySelector('#selection-popup').getBoundingClientRect(),a=getSelection().getRangeAt(0).getBoundingClientRect(),s=document.querySelector('#source-scroll').getBoundingClientRect();return p.left>=s.left && p.right<=s.right && (p.top>=a.bottom+6 || p.bottom<=a.top-6);})()`),'Selection card should stay beside the selected text within the source pane without covering the selection');
   await screenshot(`pdf-${name}-selection-${real?'real':'mock'}`);
   assert.ok(await evaluate(page,'document.querySelector("#selection-popup").getBoundingClientRect().bottom<=innerHeight'), 'Selection panel must stay within viewport');
   console.log('PASS PDF selection translation:',name);
   if(!real && name==='attention') {
     longSelection=true;
     const anchor=await evaluate(page,`(async()=>{
       const pane=document.querySelector('#source-scroll'),span=[...document.querySelectorAll('#source-page .textLayer span')].filter(s=>s.textContent.length>30 && s.getBoundingClientRect().height<30).at(-1);
       pane.scrollTop+=span.getBoundingClientRect().top-(innerHeight-65);
       await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
       const range=document.createRange();range.selectNodeContents(span);const sel=getSelection();sel.removeAllRanges();sel.addRange(range);
       document.querySelector('#source-page').dispatchEvent(new MouseEvent('mouseup',{bubbles:true}));
       return range.getBoundingClientRect().toJSON();
     })()`);
     await until(page,'!document.querySelector("#selection-translate").disabled');
     const card=await evaluate(page,`(()=>{const p=document.querySelector('#selection-popup'),r=document.querySelector('#selection-result'),c=document.querySelector('#selection-copy');return {box:p.getBoundingClientRect().toJSON(),copy:c.getBoundingClientRect().toJSON(),scrolls:r.scrollHeight>r.clientHeight};})()`);
     assert.ok(card.box.bottom<=anchor.top-6,'Card near the bottom should flip above the selection');
     assert.ok(card.box.top>=0 && card.box.bottom<=1000 && card.scrolls,'Long translation must scroll inside the visible card');
     assert.ok(card.copy.bottom<=card.box.bottom,'Copy action must remain visible');
     await screenshot('pdf-selection-bottom');
     await evaluate(page,'document.querySelector("#source-scroll").scrollTop+=20');
     await until(page,'document.querySelector("#selection-popup").hidden');
     longSelection=false;
     console.log('PASS selection positioning at bottom, long result scrolling and scroll dismissal');
     // Reflow at a smaller window size; the card must still fit its pane.
     await evaluate(page,'window.oldCanvas=document.querySelector("#source-page > canvas")');
     await page.send('Emulation.setDeviceMetricsOverride',{width:900,height:600,deviceScaleFactor:1,mobile:false});
     await until(page,'document.querySelector("#source-page > canvas")!==window.oldCanvas && document.querySelector("#source-page .textLayer span")');
     await evaluate(page,`(()=>{
       const span=[...document.querySelectorAll('#source-page .textLayer span')].find(s=>s.textContent.length>30 && s.getBoundingClientRect().height<30 && s.getBoundingClientRect().top>document.querySelector('#source-scroll').getBoundingClientRect().top+12);
       const range=document.createRange();range.selectNodeContents(span);const sel=getSelection();sel.removeAllRanges();sel.addRange(range);
       document.querySelector('#source-page').dispatchEvent(new MouseEvent('mouseup',{bubbles:true}));
     })()`);
     await until(page,'!document.querySelector("#selection-translate").disabled');
     assert.ok(await evaluate(page,`(()=>{const p=document.querySelector('#selection-popup').getBoundingClientRect(),s=document.querySelector('#source-scroll').getBoundingClientRect();return p.left>=s.left && p.right<=s.right && p.top>=s.top && p.bottom<=innerHeight;})()`),'Card must fit a narrow pane and short window');
     await screenshot('pdf-selection-small-window');
     await evaluate(page,'window.oldCanvas=document.querySelector("#source-page > canvas")');
     await page.send('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false});
     await until(page,'document.querySelector("#source-page > canvas")!==window.oldCanvas && document.querySelector("#source-page .textLayer span")');
     assert.ok(await evaluate(page,'document.querySelector("#selection-popup").hidden'),'Resize must dismiss an obsolete selection');
     console.log('PASS selection fits small window and closes on resize');
     // A delayed response for a previous selection must not replace the latest one.
     const selectLine=async index=>evaluate(page,`(()=>{
       const span=[...document.querySelectorAll('#source-page .textLayer span')].filter(s=>s.textContent.length>30 && s.getBoundingClientRect().height<30)[${index}];
       const range=document.createRange();range.selectNodeContents(span);const sel=getSelection();sel.removeAllRanges();sel.addRange(range);
       document.querySelector('#source-page').dispatchEvent(new MouseEvent('mouseup',{bubbles:true}));return span.textContent.trim();
     })()`);
     delayNext=true;await selectLine(0);await sleep(150);
     const newest=await selectLine(1);
     await until(page,'!document.querySelector("#selection-translate").disabled');await sleep(1500);
     assert.equal(await evaluate(page,'document.querySelector("#selection-result").textContent'),'划词译文：'+newest);
     await evaluate(page,`document.querySelector('#source-page').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));document.querySelector('#source-page').dispatchEvent(new KeyboardEvent('keyup',{key:'Escape',bubbles:true}));`);
     assert.ok(await evaluate(page,'document.querySelector("#selection-popup").hidden'),'Escape keyup must not reopen the selection');
     console.log('PASS automatic selection translation ignores stale responses and Escape keeps it closed');
   }
   if(name==='attention') {
     await jump(2);await translate();
     const sent=calls.filter(c=>c.task==='translate').flatMap(c=>c.blocks).find(b=>b.text?.startsWith('Recurrent neural networks'));
     assert.ok(sent?.text.includes('architectures [38, 24, 15].'),'Send the complete introduction paragraph to the translator');
     const translated=await evaluate(page,`document.querySelector('.translation-page[data-page-number="2"] [data-block-id="${report[1].blocks.find(b=>b.text?.startsWith('Recurrent neural networks')).id}"]').textContent`);
     assert.match(translated,/38/);assert.match(translated,/24/);assert.match(translated,/15/);
     await screenshot(`pdf-${name}-page2-${real?'real':'mock'}`);
     console.log('PASS complete introduction with wrapped citations');
   }
   await jump(3);await translate();await screenshot(`pdf-${name}-page3-${real?'real':'mock'}`);
   const original=report[2].blocks.find(b=>b.kind==='original');
   assert.ok(original);
   const samePixels=await evaluate(page,`(()=>{
     const b=${JSON.stringify(original)},src=document.querySelector('#source-page > canvas');
     const dst=document.querySelector('.translation-page[data-page-number="3"] [data-block-id="'+b.id+'"] canvas');
     const actualScale=src.width/${report[2].width};
     const x=Math.max(0,Math.floor(b.x*actualScale)),y=Math.max(0,Math.floor(b.y*actualScale));
     const a=src.getContext('2d').getImageData(x,y,dst.width,dst.height).data;
     const c=dst.getContext('2d').getImageData(0,0,dst.width,dst.height).data;
     return a.length===c.length && a.every((v,i)=>v===c[i]);
   })()`);
   assert.ok(samePixels,'Protected figure must be copied pixel-for-pixel');
   const originalSize=await evaluate(page,`(()=>{const c=document.querySelector('.translation-page[data-page-number="3"] .original-block canvas');return {w:c.width,h:c.height};})()`);
   await evaluate(page,`document.querySelector('.translation-page[data-page-number="3"] .original-block canvas').click()`);
   await until(page,'document.querySelector("#figure-dialog").open && document.querySelector("#figure-body canvas")');
   assert.deepEqual(await evaluate(page,`(()=>{const c=document.querySelector("#figure-body canvas");return {w:c.width,h:c.height};})()`),originalSize,'Zoomed figure must keep the full crop resolution');
   await screenshot('pdf-figure-zoom');
   await evaluate(page,'document.querySelector("#figure-close").click()');
   assert.equal(await evaluate(page,'document.querySelector("#figure-dialog").open'),false,'Figure lightbox must close cleanly');
   console.log('PASS original-region pixel equality and figure zoom:',name);
   if(!real && name==='attention') {
    // Stop must discard a delayed response, and preserve earlier completed pages.
    await jump(4);delayNext=true;
    await evaluate(page,'document.querySelector("#translate-page").click()');await sleep(300);
    await evaluate(page,'document.querySelector("#stop").click()');await sleep(1800);
    assert.equal(await evaluate(page,'document.querySelectorAll(\'.translation-page[data-page-number="4"] .translated-block:not(.source-text)\').length'),0);
    console.log('PASS stop ignores late response');
    failNext=true;await translate();console.log('PASS one-time API failure retries');
    await evaluate(page,'document.querySelector("#translate-all").click()');
    await until(page,'document.querySelector("#stop").hidden',120000);
    assert.equal(await evaluate(page,'document.querySelector("#status").textContent'),'全文翻译完成');
    console.log('PASS full-paper translation, including original-only pages');
   }
  }
  if(!real) {
    await require('./pdf-notes-test.js')({page,evaluate,until,go,jump,screenshot,calls,sleep});
    const documentNote=await require('./pdf-document-notes-test.js')({page,evaluate,until,go,jump,screenshot,calls});
    await require('./pdf-scroll-test.js')({page,evaluate,until,go,jump,translate,screenshot,calls});
    await evaluate(page,'window.previousCanvas=document.querySelector("#source-page > canvas")');
    const dom=await page.send('DOM.getDocument');
    const input=await page.send('DOM.querySelector',{nodeId:dom.root.nodeId,selector:'#file'});
    await page.send('DOM.setFileInputFiles',{nodeId:input.nodeId,files:[path.join(__dirname,'fixtures','attention.pdf')]});
    await until(page,'document.querySelector("#source-page > canvas") && document.querySelector("#source-page > canvas")!==window.previousCanvas && !document.querySelector("#translate-page").disabled');
    assert.equal(await evaluate(page,'document.querySelector("#document-title").textContent'),'attention.pdf');
    assert.equal(await evaluate(page,'document.querySelectorAll("#source-page .pdf-note-dot").length'),3,'Local upload and URL copy of identical PDF should share notes');
    assert.equal(await evaluate(page,'document.querySelector("#document-note-editor").value'),documentNote,'The document notebook must also follow an identical local PDF');
    console.log('PASS local file upload');
    await require('./pdf-library-test.js')({page,evaluate,until,jump,translate,screenshot,calls,documentNote});
    await require('./pdf-directory-index-test.js')({page,evaluate,until,screenshot,calls});
    // Library restore navigates the reader, so reacquire the file input node.
    const updatedDom=await page.send('DOM.getDocument');
    const updatedInput=await page.send('DOM.querySelector',{nodeId:updatedDom.root.nodeId,selector:'#file'});
    fs.writeFileSync(path.join(__dirname,'fixtures','invalid.pdf'),'Not a PDF');
    await page.send('DOM.setFileInputFiles',{nodeId:updatedInput.nodeId,files:[path.join(__dirname,'fixtures','invalid.pdf')]});
    await until(page,'document.querySelector("#status").classList.contains("error")');
    assert.equal(await evaluate(page,'document.querySelector("#translate-page").disabled'),true);
    console.log('PASS invalid file rejection');
  }
  assert.equal(errors.length,0,errors.join('\n'));
  fs.writeFileSync(path.join(__dirname,'pdf-'+(real?'real':'mock')+'-result.json'),JSON.stringify({real,calls:calls.map(c=>({task:c.task,blocks:c.blocks.length,page:c.page})),errors},null,2));
  console.log('PASS PDF suite;',calls.length,'API calls;',real?'REAL DeepSeek':extension?'MV3 extension + mock API':'mock');
 }finally{
  if(page){await page.send('Browser.close').catch(()=>{});page.close();}else chrome.kill();
  if(chrome.exitCode===null)await Promise.race([new Promise(resolve=>chrome.once('exit',resolve)),sleep(3000)]);
  server.closeAllConnections();server.close();
  await sleep(300);
  if(path.dirname(path.resolve(profile))===path.resolve(profileRoot) && path.basename(profile).startsWith('ctx-pdf-')) {
    try {fs.rmSync(profile,{recursive:true,force:true,maxRetries:8,retryDelay:300});}
    catch(error){console.warn('Temporary browser profile cleanup:',error.message);}
  }
 }
}
main().catch(e=>{console.error(e);process.exitCode=1;});
