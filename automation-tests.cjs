'use strict';
const {test,after}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),http=require('node:http');
const {spawnSync}=require('node:child_process');
const {APP,createEngine,verifyExe}=require('./engine.cjs');
const scope=require('./scope-policy.cjs');
const {createAutomation}=require('./automation.cjs');
const {createServer}=require('./server.cjs');
const {createMcp}=require('./mcp.cjs');
const {runIsolatedFixtureTest}=require('./synthetic-cleanup.cjs');
const vendorPresent=fs.existsSync(path.join(APP,'vendor','agentdisk','agentdisk.exe'));
const root=fs.mkdtempSync(path.join(APP,'pin2-test-'));
assert.equal(scope.key(path.dirname(scope.validateScope(root,'root'))),scope.key(APP));
const dirs=[],files=[],links=[];
function mkdir(p){fs.mkdirSync(p);dirs.push(p);return p;}
function write(p,s='{}'){fs.writeFileSync(p,s,{flag:'wx'});files.push(p);return p;}
const parent=mkdir(path.join(root,'projects')),a=mkdir(path.join(parent,'alpha')),b=mkdir(path.join(parent,'beta')),aTemp=mkdir(path.join(a,'render-temp')),bCred=mkdir(path.join(b,'credentials')),bCache=mkdir(path.join(b,'cache'));
write(path.join(a,'package.json'));write(path.join(b,'package.json'));write(path.join(aTemp,'synthetic.bin'),'only synthetic');write(path.join(bCred,'mock.bin'),'SYNTHETIC');write(path.join(bCache,'mock.bin'),'synthetic');
const blockedNames=['backup','private','family','OneDrive','Google Drive','credentials'];
for(const name of blockedNames){const d=mkdir(path.join(parent,name));write(path.join(d,'package.json'));}
const notProject=mkdir(path.join(parent,'not-a-project'));
const configApp=mkdir(path.join(root,'config-app'));
write(path.join(configApp,'local-scopes.json'),JSON.stringify({schemaVersion:1,approval:'EXPLICIT_LOCAL_SCOPE',roots:[a],parents:[parent]}));
let junction;
try{junction=path.join(aTemp,'test-junction');fs.symlinkSync(b,junction,'junction');links.push(junction);}catch{junction=null;}
after(()=>{
 assert.equal(scope.key(path.dirname(scope.validateScope(root,'root'))),scope.key(APP));
 for(const p of links)if(fs.existsSync(p))fs.unlinkSync(p);
 for(const p of files)if(fs.existsSync(p))fs.unlinkSync(p);
 for(const d of dirs.slice().reverse())if(fs.existsSync(d))fs.rmdirSync(d);
 fs.rmdirSync(root);
});
function raw(p,extra={}){return {schema_version:1,path:p,logical_bytes:131072,allocated_bytes:65536,reclaimable_bytes:32768,files:2,dirs:1,hardlinked_files:1,errors:0,links_skipped:0,...extra};}
const fake=opts=>createEngine({allowedRoots:[a],approvedParents:[parent],measure:async p=>raw(p),...opts});
test('common lexical policy rejects six protected kinds for root/parent/selection',()=>{
 for(const name of blockedNames)for(const kind of ['root','parent','selection'])assert.throws(()=>scope.validateLexical('D:\\projects\\'+name,{kind,platform:'win32'}),{code:'SCOPE_PROTECTED'});
 assert.throws(()=>scope.validateLexical('C:\\Users\\someone\\Documents\\Codex\\2000-01-01\\santa-protected-fixture',{kind:'root',platform:'win32'}));
 assert.throws(()=>scope.validateLexical('D:\\projects\\산타가상보호폴더',{kind:'root',platform:'win32'}),{code:'SCOPE_PROTECTED'});
 assert.throws(()=>scope.validateLexical('D:\\',{kind:'root',platform:'win32'}));
 assert.throws(()=>scope.validateLexical('D:\\work\\..\\other',{kind:'root',platform:'win32'}));
});
test('launcher, direct engine root and parent policy reject actual synthetic protected scopes',()=>{
 for(const name of blockedNames){
  const p=path.join(parent,name);
  assert.throws(()=>createEngine({allowedRoots:[p]}),{code:'SCOPE_PROTECTED'});
  assert.throws(()=>createEngine({allowedRoots:[],approvedParents:[p]}),{code:'SCOPE_PROTECTED'});
  const r=spawnSync(process.execPath,[path.join(APP,'launch.cjs'),'--validate-only',p],{cwd:APP,encoding:'utf8',windowsHide:true});assert.notEqual(r.status,0);assert.match(r.stderr,/Scope not accepted/);assert.ok(!r.stdout.includes('SCOPE_VALIDATED'));
 }
 const r=spawnSync(process.execPath,[path.join(APP,'launch.cjs'),'--validate-only',a],{cwd:APP,encoding:'utf8',windowsHide:true});assert.equal(r.status,0);assert.match(r.stdout,/SCOPE_VALIDATED_NO_SCAN/);
});
test('persisted local profile parser validates scopes, parent explicitly separate',()=>{
 const r=scope.loadLocalApproval(configApp);assert.deepEqual(r.roots,[a]);assert.deepEqual(r.parents,[parent]);
});
test('env root/MCP policy parity, protected scope startup denied before tool call',()=>{
 const env={...process.env,HUP_DISK_ALLOWED_ROOTS:JSON.stringify([path.join(parent,'private')]),HUP_DISK_APPROVED_PARENTS:'[]'};
 const r=spawnSync(process.execPath,[path.join(APP,'mcp.cjs')],{cwd:APP,encoding:'utf8',windowsHide:true,env,input:'{"jsonrpc":"2.0","id":1,"method":"initialize"}\n'});assert.notEqual(r.status,0);assert.equal(r.stdout.trim(),'');
});
test('direct parent discovery only, markers contents untouched, protect children',()=>{
 const r=scope.discover(parent);assert.deepEqual(r.found.sort(),[a,b].sort());assert.ok(r.skipped>=7);
});
test('same selection path blocks credential subtree and outside scope',async()=>{
 let calls=[];const e=fake({measure:async p=>{calls.push(p);return raw(p);}});
 e.refreshDiscovery();
 await assert.rejects(()=>e.analyze({paths:[parent]}),{code:'PATH_OUTSIDE_SCOPE'});
 await assert.rejects(()=>e.analyze({paths:[bCred]}),{code:'SCOPE_PROTECTED'});
 const r=await e.analyze({paths:[b]});assert.equal(r.items[0].measurementState,'PARTIAL');assert.equal(r.items[0].inventory.coverage,'PARTIAL');assert.equal(r.items[0].inventory.protectedSkippedCount,1);assert.equal(r.items[0].logicalBytes,null);assert.equal(r.items[0].reclaimableBytes,null);assert.equal(r.items[0].measurementError.code,'PROTECTED_TREE_HOLD');assert.equal(calls.length,0);
 const safe=(await e.analyze({paths:[bCache]})).items[0];assert.equal(safe.measurementState,'ESTIMATE');assert.equal(calls.length,1);
});
test('junction target and containing scan blocked before measure', {skip:!junction},async()=>{
 let calls=0;const e=fake({measure:async p=>{calls++;return raw(p);}});
 await assert.rejects(()=>e.analyze({paths:[junction]}),{code:'LINK_BLOCKED'});
 const r=await e.analyze({paths:[aTemp]});assert.equal(r.items[0].measurementState,'PARTIAL');assert.equal(r.items[0].inventory.linksSkipped,1);assert.equal(r.items[0].inventory.coverage,'PARTIAL');assert.equal(calls,0);
});
test('automatic scan detects existing projects, caches result, holds protected roots, no deletion',async()=>{
 let t=10000;const e=fake();const service=createAutomation(e,{now:()=>t,intervalMs:1000,cacheTTLms:2000});
 const r=await service.scan(),s=r.automation;assert.equal(s.projects.length,2);assert.equal(s.actualAutoCleanup,'NOT_IMPLEMENTED');
 const B=s.projects.find(p=>p.path===b);assert.equal(B.state,'HOLD');assert.ok(B.diagnostic.candidates.some(x=>x.path===bCache&&x.measurement.measurementState==='ESTIMATE'));assert.equal(B.diagnostic.actualFreedBytes,null);
 const A=s.projects.find(p=>p.path===a);assert.ok(['HOLD','FRESH'].includes(A.state));assert.ok(A.expiresAt);t+=2100;assert.equal(service.snapshot().automation.projects.find(p=>p.path===b).stale,true);
 assert.ok(fs.existsSync(path.join(bCred,'mock.bin')));assert.ok(fs.existsSync(path.join(aTemp,'synthetic.bin')));
});
test('new direct project detected during later cycle, no parent or arbitrary subtree granted',async()=>{
 const e=fake(),service=createAutomation(e,{intervalMs:1000,cacheTTLms:2000});await service.scan();
 const newcomer=mkdir(path.join(parent,'newcomer'));write(path.join(newcomer,'pyproject.toml'),'# synthetic');
 const r=await service.scan();assert.equal(r.automation.projects.length,3);assert.ok(r.automation.projects.some(x=>x.path===newcomer));await assert.rejects(()=>e.analyze({paths:[notProject]}),{code:'PATH_OUTSIDE_SCOPE'});
});
test('live preflight fits explicit assumptions; no OS reservation; invalid scope refused',()=>{
 const e=fake(),service=createAutomation(e);const r=service.preflight({path:a,reserveBytes:0,perTaskBytes:65536,requested:1});assert.equal(r.ok,true);assert.equal(r.fit.actualReservation,false);assert.ok(r.volume.freeBytes>=0);assert.equal(r.fit.confidence,'INPUT_ONLY');assert.throws(()=>service.preflight({path:parent,reserveBytes:0,perTaskBytes:1,requested:1}));
});
test('scheduler starts actual read-only auto scan and stops cleanly',async()=>{
 const e=fake(),service=createAutomation(e,{intervalMs:1000,cacheTTLms:2000});
 service.start();assert.ok(service.snapshot().automation.nextRun);
 try{const until=Date.now()+5000;while(!service.snapshot().automation.lastRun&&Date.now()<until)await new Promise(r=>setTimeout(r,75));assert.ok(service.snapshot().automation.lastRun);}
 finally{service.stop();}assert.equal(service.snapshot().automation.nextRun,null);
});
test('old API totals, partial and preview lock retained',async()=>{
 const e=fake();e.refreshDiscovery();
 const result=await e.analyze({paths:[bCache,notProject].slice(0,1)});assert.equal(result.totals.reclaimableBytes,32768);
 const partial=fake({measure:async p=>raw(p,{links_skipped:1})});partial.refreshDiscovery();assert.equal((await partial.analyze({paths:[bCache]})).items[0].reclaimableBytes,null);
 const plan=await e.plan({paths:[bCache]});assert.equal(plan.plan.executionSupported,false);await assert.rejects(()=>e.plan({paths:[bCache]}),{code:'PREVIEW_LOCKED'});
});
test('HTTP loopback actual entry + automation API; scope/token/mutation guards',async()=>{
 const e=fake(),automation=createAutomation(e),app=createServer({engine:e,automation,port:0,autoStart:false});const addr=await app.listen(),url='http://127.0.0.1:'+addr.port;
 try{
  const status=await(await fetch(url+'/api/status')).json();assert.equal(status.readOnly,true);
  const post=(route,body,headers={})=>fetch(url+route,{method:'POST',headers:{'Content-Type':'application/json','X-Hupore-Token':status.token,...headers},body:JSON.stringify(body)});
  assert.equal((await post('/api/automation/scan',{}, {origin:'https://evil.example'})).status,403);
  let r=await post('/api/automation/scan',{});assert.equal(r.status,200);assert.ok((await r.json()).automation.projects.length>=2);
  assert.equal((await post('/api/automation/scan',{paths:[root]})).status,400);
  r=await post('/api/automation/preflight',{path:a,reserveBytes:0,perTaskBytes:65536,requested:1});assert.equal(r.status,200);assert.equal((await r.json()).fit.actualReservation,false);
  assert.equal((await post('/api/automation/delete',{path:a})).status,404);
  assert.equal((await post('/api/analyze',{paths:[bCred]})).status,403);
  assert.equal((await fetch(url+'/api/automation/status')).status,200);
  for(const p of ['/','/app.js','/style.css']){const x=await fetch(url+p);assert.equal(x.status,200);}
  const host=await new Promise((resolve,reject)=>http.get({hostname:'127.0.0.1',port:addr.port,path:'/api/status',headers:{Host:'evil.example'}},res=>{res.resume();resolve(res.statusCode)}).on('error',reject));assert.equal(host,403);
 }finally{await app.close();}
});
test('MCP scope common, auto tools no deletion route',async()=>{
 const m=createMcp(fake());const req=(id,method,params)=>m.handle({jsonrpc:'2.0',id,method,params});
 await req(1,'initialize',{protocolVersion:'2025-06-18'});assert.equal((await req(2,'tools/list',{})).result.tools.length,8);
 const call=(name,arguments_)=>req(3,'tools/call',{name,arguments:arguments_});
 assert.equal((await call('hupore_disk_automation_scan',{})).result.isError,false);
 assert.equal((await call('hupore_disk_analyze',{paths:[bCred]})).result.isError,true);
 assert.equal((await call('hupore_disk_apply',{})).error.code,-32602);
});
test('actual portable Agentdisk verified, safe small synthetic project cache metadata',{skip:!vendorPresent?'Supply the separately verified upstream executable':false},async()=>{
 assert.equal((await verifyExe()).available,true);
 const e=createEngine({allowedRoots:[bCache],approvedParents:[]});const r=await e.analyze({paths:[bCache]});assert.equal(r.measurementMode,'REAL_METADATA');assert.equal(r.items[0].measurementState,'ESTIMATE');assert.ok(r.items[0].fileCount>=1);assert.equal(r.items[0].actualFreedBytes,null);
});
test('actual MCP stdio safe small fixture only',{skip:!vendorPresent?'Supply the separately verified upstream executable':false},()=>{
 const env={...process.env,HUP_DISK_ALLOWED_ROOTS:JSON.stringify([bCache]),HUP_DISK_APPROVED_PARENTS:'[]'};
 const msgs=[{jsonrpc:'2.0',id:1,method:'initialize',params:{protocolVersion:'2025-06-18'}},{jsonrpc:'2.0',id:2,method:'tools/call',params:{name:'hupore_disk_analyze',arguments:{paths:[bCache]}}}];
 const r=spawnSync(process.execPath,[path.join(APP,'mcp.cjs')],{cwd:APP,encoding:'utf8',windowsHide:true,timeout:10000,env,input:msgs.map(x=>JSON.stringify(x)).join('\n')+'\n'});
 assert.equal(r.status,0);const lines=r.stdout.trim().split(/\r?\n/).map(JSON.parse);assert.equal(lines[1].result.structuredContent.items[0].measurementState,'ESTIMATE');
});
test('actual auto cleanup exclusively owned synthetic manifest; all protected controls survive',()=>{
 const r=runIsolatedFixtureTest();assert.equal(r.mode,'ISOLATED_SYNTHETIC_ONLY');assert.equal(r.expectedRegenRemoved,true);assert.equal(r.firstPassRemoved,1);assert.equal(r.secondPassRemoved,0);assert.equal(r.idempotent,true);assert.ok(r.actions.some(a=>a.name==='unknown.bin'&&a.state==='HOLD'));assert.ok(r.actions.some(a=>a.name==='replacement.bin'&&a.state==='HOLD'));assert.ok(r.actions.some(a=>a.name==='stale-approval.bin'&&a.state==='HOLD'));assert.equal(r.heldIntact,true);assert.equal(r.unlistedPreserved,true);assert.equal(r.actualUserProjectRemovalCount,0);assert.equal(r.actualFreedBytes,null);
});

