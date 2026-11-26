const assert=require('node:assert/strict');

module.exports=async function testPdfNotes({page,evaluate,until,go,jump,screenshot,calls,sleep}) {
  await go('attention');
  await until(page,'!document.querySelector("#note-add").disabled');
  assert.equal(await evaluate(page,'!!document.querySelector(".reader-toolbar img") || [...document.querySelectorAll(".reader-toolbar a")].some(a=>a.getAttribute("href")?.includes("options.html"))'),false,'Reader header must not show the logo or settings link');
  assert.equal(await evaluate(page,'getComputedStyle(document.querySelector(".reader-toolbar")).display'),'none','The header must disappear once a paper is open');
  assert.equal(await evaluate(page,'document.querySelector("#tab-source").getAttribute("aria-selected")'),'true');
  assert.equal(await evaluate(page,'document.querySelector("#local-panel").hidden'),true);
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
  assert.ok(await evaluate(page,'document.querySelector("#note-preview").offsetWidth>0 && document.querySelector("#note-preview").isContentEditable'),'The note must use one editable live-preview surface');
  const converted=await evaluate(page,`(async()=>{const {htmlToMarkdown}=await import('/pdf-live-note.mjs');const host=document.createElement('div');host.innerHTML='<h1>标题</h1><p>普通 <strong>粗体</strong> 和 <em>斜体</em> 与 <code>行内代码</code></p><ul><li>项目</li></ul><blockquote>引用</blockquote>';return htmlToMarkdown(host);})()`);
  assert.match(converted,/# 标题/);assert.match(converted,/\*\*粗体\*\*/);assert.match(converted,/- 项目/);assert.match(converted,/> 引用/);assert.match(converted,/`行内代码`/);
  const formatted=await evaluate(page,`(async()=>{const {createLiveNote}=await import('/pdf-live-note.mjs');const source=document.createElement('textarea'),target=document.createElement('div');document.body.append(source,target);const live=createLiveNote({source,target});live.setValue('粗体');live.setEditable(true);target.focus();const range=document.createRange();range.selectNodeContents(target);const selection=getSelection();selection.removeAllRanges();selection.addRange(range);live.format('bold');const html=target.innerHTML;live.setEditable(false);source.remove();target.remove();return html;})()`);
  assert.match(formatted,/<(strong|b)>粗体<\/(strong|b)>/,'The format toolbar must apply to the live editor selection');
  await evaluate(page,'document.querySelector("#note-source").click()');
  assert.ok(await evaluate(page,'!document.querySelector("#note-editor").hidden && document.querySelector("#note-preview").hidden'),'Markdown source mode should replace the live surface');
  await evaluate(page,'document.querySelector("#note-source").click()');
  assert.ok(await evaluate(page,'document.querySelector("#note-preview").hidden===false && document.querySelector("#note-editor").hidden'),'Returning to live mode should show the rendered surface again');
  await screenshot('pdf-notes-edit');
  await evaluate(page,'document.querySelector("#note-close").click()');
  const yellow=await create('yellow',.55,.32,'## 待确认\n\n这里需要补充实验对比。');
  await evaluate(page,'document.querySelector("#note-close").click()');
  const green=await create('green',.72,.4,'## 已理解\n\n可以并行计算。');
  await evaluate(page,'document.querySelector("#note-close").click()');
  assert.equal(await evaluate(page,'document.querySelectorAll("#source-page .pdf-note-dot").length'),3);
  assert.equal(calls.length,apiCount,'Placing or editing notes must not invoke translation APIs');
  console.log('PASS three note colors, real pointer placement and live Markdown preview');

  // Double-clicking a blank part of the page creates a card; closing it empty deletes it again.
  const blank=await evaluate(page,`(()=>{
    const page=document.querySelector('#source-page'),r=page.getBoundingClientRect(),s=document.querySelector('#source-scroll').getBoundingClientRect();
    const top=Math.max(r.top+20,s.top+20),bottom=Math.min(r.bottom,s.bottom)-20;
    for(let y=top;y<bottom;y+=16)for(let x=r.left+20;x<r.right-20;x+=16){
      const el=document.elementFromPoint(x,y);
      if(el && el.closest('.pdf-page')===page && !el.closest('.textLayer span') && !el.closest('.pdf-note-dot'))return {x,y};
    }
    return null;
  })()`);
  assert.ok(blank,'The fixture must expose a blank area on the visible PDF page');
  await sleep(500);
  for(const clickCount of [1,2]) {
    await page.send('Input.dispatchMouseEvent',{type:'mousePressed',...blank,button:'left',clickCount});
    await page.send('Input.dispatchMouseEvent',{type:'mouseReleased',...blank,button:'left',clickCount});
  }
  await until(page,'!document.querySelector("#note-card").hidden && document.querySelector("#note-card").classList.contains("editing")');
  await until(page,'document.querySelectorAll("#source-page .pdf-note-dot").length===4');
  assert.equal(await evaluate(page,'document.querySelector("#note-editor").value'),'');
  await evaluate(page,'window.emptyNoteId=document.querySelector(".pdf-note-dot[aria-expanded=true]").dataset.noteId;document.querySelector("#note-close").click()');
  await until(page,'document.querySelectorAll("#source-page .pdf-note-dot").length===3');
  await sleep(150);
  assert.equal(await evaluate(page,`(async()=>{const store=(await import('/pdf-note-store.mjs')).noteStore;return !!(await store.get(window.emptyNoteId));})()`),false,'An empty card must not stay in local storage');
  console.log('PASS double-click blank page creates a note, empty card auto-deletes');

  const hover=async id=>{
    await until(page,`!!document.querySelector('[data-note-id="${id}"]')`);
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
  await page.send('Emulation.setDeviceMetricsOverride',{width:420,height:780,deviceScaleFactor:1,mobile:false});
  await until(page,'innerWidth===420');
  await evaluate(page,'document.querySelector("#tab-notes").click()');
  await until(page,'!document.querySelector("#notes").hidden && document.querySelector("#document-note-preview").offsetWidth>0');
  assert.ok(await evaluate(page,'(()=>{const p=document.querySelector("#document-note-preview").getBoundingClientRect(),s=document.querySelector("#result-scroll").getBoundingClientRect();return p.left>=s.left-1 && p.right<=s.right+1 && !document.querySelector("#document-note-format").hidden && !document.querySelector("#document-note-source").hidden;})()'),'The full-note live editor must fit a phone-width pane');
  await screenshot('pdf-document-notes-mobile');
  await evaluate(page,'document.querySelector("#tab-translation").click()');
  await page.send('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false});
  await until(page,'innerWidth===1440 && document.querySelector("#source-page .textLayer span")');
  // The same bytes loaded from a local file must share notes with their URL copy.
  return {red,yellow,green};
};
