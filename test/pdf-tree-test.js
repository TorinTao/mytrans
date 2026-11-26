const assert=require('node:assert/strict');
module.exports=async function testLibraryTree({page,evaluate,until,go,translate,screenshot,calls}) {
  await go('attention');await translate();
  assert.equal(await evaluate(page,'document.querySelector(".reader-pane .pane-heading").textContent.includes("双击空白添加笔记")'),false,'The pane heading must not include the old note hint');
  assert.equal(await evaluate(page,'!!document.querySelector("#page-result")'),false,'The pane heading must not include the translated-state label');
  assert.equal(await evaluate(page,'document.querySelector("#save-file").textContent'),'保存文件');
  await evaluate(page,'document.querySelector("#tab-summary").click()');
  await until(page,'document.querySelector("#status").textContent==="全文小结已生成"',120000);
  const summary=(await evaluate(page,'document.querySelector("#summary").textContent')).trim();
  const note='# 资料导航笔记\n\n这篇论文随文件夹一起保存。';
  await evaluate(page,`document.querySelector('#tab-notes').click();const editor=document.querySelector('#document-note-editor');editor.value=${JSON.stringify(note)};editor.dispatchEvent(new Event('input'));`);
  await until(page,'document.querySelector("#document-note-save").textContent==="已保存"');
  const requests=calls.length;
  await evaluate(page,`(async()=>{window.treeRoot=await (await navigator.storage.getDirectory()).getDirectoryHandle('tree-library',{create:true});window.showDirectoryPicker=async options=>{window.treePickerMode=options?.mode;return window.treeRoot;};document.querySelector('#library-sidebar-choose').click();})()`);
  await until(page,'document.querySelector("#library-root-name").textContent==="tree-library" && !document.querySelector("#library-sidebar-choose").disabled');
  assert.equal(await evaluate(page,'window.treePickerMode'),'readwrite','The directory picker must request write access for folder management and saving');
  assert.equal(await evaluate(page,'!!document.querySelector("#library-tree details[data-path=default]")'),false,'Navigation must not invent folders before saving');
  assert.equal(await evaluate(page,'(async()=>{try{await window.treeRoot.getDirectoryHandle("default");return true;}catch{return false;}})()'),false,'Navigation must not create folders until saving');
  const manager=async()=>{
    await evaluate(page,'document.querySelector("#library-sidebar-save").click()');
    await until(page,'document.querySelector("#library-dialog").open && !document.querySelector("#library-save").disabled');
  };
  const save=async()=>{
    await evaluate(page,'document.querySelector("#library-save").click()');
    await until(page,'document.querySelector("#library-status").textContent.startsWith("已保存到本地") && !document.querySelector("#library-save").disabled',180000);
  };
  await manager();assert.equal(await evaluate(page,'document.querySelector("#library-save-path").textContent'),'root/default');await save();
  const defaultPath=await evaluate(page,'document.querySelector("#library-tree .library-tree-file").dataset.path');
  assert.ok(defaultPath.startsWith('default/'));
  const archive=await evaluate(page,`(async()=>{const index=await import('/pdf-directory-index.mjs'),lib=await import('/pdf-archive-store.mjs');const e=(await index.indexPdfDirectory(window.treeRoot)).entries.find(e=>e.kind==='archive');window.treeArchive=e;const data=await lib.readArchive(e);return {summary:data.snapshot.summary,note:data.snapshot.notes.find(n=>n.kind==='document').markdown,translated:data.snapshot.pages[0].complete};})()`);
  assert.deepEqual(archive,{summary,note,translated:true});
  console.log('PASS unspecified destination saves the complete paper bundle under root/default');

  await evaluate(page,'document.querySelector("#library-pick-folder").click()');
  const choose=async path=>evaluate(page,`[...document.querySelectorAll('#library-folder-tree button')].find(b=>b.dataset.folderPath===${JSON.stringify(path)}).click()`);
  const create=async name=>evaluate(page,`document.querySelector('#library-folder-name').value=${JSON.stringify(name)};document.querySelector('#library-folder-form').requestSubmit()`);
  await choose('');await evaluate(page,'document.querySelector("#library-folder-close").click()');
  assert.equal(await evaluate(page,'document.querySelector("#library-save-path").textContent'),'root/default','Cancelling the picker must preserve the destination');
  await evaluate(page,'document.querySelector("#library-pick-folder").click()');await choose('');
  await create('../outside');await until(page,'document.querySelector("#library-folder-status").classList.contains("error") && !document.querySelector("#library-folder-create").disabled');
  await create('folder1');await until(page,'document.querySelector("#library-folder-path").textContent==="root/folder1" && !document.querySelector("#library-folder-create").disabled');
  await create('folder1.2');await until(page,'document.querySelector("#library-folder-path").textContent==="root/folder1/folder1.2" && !document.querySelector("#library-folder-create").disabled');
  await screenshot('pdf-folder-picker');
  await evaluate(page,'document.querySelector("#library-folder-confirm").click()');
  assert.equal(await evaluate(page,'document.querySelector("#library-save-path").textContent'),'root/folder1/folder1.2');await save();
  assert.equal(await evaluate(page,'document.querySelectorAll("#library-tree .library-tree-file").length'),2,'Saving elsewhere keeps the original archive');
  const nestedPath=await evaluate(page,'[...document.querySelectorAll("#library-tree .library-tree-file")].find(b=>b.dataset.path.startsWith("folder1/")).dataset.path');
  assert.ok(nestedPath.startsWith('folder1/folder1.2/'));
  console.log('PASS visual folder creation, nesting, cancellation, invalid names and explicit save destination');

  await evaluate(page,'document.querySelector("#library-close").click()');
  await go('bert');await until(page,'document.querySelectorAll("#library-tree .library-tree-file").length===2');
  assert.equal(await evaluate(page,'document.querySelector("#library-save-path").textContent'),'root/default','New PDFs reset to default');
  await evaluate(page,`[...document.querySelectorAll('#library-tree .library-tree-file')].find(b=>b.dataset.path===${JSON.stringify(nestedPath)}).click()`);
  await until(page,'document.querySelector("#document-title").textContent==="attention.pdf" && !document.querySelector("#library-sidebar-refresh").disabled');
  assert.equal(await evaluate(page,'document.querySelector("#document-note-editor").value'),note);
  assert.equal((await evaluate(page,'document.querySelector("#summary").textContent')).trim(),summary);
  assert.ok(await evaluate(page,'document.querySelectorAll("#translation .translated-block").length>0'));
  assert.equal(await evaluate(page,'document.querySelector("#library-save-path").textContent'),'root/folder1/folder1.2');
  assert.equal(await evaluate(page,'document.querySelector("#library-tree [aria-current=true]").dataset.path'),nestedPath);
  assert.equal(calls.length,requests,'Folder organization and archive navigation must reuse saved results');
  await screenshot('pdf-library-tree');
  await manager();await save();
  assert.equal(await evaluate(page,'document.querySelectorAll("#library-tree .library-tree-file").length'),2,'Updating an opened archive stays in its own folder');
  const revisions=await evaluate(page,`(async()=>{const idx=await import('/pdf-directory-index.mjs');const entry=(await idx.indexPdfDirectory(await (await navigator.storage.getDirectory()).getDirectoryHandle('tree-library'))).entries.find(e=>e.path===${JSON.stringify(nestedPath)});let count=0;for await(const [name] of entry.folder.entries())if(name.startsWith('保存-'))count++;return count;})()`);
  assert.equal(revisions,2);
  await evaluate(page,'document.querySelector("#library-close").click()');
  console.log('PASS persistent sidebar navigation restores translations, summaries and notes; updates stay in the chosen folder');

  await evaluate(page,'document.querySelector("#library-tree-search").value="folder1.2";document.querySelector("#library-tree-search").dispatchEvent(new Event("input"))');
  assert.equal(await evaluate(page,'document.querySelectorAll("#library-tree .library-tree-file").length'),1);
  await evaluate(page,'document.querySelector("#library-tree-search").value="";document.querySelector("#library-tree-search").dispatchEvent(new Event("input"))');
  await until(page,'!!document.querySelector("#source-page > canvas")');
  assert.equal(await evaluate(page,'document.querySelector("#source-panel").hidden'),false,'Opening a tree entry must return to the original PDF');
  assert.equal(await evaluate(page,'document.querySelector("#local-panel").hidden'),true);
  await evaluate(page,'document.querySelector("#tab-local").click()');
  await screenshot('pdf-library-tab');
  assert.equal(await evaluate(page,'document.querySelector("#source-panel").hidden'),true,'The local tab must replace the source view');
  assert.equal(await evaluate(page,'document.querySelector("#local-panel").hidden'),false);
  assert.equal(await evaluate(page,'document.querySelector("#tab-local").getAttribute("aria-selected")'),'true');
  await evaluate(page,'document.querySelector("#tab-source").click()');
  assert.equal(await evaluate(page,'document.querySelector("#source-panel").hidden'),false,'The original tab must switch back');
  assert.equal(await evaluate(page,'document.querySelector("#local-panel").hidden'),true);
  assert.ok(await evaluate(page,'document.querySelector("#source-scroll").scrollWidth<=document.querySelector("#source-scroll").clientWidth'));
  console.log('PASS tree search and original/local tab switching without horizontal overflow');

  // Folder creation, inline rename and recursive deletion, with VSCode-style hover actions and menu.
  await evaluate(page,'document.querySelector("#tab-local").click()');
  await evaluate(page,`(async()=>{window.treeRoot=await (await navigator.storage.getDirectory()).getDirectoryHandle('tree-library');})()`);
  const folderExists=async path=>evaluate(page,`(async()=>{try{let folder=window.treeRoot;for(const part of ${JSON.stringify(path)}.split('/'))folder=await folder.getDirectoryHandle(part);return true;}catch{return false;}})()`);
  const inlineCommit=async value=>{
    await until(page,'!!document.querySelector("#library-tree .library-tree-inline")');
    await evaluate(page,`(()=>{const input=document.querySelector('#library-tree .library-tree-inline');input.value=${JSON.stringify(value)};input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));})()`);
  };
  const inlineConfirm=async value=>{
    await until(page,'!!document.querySelector("#library-tree .library-tree-inline")');
    await evaluate(page,`(()=>{const input=document.querySelector('#library-tree .library-tree-inline');input.value=${JSON.stringify(value)};input.dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('.library-tree-inline-control').click();})()`);
  };
  const openFolderMenu=async path=>{
    await until(page,`!!document.querySelector('summary[data-tree-path=${JSON.stringify(path)}] [data-tree-action="menu"]')`);
    await evaluate(page,`document.querySelector('summary[data-tree-path=${JSON.stringify(path)}] [data-tree-action="menu"]').click()`);
    await until(page,'!document.querySelector("#library-tree-menu").hidden');
  };
  const waitTreePath=path=>until(page,`[...document.querySelectorAll('#library-tree details')].some(d=>d.dataset.path===${JSON.stringify(path)})`);
  const noTreePath=path=>until(page,`![...document.querySelectorAll('#library-tree details')].some(d=>d.dataset.path===${JSON.stringify(path)})`);

  await evaluate(page,`document.querySelector('summary[data-tree-path=""] [data-tree-action="new-folder"]').click()`);
  await until(page,'!!document.querySelector("#library-tree .library-tree-inline")');
  await screenshot('pdf-library-folder-inline');
  await inlineConfirm('管理');
  await waitTreePath('管理');
  assert.equal(await folderExists('管理'),true,'The new folder must be created on disk');
  assert.equal(await evaluate(page,'document.querySelector("#library-tree-menu").hidden'),true);

  await evaluate(page,`document.querySelector('summary[data-tree-path="管理"] [data-tree-action="new-folder"]').click()`);
  await inlineCommit('子目录');
  await waitTreePath('管理/子目录');
  assert.equal(await folderExists('管理/子目录'),true);
  await screenshot('pdf-library-folder-actions');

  await evaluate(page,`(()=>{const row=document.querySelector('summary[data-tree-path="管理"]');row.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:400,clientY:300}));})()`);
  await until(page,'!document.querySelector("#library-tree-menu").hidden');
  assert.equal(await evaluate(page,'document.querySelectorAll("#library-tree-menu button").length'),3);
  await evaluate(page,'document.querySelector("#library-tree-menu").dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true}))');
  await until(page,'document.querySelector("#library-tree-menu").hidden');

  await openFolderMenu('管理');
  await screenshot('pdf-library-folder-menu');
  await evaluate(page,'document.querySelector("#library-tree-menu [data-menu-action=rename]").click()');
  await until(page,'!!document.querySelector("#library-tree .library-tree-inline")');
  assert.equal(await evaluate(page,'document.querySelector(\'details[data-path="管理"]\').open'),true);
  await evaluate(page,'document.querySelector("#library-tree .library-tree-inline").click()');
  assert.equal(await evaluate(page,'document.querySelector(\'details[data-path="管理"]\').open'),true,'Clicking the rename field must not collapse its folder');
  await inlineCommit('管理改');
  await waitTreePath('管理改');
  await noTreePath('管理');
  assert.equal(await folderExists('管理改/子目录'),true,'Renaming a folder must move its nested content');
  assert.equal(await folderExists('管理'),false);

  await openFolderMenu('管理改/子目录');
  await evaluate(page,'document.querySelector("#library-tree-menu [data-menu-action=delete]").click()');
  await until(page,'document.querySelector("#library-delete-dialog").open');
  assert.equal(await evaluate(page,'document.querySelector("#library-delete-name").textContent'),'子目录');
  assert.equal(await evaluate(page,'document.querySelector("#library-delete-path").textContent'),'root/管理改/子目录');
  await screenshot('pdf-library-delete-dialog');
  await evaluate(page,'document.querySelector("#library-delete-confirm").click()');
  await until(page,'!document.querySelector("#library-delete-dialog").open');
  await noTreePath('管理改/子目录');
  assert.equal(await folderExists('管理改/子目录'),false,'Deleting a folder must remove it from disk');
  assert.equal(await folderExists('管理改'),true,'Deleting a child must keep its parent');

  await openFolderMenu('管理改');
  await evaluate(page,'document.querySelector("#library-tree-menu [data-menu-action=delete]").click()');
  await until(page,'document.querySelector("#library-delete-dialog").open');
  await evaluate(page,'document.querySelector("#library-delete-confirm").click()');
  await until(page,'!document.querySelector("#library-delete-dialog").open');
  await noTreePath('管理改');
  assert.equal(await folderExists('管理改'),false);

  await evaluate(page,`document.querySelector('summary[data-tree-path=""] [data-tree-action="new-folder"]').click()`);
  await inlineCommit('default');
  await until(page,'document.querySelector("#library-status").textContent.includes("已存在同名文件或文件夹")');
  assert.ok(await evaluate(page,'!!document.querySelector("#library-tree .library-tree-inline")'),'A rejected folder name must keep the inline editor open');
  assert.equal(await evaluate(page,'document.querySelector(".library-tree-inline-error")?.textContent'),'已存在同名文件或文件夹','Folder creation errors must be shown next to the inline editor');
  await evaluate(page,'document.querySelector("#library-tree .library-tree-inline").dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true}))');
  await until(page,'!document.querySelector("#library-tree .library-tree-inline")');

  await evaluate(page,`document.querySelector('summary[data-tree-path=""] [data-tree-action="new-folder"]').click()`);
  await inlineCommit('键盘');
  await waitTreePath('键盘');
  await evaluate(page,`(()=>{const row=document.querySelector('summary[data-tree-path="键盘"]');row.focus();row.dispatchEvent(new KeyboardEvent('keydown',{key:'F2',bubbles:true}));})()`);
  await inlineCommit('键盘改');
  await waitTreePath('键盘改');
  await evaluate(page,`(()=>{const row=document.querySelector('summary[data-tree-path="键盘改"]');row.focus();row.dispatchEvent(new KeyboardEvent('keydown',{key:'Delete',bubbles:true}));})()`);
  await until(page,'document.querySelector("#library-delete-dialog").open');
  await evaluate(page,'document.querySelector("#library-delete-confirm").click()');
  await until(page,'!document.querySelector("#library-delete-dialog").open');
  await noTreePath('键盘改');
  assert.equal(await folderExists('键盘改'),false);

  await openFolderMenu('folder1');
  await evaluate(page,'document.querySelector("#library-tree-menu [data-menu-action=rename]").click()');
  await inlineCommit('文献');
  await waitTreePath('文献/folder1.2');
  assert.equal(await folderExists('文献/folder1.2'),true,'Renaming a folder with saved papers must copy the whole archive tree');
  assert.equal(await folderExists('folder1'),false);
  assert.equal(await evaluate(page,'document.querySelector("#library-save-path").textContent'),'root/文献/folder1.2');
  assert.equal(await evaluate(page,'document.querySelectorAll("#library-tree .library-tree-file").length'),2);
  const copiedArchive=await evaluate(page,`(async()=>{const idx=await import('/pdf-directory-index.mjs'),lib=await import('/pdf-archive-store.mjs');const entry=(await idx.indexPdfDirectory(window.treeRoot)).entries.find(e=>e.kind==='archive' && e.path.startsWith('文献/folder1.2/'));const data=await lib.readArchive(entry);return {summary:data.snapshot.summary.length,note:data.snapshot.notes.find(n=>n.kind==='document').markdown};})()`);
  assert.deepEqual(copiedArchive,{summary:summary.length,note});

  await openFolderMenu('文献');
  await evaluate(page,'document.querySelector("#library-tree-menu [data-menu-action=delete]").click()');
  await until(page,'document.querySelector("#library-delete-dialog").open');
  await evaluate(page,'document.querySelector("#library-delete-confirm").click()');
  await until(page,'!document.querySelector("#library-delete-dialog").open');
  await noTreePath('文献');
  assert.equal(await folderExists('文献'),false,'Deleting a folder must remove nested archives too');
  assert.equal(await evaluate(page,'document.querySelector("#library-save-path").textContent'),'root/default');

  assert.equal(await evaluate(page,'document.querySelector("#save-file").disabled'),false);
  await evaluate(page,'document.querySelector("#save-file").click()');
  await until(page,'document.querySelector("#library-status").textContent.startsWith("已保存到本地")',180000);
  assert.equal(await evaluate(page,'document.querySelector("#library-dialog").open'),false,'The top save button must save directly when a directory is connected');
  console.log('PASS VSCode-style folder create, recursive rename and delete');
};
