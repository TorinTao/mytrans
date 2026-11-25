const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),{spawn}=require('node:child_process');
const root=path.resolve(__dirname,'..'),sleep=ms=>new Promise(r=>setTimeout(r,ms));
function connect(url){return new Promise((resolve,reject)=>{const ws=new WebSocket(url),pending=new Map();let id=0;ws.onerror=()=>reject(new Error('无法连接 Chrome'));ws.onopen=()=>resolve({send(method,params={}){return new Promise((ok,fail)=>{const n=++id;pending.set(n,{ok,fail});ws.send(JSON.stringify({id:n,method,params}));});},close:()=>ws.close()});ws.onmessage=e=>{const m=JSON.parse(e.data),p=pending.get(m.id);if(p){pending.delete(m.id);m.error?p.fail(new Error(m.error.message)):p.ok(m.result);}};});}
async function launch(){
 const profile=fs.mkdtempSync(path.join(os.tmpdir(),'ctx-webcheck-'));
 const chrome=spawn(process.env.CHROME_PATH||'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',['--headless=new','--disable-gpu','--no-sandbox','--no-first-run','--enable-unsafe-extension-debugging','--remote-debugging-port=0','--user-data-dir='+profile,'about:blank'],{stdio:'ignore',windowsHide:true});let browser,page;
 try{
  const portFile=path.join(profile,'DevToolsActivePort');for(let i=0;i<100&&!fs.existsSync(portFile);i++)await sleep(100);if(!fs.existsSync(portFile))throw Error('Chrome 启动失败');
  const port=fs.readFileSync(portFile,'utf8').split('\n')[0],base='http://127.0.0.1:'+port;
  browser=await connect((await(await fetch(base+'/json/version')).json()).webSocketDebuggerUrl);
  const loaded=await browser.send('Extensions.loadUnpacked',{path:root});
  const targets=await(await fetch(base+'/json/list')).json();page=await connect(targets.find(t=>t.type==='page').webSocketDebuggerUrl);
  await page.send('Page.enable');await page.send('Runtime.enable');
  const evaluate=async expression=>{const result=await page.send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(result.exceptionDetails)throw Error(result.exceptionDetails.exception?.description||result.exceptionDetails.text);return result.result?.value;};
  return {id:loaded.id,send:page.send,evaluate,async open(relative){await page.send('Page.navigate',{url:'chrome-extension://'+loaded.id+'/'+relative});for(let i=0;i<100;i++){await sleep(50);if(await evaluate('document.readyState === "complete"'))return;}throw Error('页面加载超时');},async click(selector){const rect=await evaluate(`(()=>{const el=document.querySelector(${JSON.stringify(selector)});if(!el)throw Error('找不到元素');el.scrollIntoView({block:'center'});const r=el.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2,width:r.width,height:r.height};})()`);if(!rect.width||!rect.height)throw Error('元素不可见：'+selector);for(const type of ['mouseMoved','mousePressed','mouseReleased'])await page.send('Input.dispatchMouseEvent',{type,x:rect.x,y:rect.y,button:type==='mouseMoved'?'none':'left',clickCount:type==='mouseMoved'?0:1});},async screenshot(file){const shot=await page.send('Page.captureScreenshot',{format:'png'});fs.writeFileSync(file,Buffer.from(shot.data,'base64'));},async close(){await browser.send('Browser.close').catch(()=>{});page.close();browser.close();if(chrome.exitCode===null)await Promise.race([new Promise(r=>chrome.once('exit',r)),sleep(3000)]);try{fs.rmSync(profile,{recursive:true,force:true,maxRetries:8,retryDelay:300});}catch{}}};
 }catch(e){if(browser)await browser.send('Browser.close').catch(()=>{});else chrome.kill();throw e;}
}
module.exports={launch};
