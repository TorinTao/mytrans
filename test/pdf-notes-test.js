const assert=require('node:assert/strict');

module.exports=async function testPdfNotes({page,evaluate,until,go,jump,screenshot,calls,sleep}) {
  await go('attention');
  await until(page,'!document.querySelector("#note-add").disabled');
  const apiCount=calls.length;
  const markdown='# 阅读笔记\n\n**核心想法**：注意力机制。\n\n- [x] 阅读摘要\n- [ ] 对照实验\n\n> 保留原文公式\n\n| 模型 | 备注 |\n| --- | --- |\n| Transformer | 并行 |\n\n```js\nconst answer = 42;\n```\n\n[论文](https://arxiv.org/abs/1706.03762)';
  const create=async(color,x,y,text)=>{
    await evaluate(page,`document.querySelector('#note-add').click();document.querySelector('#note-palette [data-color="${color}"]').click()`);
    const point=await evaluate(page,`(()=>{const r=document.querySelector('#source-page').getBoundingClientRect();return {x:r.left+r.width*${x},y:r.top+r.height*${y}};})()`);
    await page.send('Input.dispatchMouseEvent',{type:'mousePressed',...point,button:'left',clickCount:1});
    await page.send('Input.dispatchMouseEvent',{type:'mouseReleased',...point,button:'left',clickCount:1});
    await until(page,'!document.querySelector("#note-card").hidden && document.querySelector("#note-card").classList.contains("editing")');
    await page.send('Input.insertText',{text});
    await until(page,'document.querySelector("#note-save").textContent==="已保存"');
    return evaluate(page,'document.querySelector(".pdf-note-dot[aria-expanded=true]").dataset.noteId');
  };
  const red=await create('red',.3,.23,markdown);
  assert.equal(await evaluate(page,'document.querySelector("#note-preview h1").textContent'),'阅读笔记');
  assert.equal(await evaluate(page,'document.querySelector("#note-preview strong").textContent'),'核心想法');
  assert.ok(await evaluate(page,'!!document.querySelector("#note-preview table") && !!document.querySelector("#note-preview pre code") && !!document.querySelector("#note-preview input[checked][disabled]")'));
  assert.ok(await evaluate(page,'!document.querySelector("#note-editor-wrap").hidden && document.querySelector("#note-preview").offsetWidth>0'),'Editor and preview must be visible simultaneously');
  await screenshot('pdf-notes-edit');
  await evaluate(page,'document.querySelector("#note-close").click()');
  const yellow=await create('yellow',.55,.32,'## 待确认\n\n这里需要补充实验对比。');
  await evaluate(page,'document.querySelector("#note-close").click()');
  const green=await create('green',.72,.4,'## 已理解\n\n可以并行计算。');
  await evaluate(page,'document.querySelector("#note-close").click()');
  assert.equal(await evaluate(page,'document.querySelectorAll("#source-page .pdf-note-dot").length'),3);
  assert.equal(calls.length,apiCount,'Placing or editing notes must not invoke translation APIs');
  console.log('PASS three note colors, real pointer placement and live Markdown preview');

  const hover=async id=>{
    const point=await evaluate(page,`(()=>{const r=document.querySelector('[data-note-id="${id}"]').getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2};})()`);
    await page.send('Input.dispatchMouseEvent',{type:'mouseMoved',...point});
    await until(page,'!document.querySelector("#note-card").hidden');
  };
  await hover(red);
  assert.equal(await evaluate(page,'document.querySelector("#note-card").classList.contains("editing")'),false);
  const card=await evaluate(page,'document.querySelector("#note-card").getBoundingClientRect().toJSON()');
  await page.send('Input.dispatchMouseEvent',{type:'mouseMoved',x:card.left+30,y:card.top+40});
  await sleep(350);
  assert.equal(await evaluate(page,'document.querySelector("#note-card").hidden'),false,'Card must stay open while entering from a marker');
  await screenshot('pdf-notes-hover');
  await page.send('Input.dispatchMouseEvent',{type:'mouseMoved',x:1350,y:930});
  await until(page,'document.querySelector("#note-card").hidden');
  console.log('PASS hover opens note, pointer can enter card and leaving closes it');

  await jump(2);assert.equal(await evaluate(page,'document.querySelectorAll("#source-page .pdf-note-dot").length'),0);
  const secondPage=await create('yellow',.35,.2,'第二页独立笔记');
  await evaluate(page,'document.querySelector("#note-close").click()');
  await jump(1);assert.equal(await evaluate(page,'document.querySelectorAll("#source-page .pdf-note-dot").length'),3);
  await go('bert');assert.equal(await evaluate(page,'document.querySelectorAll("#source-page .pdf-note-dot").length'),0);
  await go('attention');
  assert.equal(await evaluate(page,'document.querySelectorAll("#source-page .pdf-note-dot").length'),3);
  await page.send('Page.reload');
  await until(page,'document.querySelectorAll("#source-page .pdf-note-dot").length===3');
  await hover(red);assert.equal(await evaluate(page,'document.querySelector("#note-preview h1").textContent'),'阅读笔记');
  await evaluate(page,'document.querySelector("#note-close").click()');
  console.log('PASS notes persist across reload, stay on their page and are isolated by PDF');

  await evaluate(page,'window.oldCanvas=document.querySelector("#source-page > canvas")');
  await page.send('Emulation.setDeviceMetricsOverride',{width:1000,height:700,deviceScaleFactor:1,mobile:false});
  await until(page,'document.querySelector("#source-page > canvas")!==window.oldCanvas && document.querySelectorAll("#source-page .pdf-note-dot").length===3');
  const normalized=await evaluate(page,`(()=>{const a=document.querySelector('[data-note-id="${red}"]').getBoundingClientRect(),b=document.querySelector('#source-page').getBoundingClientRect();return {x:(a.left+a.width/2-b.left)/b.width,y:(a.top+a.height/2-b.top)/b.height};})()`);
  assert.ok(Math.abs(normalized.x-.3)<.003 && Math.abs(normalized.y-.23)<.003,'Resizing must preserve the PDF-relative marker position');
  await hover(red);await evaluate(page,'document.querySelector("#note-edit").click()');
  assert.ok(await evaluate(page,'(()=>{const r=document.querySelector("#note-card").getBoundingClientRect();return r.left>=0 && r.right<=innerWidth && r.top>=0 && r.bottom<=innerHeight;})()'));
  await screenshot('pdf-notes-small');
  // Sanitization happens on every preview update, including raw HTML and unsafe links.
  const hostile='# Safe\n\n<img src=x onerror="window.noteXss=1"><script>window.noteXss=1</script>\n\n[bad](javascript:alert(1))';
  await evaluate(page,`(()=>{const e=document.querySelector('#note-editor');e.value=${JSON.stringify(hostile)};e.dispatchEvent(new Event('input',{bubbles:true}));})()`);
  assert.ok(await evaluate(page,'!window.noteXss && !document.querySelector("#note-preview script, #note-preview [onerror], #note-preview [href^=javascript]")'));
  // Simulate a storage failure and verify that retry saves the current draft.
  await evaluate(page,`(async()=>{const store=(await import('/pdf-note-store.mjs')).noteStore;window.originalNotePut=store.put;store.put=async()=>{throw new Error('test write failure');};const e=document.querySelector('#note-editor');e.value='保存重试后保留的笔记';e.dispatchEvent(new Event('input',{bubbles:true}));})()`);
  await until(page,'!document.querySelector("#note-retry").hidden');
  // Failed drafts must survive switching documents inside the same reader.
  for(const name of ['bert','attention']) {
    await evaluate(page,`(()=>{const input=document.querySelector('#pdf-url');input.value=input.value.replace(/(?:attention|bert)\.pdf$/,'${name}.pdf');document.querySelector('#url-form').requestSubmit();})()`);
    await until(page,`document.querySelector('#document-title').textContent==='${name}.pdf' && !document.querySelector('#note-add').disabled`);
  }
  await hover(red);
  assert.equal(await evaluate(page,'document.querySelector("#note-preview").textContent.trim()'),'保存重试后保留的笔记');
  assert.equal(await evaluate(page,'document.querySelector("#note-retry").hidden'),false);
  await evaluate(page,`(async()=>{(await import('/pdf-note-store.mjs')).noteStore.put=window.originalNotePut;document.querySelector('#note-retry').click();})()`);
  await until(page,'document.querySelector("#note-save").textContent==="已保存"');
  await evaluate(page,`document.querySelector('#note-colors [data-color="green"]').click();document.querySelector('#note-done').click()`);
  await until(page,'document.querySelector("#note-save").textContent==="已保存"');
  assert.equal(await evaluate(page,`document.querySelector('[data-note-id="${red}"]').dataset.color`),'green');
  await evaluate(page,'document.querySelector("#note-delete").click()');
  await until(page,'!document.querySelector("#note-undo-bar").hidden');
  assert.equal(await evaluate(page,'document.querySelectorAll("#source-page .pdf-note-dot").length'),2);
  await evaluate(page,'document.querySelector("#note-undo").click()');
  await until(page,'document.querySelectorAll("#source-page .pdf-note-dot").length===3 && document.querySelector("#note-save").textContent==="已保存"');
  await page.send('Page.reload');await until(page,'document.querySelectorAll("#source-page .pdf-note-dot").length===3');
  await hover(red);assert.equal(await evaluate(page,'document.querySelector("#note-preview").textContent.trim()'),'保存重试后保留的笔记');
  assert.equal(await evaluate(page,`document.querySelector('[data-note-id="${red}"]').dataset.color`),'green');
  await evaluate(page,'document.querySelector("#note-close").click()');
  await jump(2);assert.equal(await evaluate(page,'document.querySelector("#source-page .pdf-note-dot").dataset.noteId'),secondPage);
  console.log('PASS resize anchoring, safe Markdown, save failure recovery, color editing and delete/undo persistence');
  await evaluate(page,'window.oldCanvas=document.querySelector("#source-page > canvas")');
  await page.send('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false});
  await until(page,'document.querySelector("#source-page > canvas")!==window.oldCanvas && document.querySelector("#source-page .pdf-note-dot")');
  // The same bytes loaded from a local file must share notes with their URL copy.
  return {red,yellow,green};
};
