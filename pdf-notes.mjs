import { marked } from './vendor/markdown/marked.mjs';
import DOMPurify from './vendor/markdown/purify.mjs';
import { noteStore } from './pdf-note-store.mjs';
import { createLiveNote, bindNoteToolbar } from './pdf-live-note.mjs';

const colors={red:'红色',yellow:'黄色',green:'绿色'};
export function renderNoteMarkdown(text,host) {
  host.innerHTML=DOMPurify.sanitize(marked.parse(text,{gfm:true,breaks:true}),{
    ALLOWED_TAGS:['p','br','hr','h1','h2','h3','h4','h5','h6','strong','em','del','blockquote','ul','ol','li','pre','code','a','img','table','thead','tbody','tr','th','td','input'],
    ALLOWED_ATTR:['href','src','alt','title','start','type','checked','disabled','align'],
    ALLOW_DATA_ATTR:false
  });
  for(const link of host.querySelectorAll('a')) {link.target='_blank';link.rel='noopener noreferrer';}
  for(const image of host.querySelectorAll('img')) {image.loading='lazy';image.referrerPolicy='no-referrer';}
  for(const input of host.querySelectorAll('input')) {input.type='checkbox';input.disabled=true;}
  if(!text.trim()) {const hint=document.createElement('p');hint.className='note-empty';hint.textContent='写下想法、疑问或阅读要点…';host.append(hint);}
}

