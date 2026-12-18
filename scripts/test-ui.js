const {spawn}=require('node:child_process');
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const http=require('node:http');
const assert=require('node:assert/strict');
const dist=path.resolve(__dirname,'../client/dist');
const edge=process.env.EDGE_PATH||'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'eserbisyo-ui-test-'));
const stats={pending:3,forPayment:2,processing:4,ready:1,totalRequests:10,totalCollections:12345,todayCollections:100,weekCollections:100,monthCollections:100,pendingResidents:1,recentPayments:[],documentDemand:[{name:'Clearance',value:8}],trendData:[{date:'Dec 15',count:5},{date:'Dec 16',count:4}]};
const report={kpi:{total:10,issued:2,avg_hours:4},status:[{name:'Pending',value:3}],monthly:[{name:'December',value:10}],demographics:[{name:'18-29',value:4}],services:[{name:'Clearance',value:10}]};
const news=[{announcement_id:1,title:'Synthetic announcement',content_body:'Synthetic test only',posted_by:1,posted_by_name:'Test admin',target_audience:'All',date_posted:'2026-12-18T10:00:00+08:00',status:'Published',is_pinned:1}];
let browser,ws;
const server=http.createServer((req,res)=>{
 const url=new URL(req.url,'http://127.0.0.1');
 if(url.pathname==='/api/v1/public/events'){res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-cache'});res.end(': smoke fixture\n\n');return;}
 if(url.pathname.startsWith('/api/')){
  const values={'/api/v1/public/settings':{resident_registration_enabled:'true',document_requests_enabled:'true'},'/api/v1/admin/dashboard-stats':stats,'/api/v1/admin/analytics':report,'/api/v1/admin/announcements':news,'/api/v1/admin/requests':[]};
  res.setHeader('Content-Type','application/json');
  if(url.pathname==='/api/v1/admin/profile/security-check')return res.end(JSON.stringify({mustChange:false,role:'Super Admin'}));
  return res.end(JSON.stringify({status:'success',data:values[url.pathname]??[]}));
 }
 const relative=url.pathname.startsWith('/assets/')?url.pathname.slice(1):'index.html';
 const file=path.resolve(dist,relative);
 if(!file.startsWith(dist+path.sep)||!fs.existsSync(file)){res.writeHead(404);return res.end();}
 const mime={'.js':'text/javascript','.css':'text/css','.html':'text/html','.svg':'image/svg+xml','.png':'image/png','.woff2':'font/woff2'}[path.extname(file)]||'application/octet-stream';
 res.setHeader('Content-Type',mime);fs.createReadStream(file).pipe(res);
});
async function retry(fn){let last;for(let i=0;i<60;i++){try{return await fn();}catch(e){last=e;await delay(250);}}throw last;}
async function run(){
 assert.ok(fs.existsSync(edge),'Microsoft Edge executable not found. Set EDGE_PATH.');
 assert.ok(fs.existsSync(path.join(dist,'index.html')),'Build the client first.');
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
 const base='http://127.0.0.1:'+server.address().port;
 browser=spawn(edge,['--headless=new','--disable-gpu','--no-first-run','--no-default-browser-check','--remote-debugging-port=0','--user-data-dir='+profile,'about:blank'],{windowsHide:true,stdio:'ignore'});
 const debugPort=await retry(()=>Number(fs.readFileSync(path.join(profile,'DevToolsActivePort'),'utf8').split(/\r?\n/)[0]));
 const targets=await (await fetch('http://127.0.0.1:'+debugPort+'/json/list')).json();
 ws=new WebSocket(targets.find(t=>t.type==='page').webSocketDebuggerUrl);
 await new Promise((resolve,reject)=>{ws.addEventListener('open',resolve,{once:true});ws.addEventListener('error',reject,{once:true});});
 let id=0;const calls=new Map();const exceptions=[],chartWarnings=[];
 ws.addEventListener('message',event=>{
  const m=JSON.parse(event.data);
  if(m.id&&calls.has(m.id)){const {resolve,reject}=calls.get(m.id);calls.delete(m.id);m.error?reject(Error(m.error.message)):resolve(m.result);}
  if(m.method==='Runtime.exceptionThrown')exceptions.push(m.params.exceptionDetails.exception?.description||m.params.exceptionDetails.text);
  if(m.method==='Runtime.consoleAPICalled'&&m.params.args.some(a=>/width\(-1\)|height\(-1\)/.test(String(a.value))))chartWarnings.push(m.params.args);
 });
 function cdp(method,params={}){return new Promise((resolve,reject)=>{const requestId=++id;calls.set(requestId,{resolve,reject});ws.send(JSON.stringify({id:requestId,method,params}));setTimeout(()=>{if(calls.delete(requestId))reject(Error('CDP timeout: '+method));},10000).unref();});}
 const evaluate=async expression=>(await cdp('Runtime.evaluate',{expression,returnByValue:true})).result.value;
 await cdp('Runtime.enable');await cdp('Page.enable');
 await cdp('Page.addScriptToEvaluateOnNewDocument',{source:"localStorage.setItem('token','synthetic-ui-test');localStorage.setItem('role','Super Admin');localStorage.setItem('first_name','Test');localStorage.setItem('user_id','1');"});
 for(const width of [360,768,1280]){
  await cdp('Emulation.setDeviceMetricsOverride',{width,height:800,deviceScaleFactor:1,mobile:width<768});
  for(const [route,text,charts] of [['dashboard','Overview Dashboard',true],['superadmin','Command Center',false],['announcements','Synthetic announcement',false],['analytics','Analytics and reporting',true]]){
   await cdp('Page.navigate',{url:base+'/admin/'+route});
   await retry(async()=>{const ready=await evaluate('document.readyState==="complete" && document.body.innerText.includes('+JSON.stringify(text)+') && '+(charts?'document.querySelectorAll(".recharts-surface").length>0':'true'));assert.ok(ready);});
   await delay(250);
   const dims=await evaluate('({width:innerWidth,scroll:document.documentElement.scrollWidth,main:document.querySelector("main")?.clientWidth,mainScroll:document.querySelector("main")?.scrollWidth,charts:[...document.querySelectorAll(".recharts-surface")].map(e=>[e.getBoundingClientRect().width,e.getBoundingClientRect().height])})');
   assert.ok(dims.scroll<=dims.width+2,route+' page overflow at '+width+': '+JSON.stringify(dims));
   assert.ok(dims.mainScroll<=dims.main+2,route+' content overflow at '+width+': '+JSON.stringify(dims));
   if(charts)assert.ok(dims.charts.every(([w,h])=>w>0&&h>0),route+' invalid chart dimensions');
   console.log('PASS',width+'px',route,JSON.stringify(dims));
  }
 }
 assert.deepEqual(exceptions,[]);assert.deepEqual(chartWarnings,[]);console.log('PASS: 12 responsive browser checks with synthetic API data.');
 try{await cdp('Browser.close');}catch{}
}
run().catch(e=>{console.error(e);process.exitCode=1;}).finally(async()=>{
 ws?.close();server.closeAllConnections();server.close();if(browser&&!browser.killed){browser.kill();await delay(1000);}
 const target=path.resolve(profile);if(path.dirname(target)===path.resolve(os.tmpdir())&&path.basename(target).startsWith('eserbisyo-ui-test-'))try{fs.rmSync(target,{recursive:true,force:true,maxRetries:2,retryDelay:250});}catch{console.warn('Temporary browser profile retained: '+target);}
});
