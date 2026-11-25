const assert=require('node:assert/strict');
module.exports=async function testDirectoryIndex({page,evaluate,until,screenshot,calls}) {
  const requests=calls.length;
  await until(page,'!document.querySelector("#library-save").disabled');
  await evaluate(page,`(async()=>{
    const lib=await import('/pdf-archive-store.mjs');
    window.indexRoot=await (await navigator.storage.getDirectory()).getDirectoryHandle('test-local-library');
    const archive=(await lib.listArchives(await window.indexRoot.getDirectoryHandle('default')))[0];window.indexSource=(await lib.readArchive(archive)).source;
    await lib.writeFile(window.indexRoot,'02-注意力.PDF',window.indexSource);
    const nested=await (await window.indexRoot.getDirectoryHandle('研究资料',{create:true})).getDirectoryHandle('模型',{create:true});
    await lib.writeFile(nested,'01-对比.pdf',window.indexSource);await lib.writeFile(nested,'说明.txt','Not a PDF');
    window.showDirectoryPicker=async()=>window.indexRoot;
    if(!document.querySelector('#library-dialog').open)document.querySelector('#library-open').click();
  })()`);
  await until(page,'!document.querySelector("#library-choose").disabled');
  await evaluate(page,'document.querySelector("#library-choose").click()');
  await until(page,'document.querySelectorAll(".library-entry").length===3 && !document.querySelector("#library-refresh").disabled');
  assert.equal(await evaluate(page,'document.querySelectorAll(".library-entry[data-kind=archive]").length'),1,'Generated versions and exported PDFs must not duplicate a saved paper');
  assert.equal(await evaluate(page,'document.querySelectorAll(".library-entry[data-kind=pdf]").length'),2);
  await evaluate(page,`document.querySelector('#library-search').value='研究资料';document.querySelector('#library-search').dispatchEvent(new Event('input'))`);
  assert.equal(await evaluate(page,'document.querySelectorAll(".library-entry").length'),1);
  assert.equal(await evaluate(page,'document.querySelector(".library-path").textContent'),'研究资料/模型/01-对比.pdf');
  await evaluate(page,'document.querySelector(".library-file-title").click()');
  await until(page,'!document.querySelector("#library-dialog").open');
  assert.equal(await evaluate(page,'document.querySelector("#document-title").textContent'),'01-对比.pdf');
  assert.equal(calls.length,requests,'Opening an indexed PDF should not trigger translation');
  await evaluate(page,'document.querySelector("#library-open").click()');
  await until(page,'!document.querySelector("#library-refresh").disabled');
  await evaluate(page,`document.querySelector('#library-search').value='';document.querySelector('#library-search').dispatchEvent(new Event('input'));document.querySelector('#library-sort').value='name';document.querySelector('#library-sort').dispatchEvent(new Event('change'))`);
  assert.deepEqual(await evaluate(page,'[...document.querySelectorAll(".library-file-title")].map(b=>b.textContent)'),['01-对比.pdf','02-注意力.PDF','attention.pdf']);
  await screenshot('pdf-directory-index');
  console.log('PASS recursive PDF index, relative paths, archive deduplication, search, sorting and filename click-to-open');

  await evaluate(page,`(async()=>{const lib=await import('/pdf-archive-store.mjs');await lib.writeFile(window.indexRoot,'新增.pdf',window.indexSource);document.querySelector('#library-refresh').click();})()`);
  await until(page,'document.querySelectorAll(".library-entry").length===4 && !document.querySelector("#library-refresh").disabled');
  // Removing a file after scanning must report a useful error instead of closing.
  await evaluate(page,`(async()=>{await window.indexRoot.removeEntry('新增.pdf');[...document.querySelectorAll('.library-file-title')].find(b=>b.textContent==='新增.pdf').click();})()`);
  await until(page,'document.querySelector("#library-status").classList.contains("error") && !document.querySelector("#library-refresh").disabled');
  assert.match(await evaluate(page,'document.querySelector("#library-status").textContent'),/移动或删除/);
  assert.equal(await evaluate(page,'document.querySelector("#library-dialog").open'),true);
  await evaluate(page,'document.querySelector("#library-refresh").click()');
  await until(page,'document.querySelectorAll(".library-entry").length===3 && !document.querySelector("#library-refresh").disabled');
  await evaluate(page,`document.querySelector('#library-search').value='找不到的论文';document.querySelector('#library-search').dispatchEvent(new Event('input'))`);
  assert.equal(await evaluate(page,'document.querySelectorAll(".library-entry").length'),0);
  assert.equal(await evaluate(page,'document.querySelector("#library-count").textContent'),'0 / 3');
  const bounds=await evaluate(page,`(async()=>{
    const {indexPdfDirectory}=await import('/pdf-directory-index.mjs');const result=await indexPdfDirectory(window.indexRoot,{maxEntries:1});
    const controller=new AbortController();controller.abort();let aborted=false;try{await indexPdfDirectory(window.indexRoot,{signal:controller.signal});}catch(e){aborted=e.name==='AbortError';}
    return {truncated:result.truncated,aborted};
  })()`);
  assert.deepEqual(bounds,{truncated:true,aborted:true});
  const nestedSave=await evaluate(page,`(async()=>{
    const lib=await import('/pdf-archive-store.mjs');const entry=(await lib.listArchives(await window.indexRoot.getDirectoryHandle('default')))[0],archive=await lib.readArchive(entry);
    const target=await (await window.indexRoot.getDirectoryHandle('研究资料')).getDirectoryHandle('历史存档',{create:true});
    await lib.saveArchive(window.indexRoot,{...archive.snapshot,savedAt:Date.now()},archive.source,async()=>{},()=>{},target);
    const index=await lib.readArchiveIndex(target);return index.documentId===archive.snapshot.documentId && (await lib.listArchives(await window.indexRoot.getDirectoryHandle('default'))).length===1;
  })()`);assert.ok(nestedSave,'Updating a nested archive must write into its existing folder');
  await evaluate(page,'document.querySelector("#library-close").click()');
  assert.equal(calls.length,requests);
  console.log('PASS index refresh, removed-file error, empty search, scan bounds and cancellation');
};
