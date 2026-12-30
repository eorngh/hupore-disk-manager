'use strict';
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const {execFile}=require('node:child_process');
const {promisify}=require('node:util');
const run=promisify(execFile);
const APP=__dirname;
const EXE=path.join(APP,'vendor','agentdisk','agentdisk.exe');
const SHA='C43C57EA35B9528C70D0069A7A5A145CB41FAF4396847E525B25A8E7D1B27412';
const TTL_MS=300000, MAX_PATHS=12;
const {AppError,validBytes,key,within,overlaps,cleanPath,validateLexical,validateScope,canonicalDirectory,normalizeScopes,envScopes,discover,verifyDiscoveredProject,inventoryTree}=require('./scope-policy.cjs');
const errorResult=e=>({ok:false,error:{code:e instanceof AppError?e.code:'INTERNAL_ERROR',message:e instanceof AppError?e.message:'내부 오류. 조작 없이 중단했습니다.'}});
async function verifyExe(){
  try{
    if(!fs.lstatSync(EXE).isFile()||fs.lstatSync(EXE).isSymbolicLink()||key(fs.realpathSync.native(EXE))!==key(EXE))return {available:false,version:null,reason:'지정된 엔진 파일이 없거나 링크입니다.'};
    const hash=crypto.createHash('sha256').update(await fs.promises.readFile(EXE)).digest('hex').toUpperCase();
    if(hash!==SHA)return {available:false,version:null,reason:'엔진 해시가 공식 검증본과 일치하지 않습니다.'};
    const {stdout}=await run(EXE,['--version'],{timeout:5000,windowsHide:true,maxBuffer:1024*8,cwd:APP});
    if(stdout.trim()!=='agentdisk 0.4.2')return {available:false,version:null,reason:'엔진 버전이 검증본과 다릅니다.'};
    return {available:true,version:'0.4.2',reason:null,source:'Agentdisk SHA256-verified portable'};
  }catch{return {available:false,version:null,reason:'검증 엔진을 실행할 수 없습니다.'};}
}
async function realMeasure(p){
  const state=await verifyExe();
  if(!state.available)throw new AppError('ENGINE_UNAVAILABLE',state.reason,503);
  let out;
  try{
    const r=await run(EXE,['size',p,'--json','--threads','2'],{timeout:60000,maxBuffer:1024*1024,windowsHide:true,cwd:APP});
    out=JSON.parse(r.stdout);
    if(Array.isArray(out)&&out.length===1)out=out[0];
  }catch{throw new AppError('SCAN_FAILED','읽기 전용 검사에 실패했거나 제한 시간을 초과했습니다.',503);}
  return out;
}
function volumeStatus(roots){
  const drives=[...new Set(roots.map(r=>path.parse(r).root))];
  return drives.map(d=>{try{
    const s=fs.statfsSync(d,{bigint:true});const unit=s.frsize||s.bsize;
    const total=Number(unit*s.blocks);const free=Number(unit*s.bavail);
    if(!validBytes(total)||!validBytes(free))throw Error();
    return {path:d,totalBytes:total,freeBytes:free,state:'MEASURED',measuredAt:new Date().toISOString()};
  }catch{return {path:d,totalBytes:null,freeBytes:null,state:'UNKNOWN',measuredAt:null};}});
}
function policy(p,known,partial){
  const riskReasons=[];
  let risk='REVIEW';
  if(/(?:^|[\\/])(?:tools|models|data|backups?|recovery|restore|src|source|uploads|public|\.venv|node_modules)(?:[\\/]|$)/i.test(p)||within(p,APP)){
    risk='PROTECTED';riskReasons.push('실행 도구·원본·사용자 데이터·복구판 가능성이 있어 자동 정리 대상이 아닙니다.');
  }else if(!/(?:^|[\\/])(?:render-temp|preview-temp|temp|cache|test-fixtures)(?:[\\/]|$)/i.test(p)){
    risk='PROTECTED';riskReasons.push('최신 검증판 및 의존성·작업 여부를 확인하지 않은 일반 프로젝트 폴더입니다.');
  }else riskReasons.push('임시 폴더명이지만 현재 사용·원본 중복·복구 경로를 확인해야 합니다.');
  if(!known||partial){risk='BLOCKED';riskReasons.push('측정 오류 또는 건너뛴 링크가 있어 회수량을 확정할 수 없습니다.');}
  riskReasons.push('활성 에이전트 및 프로젝트 의존성은 아직 검증되지 않았습니다.');
  return {risk,riskReasons};
}
function parseMeasurement(raw,p){
  const numeric=['logical_bytes','allocated_bytes','reclaimable_bytes','files','dirs','hardlinked_files','links_skipped','errors'];
  if(!raw||typeof raw!=='object'||Array.isArray(raw)||raw.schema_version!==1||typeof raw.path!=='string'||key(cleanPath(raw.path))!==key(p)||numeric.some(k=>!validBytes(raw[k]))||raw.reclaimable_bytes>raw.allocated_bytes||raw.hardlinked_files>raw.files){
    throw new AppError('MEASUREMENT_INVALID','엔진 측정값 형식이 예상과 달라 확정하지 않습니다.',503);
  }
  const partial=raw.errors>0||raw.links_skipped>0;
  const pcy=policy(p,true,partial);
  return {path:p,logicalBytes:raw.logical_bytes,allocatedBytes:raw.allocated_bytes,reclaimableBytes:partial?null:raw.reclaimable_bytes,fileCount:raw.files,dirCount:raw.dirs,hardlinkedFiles:raw.hardlinked_files,linksSkipped:raw.links_skipped,errors:raw.errors,measurementState:partial?'PARTIAL':'ESTIMATE',...pcy,beginnerExplain:partial?'일부 링크 또는 파일을 건너뛰어 실제 회수 예상량은 미확인입니다.':'표시 크기와 실제 차지하는 공간은 다릅니다. 회수 예상량은 모두 제거한다면 반환될 수 있는 공간이며, 삭제해도 안전하다는 뜻은 아닙니다.',actualFreedBytes:null,approvalRequired:true,measuredAt:new Date().toISOString(),protectionLocked:true,snapshotOnly:true,measurement:{source:'Agentdisk size',reportedReclaimableBytes:raw.reclaimable_bytes}};
}
function fitCapacity(body){
  const {freeBytes,reserveBytes,perTaskBytes,requested}=body||{};
  if(![freeBytes,reserveBytes,perTaskBytes,requested].every(validBytes)||perTaskBytes===0||requested>1000000)throw new AppError('INVALID_FIT','0 이상 정수 바이트와 양수 작업당 용량, 최대 100만 작업 수를 입력하세요.');
  if(!validBytes(perTaskBytes*requested))throw new AppError('INVALID_FIT','작업 총량이 표시 가능한 범위를 초과했습니다.');
  const availableBytes=Math.max(0,freeBytes-reserveBytes),neededBytes=perTaskBytes*requested,reserveShortfallBytes=Math.max(0,reserveBytes-freeBytes),shortfallBytes=Math.max(0,neededBytes-availableBytes);
  return {safe:freeBytes>=reserveBytes&&neededBytes<=availableBytes,maxTasks:Math.floor(availableBytes/perTaskBytes),neededBytes,availableBytes,shortfallBytes,reserveShortfallBytes,assumptions:['사용자 입력 가용량·예비공간·작업당 용량을 사용한 결정론적 추정입니다.','실제 작업 동시 증가율, 공유 파일 및 드라이브 변동은 예측하지 못합니다. 실제 가용량 재점검이 필요합니다.'],confidence:'INPUT_ONLY',actualReservation:false,estimateRange:{lowBytes:null,highBytes:null},formula:'max(0, freeBytes-reserveBytes) / perTaskBytes'};
}
function createEngine(opts={}){
  const configured=opts.allowedRoots!==undefined||opts.approvedParents!==undefined?{roots:normalizeScopes(opts.allowedRoots||[],'root'),parents:normalizeScopes(opts.approvedParents||[],'parent')}:envScopes(APP);
  const approvedRoots=configured.roots,approvedParents=configured.parents;
  let discovered=new Map();
  const currentRoots=()=>[...new Map([...approvedRoots,...[...discovered.values()].map(x=>x.path)].map(p=>[key(p),p])).values()];
  function refreshDiscovery(){
    let fresh=new Map(),parentCompleteness=new Map(),diagnostics=[];
    for(const parent of approvedParents){
      try{
        const result=discover(parent);parentCompleteness.set(key(parent),result.coverageComplete);
        for(const p of result.found)fresh.set(key(p),{path:p,parent});
        if(!result.coverageComplete)diagnostics.push('승인 상위 경로 탐색이 불완전합니다. 기존 프로젝트 존재 여부를 단정하지 않습니다.');
      }catch{parentCompleteness.set(key(parent),false);diagnostics.push('승인 상위 폴더가 없거나 보호 조건이 달라 탐색하지 않았습니다.');}
    }
    if(fresh.size>64){
      fresh=new Map([...fresh.entries()].slice(0,64));
      for(const k of parentCompleteness.keys())parentCompleteness.set(k,false);
      diagnostics.push('동시 관리 프로젝트 64개 제한으로 나머지 발견 상태는 미확인입니다.');
    }
    const old=discovered,next=new Map(fresh),unknownPaths=[],missingPaths=[];
    for(const [k,entry] of old){
      if(fresh.has(k))continue;
      if(parentCompleteness.get(key(entry.parent))===true)missingPaths.push(entry.path);
      else {
        unknownPaths.push(entry.path);
        // Keep bounded prior records for later per-request revalidation, not persistent access authority.
        if(next.size<64)next.set(k,entry);
      }
    }
    discovered=next;
    const confirmedPaths=[...new Map([...approvedRoots,...[...fresh.values()].map(x=>x.path)].map(p=>[key(p),p])).values()];
    return {paths:currentRoots(),confirmedPaths,unknownPaths,missingPaths,coverageComplete:[...parentCompleteness.values()].every(Boolean),approvedRoots:[...approvedRoots],approvedParents:[...approvedParents],diagnostics};
  }
  const now=opts.now||Date.now, measure=opts.measure||realMeasure, statusEngine=opts.statusEngine||(opts.measure?async()=>({available:true,version:'SYNTHETIC',reason:'합성 테스트 어댑터'}):verifyExe);
  const plans=new Map();
  let busy=false;
  function prune(){for(const [k,p] of plans)if(p.expiresMs<=now())plans.delete(k);}
  function resolveInput(value){
    const p=validateLexical(value,{kind:'selection'});
    const explicit=approvedRoots.some(r=>within(p,r));
    if(!explicit){
      const entry=[...discovered.values()].find(r=>within(p,r.path));
      if(!entry)throw new AppError('PATH_OUTSIDE_SCOPE','허용된 프로젝트 폴더 안의 명시적 경로만 검사합니다.',403);
      try{verifyDiscoveredProject(entry.parent,entry.path);}
      catch{throw new AppError('DISCOVERY_STALE','이전 자동 발견 프로젝트의 현재 상위 경로 또는 표식을 재확인하지 못했습니다. 측정을 보류합니다.',403);}
    }
    const real=validateScope(p,'selection');
    if(!currentRoots().some(r=>within(real,r)))throw new AppError('PATH_OUTSIDE_SCOPE','실제 폴더가 허용 범위를 벗어납니다.',403);
    return real;
  }
  function resolvePaths(body){
    if(!body||!Array.isArray(body.paths)||!body.paths.length||body.paths.length>MAX_PATHS)throw new AppError('PATHS_REQUIRED','검사할 폴더를 1~12개 지정하세요.');
    return [...new Map(body.paths.map(v=>{const p=resolveInput(v);return [key(p),p]})).values()];
  }
  async function inspect(paths){
    const items=[];
    for(const p of paths){
      try{
        resolveInput(p);
        const inventory=await inventoryTree(p);
        // Revalidate the discovered marker and path after walking, immediately before native Agentdisk.
        resolveInput(p);
        if(inventory.coverage!=='COMPLETE'){
          items.push({path:p,logicalBytes:null,allocatedBytes:null,reclaimableBytes:null,fileCount:null,dirCount:null,hardlinkedFiles:null,linksSkipped:inventory.linksSkipped,errors:inventory.errors,measurementState:'PARTIAL',risk:'BLOCKED',riskReasons:['보호 항목 또는 미검증 범위가 있어 전체 폴더의 실제 할당 및 회수량은 미확인입니다.',inventory.reason],beginnerExplain:'검사 가능한 일부 파일의 논리 용량만 표시합니다. 전체 실제 크기/회수량과 삭제 가능 여부는 확인되지 않았습니다.',actualFreedBytes:null,approvalRequired:true,protectionLocked:true,snapshotOnly:true,inventory,measurementError:{code:'PROTECTED_TREE_HOLD',message:inventory.reason},measurement:{source:'metadata inventory only',mode:opts.measure?'SYNTHETIC':'REAL_METADATA',reportedReclaimableBytes:null}});
          continue;
        }
        const raw=await measure(p);
        resolveInput(p);
        const item=parseMeasurement(raw,p);item.inventory=inventory;
        if(opts.measure){item.measurement.source='synthetic adapter';item.measurement.mode='SYNTHETIC';}else item.measurement.mode='REAL_METADATA';
        items.push(item);
      }catch(e){
        const {error}=errorResult(e);
        items.push({path:p,logicalBytes:null,allocatedBytes:null,reclaimableBytes:null,fileCount:null,dirCount:null,hardlinkedFiles:null,linksSkipped:null,errors:null,measurementState:'UNKNOWN',risk:'BLOCKED',riskReasons:[error.message,'작업 또는 의존성 상태 미확인'],beginnerExplain:'확인할 수 없어 삭제 후보로 확정하지 않습니다.',actualFreedBytes:null,approvalRequired:true,protectionLocked:true,snapshotOnly:true,measurementError:error});
      }
    }
    let totals={logicalBytes:null,allocatedBytes:null,reclaimableBytes:null,reason:'포함 경로 또는 외부 하드링크의 합집합이 확인되지 않아 개별 수치를 더하지 않습니다.',actualFreedBytes:null};
    const covering=items.find(i=>items.every(j=>within(j.path,i.path)));
    if(covering){
      totals={logicalBytes:covering.logicalBytes,allocatedBytes:covering.allocatedBytes,reclaimableBytes:covering.reclaimableBytes,reason:covering.measurementState!=='ESTIMATE'?'전체 폴더를 안전하게 측정하지 못했습니다. 부분 인벤토리 값과 전체 회수량을 별도로 표시합니다.':items.length===1?'단일 폴더의 읽기 전용 추정값입니다.':'한 상위 폴더가 전체 선택을 포함하므로 상위 폴더 측정값만 사용합니다.',actualFreedBytes:null};
    }else if(items.every(i=>i.measurementState==='ESTIMATE')){
      const disjoint=items.every((i,idx)=>items.every((j,jdx)=>idx===jdx||!overlaps(i.path,j.path)));
      const s=items.reduce((v,i)=>v+i.logicalBytes,0);
      if(disjoint&&validBytes(s))totals.logicalBytes=s;
    }
    return {ok:true,items,totals,readOnly:true,measurementMode:opts.measure?'SYNTHETIC':'REAL_METADATA'};
  }
  async function withScan(fn){
    if(busy)throw new AppError('SCAN_BUSY','다른 검사가 진행 중입니다. 완료 후 다시 시도하세요.',409);
    busy=true;try{return await fn();}finally{busy=false;}
  }
  async function status(){
    prune();
    const engine=await statusEngine();return {ok:true,engine,volumes:volumeStatus([...currentRoots(),...approvedParents]),allowedRoots:currentRoots(),approvedRoots:[...approvedRoots],approvedParents:[...approvedParents],readOnly:true,executionSupported:false,planTTLms:TTL_MS,activePreviewLocks:plans.size,busy};
  }
  async function analyze(body){const paths=resolvePaths(body);return withScan(()=>inspect(paths));}
  async function explain(body){if(!body||!('path' in body))throw new AppError('PATH_REQUIRED','설명할 폴더를 지정하세요.');const result=await analyze({paths:[body.path]});return {ok:true,item:result.items[0],readOnly:true,measurementMode:result.measurementMode};}
  async function plan(body){
    const paths=resolvePaths(body);
    return withScan(async()=>{
      prune();
      for(const p of plans.values())if(paths.some(a=>p.paths.some(b=>overlaps(a,b))))throw new AppError('PREVIEW_LOCKED','중복된 경로의 미리보기 잠금이 남아 있습니다. 만료 후 다시 시도하세요.',409);
      const res=await inspect(paths);
      const expiresMs=now()+TTL_MS;
      const token=crypto.randomBytes(24).toString('hex');
      plans.set(token,{paths:paths.slice(),expiresMs});
      return {...res,plan:{token,expiresAt:new Date(expiresMs).toISOString(),executionSupported:false,status:'PREVIEW_ONLY',warnings:['실제 삭제·이동·복구와 파일 잠금 변경 기능은 구현되지 않았습니다.','최신·복구판, 작업 중인 파일, 동기화·공유 링크를 확인하기 전 정리 승인할 수 없습니다.','토큰은 현재 서버 미리보기 충돌 방지용이며 파일에 대한 OS 잠금이나 삭제 권한이 아닙니다.'],protectedCount:res.items.filter(i=>i.risk!=='REVIEW').length,allItemsRequireReview:true}};
    });
  }
  function getPreview(token){prune();const p=plans.get(token);return p?{expiresAt:new Date(p.expiresMs).toISOString(),paths:p.paths.slice(),executionSupported:false}:null;}
  function fit(body){return {ok:true,fit:fitCapacity(body),readOnly:true};}
  const volumeFor=p=>volumeStatus([resolveInput(p)])[0];
  return {status,analyze,explain,plan,fit,getPreview,resolveInput,refreshDiscovery,volumeFor,approvedRoots:[...approvedRoots],approvedParents:[...approvedParents]};
}
module.exports={createEngine,AppError,errorResult,cleanPath,canonicalDirectory,verifyExe,fitCapacity,parseMeasurement,APP,EXE,SHA,TTL_MS};
