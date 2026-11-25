const assert=require('node:assert/strict');
module.exports=async function testDocumentNotes({page,evaluate,until,go,jump,screenshot,calls}) {
  const markdown='# Attention 阅读笔记\n\n## 核心想法\n\n用 **自注意力** 建模序列中的依赖。\n\n- [x] 理解编码器与解码器\n- [ ] 对比循环网络的计算复杂度\n\n> 疑问：长序列如何控制注意力的计算开销？';
  await go('attention');const requests=calls.length;
  await evaluate(page,'document.querySelector("#tab-notes").click()');
  assert.ok(await evaluate(page,'!document.querySelector("#notes").hidden && document.querySelector("#translation").hidden && document.querySelector("#summary").hidden && document.querySelector("#page-result").hidden'));
  assert.equal(await evaluate(page,'document.querySelector("#document-note-editor").value'),'');
  await evaluate(page,'document.querySelector("#document-note-editor").focus()');
  await page.send('Input.insertText',{text:markdown});
  await until(page,'document.querySelector("#document-note-save").textContent==="已保存"');
  assert.equal(await evaluate(page,'document.querySelector("#document-note-preview strong").textContent'),'自注意力');
  assert.ok(await evaluate(page,'!!document.querySelector("#document-note-preview blockquote") && !!document.querySelector("#document-note-preview input[checked]")'));
  await evaluate(page,'document.querySelector("#document-note-editor").scrollTop=0');
  await screenshot('pdf-document-notes');
  await jump(2);
  assert.equal(await evaluate(page,'document.querySelector("#document-note-editor").value'),markdown,'Whole-document notes must not change on page navigation');
  await evaluate(page,'document.querySelector("#tab-translation").click();document.querySelector("#tab-notes").click()');
  assert.equal(await evaluate(page,'document.querySelector("#document-note-editor").value'),markdown);
  await go('bert');await evaluate(page,'document.querySelector("#tab-notes").click()');
  assert.equal(await evaluate(page,'document.querySelector("#document-note-editor").value'),'','Different PDFs have independent notebooks');
  await evaluate(page,'document.querySelector("#document-note-editor").focus()');
  await page.send('Input.insertText',{text:'BERT 独立笔记'});
  await until(page,'document.querySelector("#document-note-save").textContent==="已保存"');
  await go('attention');await evaluate(page,'document.querySelector("#tab-notes").click()');
  assert.equal(await evaluate(page,'document.querySelector("#document-note-editor").value'),markdown);
  assert.equal(await evaluate(page,'document.querySelectorAll("#source-page .pdf-note-dot").length'),3,'Document notes must not become PDF point annotations');
  await page.send('Page.reload');await until(page,'!document.querySelector("#document-note-editor").disabled');
  assert.equal(await evaluate(page,'document.querySelector("#document-note-editor").value'),markdown);
  console.log('PASS document note tab, Markdown preview, page-independent persistence and PDF isolation');
  await evaluate(page,'document.querySelector("#tab-notes").click()');
  const finalText=markdown+'\n\n保存失败后重试的补充记录。';
  await evaluate(page,`(async()=>{const store=(await import('/pdf-note-store.mjs')).noteStore;window.originalDocumentPut=store.put;store.put=async()=>{throw new Error('test save failure');};const e=document.querySelector('#document-note-editor');e.value=${JSON.stringify(finalText)};e.dispatchEvent(new Event('input',{bubbles:true}));})()`);
  await until(page,'!document.querySelector("#document-note-retry").hidden');
  // Navigate inside the reader to retain a failed draft while another PDF is open.
  for(const name of ['bert','attention']) {
    await evaluate(page,`(()=>{const input=document.querySelector('#pdf-url');input.value=input.value.replace(/(?:attention|bert)\.pdf$/,'${name}.pdf');document.querySelector('#url-form').requestSubmit();})()`);
    await until(page,`document.querySelector('#document-title').textContent==='${name}.pdf' && !document.querySelector('#document-note-editor').disabled`);
  }
  assert.equal(await evaluate(page,'document.querySelector("#document-note-editor").value'),finalText);
  assert.equal(await evaluate(page,'document.querySelector("#document-note-retry").hidden'),false);
  await evaluate(page,`(async()=>{(await import('/pdf-note-store.mjs')).noteStore.put=window.originalDocumentPut;document.querySelector('#document-note-retry').click();})()`);
  await until(page,'document.querySelector("#document-note-save").textContent==="已保存"');
  await page.send('Page.reload');await until(page,'!document.querySelector("#document-note-editor").disabled');
  assert.equal(await evaluate(page,'document.querySelector("#document-note-editor").value'),finalText);
  assert.equal(calls.length,requests,'Document notes do not call the translation API');
  console.log('PASS document note save failure, draft recovery and durable retry');
  return finalText;
};
