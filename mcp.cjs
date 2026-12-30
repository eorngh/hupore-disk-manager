'use strict';
const readline=require('node:readline');
const {createEngine,errorResult,AppError}=require('./engine.cjs');
const {createAutomation}=require('./automation.cjs');
const str={type:'string'}, uint={type:'integer',minimum:0};
const specs=[
 ['status','Engine health, volume free space and authorized roots.',{}],
 ['analyze','Read-only metadata size estimates. Returns unknown for unverified reclaim totals.',{paths:{type:'array',items:str,minItems:1,maxItems:12}}],
 ['plan','Read-only preview and temporary overlapping-preview lock; never grants deletion authority.',{paths:{type:'array',items:str,minItems:1,maxItems:12}}],
 ['fit','Estimate task capacity from supplied byte assumptions; does not reserve space.',{freeBytes:uint,reserveBytes:uint,perTaskBytes:{...uint,minimum:1},requested:uint}],
 ['explain','Read-only folder risk and beginner explanation.',{path:str}],
 ['automation_status','Read-only automatic project discovery and last cached diagnostics.',{}],
 ['automation_scan','Read-only scan inside explicitly approved local project scope.',{}],
 ['automation_preflight','Actual volume free-space and explicit task capacity estimate (no reservation).',{path:str,reserveBytes:uint,perTaskBytes:{...uint,minimum:1},requested:uint}]
];
const tools=specs.map(([name,description,props])=>({name:'hupore_disk_'+name,description,inputSchema:{type:'object',properties:props,required:Object.keys(props),additionalProperties:false},annotations:{readOnlyHint:true,destructiveHint:false,idempotentHint:!['plan','automation_scan','automation_preflight'].includes(name),openWorldHint:false}}));
const versions=new Set(['2024-11-05','2025-03-26','2025-06-18','2025-11-25']);
function createMcp(engine=createEngine()){
  const automation=createAutomation(engine);
  const extra={automation_status:automation.snapshot,automation_scan:automation.scan,automation_preflight:automation.preflight};
  const answer=(id,result)=>({jsonrpc:'2.0',id,result});
  const fail=(id,code,message)=>({jsonrpc:'2.0',id,error:{code,message}});
  let initialized=false;
  async function handle(msg){
    const id=msg&&Object.hasOwn(msg,'id')?msg.id:null;
    if(!msg||typeof msg!=='object'||Array.isArray(msg)||msg.jsonrpc!=='2.0'||typeof msg.method!=='string')return fail(id,-32600,'Invalid Request');
    const notification=!Object.hasOwn(msg,'id');
    if(msg.method==='initialize'){
      if(notification)return null;
      const v=msg.params?.protocolVersion;
      initialized=true;
      return answer(id,{protocolVersion:versions.has(v)?v:'2025-06-18',capabilities:{tools:{}},serverInfo:{name:'hupore-disk-manager',version:'0.1.0'},instructions:'Read-only metadata measurement and preview. No delete, move, restore, plan apply, or external network.'});
    }
    if(notification)return null;
    if(!initialized)return fail(id,-32002,'Server not initialized');
    if(msg.method==='ping')return answer(id,{});
    if(msg.method==='tools/list')return answer(id,{tools});
    if(msg.method!=='tools/call')return fail(id,-32601,'Method not found');
    const spec=tools.find(t=>t.name===msg.params?.name);
    if(!spec)return fail(id,-32602,'Unknown tool');
    const args=msg.params&&Object.hasOwn(msg.params,'arguments')?msg.params.arguments:{};
    try{
      if(!args||typeof args!=='object'||Array.isArray(args)||Object.keys(args).some(k=>!Object.hasOwn(spec.inputSchema.properties,k))||spec.inputSchema.required.some(k=>!Object.hasOwn(args,k)))throw new AppError('INVALID_FIELDS','필수 또는 지원되지 않는 입력 항목을 확인하세요.');
      const method=spec.name.slice('hupore_disk_'.length), result=await (extra[method]||engine[method])(args);
      return answer(id,{content:[{type:'text',text:JSON.stringify(result)}],structuredContent:result,isError:false});
    }catch(e){const result=errorResult(e);return answer(id,{content:[{type:'text',text:JSON.stringify(result)}],structuredContent:result,isError:true});}
  }
  return {handle};
}
async function stdio(){
  const mcp=createMcp();
  const rl=readline.createInterface({input:process.stdin,crlfDelay:Infinity,terminal:false});
  for await(const line of rl){
    let response;
    if(Buffer.byteLength(line,'utf8')>32768)response={jsonrpc:'2.0',id:null,error:{code:-32600,message:'Request too large'}};
    else try{response=await mcp.handle(JSON.parse(line));}catch{response={jsonrpc:'2.0',id:null,error:{code:-32700,message:'Parse error'}};}
    if(response)process.stdout.write(JSON.stringify(response)+'\n');
  }
}
if(require.main===module)stdio().catch(()=>{process.stderr.write('MCP startup failed.\n');process.exitCode=1;});
module.exports={createMcp,tools};