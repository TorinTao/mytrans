import { validateTranslations } from './pdf-layout.mjs';
const INDEX='资料索引.json';
export const SESSION='阅读记录.json';
export const SOURCE='原文.pdf';
const schema='context-translate-library';
export async function rememberDirectory(handle) {
  const db=await preferences();
  await new Promise((resolve,reject)=>{const tx=db.transaction('preferences','readwrite');tx.objectStore('preferences').put(handle,'directory');tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);});db.close();
}
export async function rememberedDirectory() {
  const db=await preferences();
  const handle=await new Promise((resolve,reject)=>{const r=db.transaction('preferences').objectStore('preferences').get('directory');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});db.close();return handle;
}
function preferences() {
  return new Promise((resolve,reject)=>{const r=indexedDB.open('context-translate-library',1);r.onupgradeneeded=()=>r.result.createObjectStore('preferences');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
}
async function jsonFile(folder,name,maxSize=32*1024*1024) {
  const file=await (await folder.getFileHandle(name)).getFile();if(file.size>maxSize)throw new Error('阅读记录过大');return JSON.parse(await file.text());
}
export async function readArchiveIndex(folder) {
  const index=await jsonFile(folder,INDEX,65536);
  if(index.schema!==schema || index.version!==1 || !/^[a-f0-9]{64}$/.test(index.documentId) || typeof index.title!=='string' || index.title.length>500 || !/^保存-[\w-]+$/.test(index.revision) || !Number.isInteger(index.totalPages) || index.totalPages<1 || index.totalPages>500)throw new Error('资料索引格式不正确');
  return index;
}
export async function listArchives(root) {
  const entries=[];
  try {entries.push({folder:root,index:await readArchiveIndex(root)});}catch{}
  for await(const [,folder] of root.entries()) {
    if(folder.kind!=='directory')continue;
    try {entries.push({folder,index:await readArchiveIndex(folder)});}catch{}
  }
  return entries.sort((a,b)=>(b.index.savedAt||0)-(a.index.savedAt||0));
}
export async function writeFile(folder,name,contents) {
  const handle=await folder.getFileHandle(name,{create:true});
  const stream=await handle.createWritable();
  try {await stream.write(contents);await stream.close();}
  catch(error) {await stream.abort().catch(()=>{});throw error;}
}
export async function saveArchive(root,snapshot,source,exportFiles,progress=()=>{},existingFolder=null) {
  let folder=existingFolder;
  if(!folder)folder=(await listArchives(root)).find(e=>e.index.documentId===snapshot.documentId)?.folder;
  if(!folder) {
    const stem=snapshot.title.replace(/\.pdf$/i,'').replace(/[<>:"/\\|?*\u0000-\u001f]/g,'_').replace(/[. ]+$/g,'').slice(0,55)||'论文';
    folder=await root.getDirectoryHandle(stem+'-'+snapshot.documentId.slice(0,16),{create:true});
  }
  // A complete new revision is written before atomically replacing the index.
  // Interrupted saves cannot overwrite the previous readable revision.
  const revision='保存-'+new Date(snapshot.savedAt).toISOString().replace(/[:.]/g,'-')+'-'+crypto.randomUUID().slice(0,8);
  const output=await folder.getDirectoryHandle(revision,{create:true});
  progress('正在保存原始 PDF…');await writeFile(output,SOURCE,source);
  await exportFiles(output);
  progress('正在保存阅读记录…');await writeFile(output,SESSION,JSON.stringify(snapshot));
  const index={schema,version:1,documentId:snapshot.documentId,title:snapshot.title,revision,totalPages:snapshot.totalPages,translatedPages:snapshot.pages.filter(p=>p.complete).length,savedAt:snapshot.savedAt};
  await writeFile(folder,INDEX,JSON.stringify(index,null,2));return {folder,index};
}
export function validateSnapshot(value) {
  const fail=()=>{throw new Error('阅读记录损坏或版本不受支持');};
  if(!value || value.schema!=='context-translate-archive' || value.version!==1 || !/^[a-f0-9]{64}$/.test(value.documentId) || typeof value.title!=='string' || value.title.length>500 || !Number.isInteger(value.totalPages) || value.totalPages<1 || value.totalPages>500 || !Array.isArray(value.pages) || value.pages.length>value.totalPages || !Array.isArray(value.notes) || value.notes.length>10000 || !Number.isFinite(value.savedAt))fail();
  if(!Number.isInteger(value.pageNumber) || value.pageNumber<1 || value.pageNumber>value.totalPages || !['translation','summary','notes'].includes(value.tab))fail();
  if(value.scrollOffset!==undefined && (!Number.isFinite(value.scrollOffset) || value.scrollOffset < -1 || value.scrollOffset > 1))fail();
  if(value.targetLang!==undefined && (typeof value.targetLang!=='string' || !value.targetLang.trim() || value.targetLang.length>100))fail();
  if(value.summary!==undefined && (typeof value.summary!=='string' || value.summary.length>100000))fail();
  const pageIds=new Set(),noteIds=new Set();
  const box=b=>b && ['x','y','w','h'].every(k=>Number.isFinite(b[k]) && Math.abs(b[k])<100000) && b.w>=0 && b.h>=0;
  for(const page of value.pages) {
    if(!Number.isInteger(page.number) || page.number<1 || page.number>value.totalPages || pageIds.has(page.number) || !page.layout || !Array.isArray(page.layout.blocks) || page.layout.blocks.length>10000 || typeof page.layout.text!=='string' || typeof page.summary!=='string' || typeof page.complete!=='boolean' || !page.translations || typeof page.translations!=='object' || Array.isArray(page.translations))fail();
    if(page.formulas!==undefined && (!page.formulas || typeof page.formulas!=='object' || Array.isArray(page.formulas) || Object.values(page.formulas).some(v=>typeof v!=='string' || v.length>8000)))fail();
    pageIds.add(page.number);const ids=new Set();
    for(const block of page.layout.blocks) {
      if(!box(block) || typeof block.id!=='string' || !/^b\d+$/.test(block.id) || ids.has(block.id) || !['text','original'].includes(block.kind))fail();ids.add(block.id);
      if(block.kind==='text' && (typeof block.text!=='string' || !Array.isArray(block.maths) || !block.maths.every(m=>box(m) && /^⟦M\d+⟧$/.test(m.token))))fail();
      const t=page.translations[block.id];if(t!==undefined && (typeof t!=='string' || t.length>100000))fail();
      if(page.complete && block.kind==='text' && !t?.trim())fail();
    }
    if(page.layout.supplements && (!Array.isArray(page.layout.supplements) || !page.layout.supplements.every(box)))fail();
    const translated=page.layout.blocks.filter(b=>b.kind==='text' && Object.hasOwn(page.translations,b.id));
    if(Object.keys(page.translations).some(id=>!translated.some(b=>b.id===id)))fail();
    try{validateTranslations(JSON.stringify({translations:page.translations}),translated);}catch{fail();}
  }
  for(const note of value.notes) {
    if(!note || note.documentId!==value.documentId || typeof note.id!=='string' || noteIds.has(note.id) || typeof note.markdown!=='string' || note.markdown.length>100000 || !Number.isFinite(note.updatedAt))fail();noteIds.add(note.id);
    if(note.kind==='document') {if(note.id!=='document:'+value.documentId)fail();}
    else if(!/^[a-f0-9-]{36}$/.test(note.id) || !['red','yellow','green'].includes(note.color) || !Number.isInteger(note.page) || note.page<1 || note.page>value.totalPages || !Number.isFinite(note.x) || !Number.isFinite(note.y) || note.x<0 || note.x>1 || note.y<0 || note.y>1)fail();
  }
  if(value.context && (typeof value.context.topic!=='string' || !value.context.glossary || typeof value.context.glossary!=='object' || Array.isArray(value.context.glossary)))fail();
  return value;
}
export async function readArchive(entry) {
  const index=await readArchiveIndex(entry.folder),revision=await entry.folder.getDirectoryHandle(index.revision);
  const snapshot=validateSnapshot(await jsonFile(revision,SESSION));
  if(snapshot.documentId!==index.documentId || snapshot.totalPages!==index.totalPages)throw new Error('资料与阅读记录不匹配');
  const source=await (await revision.getFileHandle(SOURCE)).getFile();
  if(source.size>60*1024*1024)throw new Error('PDF 超过 60 MB');
  return {snapshot,source};
}
