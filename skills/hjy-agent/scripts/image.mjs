// Delegate one approved text-to-image job to Codex's bundled imagegen CLI.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
export function classifyImageError(stderr='',exitStatus=null,processError=null){
 const details=String(stderr||'');
 const http=details.match(/(?:Error code: |HTTP\/1\.[01]"? |HTTP status )(\d{3})/)?.[1];
 const kind=processError?.code==='ETIMEDOUT'?'TimeoutError':details.match(/(?:^|\n)(?:openai\.|httpx\.)?([A-Za-z]{2,32}Error):/m)?.[1]||processError?.name|| (processError?.code?'ProcessError':undefined);
 const known=['insufficient_quota','model_not_found','access_denied','permission_denied','unsupported','rate_limit_exceeded','no_available_channel','upstream_error','invalid_request','invalid_api_key','insufficient_balance','not found','quota','balance','channel','not supported','无可用渠道','不支持','权限','余额','额度','超时','令牌','模型','quality','size','output_format','response_format','b64_json','NoneType','SSL','timeout','Connection error','forbidden','not allowed'];
 return {exitStatus,http,kind,tags:known.filter(word=>details.toLowerCase().includes(word.toLowerCase()))};
}
export function image(spec,key,dry){
 const cli=path.join(process.env.CODEX_HOME||path.join(os.homedir(),'.codex'),'skills','.system','imagegen','scripts','image_gen.py');
 if(!fs.existsSync(cli))throw Error('找不到 Codex 的 imagegen CLI，未请求生图');
 if(fs.existsSync(spec.out))throw Error('目标文件已存在');
 const env={...process.env,PYTHONUTF8:'1',OPENAI_BASE_URL:spec.base};
 for(const name of Object.keys(env))if(/(?:API_KEY|OPENAI_ORG_ID|OPENAI_PROJECT_ID|OPENAI_LOG|OPENAI_CUSTOM_HEADERS)$/i.test(name))delete env[name];
 if(!dry)env.OPENAI_API_KEY=key;
 const promptFile=spec.out+'.prompt.txt';
 fs.writeFileSync(promptFile,spec.prompt,{flag:'wx',mode:0o600});
 try{
  const args=[cli,'generate','--model',spec.model,'--size',spec.size,'--quality',spec.quality,'--n','1','--prompt-file',promptFile,'--out',spec.out,'--no-augment'];
  if(dry)args.push('--dry-run');
  else args.unshift(fileURLToPath(new URL('./single_image.py',import.meta.url)));
  args.unshift('-B');
  const r=spawnSync('python',args,{env,windowsHide:true,encoding:'utf8',timeout:300000,maxBuffer:4*1024*1024});
  delete env.OPENAI_API_KEY;
  const diag=classifyImageError(r.stderr,r.status,r.error);
  const meta=r.stderr?.match(/^HJY_META (\{[^\r\n]*\})\r?$/gm)?.at(-1);
  if(meta)try{
   const m=JSON.parse(meta.slice(9));
   if(Number.isInteger(m.http)&&m.http>=100&&m.http<=599)diag.http=m.http;
   if(['json','other'].includes(m.responseType))diag.responseType=m.responseType;
   if(typeof m.submitted==='boolean')diag.submitted=m.submitted;
   if(typeof m.requestId==='string'&&/^[a-zA-Z0-9_.:-]{5,96}$/.test(m.requestId)&&!m.requestId.includes(key)&&!/sk-/i.test(m.requestId))diag.requestId=m.requestId;
  }catch{}
  diag.fileCreated=fs.existsSync(spec.out);
  if(r.status!==0){
   const error=new Error(dry?'离线预览失败，请核对 Python、imagegen、模型及尺寸':'生图未确认，请核对平台记录，勿自动重试');
   error.diagnostic=diag;throw error;
  }
  if(dry){
   const body=JSON.parse(r.stdout);
   if(body.prompt!==spec.prompt||body.model!==spec.model||body.n!==1||body.endpoint!=='/v1/images/generations'||body.size!==spec.size||body.quality!==spec.quality)throw Error('生图工具预览和计划不一致');
   return;
  }
  const result=spawnSync('python',['-c','from PIL import Image; import sys; a=Image.open(sys.argv[1]);a.load();print(a.format,a.width,a.height)',spec.out],{env,windowsHide:true,encoding:'utf8',timeout:30000});
  const size=/^PNG (\d+) (\d+)$/.exec(result.stdout?.trim()||'');
  if(!size||result.status!==0)throw Object.assign(Error('未能验证实际 PNG 文件，先检查成品，不要重复提交'),{diagnostic:diag});
  return {diagnostic:diag,width:Number(size[1]),height:Number(size[2]),sizeMatches:spec.size==='auto'||spec.size===size[1]+'x'+size[2]};
 }finally{fs.unlinkSync(promptFile)}
}
