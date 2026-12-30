'use strict';
// Isolated synthetic self-test only. Does not accept a user path or expose an MCP/HTTP mutator.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {validateScope,key}=require('./scope-policy.cjs');
const APP=__dirname;
function getFree(p){try{const s=fs.statfsSync(p,{bigint:true});return Number((s.frsize||s.bsize)*s.bavail);}catch{return null;}}
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
function snapshot(p){const s=fs.lstatSync(p,{bigint:true});return {dev:String(s.dev),id:String(s.ino),size:String(s.size),nlink:String(s.nlink),mtime:String(s.mtimeNs),ctime:String(s.ctimeNs),regular:s.isFile()&&!s.isSymbolicLink()};}
function verify(root,entry,registration){
  if(!entry||!entry.owned||entry.role!=='regenerable'||entry.taskState!=='CLOSED'||entry.registrationId!==registration||entry.approvalRevision!==1||!/^[a-z-]+\.bin$/.test(entry.name))return {ok:false,reason:'manifest protection'};
  const p=path.join(root,entry.name);
  if(key(path.dirname(p))!==key(root))return {ok:false,reason:'scope mismatch'};
  try{
    if(key(fs.realpathSync.native(p))!==key(p))return {ok:false,reason:'link path'};
    const before=snapshot(p),hash=sha(p),after=snapshot(p);
    if(!before.regular||before.nlink!=='1'||before.dev!==entry.snapshot.dev||before.id!==entry.snapshot.id||before.size!==entry.snapshot.size||before.mtime!==entry.snapshot.mtime||before.ctime!==entry.snapshot.ctime||hash!==entry.sha||JSON.stringify(before)!==JSON.stringify(after))return {ok:false,reason:'changed or shared file'};
    return {ok:true,p,bytes:Number(before.size)};
  }catch{return {ok:false,reason:'metadata or hash unavailable'};}
}
function runIsolatedFixtureTest(){
  const root=fs.mkdtempSync(path.join(APP,'auto-cleanup-fixture-'));
  if(key(path.dirname(validateScope(root,'root')))!==key(APP))throw Error('fixture scope mismatch');
  const owned=['regen.bin','changed.bin','linked.bin','linked-copy.bin','locked.bin','keep.bin','unlisted.bin','unknown.bin','replacement.bin','stale-approval.bin'];
  let result;
  try{
    for(const name of owned.filter(n=>n!=='linked-copy.bin'))fs.writeFileSync(path.join(root,name),crypto.randomBytes(65536),{flag:'wx'});
    fs.linkSync(path.join(root,'linked.bin'),path.join(root,'linked-copy.bin'));
    const registrationId=crypto.randomBytes(16).toString('hex');
    const manifest=['regen.bin','changed.bin','linked.bin','locked.bin','keep.bin','unknown.bin','replacement.bin','stale-approval.bin'].map(name=>({name,owned:true,role:name==='keep.bin'?'original':'regenerable',taskState:name==='locked.bin'?'ACTIVE':name==='unknown.bin'?'UNKNOWN':'CLOSED',registrationId:name==='stale-approval.bin'?'previous-registration':registrationId,approvalRevision:1,snapshot:snapshot(path.join(root,name)),sha:sha(path.join(root,name))}));
    // A change after the manifest is generated invalidates it, even if byte length does not change.
    fs.writeFileSync(path.join(root,'changed.bin'),crypto.randomBytes(65536));
    // Re-registration of a new file identity does not inherit old approval, even at the same path.
    const replacement=path.join(root,'replacement.bin'),replacementBytes=fs.readFileSync(replacement);fs.unlinkSync(replacement);fs.writeFileSync(replacement,replacementBytes,{flag:'wx'});
    const beforeFree=getFree(root),actions=[];
    let consumed=false;
    function applyManifestOnce(){
      if(consumed)return {alreadyApplied:true,removed:0};
      consumed=true;let removed=0;
      for(const entry of manifest){
        const verdict=verify(root,entry,registrationId);
        if(!verdict.ok||removed>=1){actions.push({name:entry.name,state:'HOLD',reason:verdict.ok?'bounded action budget':verdict.reason});continue;}
        if(key(path.dirname(fs.realpathSync.native(verdict.p)))!==key(root)||!verify(root,entry,registrationId).ok){actions.push({name:entry.name,state:'HOLD',reason:'final recheck failed'});continue;}
        fs.unlinkSync(verdict.p);removed++;
        actions.push({name:entry.name,state:'SYNTHETIC_REMOVED',logicalBytes:verdict.bytes,actualFreedBytes:null,verifiedAbsent:!fs.existsSync(verdict.p)});
      }
      return {alreadyApplied:false,removed};
    }
    const first=applyManifestOnce(),second=applyManifestOnce();
    const afterFree=getFree(root),removals=actions.filter(a=>a.state==='SYNTHETIC_REMOVED');
    const heldIntact=owned.filter(n=>n!=='regen.bin').every(n=>fs.existsSync(path.join(root,n)));
    result={mode:'ISOLATED_SYNTHETIC_ONLY',actions,firstPassRemoved:first.removed,secondPassRemoved:second.removed,idempotent:second.alreadyApplied&&second.removed===0,expectedRegenRemoved:removals.length===1&&removals[0].name==='regen.bin'&&removals[0].verifiedAbsent,heldIntact,unlistedPreserved:fs.existsSync(path.join(root,'unlisted.bin')),beforeFree,afterFree,observedFreeDelta:beforeFree===null||afterFree===null?null:afterFree-beforeFree,actualUserProjectRemovalCount:0,actualFreedBytes:null,concurrentDiskOrSyncCaveat:'Measured free-space change is environmental, not guaranteed attributable reclaimed space.'};
    return result;
  }finally{
    // Test teardown: only known application-created files; not part of automatic-clean logic.
    if(key(path.dirname(validateScope(root,'root')))!==key(APP))throw Error('fixture teardown scope mismatch');
    for(const name of owned){const p=path.join(root,name);if(fs.existsSync(p)){const s=fs.lstatSync(p);if(!s.isFile()||s.isSymbolicLink())throw Error('unexpected fixture');fs.unlinkSync(p);}}
    fs.rmdirSync(root);
  }
}
if(require.main===module){const r=runIsolatedFixtureTest();console.log(JSON.stringify(r));if(!r.expectedRegenRemoved||!r.heldIntact||!r.unlistedPreserved||!r.idempotent)process.exitCode=1;}
module.exports={runIsolatedFixtureTest};