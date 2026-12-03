const assert=require('node:assert/strict'),path=require('node:path'),{launch}=require('./browser-tool');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{const b=await launch();try{
 await b.send('Emulation.setDeviceMetricsOverride',{width:1280,height:900,deviceScaleFactor:1,mobile:false});await b.open('options.html');
 for(let i=0;i<100 && !await b.evaluate('document.querySelector("#baseUrl").value');i++)await sleep(50);
 await b.click('.side-nav a[href="#reading"]');assert.equal(await b.evaluate('document.querySelector("#reading").hidden'),false);
 await b.evaluate(`(()=>{const e=document.querySelector('#targetLang');e.value='测试语言';e.dispatchEvent(new Event('input',{bubbles:true}));})()`);
 assert.equal(await b.evaluate('document.querySelector("#save-state").textContent'),'有未保存的更改');
 await b.click('.side-nav a[href="#connection"]');assert.equal(await b.evaluate('document.querySelector("#targetLang").value'),'测试语言');
 await b.screenshot(path.join(__dirname,'options-browser-check.png'));
 await b.click('button[type=submit]');for(let i=0;i<100 && await b.evaluate('document.querySelector("#save-state").textContent')!=='设置已保存';i++)await sleep(30);
 assert.equal(await b.evaluate('(async()=> (await chrome.storage.local.get("targetLang")).targetLang)()'),'测试语言');
 await b.send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:false});
 await b.click('.side-nav a[href="#sites"]');assert.equal(await b.evaluate('document.querySelector("#sites").hidden'),false);
 assert.equal(await b.evaluate('document.documentElement.scrollWidth<=innerWidth'),true);await b.screenshot(path.join(__dirname,'options-browser-mobile.png'));
 console.log('PASS isolated Chromium extension: pointer navigation, drafts, actual storage, responsive layout and screenshots');
 }finally{await b.close();}})().catch(e=>{console.error(e);process.exitCode=1});

