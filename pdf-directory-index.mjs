import { readArchiveIndex } from './pdf-archive-store.mjs';

// Read metadata only. PDF bytes are loaded only after the user opens an entry.
export async function indexPdfDirectory(root,{signal,maxEntries=20000,maxDepth=32}={}) {
  const entries=[],folders=[],queue=[{folder:root,path:'',depth:0}];
  let visited=0,skipped=0,truncated=false;
  const check=()=>{if(signal?.aborted)throw new DOMException('目录扫描已取消','AbortError');};
  while(queue.length) {
    check();const {folder,path,depth}=queue.shift();
    try {
      const index=await readArchiveIndex(folder);check();
      entries.push({kind:'archive',folder,index,title:index.title,path:path||folder.name,modified:index.savedAt||0});
      // A saved paper is a single entry; do not list its generated PDFs or old versions.
      continue;
    }catch(error){if(error.name==='AbortError')throw error;}
    folders.push({folder,path});
    try {
      for await(const [name,handle] of folder.entries()) {
        check();if(++visited>maxEntries){truncated=true;break;}
        const relative=path?path+'/'+name:name;
        if(handle.kind==='directory') {
          if(depth>=maxDepth){truncated=true;continue;}
          queue.push({folder:handle,path:relative,depth:depth+1});
        } else if(/\.pdf$/i.test(name)) {
          try {const file=await handle.getFile();check();entries.push({kind:'pdf',file:handle,title:name,path:relative,modified:file.lastModified,size:file.size});}
          catch(error){if(error.name==='AbortError')throw error;skipped++;}
        }
      }
    }catch(error){if(error.name==='AbortError' || !path)throw error;skipped++;}
    if(visited>maxEntries)break;
  }
  return {entries,folders,skipped,truncated};
}
