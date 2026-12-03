const assert=require('node:assert/strict'),fs=require('fs'),path=require('path');
module.exports=async function testLibrary({page,evaluate,until,jump,translate,screenshot,calls,documentNote}) {
  // The OS chooser is replaced by an origin-private directory; all reads/writes
  // below still use Chromium's real File System Access implementation.
  await jump(1);await translate();
  assert.equal(await evaluate(page,'typeof window.showDirectoryPicker'),'function','Native directory picker API must be available in the extension');
  await evaluate(page,'document.querySelector("#tab-summary").click()');await until(page,'document.querySelector("#status").textContent==="全文小结已生成"',120000);
  const fullSummary=(await evaluate(page,'document.querySelector("#summary").textContent')).trim();
  assert.ok(fullSummary.length>15);
  await jump(3);await translate();
  const translation=await evaluate(page,'document.querySelector("#translation").textContent');
  await evaluate(page,'document.querySelector("#tab-notes").click()');
  await evaluate(page,'document.querySelector("#source-scroll").scrollTop+=200');
  const savedOffset=await evaluate(page,'(()=>{const s=document.querySelector("#source-scroll").getBoundingClientRect(),p=document.querySelector("#source-page").getBoundingClientRect();return (s.top-p.top)/p.height;})()');
  await evaluate(page,`(async()=>{window.archiveRoot=await (await navigator.storage.getDirectory()).getDirectoryHandle('test-local-library',{create:true});window.showDirectoryPicker=async()=>window.archiveRoot;document.querySelector('#library-open').click();})()`);
  await until(page,'document.querySelector("#library-dialog").open && !document.querySelector("#library-choose").disabled');
  await evaluate(page,'document.querySelector("#library-choose").click()');
  await until(page,'!document.querySelector("#library-save").disabled');
  await evaluate(page,'document.querySelector("#library-save").click()');
  await until(page,'document.querySelector("#library-status").textContent.startsWith("已保存到本地") || document.querySelector("#library-status").classList.contains("error")',180000);
  assert.ok(await evaluate(page,'!document.querySelector("#library-status").classList.contains("error")'),await evaluate(page,'document.querySelector("#library-status").textContent'));
  await until(page,'document.querySelectorAll(".library-entry").length===1 && !document.querySelector("#library-save").disabled');
  const exported=await evaluate(page,`(async()=>{
    const lib=await import('/pdf-archive-store.mjs');window.archiveEntry=(await lib.listArchives(await window.archiveRoot.getDirectoryHandle('default')))[0];
    window.revisionFolder=await window.archiveEntry.folder.getDirectoryHandle(window.archiveEntry.index.revision);
    const files=[];for await(const [name] of window.revisionFolder.entries())files.push(name);
    const read=async name=>(await (await window.revisionFolder.getFileHandle(name)).getFile()).text();
    const snapshot=JSON.parse(await read('阅读记录.json'));window.savedSnapshot=snapshot;
    const source=await (await window.revisionFolder.getFileHandle('原文.pdf')).getFile();
    const fingerprint=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await source.arrayBuffer())),b=>b.toString(16).padStart(2,'0')).join('');
    const output=await (await window.revisionFolder.getFileHandle('译文.pdf')).getFile();
    const pdfjs=await import('/vendor/pdfjs/build/pdf.mjs');const pdf=await pdfjs.getDocument({data:new Uint8Array(await output.arrayBuffer()),isEvalSupported:false}).promise;
    const p=await pdf.getPage(1),v=p.getViewport({scale:1.3}),canvas=document.createElement('canvas');canvas.width=v.width;canvas.height=v.height;
    await p.render({canvasContext:canvas.getContext('2d'),viewport:v}).promise;
    const result={files,markdown:await read('译文.md'),html:await read('译文.html'),notes:await read('笔记.md'),pdfPages:pdf.numPages,pdfSize:output.size,preview:canvas.toDataURL('image/png'),idMatches:fingerprint===snapshot.documentId,keys:Object.keys(snapshot),page:snapshot.pageNumber,tab:snapshot.tab,summary:snapshot.summary,complete:snapshot.pages.filter(p=>p.complete).length,hasKey:JSON.stringify(snapshot).includes('"apiKey"')};await pdf.destroy();return result;
  })()`);
  for(const name of ['原文.pdf','译文.pdf','译文.md','译文.html','笔记.md','阅读记录.json','图像'])assert.ok(exported.files.includes(name),name);
  assert.ok(exported.pdfPages>=15 && exported.pdfSize>10000);assert.equal(exported.complete,2);assert.equal(exported.page,3);assert.equal(exported.tab,'notes');assert.ok(exported.idMatches);assert.equal(exported.hasKey,false);
  assert.ok(exported.markdown.includes('译文：'));assert.ok(exported.markdown.includes('未完成部分保留原文'));assert.ok(exported.html.includes('图像/'));assert.ok(!/⟦M\d+⟧/.test(exported.markdown),'Exported inline math must be replaced by original images');assert.ok(exported.notes.includes(documentNote));assert.ok(exported.notes.includes('第 1 页'));
  assert.equal(exported.summary,fullSummary);assert.ok(exported.markdown.includes('## 全文小结'));assert.ok(exported.html.includes('全文小结'));assert.ok(!exported.markdown.includes('本页小结'));
  fs.writeFileSync(path.join(__dirname,'pdf-export-preview.png'),Buffer.from(exported.preview.split(',')[1],'base64'));
  await screenshot('pdf-library');
  console.log('PASS local bundle contains valid translated PDF, HTML/Markdown, original figures, notes and restorable state');

  // A failed update must leave the previously committed version readable.
  const atomic=await evaluate(page,`(async()=>{
    const lib=await import('/pdf-archive-store.mjs'),before=window.archiveEntry.index.revision;
    const source=await (await window.revisionFolder.getFileHandle('原文.pdf')).getFile();
    const target=await window.archiveRoot.getDirectoryHandle('default');
    try{await lib.saveArchive(target,{...window.savedSnapshot,savedAt:Date.now()},source,async folder=>{await lib.writeFile(folder,'未完成.txt','partial');throw new Error('simulated disk failure');});}catch{}
    const after=(await lib.listArchives(target))[0];await lib.readArchive(after);return before===after.index.revision;
  })()`);assert.ok(atomic);
  const rejects=await evaluate(page,`(async()=>{
    const lib=await import('/pdf-archive-store.mjs'),copy=structuredClone(window.savedSnapshot);let failures=0;
    for(const mutate of [s=>s.version=99,s=>s.notes[0].documentId='wrong',s=>{s.pages[0].complete=true;s.pages[0].translations={};},s=>s.pageNumber=999,s=>s.summary=42]){const s=structuredClone(copy);mutate(s);try{lib.validateSnapshot(s);}catch{failures++;}}
    return failures;
  })()`);assert.equal(rejects,5);
  console.log('PASS interrupted update preserves the prior version; malformed snapshots are rejected');

  // Remove browser notes and reload an empty reader. The saved folder alone must
  // restore notes and translations, with no PDF download or translation request.
  const requests=calls.length;
  await evaluate(page,`(async()=>{const store=(await import('/pdf-note-store.mjs')).noteStore;for(const note of await store.list(window.savedSnapshot.documentId))await store.remove(note.id);document.querySelector('#library-close').click();})()`);
  const empty=await evaluate(page,'location.href.split("?")[0]');await page.send('Page.navigate',{url:empty});
  await until(page,'document.querySelector("#library-open") && document.querySelector("#library-open").onclick');
  await evaluate(page,`window.fetch=()=>Promise.reject(new Error('Network disabled in offline restore test'));document.querySelector('#library-open').click()`);
  await until(page,'document.querySelectorAll(".library-entry").length===1 && !document.querySelector(".library-entry button").disabled');
  await evaluate(page,'document.querySelector(".library-entry button").click()');
  await until(page,'!document.querySelector("#library-dialog").open',30000);
  assert.equal(await evaluate(page,'document.querySelector("#page-number").value'),'3');
  const restoredOffset=await evaluate(page,'(()=>{const s=document.querySelector("#source-scroll").getBoundingClientRect(),p=document.querySelector("#source-page").getBoundingClientRect();return (s.top-p.top)/p.height;})()');
  assert.ok(Math.abs(restoredOffset-savedOffset)<.01,'Saved reading position must restore within the page');
  await until(page,`(()=>{const t=document.querySelector("#translation").textContent;return t.includes("译文：Attention Is All You Need") && t.includes("译文：Figure 1: The Transformer") && t.includes("译文：The Transformer follows")})()`,30000);
  assert.equal(await evaluate(page,'document.querySelector("#translation").textContent'),translation);
  assert.equal(await evaluate(page,'document.querySelector("#tab-notes").getAttribute("aria-selected")'),'true');
  assert.equal(await evaluate(page,'document.querySelector("#document-note-editor").value'),documentNote);
  await jump(1);
  assert.equal(await evaluate(page,'document.querySelectorAll("#source-page .pdf-note-dot").length'),3);
  await evaluate(page,'document.querySelector("#tab-summary").click()');
  assert.equal((await evaluate(page,'document.querySelector("#summary").textContent')).trim(),fullSummary);
  assert.equal(calls.length,requests,'Offline restore must never repeat API calls');
  await screenshot('pdf-library-restored');
  console.log('PASS folder-only offline restore after deleting browser notes, including page, tab, translations, summaries and pins');
  // Permission denial is surfaced without attempting to overwrite saved data.
  await evaluate(page,`(async()=>{window.archiveRoot=await (await navigator.storage.getDirectory()).getDirectoryHandle('test-local-library');document.querySelector('#library-open').click();window.showDirectoryPicker=async()=>({name:'只读目录',kind:'directory',queryPermission:async()=> 'denied',requestPermission:async()=> 'denied'});})()`);
  await until(page,'!document.querySelector("#library-choose").disabled');
  await evaluate(page,'document.querySelector("#library-choose").click()');await until(page,'document.querySelector("#library-directory").textContent==="只读目录" && !document.querySelector("#library-save").disabled');
  await evaluate(page,'document.querySelector("#library-save").click()');await until(page,'document.querySelector("#library-status").classList.contains("error")');
  assert.match(await evaluate(page,'document.querySelector("#library-status").textContent'),/写入权限/);
  await evaluate(page,'document.querySelector("#library-close").click()');
  console.log('PASS directory permission denial is reported without a false save success');
};