test('marker removed after discovery: stale direct and descendant requests fail before adapter; explicit root unaffected',async()=>{
 let calls=0;const e=fake({measure:async p=>{calls++;return raw(p);}});
 e.refreshDiscovery();const marker=path.join(b,'package.json');fs.unlinkSync(marker);
 try{
  await assert.rejects(()=>e.analyze({paths:[b]}),{code:'DISCOVERY_STALE'});
  await assert.rejects(()=>e.analyze({paths:[bCache]}),{code:'DISCOVERY_STALE'});
  assert.throws(()=>e.volumeFor(b),{code:'DISCOVERY_STALE'});
  assert.equal(calls,0);
  const explicit=createEngine({allowedRoots:[b],approvedParents:[],measure:async p=>{calls++;return raw(p);}});
  assert.equal((await explicit.analyze({paths:[bCache]})).items[0].measurementState,'ESTIMATE');assert.equal(calls,1);
 }finally{fs.writeFileSync(marker,'{}',{flag:'wx'});}
});
test('partial discovery old record UNKNOWN and cache retained; only complete discovery can mark missing',async()=>{
 let calls=[];const e=fake({measure:async p=>{calls.push(p);return raw(p);}}),service=createAutomation(e);
 await service.scan();const before=service.snapshot().automation.projects.find(p=>p.path===b);assert.ok(before);
 const original=e.refreshDiscovery;
 try{
  e.refreshDiscovery=()=>({paths:[a],confirmedPaths:[a],unknownPaths:[b],missingPaths:[],coverageComplete:false,diagnostics:['budget incomplete']});
  calls=[];let r=await service.scan();let old=r.automation.projects.find(p=>p.path===b);assert.equal(old.state,'UNKNOWN');assert.deepEqual(old.measurement,before.measurement);assert.ok(!calls.some(p=>scope.within(p,b)));
  assert.throws(()=>service.preflight({path:b,reserveBytes:0,perTaskBytes:1,requested:1}),{code:'DISCOVERY_STALE'});
  e.refreshDiscovery=()=>({paths:[a],confirmedPaths:[a],unknownPaths:[],missingPaths:[b],coverageComplete:true,diagnostics:[]});
  r=await service.scan();old=r.automation.projects.find(p=>p.path===b);assert.equal(old.state,'MISSING');assert.ok(old.diagnostic.summary.includes('단정하지'));
 }finally{e.refreshDiscovery=original;}
});
test('actual directory budget truncation marks parent discovery incomplete',()=>{
 const r=scope.discover(parent,{limit:1});assert.equal(r.coverageComplete,false);assert.equal(r.truncated,true);
});
test('real Git-shaped partial inventory skips protected entries at Dirent, never stats/opens protected child, still reports visible bytes',async()=>{
 const g=mkdir(path.join(parent,'git-shaped')),git=mkdir(path.join(g,'.git')),backup=mkdir(path.join(g,'backup')),src=mkdir(path.join(g,'src'));
 write(path.join(g,'.env'),'SYNTHETIC_SECRET');write(path.join(git,'config'),'SYNTHETIC');write(path.join(backup,'data.bin'),'SYNTHETIC');write(path.join(src,'visible.txt'),'hello');write(path.join(g,'main.js'),'abc'); assert.ok(scope.discover(parent).found.includes(g));
 const attempted=[];
 const origLstat=fs.promises.lstat,origOpendir=fs.promises.opendir,origRead=fs.promises.readFile;
 const protectedPaths=[git,backup,path.join(g,'.env')];
 const detect=p=>typeof p==='string'&&protectedPaths.some(x=>scope.within(p,x));
 fs.promises.lstat=async(p,...args)=>{if(detect(p))attempted.push('lstat');return origLstat(p,...args);};
 fs.promises.opendir=async(p,...args)=>{if(detect(p))attempted.push('opendir');return origOpendir(p,...args);};
 fs.promises.readFile=async(p,...args)=>{if(detect(p))attempted.push('read');return origRead(p,...args);};
 try{
  let calls=0;const e=createEngine({allowedRoots:[g],approvedParents:[],measure:async p=>{calls++;return raw(p);}});
  const r=await e.analyze({paths:[g]}),item=r.items[0];assert.equal(item.measurementState,'PARTIAL');assert.equal(item.inventory.visibleLogicalBytes,8);assert.equal(item.inventory.filesObserved,2);assert.equal(item.inventory.protectedSkippedCount,3);assert.equal(item.logicalBytes,null);assert.equal(item.allocatedBytes,null);assert.equal(item.reclaimableBytes,null);assert.equal(r.totals.reclaimableBytes,null);assert.equal(calls,0);assert.deepEqual(attempted,[]);
  const safe=(await e.analyze({paths:[src]})).items[0];assert.equal(safe.measurementState,'ESTIMATE');assert.equal(safe.inventory.visibleLogicalBytes,5);assert.equal(safe.risk,'PROTECTED');assert.equal(calls,1);assert.deepEqual(attempted,[]);
 }finally{fs.promises.lstat=origLstat;fs.promises.opendir=origOpendir;fs.promises.readFile=origRead;}
});
test('budget partial and permission failure cannot yield whole-project reclaim',async()=>{
 const r=await scope.inventoryTree(a,{maxDirs:1,maxEntries:10,maxMs:5000});assert.equal(r.coverage,'PARTIAL');assert.equal(r.budgetExceeded,true);assert.equal(r.physicalUnion,'UNKNOWN');
});
test('multiple safe disjoint folders never add physical reclaim estimates',async()=>{
 const e=fake();e.refreshDiscovery();const extra=mkdir(path.join(b,'dist'));write(path.join(extra,'built.bin'),'x');const r=await e.analyze({paths:[bCache,extra]});assert.equal(r.items.length,2);assert.ok(r.items.every(x=>x.measurementState==='ESTIMATE'));assert.equal(r.totals.allocatedBytes,null);assert.equal(r.totals.reclaimableBytes,null);
});
