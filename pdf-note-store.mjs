let database;
function openDatabase() {
  if(!database) database=new Promise((resolve,reject)=>{
    const request=indexedDB.open('context-translate-pdf-notes',1);
    request.onupgradeneeded=()=>{
      const store=request.result.createObjectStore('notes',{keyPath:'id'});
      store.createIndex('documentId','documentId');
    };
    request.onsuccess=()=>{const db=request.result;db.onversionchange=()=>{db.close();database=null;};resolve(db);};
    request.onerror=()=>{database=null;reject(request.error);};
  });
  return database;
}
async function transaction(mode,operation) {
  const db=await openDatabase();
  return new Promise((resolve,reject)=>{
    const tx=db.transaction('notes',mode),request=operation(tx.objectStore('notes'));
    tx.oncomplete=()=>resolve(request.result);
    tx.onabort=()=>reject(tx.error || new Error('笔记保存失败'));
    tx.onerror=()=>reject(tx.error || new Error('笔记保存失败'));
  });
}
export const noteStore={
  get:id=>transaction('readonly',s=>s.get(id)),
  list:documentId=>transaction('readonly',s=>s.index('documentId').getAll(documentId)),
  put:note=>transaction('readwrite',s=>s.put(note)),
  remove:id=>transaction('readwrite',s=>s.delete(id))
};