export function createPdfNotes({onInteraction=()=>{}}={}) {
  const $=id=>document.getElementById(id),source=$('source-pages'),card=$('note-card');
  let documentId=null,page=0,notes=new Map(),active=null,editing=false,pinned=false,placing=false,color='yellow';
  const layers=new Map();
  let generation=0,hideTimer,undoTimer,deleted=null,pending=0,lastPlacement=0;
  const revisions=new Map(),failures=new Map(),discarded=new Set();
  const current=()=>notes.get(active);
  const marker=id=>source.querySelector(`[data-note-id="${id}"]`);
  const live=createLiveNote({
    source:$('note-editor'),target:$('note-preview'),
    placeholder:'写下想法、疑问或阅读要点…',
    onChange(markdown) {
      const note=current();if(!note)return;
      note.markdown=markdown;note.updatedAt=Date.now();void persist(note);
      marker(note.id)?.setAttribute('aria-label',`${colors[note.color]}笔记：${markdown.slice(0,60)||'空白笔记'}`);
    }
  });
  bindNoteToolbar($('note-format'),live);
  $('note-source').onclick=()=>{
    const sourceMode=live.mode==='source';
    live.setMode(sourceMode?'live':'source');
    $('note-source').textContent=sourceMode?'Markdown':'预览';
    $('note-source').setAttribute('aria-pressed',String(!sourceMode));
    $('note-format').hidden=!sourceMode;
    $('note-source').title=sourceMode?'切换 Markdown 源码':'返回实时预览';
  };
  function setPlacing(value) {
    placing=value && !!documentId && !!page;
    $('note-add').setAttribute('aria-pressed',String(placing));
    $('note-palette').hidden=!placing;source.classList.toggle('placing-note',placing);
    $('note-add').textContent=placing?'点击原文放置':'在原文添加笔记';
    for(const b of $('note-palette').querySelectorAll('button')) b.setAttribute('aria-pressed',String(b.dataset.color===color));
    if(placing) {onInteraction();close();}
  }
  function saveState() {
    const state=$('note-save');state.textContent=failures.has(active)?'保存失败，请重试':pending?'保存中…':'已保存';
    state.classList.toggle('error',failures.has(active));$('note-retry').hidden=!failures.has(active);
  }
  async function persist(note) {
    const copy=structuredClone(note),rev=(revisions.get(note.id)||0)+1;
    revisions.set(note.id,rev);pending++;saveState();
    try {
      await noteStore.put(copy);
      if(discarded.has(note.id)) {await noteStore.remove(note.id);failures.delete(note.id);}
      else if(revisions.get(note.id)===rev) failures.delete(note.id);
    }
    catch {if(!discarded.has(note.id) && revisions.get(note.id)===rev) failures.set(note.id,copy);}
    finally {pending--;saveState();}
  }
  function isEmpty(note) {return !!note && !note.markdown.trim();}
  function discardEmpty(note) {
    if(!isEmpty(note))return;
    discarded.add(note.id);failures.delete(note.id);notes.delete(note.id);
    if(active===note.id){active=null;editing=false;pinned=false;card.hidden=true;}
    render();noteStore.remove(note.id).catch(()=>{});
  }
  function close() {
    const note=current();if(isEmpty(note))discardEmpty(note);
    clearTimeout(hideTimer);active=null;editing=false;pinned=false;card.hidden=true;
    for(const dot of source.querySelectorAll('.pdf-note-dot')) dot.setAttribute('aria-expanded','false');
  }
  function position() {
    if(card.hidden) return;
    const dot=marker(active);if(!dot){close();return;}
    const a=dot.getBoundingClientRect(),pane=$('source-scroll').getBoundingClientRect();
    const top=Math.max(12,pane.top+8),bottom=innerHeight-12;
    if(a.bottom<pane.top || a.top>pane.bottom) {close();return;}
    card.style.maxHeight=Math.max(80,bottom-top)+'px';
    const w=card.offsetWidth,h=card.offsetHeight,gap=10;
    let x=a.right+gap,y=a.top;
    if(x+w>innerWidth-12) x=a.left-w-gap;
    if(x<12) {x=Math.max(12,Math.min(a.left,innerWidth-w-12));y=a.bottom+gap;if(y+h>bottom)y=a.top-h-gap;}
    card.style.left=x+'px';card.style.top=Math.max(top,Math.min(y,bottom-h))+'px';
  }
  function open(id,edit=false,pin=false) {
    if(pinned && !pin) return;
    if(active && active!==id)discardEmpty(current());
    const note=notes.get(id);if(!note)return;
    clearTimeout(hideTimer);onInteraction();active=id;editing=edit;pinned=pin;
    card.hidden=false;card.classList.toggle('editing',editing);card.dataset.color=note.color;
    $('note-edit').hidden=editing;$('note-done').hidden=!editing;
    $('note-source').hidden=!editing;$('note-format').hidden=!editing;
    $('note-source').textContent='Markdown';$('note-source').setAttribute('aria-pressed','false');
    live.setMode('live');live.setValue(note.markdown);live.setEditable(editing);
    $('note-title').textContent=`第 ${note.page} 页 · 笔记`;saveState();
    for(const b of $('note-colors').querySelectorAll('button')) b.setAttribute('aria-pressed',String(b.dataset.color===note.color));
    for(const dot of source.querySelectorAll('.pdf-note-dot')) dot.setAttribute('aria-expanded',String(dot.dataset.noteId===id));
    position();if(edit)live.focus();
  }
  function scheduleClose() {clearTimeout(hideTimer);if(!pinned)hideTimer=setTimeout(close,260);}
  function render() {
    for(const layer of layers.values())layer.replaceChildren();
    for(const note of notes.values()) {
      const layer=layers.get(note.page);if(!layer)continue;
      const dot=document.createElement('button');dot.className='pdf-note-dot';dot.dataset.noteId=note.id;dot.dataset.color=note.color;
      dot.style.left=note.x*100+'%';dot.style.top=note.y*100+'%';
      dot.setAttribute('aria-label',`${colors[note.color]}笔记：${note.markdown.slice(0,60)||'空白笔记'}`);
      dot.setAttribute('aria-controls','note-card');dot.setAttribute('aria-expanded',String(active===note.id));
      dot.onmouseenter=()=>open(note.id);dot.onmouseleave=scheduleClose;dot.onfocus=()=>open(note.id);
      dot.onclick=event=>{event.stopPropagation();setPlacing(false);open(note.id,false,true);};
      layer.append(dot);
    }
  }
  for(const id of ['note-palette','note-colors']) {
    for(const [value,label] of Object.entries(colors)) {
      const button=document.createElement('button');button.type='button';button.className='note-color';button.dataset.color=value;
      button.setAttribute('aria-label',label);button.title=label;
      button.onclick=()=>{
        if(id==='note-palette') {color=value;setPlacing(true);}
        else if(current()) {current().color=value;current().updatedAt=Date.now();void persist(current());card.dataset.color=value;render();for(const b of $('note-colors').children)b.setAttribute('aria-pressed',String(b===button));}
      };$(id).append(button);
    }
  }
  function addNote(host,clientX,clientY) {
    if(!documentId)return;
    const rect=host.getBoundingClientRect();
    const note={id:crypto.randomUUID(),documentId,page:Number(host.dataset.pageNumber),x:Math.max(.01,Math.min(.99,(clientX-rect.left)/rect.width)),y:Math.max(.01,Math.min(.99,(clientY-rect.top)/rect.height)),color,markdown:'',createdAt:Date.now(),updatedAt:Date.now()};
    notes.set(note.id,note);setPlacing(false);render();open(note.id,true,true);void persist(note);
  }
  $('note-add').onclick=()=>setPlacing(!placing);
  source.addEventListener('pointerdown',event=>{
    if(placing && !event.target.closest('.pdf-note-dot')) {event.preventDefault();event.stopPropagation();}
  },true);
  source.addEventListener('click',event=>{
    if(!placing || event.target.closest('.pdf-note-dot'))return;
    event.preventDefault();event.stopPropagation();
    const host=event.target.closest('.pdf-page');if(!host || !host.querySelector(':scope > canvas'))return;
    lastPlacement=Date.now();addNote(host,event.clientX,event.clientY);
  },true);
  source.addEventListener('dblclick',event=>{
    if(Date.now()-lastPlacement<500 || event.target.closest('.pdf-note-dot') || event.target.closest('.textLayer span'))return;
    const host=event.target.closest('.pdf-page');if(!host || !host.querySelector(':scope > canvas'))return;
    event.preventDefault();event.stopPropagation();
    addNote(host,event.clientX,event.clientY);
  },true);
  card.addEventListener('mouseenter',()=>clearTimeout(hideTimer));card.addEventListener('mouseleave',scheduleClose);
  card.addEventListener('focusin',()=>{pinned=true;clearTimeout(hideTimer);});
  $('note-close').onclick=close;
  $('note-edit').onclick=()=>open(active,true,true);
  $('note-done').onclick=()=>{if(isEmpty(current()))close();else open(active,false,true);};
  $('note-retry').onclick=()=>{if(current())void persist(current());};
  $('note-delete').onclick=async()=>{
    const note=current();if(!note)return;
    try {
      discarded.add(note.id);
      await noteStore.remove(note.id);failures.delete(note.id);notes.delete(note.id);close();render();
      deleted=note;$('note-undo-bar').hidden=false;clearTimeout(undoTimer);undoTimer=setTimeout(()=>{$('note-undo-bar').hidden=true;deleted=null;},10000);
    } catch {discarded.delete(note.id);$('note-save').textContent='删除失败，请重试';}
  };
  $('note-undo').onclick=()=>{
    if(!deleted)return;const note=deleted;deleted=null;clearTimeout(undoTimer);$('note-undo-bar').hidden=true;
    discarded.delete(note.id);
    if(note.documentId===documentId) {notes.set(note.id,note);render();}void persist(note);
  };
  document.addEventListener('pointerdown',event=>{
    if(!card.contains(event.target) && !event.target.closest('.pdf-note-dot') && !event.target.closest('#note-tools'))close();
  });
  document.addEventListener('keydown',event=>{if(event.key==='Escape'){close();setPlacing(false);}});
  $('source-scroll').addEventListener('scroll',position,{passive:true});
  window.addEventListener('resize',close);
  window.addEventListener('beforeunload',event=>{if(pending || failures.size){event.preventDefault();event.returnValue='';}});
  return {
    snapshot() {if(!documentId)throw new Error('页内笔记尚未加载，请稍后再保存');return structuredClone([...notes.values()]);},
    get placing(){return placing;},
    reset() {generation++;documentId=null;notes=new Map();page=0;layers.clear();close();setPlacing(false);$('note-add').disabled=true;$('note-undo-bar').hidden=true;deleted=null;},
    async load(id) {
      const version=++generation;
      try {
        const saved=await noteStore.list(id);if(version!==generation)return;
        documentId=id;
        for(const note of saved)if(typeof note.markdown==='string' && !note.markdown.trim()) {discarded.add(note.id);void noteStore.remove(note.id).catch(()=>{});}
        notes=new Map(saved.filter(n=>colors[n.color] && Number.isFinite(n.x+n.y) && typeof n.markdown==='string' && n.markdown.trim()).map(n=>[n.id,n]));
        // Retain failed drafts when navigating away and back within this reader.
        for(const draft of failures.values()) if(draft.documentId===id)notes.set(draft.id,draft);
        $('note-add').title='在 PDF 上放置笔记';
      } catch {if(version===generation)$('note-add').title='无法打开本地笔记存储，请重新打开阅读器';}
    },
    setActive(number) {page=number;$('note-add').disabled=!documentId || !layers.has(page);},
    mount(number,host) {const layer=document.createElement('div');layer.className='pdf-notes-layer';host.append(layer);layers.set(number,layer);if(page===number)$('note-add').disabled=!documentId;render();},
    unmount(number) {layers.delete(number);if(current()?.page===number)close();if(page===number)$('note-add').disabled=true;}
  };
}
