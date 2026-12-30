'use strict';
const fs=require('node:fs'),path=require('node:path');
class AppError extends Error{constructor(code,message,status=400){super(message);this.code=code;this.status=status;}}
const validBytes=v=>Number.isSafeInteger(v)&&v>=0;
const key=p=>process.platform==='win32'?p.toLowerCase():p;
const within=(p,r)=>key(p)===key(r)||key(p).startsWith(key(r.endsWith(path.sep)?r:r+path.sep));
const overlaps=(a,b)=>within(a,b)||within(b,a);
const PROTECTED=/^(?:\.codex|\.claude|\.git|\.ssh|\.aws|\.gnupg|\.tmp\.driveupload|appdata|windows|program files(?: \(x86\))?|programdata|system volume information|\$recycle\.bin|users|documents and settings|desktop|downloads|pictures|videos|music|onedrive(?:[-_. ].*)?|google[ _. -]*drive(?:[-_. ].*)?|gdrive(?:[-_. ].*)?|dropbox(?:[-_. ].*)?|iclouddrive|personal(?:[-_. ].*)?|private(?:[-_. ].*)?|family(?:[-_. ].*)?|backups?(?:[-_. ].*)?|recovery(?:[-_. ].*)?|restore(?:[-_. ].*)?|originals?(?:[-_. ].*)?|credentials?(?:[-_. ].*)?|secrets?(?:[-_. ].*)?|user[-_. ]?data(?:[-_. ].*)?|santa(?:[-_. ].*)?|산타.*)$/i;
const SENSITIVE_FILE=/^(?:\.env(?:\..*)?|credentials?(?:[-_. ].*)?|secrets?(?:[-_. ].*)?|tokens?(?:[-_. ].*)?|id_(?:rsa|dsa|ed25519)(?:\..*)?)$|(?:\.pem|\.pfx|\.p12|\.key|\.kdbx)$/i;
function cleanPath(v,platform=process.platform){
  const win=platform==='win32',pmod=win?path.win32:path.posix;
  if(typeof v!=='string'||!v.length||v.length>1024||/[\x00-\x1f\x7f]/.test(v))throw new AppError('INVALID_PATH','올바른 로컬 절대 경로를 지정하세요.');
  if(win&&(!/^[A-Za-z]:[\\/]/.test(v)||/[:*?"<>|]/.test(v.slice(2))))throw new AppError('INVALID_PATH','드라이브가 명시된 일반 로컬 절대 경로만 허용합니다.');
  if(!win&&!pmod.isAbsolute(v))throw new AppError('INVALID_PATH','절대 경로만 허용합니다.');
  const parts=v.split(win?/[\\/]+/:/\/+/).filter(Boolean);
  if(parts.some(p=>p==='.'||p==='..'||(win&&/[. ]$/.test(p))))throw new AppError('INVALID_PATH','상대 경로·별칭·끝 공백/점은 허용하지 않습니다.');
  if(win&&parts.slice(1).some(p=>/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(p)))throw new AppError('INVALID_PATH','장치 이름은 허용하지 않습니다.');
  return pmod.normalize(v).replace(win?/\\$/:/\/$/, '')||pmod.parse(v).root;
}
function protectedName(name){return PROTECTED.test(name)||SENSITIVE_FILE.test(name);}
function validateLexical(v,{kind='selection',platform=process.platform}={}){
  if(!['selection','root','parent'].includes(kind))throw new AppError('SCOPE_KIND','허용 범위 유형이 잘못되었습니다.');
  const p=cleanPath(v,platform),w=platform==='win32',mod=w?path.win32:path.posix;
  if(p===mod.parse(p).root||/^[A-Za-z]:$/.test(p))throw new AppError('ROOT_TOO_BROAD','드라이브 전체는 등록할 수 없습니다.',403);
  const seg=p.slice(mod.parse(p).root.length).split(mod.sep).filter(Boolean);
  let exceptions=new Set();
  if(w&&/^Users$/i.test(seg[0]||'')){
    if(seg.length<4||!/^Documents$/i.test(seg[2]||'')||!(/^(?:Codex|Skydive)$/i.test(seg[3]||'')))throw new AppError('SCOPE_PROTECTED','사용자 홈 전체 및 개인 경로는 제외합니다.',403);
    const isCodex=/^Codex$/i.test(seg[3]),min=isCodex?6:5;
    if(isCodex&&!/^\d{4}-\d{2}-\d{2}$/.test(seg[4]||''))throw new AppError('ROOT_TOO_BROAD','날짜별 개발 폴더만 허용합니다.',403);
    if(seg.length<(kind==='parent'?min-1:min))throw new AppError('ROOT_TOO_BROAD','명시적인 개발 프로젝트 또는 직접 상위 폴더만 허용합니다.',403);
    exceptions=new Set([0,2]);
  }else if(w&&/^C:/i.test(p)){
    // Same conservative boundary as the first portable preview: C: local development under user Documents only.
    throw new AppError('ROOT_TOO_BROAD','C 드라이브에서는 명시적 사용자 개발 프로젝트만 허용합니다.',403);
  }
  if(seg.some((s,i)=>!exceptions.has(i)&&(protectedName(s)||/^documents$/i.test(s))))throw new AppError('SCOPE_PROTECTED','개인·인증·동기화·백업·원본·복구 또는 보류 폴더는 등록 및 직접 검사에서 제외합니다.',403);
  return p;
}
function canonicalDirectory(p){
  try{
    const root=path.parse(p).root;let current=root;
    for(const part of p.slice(root.length).split(path.sep).filter(Boolean)){
      current=path.join(current,part);
      if(fs.lstatSync(current).isSymbolicLink())throw new AppError('LINK_BLOCKED','정션 및 심볼릭 링크 경로를 검사하지 않습니다.',403);
    }
    if(!fs.lstatSync(p).isDirectory())throw new AppError('NOT_DIRECTORY','폴더 경로만 허용합니다.');
    const real=fs.realpathSync.native(p);
    if(key(p)!==key(real))throw new AppError('LINK_BLOCKED','입력 경로와 실제 경로가 달라 중단했습니다.',403);
    return real;
  }catch(e){
    if(e instanceof AppError)throw e;
    throw new AppError(e.code==='ENOENT'?'PATH_NOT_FOUND':'PATH_UNREADABLE','폴더가 없거나 읽기 권한이 없습니다.',e.code==='ENOENT'?404:403);
  }
}
function validateScope(v,kind='selection'){
  const p=validateLexical(v,{kind});const real=canonicalDirectory(p);return validateLexical(real,{kind});
}
function normalizeScopes(input,kind){
  if(!Array.isArray(input)||input.length>20)throw new AppError('ROOT_CONFIG_INVALID','허용 범위는 최대 20개 폴더 배열이어야 합니다.');
  return [...new Map(input.map(v=>{const p=validateScope(v,kind);return [key(p),p]})).values()];
}
function loadLocalApproval(app){
  const f=path.join(app,'local-scopes.json');
  let st;
  try{st=fs.lstatSync(f);}catch(e){if(e.code==='ENOENT')return null;throw new AppError('ROOT_CONFIG_INVALID','로컬 범위 파일을 검사하지 못했습니다.',403);}
  try{
    if(!st.isFile()||st.isSymbolicLink()||st.size>16384||key(fs.realpathSync.native(f))!==key(f))throw Error();
    const x=JSON.parse(fs.readFileSync(f,'utf8'));
    if(x.schemaVersion!==1||x.approval!=='EXPLICIT_LOCAL_SCOPE')throw Error();
    const roots=normalizeScopes(x.roots,'root'),parents=normalizeScopes(x.parents,'parent');
    if(!roots.length&&!parents.length)throw Error();
    return {roots,parents};
  }catch{throw new AppError('ROOT_CONFIG_INVALID','로컬 승인 범위 파일을 확인할 수 없습니다. 자동 검사하지 않습니다.',403);}
}
function envScopes(app){
  if(process.env.HUP_DISK_ALLOWED_ROOTS===undefined&&process.env.HUP_DISK_APPROVED_PARENTS===undefined){
    const local=loadLocalApproval(app);if(local)return local;
  }

  function read(name,def){const v=process.env[name];if(v===undefined)return def;try{return JSON.parse(v);}catch{throw new AppError('ROOT_CONFIG_INVALID','로컬 범위 설정 형식이 올바르지 않습니다.');}}
  const roots=normalizeScopes(read('HUP_DISK_ALLOWED_ROOTS',[app]),'root');
  const parents=normalizeScopes(read('HUP_DISK_APPROVED_PARENTS',[]),'parent');
  if(!roots.length&&!parents.length)throw new AppError('ROOT_CONFIG_INVALID','명시 승인한 범위가 필요합니다.');
  return {roots,parents};
}
const PROJECT_MARKERS=/^(?:package\.json|Cargo\.toml|pyproject\.toml|pom\.xml|build\.gradle(?:\.kts)?|settings\.gradle(?:\.kts)?|gradlew(?:\.bat)?|go\.mod|project\.godot|Gemfile|composer\.json|\.git|.+\.(?:sln|csproj|uproject))$/i;
function boundedEntries(root,limit){
 const d=fs.opendirSync(root),out=[];let truncated=false;
 try{while(out.length<limit){const e=d.readSync();if(!e)return {entries:out,truncated:false};out.push(e);}truncated=d.readSync()!==null;return {entries:out,truncated};}finally{d.closeSync();}
}
function verifyDiscoveredProject(parent,child){
  // A previously discovered project is never an enduring authorization. Only marker metadata is queried.
  const p=validateScope(parent,'parent'),c=validateScope(child,'root');
  if(key(path.dirname(c))!==key(p))throw new AppError('DISCOVERY_STALE','이전 자동 발견 경로의 직접 상위 범위가 달라졌습니다.',403);
  const list=boundedEntries(c,256);
  if(!list.entries.some(n=>PROJECT_MARKERS.test(n.name)&&!n.isSymbolicLink()))throw new AppError('DISCOVERY_STALE','현재 프로젝트 표식이 없거나 탐색 한도 내 확인되지 않았습니다. 다시 발견하기 전 검사를 보류합니다.',403);
  return c;
}
function discover(parent,{limit=64}={}){
  const root=validateScope(parent,'parent'),found=[];let checked=0,skipped=0,truncated=false,inspectionErrors=0;
  const parentList=boundedEntries(root,256);truncated=parentList.truncated;
  for(const e of parentList.entries){
    if(!e.isDirectory()||e.isSymbolicLink()||protectedName(e.name)||e.name.startsWith('.')){skipped++;continue;}
    if(checked>=limit){truncated=true;break;}
    checked++;
    try{
      const child=validateScope(path.join(root,e.name),'root');
      if(key(path.dirname(child))!==key(root)){skipped++;inspectionErrors++;continue;}
      const list=boundedEntries(child,256);truncated=truncated||list.truncated;
      if(list.entries.some(n=>PROJECT_MARKERS.test(n.name)&&!n.isSymbolicLink()))found.push(child);else skipped++;
    }catch{skipped++;inspectionErrors++;}
  }
  return {found,checked,skipped,truncated,inspectionErrors,coverageComplete:!truncated&&inspectionErrors===0};
}
async function inventoryTree(p,{maxDirs=2500,maxEntries=50000,maxMs=3500}={}){
  const root=validateScope(p,'selection'),stack=[root],start=Date.now();
  let dirsObserved=0,filesObserved=0,entries=0,protectedSkippedCount=0,linksSkipped=0,errors=0,budgetExceeded=false,logical=0n;
  const top=new Map(),maxSafe=BigInt(Number.MAX_SAFE_INTEGER);
  const done=()=>Date.now()-start>maxMs||dirsObserved>=maxDirs||entries>=maxEntries;
  outer:while(stack.length){
    if(done()){budgetExceeded=true;break;}
    const d=stack.pop();
    try{
      validateScope(d,'selection');
      const dir=await fs.promises.opendir(d);dirsObserved++;
      for await(const e of dir){
        if(++entries>maxEntries||Date.now()-start>maxMs){budgetExceeded=true;break outer;}
        // Do not resolve, stat, open or descend into protected directory/file entries.
        if(protectedName(e.name)){protectedSkippedCount++;continue;}
        if(e.isSymbolicLink()){linksSkipped++;continue;}
        const f=path.join(d,e.name);
        if(e.isDirectory()){stack.push(f);continue;}
        if(!e.isFile()){errors++;continue;}
        // Stat metadata only; content is never opened or hashed.
        try{
          validateLexical(f,{kind:'selection'});
          if(key(fs.realpathSync.native(d))!==key(d))throw new AppError('LINK_BLOCKED','폴더 경계가 변경되어 메타데이터 확인을 중단합니다.',403);
          const st=await fs.promises.lstat(f,{bigint:true});
          if(st.isSymbolicLink()){linksSkipped++;continue;}
          if(!st.isFile()||st.size<0n){errors++;continue;}
          filesObserved++;logical+=st.size;
          const first=path.relative(root,f).split(path.sep)[0], bucket=key(d)===key(root)?'(root files)':first;
          const prev=top.get(bucket)||{bytes:0n,files:0};prev.bytes+=st.size;prev.files++;top.set(bucket,prev);
        }catch{errors++;}
      }
    }catch{errors++;}
  }
  const coverage=protectedSkippedCount||linksSkipped||errors||budgetExceeded||logical>maxSafe?'PARTIAL':'COMPLETE';
  const reasons=[];
  if(protectedSkippedCount)reasons.push('보호 경로는 이름만 확인하고 내부/파일 내용을 읽지 않았습니다.');
  if(linksSkipped)reasons.push('하위 링크는 따라가지 않았습니다.');
  if(errors)reasons.push('일부 경계·형식·권한이 확인되지 않았습니다.');
  if(budgetExceeded)reasons.push('검사 예산에 도달해 남은 항목을 측정하지 않았습니다.');
  if(logical>maxSafe)reasons.push('표시 가능한 논리 용량 범위를 초과했습니다.');
  return {coverage,visibleLogicalBytes:logical>maxSafe?null:Number(logical),filesObserved,dirsObserved,protectedSkippedCount,linksSkipped,errors,budgetExceeded,reason:reasons.join(' ')||'검사 시점의 허용된 항목 메타데이터를 집계했습니다. 파일 내용은 읽지 않았습니다.',topFolders:[...top.entries()].sort((a,b)=>a[1].bytes>b[1].bytes?-1:a[1].bytes<b[1].bytes?1:0).slice(0,8).map(([name,v])=>({name,visibleLogicalBytes:v.bytes>maxSafe?null:Number(v.bytes),filesObserved:v.files})),snapshotOnly:true,physicalUnion:'UNKNOWN'};
}
async function checkTreeBoundary(p,limits){const inventory=await inventoryTree(p,limits);return {ok:inventory.coverage==='COMPLETE',reason:inventory.reason,inventory};}
module.exports={AppError,validBytes,key,within,overlaps,cleanPath,protectedName,validateLexical,validateScope,canonicalDirectory,normalizeScopes,loadLocalApproval,envScopes,discover,verifyDiscoveredProject,inventoryTree,checkTreeBoundary};