import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createServer} from 'node:http';
import {mkdtemp, cp, readFile, writeFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, resolve, dirname} from 'node:path';
import {fileURLToPath} from 'node:url';

const brave = process.argv[2] || 'C:/Program Files/BraveSoftware/Brave-Browser/Application/brave.exe';
const base = await mkdtemp(join(tmpdir(),'3wa-encoding-'));
const ext = join(base,'extension');
const profile = join(base,'profile');
let csvSeen = false;
const server = createServer((req,res) => {
  if(req.url === '/robots.txt'){res.writeHead(404).end();return;}
  if (req.url.startsWith('/data?')) {
    const json=req.url.includes('format=json');
    const mime=json ? 'application/json' : csvSeen ? 'text/csv' : 'text/plain';
    if(!json) csvSeen=true; // Chromium downloads direct text/csv before there is a document to right-click.
    res.setHeader('Content-Type',mime+'; charset=windows-1252');
    res.setHeader('Cache-Control','no-store');
    const sample=Buffer.from('a4a4a4e5','hex');
    return res.end(json ? Buffer.concat([Buffer.from('{"value":"'),sample,Buffer.from('"}')]) : sample);
  }
  if (req.url.startsWith('/source.js')) {
    res.setHeader('Content-Type','application/javascript; charset=windows-1252');
    res.setHeader('Cache-Control','no-store');
    res.end(Buffer.concat([Buffer.from('// '),Buffer.from('a4a4a4e5','hex')]));
    return;
  }
  const mime = req.url === '/plain' ? 'text/plain' : 'text/html';
  res.setHeader('Content-Type', mime + '; charset=windows-1252');
  res.setHeader('Cache-Control','no-store');
  const text = Buffer.from('a4a4a4e5','hex'); // Big5 中文
  if (mime === 'text/plain') res.end(text);
  else res.end(Buffer.concat([Buffer.from('<!doctype html><p id="sample">'),text,Buffer.from('</p>')]));
});
const sleep = ms => new Promise(r=>setTimeout(r,ms));
async function until(f) {
  for(let i=0;i<75;i++){try{const q=await f();if(q)return q;}catch{} await sleep(200);}
  throw new Error('Timeout waiting for browser');
}
async function cdp(url) {
  const ws = new WebSocket(url);
  await new Promise((yes,no)=>{ws.onopen=yes;ws.onerror=no;});
  let id=0;
  const pending = new Map();
  ws.onmessage = ev => {
    const r=JSON.parse(ev.data);
    const f=pending.get(r.id);if(f){pending.delete(r.id);f(r);}
  };
  return {
    close:()=>ws.close(),
    async cmd(method,params={}) {
      const n=++id;
      const response=await new Promise((yes,no)=>{
        pending.set(n,yes);
        ws.send(JSON.stringify({id:n,method,params}));
        const timer=setTimeout(()=>{if(pending.delete(n))no(new Error(method+' timeout'));},7000);
        timer.unref();
      });
      if(response.error)throw Error(response.error.message);
      return response.result;
    }
  };
}
async function evaluate(target,expression) {
  const r=await target.cmd('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true,userGesture:true});
  if(r.exceptionDetails)throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
  return r.result.value;
}
let browser;
let sockets=[];
try {
  await cp(join(dirname(fileURLToPath(import.meta.url)),'../extension'),ext,{recursive:true});
  const workerFile=join(ext,'background.mjs');
  const workerSource=await readFile(workerFile,'utf8');
  await writeFile(workerFile,workerSource.replace('chrome.permissions.request(', 'chrome.permissions.contains(')
    + '\nglobalThis.__testChangeEncoding = changeEncoding;\nglobalThis.__testRefreshMenu = refreshMenu;\n');
  const p=join(ext,'manifest.json');
  const manifest=JSON.parse(await readFile(p,'utf8'));
  // Only this disposable fixture is pre-authorized for localhost, to avoid a headful prompt.
  manifest.host_permissions=['http://127.0.0.1/*'];
  await writeFile(p,JSON.stringify(manifest));
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const origin='http://127.0.0.1:' + server.address().port;
  const url=origin+'/index';
  let browserError='';
  browser=spawn(brave,['--headless=new','--no-first-run','--no-default-browser-check','--disable-background-networking','--remote-debugging-port=0','--user-data-dir='+profile,'--disable-extensions-except='+ext,'--load-extension='+ext,url],{windowsHide:true,stdio:['ignore','ignore','pipe']});
  browser.on('error',e=>{browserError=String(e);});
  browser.stderr.on('data', chunk => {browserError=(browserError+chunk).slice(-3000);});
  const port=await until(async()=> (await readFile(join(profile,'DevToolsActivePort'),'utf8')).split(/\r?\n/)[0]).catch(e=>{throw Error(e.message+'\n'+browserError);});
  const baseUrl='http://127.0.0.1:'+port;
  const list=async()=>await (await fetch(baseUrl+'/json/list')).json();
  const sw=await until(async()=>(await list()).find(t=>t.type==='service_worker'&&t.url.endsWith('/background.mjs'))).catch(e=>{throw Error(e.message+'\n'+browserError);});
  const newTab=await fetch(baseUrl+'/json/new?'+encodeURIComponent(url),{method:'PUT'});
  assert.ok(newTab.ok,'open second tab');
  const targets=await until(async()=>{const a=(await list()).filter(t=>t.type==='page'&&t.url===url);return a.length===2&&a;});
  const [worker, first, second]=await Promise.all([sw,...targets].map(x=>cdp(x.webSocketDebuggerUrl)));
  sockets=[worker,first,second];
  const content=target=>evaluate(target,'document.body?.innerText');
  assert.notEqual(await until(()=>content(first)), '中文');
  const change=async (encoding, address)=>evaluate(worker,
    '(async()=>{const [tab]=await chrome.tabs.query({url:'+
    JSON.stringify(address)+'});await globalThis.__testChangeEncoding({menuItemId:'+JSON.stringify(encoding)+',pageUrl:'+JSON.stringify(address)+'},tab);return true;})()');
  assert.equal(await change('big5',url),true);
  await until(async()=> (await content(first))==='中文' || (await content(second))==='中文');
  const a=await content(first), b=await content(second);
  assert.equal([a,b].filter(v=>v==='中文').length,1);
  const chosen=a===String.fromCodePoint(20013,25991) ? first : second;
  const other=chosen===first ? second : first;
  await chosen.cmd('Page.bringToFront');
  assert.equal(await evaluate(worker,'globalThis.__testRefreshMenu()'),'big5');
  await other.cmd('Page.bringToFront');
  assert.equal(await evaluate(worker,'globalThis.__testRefreshMenu()'),'default');
  await chosen.cmd('Page.navigate',{url:origin+'/plain'});
  await until(async()=> (await evaluate(chosen,'location.pathname'))==='/plain' && (await content(chosen))==='中文');
  assert.equal(await evaluate(chosen,'document.contentType'),'text/plain');
  await change('default',origin+'/plain');
  await until(async()=>{const x=await content(chosen);return x && x!=='中文';});
  assert.deepEqual(await evaluate(worker,'chrome.declarativeNetRequest.getSessionRules()'),[]);
  await chosen.cmd('Page.navigate',{url:origin+'/source.js?v=1'});
  await until(async()=> (await evaluate(chosen,'location.search'))==='?v=1' && (await content(chosen))?.startsWith('// '));
  assert.notEqual(await content(chosen),'// 中文');
  await change('big5',origin+'/source.js?v=1');
  await until(async()=> (await content(chosen))==='// 中文');
  assert.equal(await evaluate(chosen,'document.contentType'),'text/plain');
  await chosen.cmd('Page.navigate',{url:origin+'/source.js?v=2'});
  await until(async()=> (await evaluate(chosen,'location.search'))==='?v=2' && (await content(chosen))!=='// 中文');
  for (const format of ['json','csv']) {
    const link=origin+'/data?format='+format;
    const word=String.fromCodePoint(20013,25991);
    await chosen.cmd('Page.navigate',{url:link});
    await until(async()=> (await evaluate(chosen,'location.href'))===link && (await content(chosen)));
    assert.ok(!(await content(chosen)).includes(word));
    await change('big5',link);
    await until(async()=> (await content(chosen))?.includes(word));
    assert.equal(await evaluate(chosen,'document.contentType'),'text/plain');
    if (format === 'csv') continue; // Restoring Chromium's native CSV behavior starts a download.
    await change('default',link);
    await until(async()=> !(await content(chosen))?.includes(word));
  }
  const viewer=sw.url.replace('background.mjs','viewer.html');
  await chosen.cmd('Page.navigate',{url:viewer});
  await until(async()=>await evaluate(chosen,'Boolean(document.querySelector("#encoding option"))'));
  const samplePath=join(base,'sample.csv');
  await writeFile(samplePath,Buffer.from('a4a4a4e5','hex'));
  const {root}=await chosen.cmd('DOM.getDocument');
  const {nodeId}=await chosen.cmd('DOM.querySelector',{nodeId:root.nodeId,selector:'#file'});
  await chosen.cmd('DOM.setFileInputFiles',{nodeId,files:[samplePath]});
  await until(async()=>await evaluate(chosen,'Boolean(document.querySelector("#preview").textContent)'));
  await evaluate(chosen,'{const x=document.querySelector("#encoding"); x.value="big5"; x.dispatchEvent(new Event("change"));}');
  assert.equal(await evaluate(chosen,'document.querySelector("#preview").textContent'),String.fromCodePoint(20013,25991));
  console.log('PASS Brave: local CSV viewer changes encoding without navigation');
  console.log('PASS Brave: active-tab check mark state and direct JSON/CSV decoding');
  console.log('PASS Brave: direct JS source as inert text, query isolation');
  console.log('PASS Brave: wrong charset → Big5, tab isolation, text/plain MIME, restore website default');
} finally {
  sockets.forEach(x=>x.close());
  if(browser && browser.exitCode===null && browser.pid){
    await new Promise(r=>{browser.once('close',r);browser.kill();setTimeout(r,3000).unref();});
  }
  server.close();
  assert.equal(dirname(base),resolve(tmpdir()));
  try{await rm(base,{recursive:true,force:true,maxRetries:7,retryDelay:300});}catch{console.error('Temporary test folder retained by Brave:',base);}
}
