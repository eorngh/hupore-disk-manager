'use strict';
const fs=require('node:fs'),path=require('node:path');
const {AppError}=require('./engine.cjs');
const {key,validateLexical}=require('./scope-policy.cjs');
const DEFAULT_INTERVAL=15*60*1000,CACHE_TTL=30*60*1000,BATCH=6;
const CANDIDATES=['render-temp','preview-temp','temp','tmp','cache','.cache','build','dist','node_modules'];
function createAutomation(engine,{now=Date.now,intervalMs=DEFAULT_INTERVAL,cacheTTLms=CACHE_TTL,batch=BATCH}={}){
  if(!Number.isInteger(intervalMs)||intervalMs<1000||!Number.isInteger(cacheTTLms)||cacheTTLms<intervalMs||!Number.isInteger(batch)||batch<1||batch>12)throw new AppError('AUTOMATION_CONFIG','자동 검사 주기 설정이 잘못되었습니다.');
  let running=false,lastRun=null,nextRun=null,timer=null,started=false,diagnostics=[];
  let projects=new Map();
  const iso=t=>t===null?null:new Date(t).toISOString();
  const snapshot=()=>({ok:true,automation:{mode:'READ_ONLY_AUTO',running,intervalMs,cacheTTLms,approvedParents:[...engine.approvedParents],approvedRoots:[...engine.approvedRoots],lastRun:iso(lastRun),nextRun:iso(nextRun),projects:[...projects.values()].map(p=>({...p,state:p.state==='FRESH'&&p.expiresMs<=now()?'STALE':p.state,stale:p.expiresMs!==null&&p.expiresMs<=now(),discoveredAt:iso(p.discoveredMs),lastMeasuredAt:iso(p.lastMeasuredMs),expiresAt:iso(p.expiresMs),discoveredMs:undefined,lastMeasuredMs:undefined,expiresMs:undefined})),actualAutoCleanup:'NOT_IMPLEMENTED',fixtureCleanup:'ISOLATED_TEST_ONLY',diagnostics:[...diagnostics],readOnly:true,executionSupported:false}});
  function discoverNow(){
    const result=engine.refreshDiscovery();diagnostics=[...(result.diagnostics||[])];
    const confirmed=new Set((result.confirmedPaths||result.paths||[]).map(key));
    const unknown=new Set((result.unknownPaths||[]).map(key));
    const missing=new Set((result.missingPaths||[]).map(key));
    const coverageComplete=result.coverageComplete===true;
    for(const p of projects.values()){
      const k=key(p.path);
      if(confirmed.has(k)){if(p.state==='MISSING'||p.state==='UNKNOWN')p.state='NEW';continue;}
      if(unknown.has(k)||(!coverageComplete&&!missing.has(k))){
        p.state='UNKNOWN';p.currentPresence='UNKNOWN';
        p.diagnostic={...p.diagnostic,status:'HOLD',summary:'탐색 범위가 불완전하여 이전에 발견한 프로젝트의 현재 존재 및 접근을 확인하지 못했습니다. 이전 측정값은 참고 기록입니다.',currentPresence:'UNKNOWN',actualFreedBytes:null,cleanupAuthorized:false};
      }else if(missing.has(k)||coverageComplete){
        p.state='MISSING';p.currentPresence='NOT_DISCOVERED_IN_COMPLETE_SCOPE';
        p.diagnostic={...p.diagnostic,status:'HOLD',summary:'승인 범위의 완전한 재탐색에서 프로젝트 표식을 다시 발견하지 못했습니다. 실제 폴더 삭제 여부는 단정하지 않습니다.',currentPresence:'NOT_DISCOVERED_IN_COMPLETE_SCOPE',actualFreedBytes:null,cleanupAuthorized:false};
      }
    }
    for(const p of (result.confirmedPaths||result.paths||[])){
      const k=key(p);
      if(!projects.has(k)){
        if(projects.size>=96){diagnostics.push('기록 최대 개수 도달로 신규 프로젝트를 보류했습니다.');continue;}
        projects.set(k,{path:p,discoveredMs:now(),lastMeasuredMs:null,expiresMs:null,state:'NEW',currentPresence:'DISCOVERED',measurement:null,diagnostic:{status:'HOLD',summary:'자동 검사 대기',candidates:[],actualFreedBytes:null},fit:null});
      }else projects.get(k).currentPresence='DISCOVERED';
    }
  }
  async function inspectProject(p){
    let measurement=null;const candidates=[];let problem=null;
    try{
      const res=await engine.analyze({paths:[p.path]});measurement=res.items[0];
      if(measurement.measurementState!=='ESTIMATE')problem=measurement.measurementError?.message||'전체 회수량 확인이 불완전합니다.';
    }catch{problem='현재 경계 또는 검사 진행 상태를 확인할 수 없습니다.';}
    // Candidate names indicate what to inspect, never what may be deleted.
    for(const name of CANDIDATES){
      if(candidates.length>=4)break;
      const child=path.join(p.path,name);
      try{
        engine.resolveInput(child);
        const r=await engine.analyze({paths:[child]});
        candidates.push({path:child,measurement:r.items[0],reason:'재생성 가능성과 원본·사용 중·공유 여부의 추가 검증이 필요한 읽기 전용 후보입니다.',executionSupported:false,actualFreedBytes:null});
      }catch{}
    }
    p.measurement=measurement;p.lastMeasuredMs=now();p.expiresMs=p.lastMeasuredMs+cacheTTLms;
    p.state=problem?'HOLD':'FRESH';
    p.diagnostic={status:problem?'HOLD':'REVIEW',summary:problem||'물리 회수량 추정입니다. 최신·복구판·파일ID·작업 의존성 및 정리 안전성은 아직 미검증입니다.',candidates,actualFreedBytes:null,cleanupAuthorized:false};
  }
  async function scan(){
    if(running)throw new AppError('AUTOMATION_BUSY','자동 검사가 이미 진행 중입니다.',409);
    running=true;
    try{
      discoverNow();
      const queue=[...projects.values()].filter(p=>!['MISSING','UNKNOWN'].includes(p.state)).sort((a,b)=>(a.lastMeasuredMs??-1)-(b.lastMeasuredMs??-1));
      if(queue.length>batch)diagnostics.push('이번 주기 최대 '+batch+'개 프로젝트를 검사하고 나머지는 다음 주기로 넘깁니다.');
      for(const p of queue.slice(0,batch))await inspectProject(p);
      lastRun=now();
    }finally{running=false;}
    return snapshot();
  }
  function preflight(body){
    if(!body||typeof body.path!=='string')throw new AppError('PATH_REQUIRED','작업 시작 전 검사할 프로젝트를 지정하세요.');
    if(!running)discoverNow();
    const requestedPath=validateLexical(body.path,{kind:'selection'}),prior=projects.get(key(requestedPath));
    if(prior&&['UNKNOWN','MISSING'].includes(prior.state))throw new AppError('DISCOVERY_STALE','현재 프로젝트의 발견 상태가 미확인 또는 누락되어 작업 전 검사를 보류합니다.',403);
    const actual=engine.resolveInput(requestedPath),p=projects.get(key(actual));
    if(p?.state==='UNKNOWN')throw new AppError('DISCOVERY_STALE','현재 프로젝트 발견 범위가 불완전하여 작업 전 검사를 보류합니다.',403);
    if(!p||p.state==='MISSING')throw new AppError('PROJECT_REQUIRED','등록된 프로젝트 루트만 작업 전 검사 대상으로 사용할 수 있습니다.',403);
    const volume=engine.volumeFor(actual);
    if(volume.freeBytes===null)throw new AppError('VOLUME_UNKNOWN','현재 드라이브의 실제 가용량을 확인할 수 없습니다.',503);
    const {fit}=engine.fit({freeBytes:volume.freeBytes,reserveBytes:body.reserveBytes,perTaskBytes:body.perTaskBytes,requested:body.requested});
    p.fit={...fit,checkedAt:new Date(now()).toISOString(),source:'live volume free bytes + explicit task size'};
    return {ok:true,projectPath:actual,volume,fit:p.fit,checkedAt:p.fit.checkedAt,readOnly:true};
  }
  function schedule(delay){
    if(!started)return;nextRun=now()+delay;
    timer=setTimeout(async()=>{
      nextRun=null;
      try{await scan();}catch{diagnostics.push('자동 검사 충돌 또는 실패: 다음 주기에 다시 확인합니다.');}
      finally{if(started)schedule(intervalMs);}
    },delay);
    timer.unref?.();
  }
  function start(){if(started)return;started=true;schedule(1500);}
  function stop(){started=false;if(timer)clearTimeout(timer);timer=null;nextRun=null;}
  return {snapshot,scan,preflight,start,stop,discoverNow};
}
module.exports={createAutomation,DEFAULT_INTERVAL,CACHE_TTL};