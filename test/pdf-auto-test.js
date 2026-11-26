const assert=require('node:assert/strict');
module.exports=async function testAutomaticTranslation({page,evaluate,until,go,calls,sleep,port,delay}) {
  const done=()=>until(page,'document.querySelector("#status").textContent==="全文翻译完成" && document.querySelector("#stop").hidden',120000);
  const reopen=async name=>evaluate(page,`document.querySelector('#pdf-url').value=${JSON.stringify(`http://127.0.0.1:${port}/test/fixtures/`)}+${JSON.stringify(name)}+'.pdf';document.querySelector('#url-form').requestSubmit()`);
  // Removing the setting exercises the shipped default, not a test-only trigger.
  await go('attention');await evaluate(page,'chrome.storage.local.remove("autoTranslateOnOpen")');
  await reopen('attention');await done();
  assert.ok(await evaluate(page,'document.querySelectorAll(".translated-block").length>0'));
  assert.equal(calls.filter(c=>c.task==='paper-context').length,1);
  assert.ok(calls.filter(c=>c.task==='translate').length>15);
  const completed=calls.length;
  await evaluate(page,'document.querySelector("#translate-all").click()');await done();
  assert.equal(calls.length,completed,'Completed pages must not be translated again');
  console.log('PASS opening a PDF automatically translates the full paper and reuses completed pages');

  delay();await reopen('attention');
  await until(page,'!document.querySelector("#stop").hidden');
  for(let i=0;i<100 && calls.length===completed;i++)await sleep(20);
  assert.ok(calls.length>completed);
  await evaluate(page,'document.querySelector("#stop").click()');await sleep(1700);
  assert.equal(await evaluate(page,'document.querySelector("#status").textContent'),'已停止，已完成的译文保留');
  assert.equal(await evaluate(page,'document.querySelectorAll("#translation .translated-block").length'),0);
  const stopped=calls.length;await sleep(300);assert.equal(calls.length,stopped);
  await evaluate(page,'document.querySelector("#translate-all").click()');await done();
  console.log('PASS automatic translation stops without restarting and can be resumed manually');

  const switching=calls.length;delay();await reopen('attention');
  for(let i=0;i<100 && calls.length===switching;i++)await sleep(20);
  assert.ok(calls.length>switching);await reopen('bert');await done();await sleep(1500);
  assert.equal(await evaluate(page,'document.querySelector("#document-title").textContent'),'bert.pdf');
  assert.match(await evaluate(page,'document.querySelector("#translation").textContent'),/BERT/);
  console.log('PASS changing documents discards the previous automatic translation response');

  await evaluate(page,'chrome.storage.local.set({apiKey:""})');const noKey=calls.length;
  await reopen('attention');await until(page,'document.querySelector("#status").textContent.includes("填写 API Key")');
  assert.ok(await evaluate(page,'!!document.querySelector("#source-page .textLayer span") && !document.querySelector("#translate-page").disabled'));
  assert.equal(calls.length,noKey,'A missing key must not send requests');
  await evaluate(page,'chrome.storage.local.set({apiKey:"mock"})');
  await evaluate(page,'document.querySelector("#translate-page").click()');
  await until(page,'document.querySelector("#status").textContent==="本页处理完成"');
  console.log('PASS missing-key handling preserves the readable PDF and allows retry after configuration');

  // Build a restorable archive from real PDF.js layouts. Every page is saved,
  // except one paragraph on the current page, so only that paragraph may be sent.
  await evaluate(page,`(async()=>{
    const lib=await import('/pdf-archive-store.mjs'),pdfjs=await import('/vendor/pdfjs/build/pdf.mjs'),engine=await import('/pdf-layout.mjs');
    const bytes=new Uint8Array(await (await fetch('http://127.0.0.1:${port}/test/fixtures/attention.pdf')).arrayBuffer());
    window.autoSource=new Blob([bytes],{type:'application/pdf'});
    const documentId=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
    const pdf=await pdfjs.getDocument({data:bytes,isEvalSupported:false}).promise,pages=[];
    for(let n=1;n<=pdf.numPages;n++) {
      const p=await pdf.getPage(n),v=p.getViewport({scale:1}),t=await p.getTextContent(),ops=await p.getOperatorList();
      const layout=engine.analyzeLayout(t,v,engine.graphicsRegions(ops,v,pdfjs),k=>{try{return p.commonObjs.get(k)?.name||'';}catch{return '';}},{pageNumber:n});
      layout.blocks.forEach((b,i)=>b.id||='b'+i);
      pages.push({number:n,layout,translations:Object.fromEntries(layout.blocks.filter(b=>b.kind==='text').map(b=>[b.id,'已保存：'+b.text])),summary:'已保存的小结',complete:true});
    }
    window.autoSnapshot={schema:'context-translate-archive',version:1,documentId,title:'自动翻译恢复测试',totalPages:pdf.numPages,pageNumber:5,scrollOffset:.2,tab:'notes',savedAt:Date.now(),targetLang:'中文（简体）',summary:'已保存的全文小结',context:{topic:'已保存语境',glossary:{}},pages,notes:[]};
    await pdf.destroy();
    const partial=structuredClone(window.autoSnapshot),p=partial.pages[4];
    window.missingBlock=p.layout.blocks.find(b=>b.kind==='text');delete p.translations[window.missingBlock.id];p.complete=false;
    lib.validateSnapshot(partial);
    window.autoRoot=await (await navigator.storage.getDirectory()).getDirectoryHandle('auto-translation-fixtures',{create:true});
    await lib.saveArchive(window.autoRoot,partial,window.autoSource,async()=>{});
    window.showDirectoryPicker=async()=>window.autoRoot;
  })()`);
  const openArchive=async()=>{
    await evaluate(page,'document.querySelector("#library-open").click()');
    await until(page,'!document.querySelector("#library-choose").disabled');
    await evaluate(page,'document.querySelector("#library-choose").click()');
    await until(page,'document.querySelector(".library-file-title") && !document.querySelector(".library-file-title").disabled');
    await evaluate(page,'document.querySelector(".library-file-title").click()');
    await until(page,'!document.querySelector("#library-dialog").open');await done();
  };
  const resume=calls.length;await openArchive();
  const added=calls.slice(resume),missing=await evaluate(page,'window.missingBlock');
  assert.equal(added.length,1);assert.equal(added[0].task,'translate');
  assert.deepEqual(added[0].blocks,[{id:missing.id,text:missing.text}]);
  assert.equal(await evaluate(page,'document.querySelector("#page-number").value'),'5');
  assert.equal(await evaluate(page,'document.querySelector("#tab-notes").getAttribute("aria-selected")'),'true');
  assert.equal((await evaluate(page,'document.querySelector("#summary").textContent')).trim(),'已保存的全文小结');
  console.log('PASS archive reopening translates only the missing paragraph and preserves the active page/tab');

  await evaluate(page,`(async()=>{const lib=await import('/pdf-archive-store.mjs');await lib.saveArchive(window.autoRoot,{...window.autoSnapshot,savedAt:Date.now()},window.autoSource,async()=>{});await chrome.storage.local.set({apiKey:''});})()`);
  const cached=calls.length;await openArchive();assert.equal(calls.length,cached);
  assert.equal(await evaluate(page,'document.querySelector("#status").classList.contains("error")'),false);
  console.log('PASS fully translated archives open without an API key or new requests');

  await evaluate(page,`(async()=>{await chrome.storage.local.set({apiKey:'mock'});const input=document.querySelector('#file'),transfer=new DataTransfer();transfer.items.add(new File([window.autoSource],'automatic-local.pdf',{type:'application/pdf'}));input.files=transfer.files;input.dispatchEvent(new Event('change'));})()`);
  await done();assert.equal(await evaluate(page,'document.querySelector("#document-title").textContent'),'automatic-local.pdf');
  assert.ok(calls.length>cached);
  console.log('PASS local file upload starts automatic translation');
};
