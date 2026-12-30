'use strict';
const path=require('node:path'),fs=require('node:fs'),crypto=require('node:crypto'),rl=require('node:readline/promises');
const {spawn}=require('node:child_process');
const {validateScope,loadLocalApproval,key}=require('./scope-policy.cjs');
const {createEngine}=require('./engine.cjs');
const APP=__dirname,CONFIG=path.join(APP,'local-scopes.json');
function saveApproval(scopes){
 const app=validateScope(APP,'root');
 if(key(app)!==key(APP))throw Error('APP scope mismatch.');
 let prior;try{prior=fs.lstatSync(CONFIG);}catch(e){if(e.code!=='ENOENT')throw e;}if(prior&&(!prior.isFile()||prior.isSymbolicLink()||key(fs.realpathSync.native(CONFIG))!==key(CONFIG)))throw Error('Local scope config is not a normal file.');
 const tmp=path.join(APP,'local-scope-'+crypto.randomBytes(8).toString('hex')+'.tmp');
 const payload=JSON.stringify({schemaVersion:1,approval:'EXPLICIT_LOCAL_SCOPE',approvedAt:new Date().toISOString(),...scopes},null,2);
 let fd;
 try{fd=fs.openSync(tmp,'wx');fs.writeFileSync(fd,payload,'utf8');fs.fsyncSync(fd);fs.closeSync(fd);fd=undefined;fs.renameSync(tmp,CONFIG);}
 catch(e){if(fd!==undefined)fs.closeSync(fd);if(fs.existsSync(tmp)&&fs.lstatSync(tmp).isFile()&&!fs.lstatSync(tmp).isSymbolicLink())fs.unlinkSync(tmp);throw e;}
}
async function main(){
 if(process.argv[2]==='--validate-only'){
  if(![4,5].includes(process.argv.length))throw Error('Usage --validate-only <folder> [root|parent]');
  const kind=process.argv[4]||'root';if(!['root','parent'].includes(kind))throw Error('Invalid scope kind.');
  const selected=validateScope(process.argv[3],kind);
  createEngine({allowedRoots:kind==='root'?[selected]:[],approvedParents:kind==='parent'?[selected]:[]});
  console.log('SCOPE_VALIDATED_NO_SCAN');return;
 }
 if(process.argv.length>3||(process.argv[2]!==undefined&&process.argv[2]!=='--configure'))throw Error('Usage: node launch.cjs [--configure]');
 let scopes=null;
 if(process.argv[2]!=='--configure')scopes=loadLocalApproval(APP);
 if(!scopes){
  if(!process.stdin.isTTY)throw Error('Initial local scope approval requires interactive console.');
  const q=rl.createInterface({input:process.stdin,output:process.stdout});
  try{
   console.log('휴포레 디스크 매니저: 최초 1회 로컬 프로젝트 범위 승인. 이 앱은 읽기 전용 확인만 자동화합니다.');
   console.log('R=단일 프로젝트 폴더, P=직접 상위 폴더(신규 프로젝트 자동 감지), Enter=이 앱 폴더만.');
   const mode=(await q.question('Select R / P / Enter: ')).trim().toUpperCase();
   if(!mode){scopes={roots:[APP],parents:[]};}
   else{
    if(!['R','P'].includes(mode))throw Error('Unknown selection.');
    const val=(await q.question('Absolute local folder path: ')).trim().replace(/^"|"$/g,'');
    const selected=validateScope(val,mode==='P'?'parent':'root');
    console.log('선택 범위: '+selected);
    const confirm=(await q.question('이 경로 내 읽기 전용 자동 검사 및 로컬 범위 저장을 승인합니까? YES 입력: ')).trim();
    if(confirm!=='YES'){console.log('취소되었습니다. 서버를 시작하지 않습니다.');return;}
    scopes=mode==='P'?{roots:[],parents:[selected]}:{roots:[selected],parents:[]};
    createEngine({allowedRoots:scopes.roots,approvedParents:scopes.parents});
    saveApproval(scopes);
   }
  }finally{q.close();}
 }
 const env={...process.env,HUP_DISK_ALLOWED_ROOTS:JSON.stringify(scopes.roots),HUP_DISK_APPROVED_PARENTS:JSON.stringify(scopes.parents)};
 createEngine({allowedRoots:scopes.roots,approvedParents:scopes.parents});
 console.log('승인된 범위만 자동 확인합니다. 실제 프로젝트 자동 삭제는 구현되지 않았습니다.');
 const proc=spawn(process.execPath,[path.join(APP,'server.cjs')],{cwd:APP,env,stdio:'inherit',windowsHide:true});
 proc.on('exit',code=>{process.exitCode=code||0});
 proc.on('error',()=>{console.error('Local server failed to start.');process.exitCode=1;});
}
if(require.main===module)main().catch(e=>{console.error('Scope not accepted: '+e.message);process.exitCode=1;});
module.exports={saveApproval};