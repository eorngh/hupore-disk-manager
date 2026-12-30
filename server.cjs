'use strict';
const http=require('node:http');
const crypto=require('node:crypto');
const fs=require('node:fs');
const path=require('node:path');
const {createEngine,AppError,errorResult}=require('./engine.cjs');
const {createAutomation}=require('./automation.cjs');
const DEFAULT_PORT=9478, MAX_BODY=32768;
const STATIC={'/': ['index.html','text/html; charset=utf-8'],'/index.html':['index.html','text/html; charset=utf-8'],'/app.js':['app.js','text/javascript; charset=utf-8'],'/style.css':['style.css','text/css; charset=utf-8']};
function createServer({engine=createEngine(),port=DEFAULT_PORT,automation=createAutomation(engine),autoStart=true}={}){
  if(!Number.isInteger(port)||port<0||port>65535)throw new AppError('PORT_INVALID','포트 번호가 잘못되었습니다.');
  const token=crypto.randomBytes(32).toString('hex'), handlers={analyze:engine.analyze,plan:engine.plan,explain:engine.explain,fit:engine.fit,'automation/scan':automation.scan,'automation/preflight':automation.preflight};
  const server=http.createServer({maxHeaderSize:12288},async(req,res)=>{
    res.setHeader('Cache-Control','no-store');
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('X-Frame-Options','DENY');
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; object-src 'none'; form-action 'none'");
    function reply(code,result){if(res.headersSent||res.destroyed)return;res.writeHead(code,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(result));}
    try{
      const addr=server.address();
      const host='127.0.0.1:'+addr.port, origin='http://'+host;
      if(req.socket.remoteAddress!=='127.0.0.1'||req.headers.host!==host)throw new AppError('HOST_DENIED','로컬 서버 주소만 허용합니다.',403);
      if(req.headers.origin!==undefined&&req.headers.origin!==origin)throw new AppError('ORIGIN_DENIED','외부 웹사이트 요청을 차단했습니다.',403);
      if(req.headers['sec-fetch-site']==='cross-site'||req.headers['sec-fetch-site']==='same-site')throw new AppError('ORIGIN_DENIED','외부 웹사이트 요청을 차단했습니다.',403);
      if(req.method==='GET'&&req.url==='/api/status')return reply(200,{...await engine.status(),token});
      if(req.method==='GET'&&req.url==='/api/automation/status')return reply(200,automation.snapshot());
      if(req.method==='GET'&&Object.hasOwn(STATIC,req.url)){
        const [name,mime]=STATIC[req.url],file=path.join(__dirname,'public',name);
        const st=await fs.promises.lstat(file);
        const publicRoot=path.join(__dirname,'public');
        if((await fs.promises.lstat(publicRoot)).isSymbolicLink()||(await fs.promises.realpath(file)).toLowerCase()!==file.toLowerCase())throw new AppError('UI_MISSING','화면 경로 링크를 허용하지 않습니다.',404);
        if(!st.isFile()||st.isSymbolicLink())throw new AppError('UI_MISSING','화면 파일을 확인할 수 없습니다.',404);
        const content=await fs.promises.readFile(file);res.writeHead(200,{'Content-Type':mime});return res.end(content);
      }
      if(req.method==='POST'&&req.url.startsWith('/api/')&&Object.hasOwn(handlers,req.url.slice(5))){
        const t=req.headers['x-hupore-token'];
        const tokenOK=typeof t==='string'&&/^[a-f0-9]{64}$/.test(t)&&crypto.timingSafeEqual(Buffer.from(t),Buffer.from(token));
        if(req.headers.origin!==origin&&!tokenOK)throw new AppError('REQUEST_TOKEN_REQUIRED','로컬 화면 또는 현재 세션 토큰이 필요합니다.',403);
        if(!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(req.headers['content-type']||''))throw new AppError('CONTENT_TYPE','JSON 요청만 허용합니다.',415);
        if(req.headers['content-length']!==undefined&&(!/^\d+$/.test(req.headers['content-length'])||Number(req.headers['content-length'])>MAX_BODY))throw new AppError('BODY_TOO_LARGE','요청 길이 제한을 초과했습니다.',413);
        let total=0, chunks=[];
        for await(const chunk of req){total+=chunk.length;if(total>MAX_BODY)throw new AppError('BODY_TOO_LARGE','요청 길이 제한을 초과했습니다.',413);chunks.push(chunk);}
        let body;
        try{body=JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{throw new AppError('INVALID_JSON','올바른 JSON을 입력하세요.');}
        if(!body||typeof body!=='object'||Array.isArray(body))throw new AppError('INVALID_JSON','JSON 객체를 입력하세요.');
        const which=req.url.slice(5), keys={analyze:['paths'],plan:['paths'],explain:['path'],fit:['freeBytes','reserveBytes','perTaskBytes','requested'],'automation/scan':[],'automation/preflight':['path','reserveBytes','perTaskBytes','requested']}[which];
        if(Object.keys(body).some(k=>!keys.includes(k)))throw new AppError('INVALID_FIELDS','지원하지 않는 입력 항목입니다.');
        return reply(200,await handlers[which](body));
      }
      if(req.url.startsWith('/api/'))throw new AppError('ENDPOINT_NOT_FOUND','지원하지 않는 읽기 전용 API입니다.',404);
      throw new AppError('NOT_FOUND','요청한 화면이 없습니다.',404);
    }catch(e){
      const code=e instanceof AppError?e.status:e.code==='ENOENT'?404:500;
      if(code===404&&!(e instanceof AppError))return reply(404,errorResult(new AppError('UI_MISSING','화면 파일을 확인할 수 없습니다.')));
      return reply(code,errorResult(e));
    }
  });
  server.requestTimeout=80000;
  server.headersTimeout=10000;
  server.keepAliveTimeout=5000;
  server.maxRequestsPerSocket=100;
  server.maxConnections=12;
  server.on('clientError',(_,socket)=>socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n'));
  server.on('close',()=>automation.stop());
  return {server,automation,listen:()=>new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,'127.0.0.1',()=>{server.removeListener('error',reject);if(autoStart)automation.start();resolve(server.address());});}),close:()=>new Promise((resolve,reject)=>server.close(e=>e?reject(e):resolve()))};
}
if(require.main===module){
  try{
    const value=process.env.HUP_DISK_PORT;
    const port=value===undefined?DEFAULT_PORT:/^\d+$/.test(value)?Number(value):NaN;
    const app=createServer({port});
    app.listen().then(addr=>console.log('Hupore Disk Manager: http://127.0.0.1:'+addr.port)).catch(()=>{console.error('Local server cannot start.');process.exitCode=1;});
  }catch(e){console.error(e.message);process.exitCode=1;}
}
module.exports={createServer,DEFAULT_PORT};