import { noteStore } from './pdf-note-store.mjs';
import { renderNoteMarkdown } from './pdf-notes.mjs';

export function createDocumentNotes() {
  const $=id=>document.getElementById(id),editor=$('document-note-editor'),preview=$('document-note-preview');
  const drafts=new Map();
  let generation=0,documentId=null,current=null,loadFailed=false;
  function status() {
    $('document-note-save').textContent=loadFailed?'加载失败':!current?'打开 PDF 后开始记录':current.error?'保存失败':current.pending?'保存中…':'已保存';
    $('document-note-save').classList.toggle('error',loadFailed || !!current?.error);
    $('document-note-retry').hidden=!(loadFailed || current?.error);
  }
  function render() {renderNoteMarkdown(editor.value,preview);}
  async function save(state) {
    const revision=++state.revision,record=structuredClone(state.record);
    state.pending++;state.error=false;status();
    try {await noteStore.put(record);}
    catch {if(state.revision===revision)state.error=true;}
    finally {state.pending--;if(state===current)status();}
  }
  async function load(id) {
    const version=++generation;documentId=id;current=null;loadFailed=false;editor.disabled=true;status();
    try {
      const record=await noteStore.get('document:'+id);
      if(version!==generation)return;
      let state=drafts.get(id);
      if(!state || (!state.pending && !state.error)) {
        state={record:{id:'document:'+id,documentId:id,kind:'document',markdown:typeof record?.markdown==='string'?record.markdown:'',updatedAt:record?.updatedAt||Date.now()},revision:0,pending:0,error:false};
        drafts.set(id,state);
      }
      current=state;editor.value=state.record.markdown;editor.disabled=false;render();status();
    } catch {if(version===generation){loadFailed=true;status();}}
  }
  editor.addEventListener('input',()=>{
    if(!current)return;
    current.record.markdown=editor.value;current.record.updatedAt=Date.now();render();void save(current);
  });
  $('document-note-retry').onclick=()=>{if(loadFailed && documentId)void load(documentId);else if(current)void save(current);};
  window.addEventListener('beforeunload',event=>{if([...drafts.values()].some(d=>d.pending || d.error)){event.preventDefault();event.returnValue='';}});
  return {
    snapshot() {if(!current)throw new Error('全文笔记尚未加载，请稍后再保存');return structuredClone(current.record);},
    load,
    reset() {generation++;documentId=null;current=null;loadFailed=false;editor.value='';editor.disabled=true;render();status();}
  };
}
