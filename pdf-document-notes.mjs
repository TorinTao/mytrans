import { noteStore } from './pdf-note-store.mjs';
import { createLiveNote, bindNoteToolbar } from './pdf-live-note.mjs';

export function createDocumentNotes() {
  const $=id=>document.getElementById(id),editor=$('document-note-editor'),preview=$('document-note-preview');
  const drafts=new Map();
  let generation=0,documentId=null,current=null,loadFailed=false;
  const live=createLiveNote({
    source:editor,target:preview,
    placeholder:'写下想法、疑问、阅读要点…',
    onChange(markdown) {
      if(!current)return;
      current.record.markdown=markdown;current.record.updatedAt=Date.now();void save(current);
    }
  });
  live.setEditable(false);
  bindNoteToolbar($('document-note-format'),live);
  $('document-note-source').onclick=()=>{
    if(!current)return;
    const sourceMode=live.mode==='source';
    live.setMode(sourceMode?'live':'source');
    $('document-note-source').textContent=sourceMode?'Markdown':'预览';
    $('document-note-source').setAttribute('aria-pressed',String(!sourceMode));
    $('document-note-format').hidden=!sourceMode;
    $('document-note-source').title=sourceMode?'切换 Markdown 源码':'返回实时预览';
  };
  function status() {
    $('document-note-save').textContent=loadFailed?'加载失败':!current?'打开 PDF 后开始记录':current.error?'保存失败':current.pending?'保存中…':'已保存';
    $('document-note-save').classList.toggle('error',loadFailed || !!current?.error);
    $('document-note-retry').hidden=!(loadFailed || current?.error);
  }
  async function save(state) {
    const revision=++state.revision,record=structuredClone(state.record);
    state.pending++;state.error=false;status();
    try {await noteStore.put(record);}
    catch {if(state.revision===revision)state.error=true;}
    finally {state.pending--;if(state===current)status();}
  }
  async function load(id) {
    const version=++generation;documentId=id;current=null;loadFailed=false;editor.disabled=true;live.setEditable(false);status();
    try {
      const record=await noteStore.get('document:'+id);
      if(version!==generation)return;
      let state=drafts.get(id);
      if(!state || (!state.pending && !state.error)) {
        state={record:{id:'document:'+id,documentId:id,kind:'document',markdown:typeof record?.markdown==='string'?record.markdown:'',updatedAt:record?.updatedAt||Date.now()},revision:0,pending:0,error:false};
        drafts.set(id,state);
      }
      current=state;editor.disabled=false;
      live.setMode('live');live.setValue(state.record.markdown);live.setEditable(true);
      $('document-note-source').textContent='Markdown';$('document-note-source').setAttribute('aria-pressed','false');
      $('document-note-source').hidden=false;$('document-note-format').hidden=false;
      status();
    } catch {if(version===generation){loadFailed=true;status();}}
  }
  $('document-note-retry').onclick=()=>{if(loadFailed && documentId)void load(documentId);else if(current)void save(current);};
  window.addEventListener('beforeunload',event=>{if([...drafts.values()].some(d=>d.pending || d.error)){event.preventDefault();event.returnValue='';}});
  return {
    snapshot() {if(!current)throw new Error('全文笔记尚未加载，请稍后再保存');return structuredClone(current.record);},
    load,
    reset() {generation++;documentId=null;current=null;loadFailed=false;editor.value='';editor.disabled=true;live.setMode('live');live.setValue('');live.setEditable(false);$('document-note-source').hidden=true;$('document-note-format').hidden=true;status();}
  };
}
