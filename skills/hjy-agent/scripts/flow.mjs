// Single-task journal. Only send and image-send can invoke external generation.
import fs from 'node:fs';
import {profiles,roleHint,score,focus} from './quality.mjs';
import path from 'node:path';
import {createHash,randomInt,randomUUID} from 'node:crypto';

const providers=['gemini','deepseek'];
const members=['codex',...providers];
const digest=value=>createHash('sha256').update(value).digest('hex');
const destination=({base,protocol,model})=>({base,protocol,model});
const now=()=>new Date().toISOString();
function requireThat(condition,message){if(!condition)throw Error(message)}
function atomic(file,text){
 const temp=file+'.'+randomUUID()+'.tmp';
 fs.writeFileSync(temp,text,{flag:'wx',flush:true,mode:0o600});
 fs.renameSync(temp,file);
}
function textFile(file,limit=524288){
 requireThat(file && fs.statSync(file).isFile() && fs.statSync(file).size<=limit,'请选择有效的 UTF-8 纯文本，外发输入最多 48 KiB');
 const text=new TextDecoder('utf-8',{fatal:true}).decode(fs.readFileSync(file)).trim();
 requireThat(text && !text.includes('\0'),'文件为空或非文本');
 return text;
}
function clean(text){
 requireThat(Buffer.byteLength(text)<=49152,'外发材料超过 48 KiB，请精简');
 requireThat(!/-----BEGIN [A-Z ]*PRIVATE KEY-----|AIza[\w-]{32,}|sk-[\w-]{20,}|(?:api[_ -]?key|password|authorization|密钥|密码)\s*[:：=]\s*\S{6,}/i.test(text),'疑似包含密钥，请先脱敏');
 return text;
}
function shuffle(){
 const names=[...members];
 for(let i=names.length-1;i>0;i--){const j=randomInt(i+1);[names[i],names[j]]=[names[j],names[i]]}
 return names;
}
function pipeline(s){
 const rows=[];
 const add=(name,actors,round=1)=>rows.push({name,actors,round,id:name+'-'+round});
 const local=['codex'],chair=[s.chair],others=members.filter(n=>n!==s.chair);
 if(s.mode==='quick'||s.mode==='image'){add(s.mode==='quick'?'local':'image',local);return rows}
 add(s.mode==='review'?'review':'propose',members);
 if(s.compare)add('compare',others);
 add('synthesize',chair);
 if(s.mode!=='full')return rows;
 for(let r=1;r<=s.round;r++){add('review',others,r);add('revise',chair,r)}
 add('decision',[]);
 add('dispatch',local);
 for(let r=1;r<=s.fixes+1;r++){
  add('evidence',local,r);
  // A local evidence record already constitutes Codex's independent check.
  add('accept',others.filter(n=>n!=='codex'),r);
  add('summary',chair,r);
  add('verdict',[],r);
 }
 return rows;
}
function takeLock(dir){
 const file=path.join(dir,'.running');
 try{fs.writeFileSync(file,String(process.pid),{flag:'wx'})}
 catch(e){
  if(e.code!=='EEXIST')throw e;
  const pid=Number(fs.readFileSync(file,'utf8'));
  let stale=false;
  if(Number.isSafeInteger(pid)&&pid>0){
   try{process.kill(pid,0)}catch(error){stale=error.code==='ESRCH'}
  }
  throw Error(stale?'上次进程已退出。确认无其他运行任务后，移走该任务的 .running 锁，再查 state。':'当前任务已锁定，请等待运行结束');
 }
 return ()=>fs.unlinkSync(file);
}

export async function flow([cmd,root,...args],api){
 requireThat(root,'缺少独立的任务目录');
 const dir=path.resolve(root),at=f=>path.join(dir,f),stateFile=at('state.json');
 if(cmd==='init'){
  const [mode,chair,limit='12',opt]=args;
  requireThat(['quick','review','collab','full','image'].includes(mode)&&members.includes(chair),'模式 quick / review / collab / full / image，主持人 codex / gemini / deepseek');
  requireThat(!['quick','image'].includes(mode)||chair==='codex','快速模式和独立生图由 Codex 执行');
  requireThat(!opt||(opt==='compare'&&mode==='full'),'完整模式可选 compare');
  requireThat(/^\d{1,3}$/.test(limit)&&args.length<=4,'请求上限应为 0 至 999 的整数');
  fs.mkdirSync(path.dirname(dir),{recursive:true});fs.mkdirSync(dir);
  const initial={schema:2,id:randomUUID(),mode,chair,limit:mode==='quick'?0:Number(limit),compare:!!opt,
   created:now(),used:0,textUsed:0,imageUsed:0,imageLimit:mode==='image'?Number(limit):1,index:0,round:1,fixes:0,order:shuffle(),records:{},history:[],attempts:[],batches:{}};
  atomic(stateFile,JSON.stringify(initial,null,2));
 }
 const release=takeLock(dir);
 try{
  const s=JSON.parse(fs.readFileSync(stateFile,'utf8'));
  requireThat(s.schema===2&&Number.isSafeInteger(s.index)&&s.index>=0&&s.used===s.attempts.length,'任务状态损坏，请人工核对，勿重发');
  s.imageUsed??=s.attempts.filter(attempt=>attempt.n==='image').length;
  s.textUsed??=s.used-s.imageUsed;
  s.imageLimit??=s.mode==='image'?s.limit:1;
  requireThat(s.imageUsed===s.attempts.filter(a=>a.n==='image').length&&s.textUsed===s.used-s.imageUsed,'任务计数不一致，先核对记录');
  s.pins??={};
  const selected=n=>{const c=api.config(n);return {...c,model:s.pins[n]||c.model,profile:s.profile||'general',stageId:get()?.id}};
  const parseFile=f=>JSON.parse(clean(textFile(f,32768)));
  const currentScore=()=>s.grade?.version===s.planHash&&s.grade?.round===s.fixes+1?s.grade:undefined;
  const tally=()=>({text:s.textUsed,images:s.imageUsed,unpriced:s.attempts.filter(x=>x.cost===undefined).length,currency:s.currency,recorded:s.currency?s.attempts.reduce((sum,x)=>sum+(x.cost||0),0).toFixed(6):null});
  if(s.scope&&!s.scope.separate){s.scope.until=s.textUsed+Math.max(0,s.scope.until-s.used);s.scope.separate=true}

  const save=()=>atomic(stateFile,JSON.stringify(s,null,2));
  function log(action,details={}){s.history.push({action,time:now(),...details})}
  const invalidate=()=>{delete s.preview;delete s.picture};
  const key=(step,n)=>step.id+'-'+n;
  const get=()=>pipeline(s)[s.index];
  function store(step,n,text){
   const id=key(step,n), file=id+'-'+randomUUID().slice(0,8)+'.md';
   atomic(at(file),text);
   s.records[id]={file,hash:digest(text)};
   log('record',{id,file});
  }
  function load(id){
   const ref=s.records[id];requireThat(ref && path.basename(ref.file)===ref.file,'缺少记录 '+id);
   const text=fs.readFileSync(at(ref.file),'utf8');
   requireThat(digest(text)===ref.hash,'记录已被改动，拒绝复用 '+id);return text;
  }
  function advance(){
   const row=get();
   if(!row||!row.actors.length||!row.actors.every(n=>s.records[key(row,n)]))return;
   if(row.name==='revise'){
    const plan=load(key(row,s.chair));
    const current=fs.existsSync(at('plan.md'))?digest(fs.readFileSync(at('plan.md'))):null;
    if(current===null||current===s.planHash)atomic(at('plan.md'),plan);
    s.planHash=digest(plan);
   }
   s.index++;invalidate();
  }
  // Recover a completed batch if the last state write was interrupted.
  advance();
  if(s.planHash){
   const hash=digest(fs.readFileSync(at('plan.md')));
   if(hash!==s.planHash){
    requireThat(textFile(at('plan.md')),'计划为空');
    const decision=pipeline(s).findIndex(r=>r.name==='decision');
    log('plan-changed',{old:s.planHash,current:hash,priorApproval:s.approval?.file});s.planHash=hash;
    if(s.index>=decision){
     // Old execution files remain on disk as history but cannot count for a new plan.
     s.index=decision;delete s.grade;delete s.approval;delete s.outcome;s.fixes=0;
     for(const id of Object.keys(s.records))if(/^(dispatch|evidence|accept|summary|verdict)-/.test(id))delete s.records[id];
     for(const id of Object.keys(s.batches))if(/^(accept|summary)-/.test(id))delete s.batches[id];
    }else if(s.round===2){
     s.index=pipeline(s).findIndex(r=>r.id==='review-2');
     for(const dict of [s.records,s.batches])for(const id of Object.keys(dict))if(/^(review|revise)-2/.test(id))delete dict[id];
     log('reset-review-2');
    }
    invalidate();save();
    if(cmd!=='state')throw Error('计划版本发生变化，须重新核对批准');
   }
  }
  if(s.mode==='full'&&s.index>pipeline(s).findIndex(r=>r.name==='decision')){
   requireThat(s.approval?.version===s.planHash,'缺少有效的方案批准');
  }
  for(const id of Object.keys(s.records))load(id);
  const active=get();
  function snapshot(){
   const row=get();
   const step=s.outcome==='unknown'?'blocked':row?.name||'done';
   const targets=row?providers.filter(n=>row.actors.includes(n)&&!s.records[key(row,n)]):[];
   const local=!!row?.actors.includes('codex')&&!s.records[key(row,'codex')];
   return {id:s.id,mode:s.mode,chair:s.chair,step,round:row?.round,local,targets:local?[]:targets,
    models:s.pins,issues:s.issues,profile:s.profile||'general',roles:profiles[s.profile||'general'].roles,grade:currentScore(),billing:tally(),
    requests:s.attempts.map(({id,n,model,stage,status,http,durationMs,requestId,responseType,tokens,cost,error})=>({id,n,model,stage,status,http,durationMs,requestId,responseType,tokens,cost,error})),
    used:s.used,limit:s.limit,textUsed:s.textUsed,imageUsed:s.imageUsed,imageLimit:s.imageLimit,reviewRound:s.round,repairs:s.fixes,version:s.planHash,approved:s.approval?.version,
    outcome:s.outcome,scope:s.scope?.hash,scopeFile:s.scope?.file,approvedFile:s.approval?.file,
    images:(s.images||[]).filter(x=>x.version===(s.planHash||null)),
    allowance:s.scope?{names:s.scope.names,stages:s.scope.stages,remaining:Math.max(0,s.scope.until-s.textUsed)}:undefined,
    files:Object.fromEntries(Object.entries(s.records).map(([k,v])=>[k,v.file])),
    unresolved:s.attempts.filter(x=>x.status==='pending').map(x=>x.id),
    diagnostics:s.attempts.filter(x=>x.diagnostic).map(({id,n,stage,model,diagnostic})=>({id,n,stage,model,diagnostic})),
    lastChange:s.history.filter(h=>h.action==='plan-changed').at(-1)};
  }
  const status=snapshot();
  function picture(input,size,quality,file){
   requireThat((s.mode==='image'&&status.step==='image')||(s.mode==='full'&&status.step==='evidence'&&s.approval?.version===s.planHash),'必须是独立生图或完整模式批准并派工后的执行阶段');
   requireThat(!status.unresolved.length,'存在结果未知的请求，先确认平台计费记录');
   requireThat(s.used<s.limit,'已达任务额度上限');
   requireThat(s.imageUsed<s.imageLimit,'已达独立生图张数上限，请先按用户授权调整');
   requireThat(/^(auto|[1-9]\d{2,3}x[1-9]\d{2,3})$/.test(size)&&['low','medium','high','auto'].includes(quality),'生图尺寸或质量参数无效');
   if(s.mode==='full')requireThat(s.limit-s.used>=3,'至少为最终验收预留两次文字请求，当前额度不足');
   const c=selected('image');
   requireThat(c.protocol==='openai'&&c.model?.startsWith('gpt-image-'),'请设置单独的生图模型');
   requireThat(/^image-[a-f0-9-]{36}\.png$/.test(file),'生图文件名无效');
   const prompt=clean(textFile(input,32000));
   const spec={...destination(c),prompt,size,quality,out:at(file),version:s.planHash||null,round:status.round};
   return {spec,c,hash:digest(JSON.stringify(spec))};
  }
  const gate=name=>requireThat(status.step===name,'当前为 '+status.step+'，不能执行 '+cmd);
  function blind(n,compare){
   const first=pipeline(s)[0];
   return s.order.map((author,i)=>{
    if(compare&&author===n)return '';
    const raw=load(s.records['excerpt-'+author]?'excerpt-'+author:key(first,author)).replace(/\b(?:codex|deepseek|gemini|openai|google)\b/gi,'[已隐去]').replace(/^\s*(?:[#*>-]+\s*)?(署名|作者|模型|提供方)\s*[:：].*$/gm,'').trim();
    requireThat(raw,'去署名后没有可用内容，请补充摘录');
    return '## 方案 '+String.fromCharCode(65+i)+'\n'+raw;
   }).filter(Boolean).join('\n\n');
  }
  function packet(n,base){
   if(['compare','synthesize'].includes(active.name)){
    return clean(base+'\n\n'+blind(n,active.name==='compare'));
   }
   return clean(base);
  }
  function prepare(input){
   requireThat(status.targets.length && !status.local,'当前步骤无需外发或本地意见尚未完成');
   requireThat(s.scope && digest(fs.readFileSync(at(s.scope.file)))===s.scope.hash,'请先记录有效的用户外发授权');
   requireThat(!status.unresolved.length,'存在结果未知的请求，可能已扣费。核对后用 resolve 确认');
   const names=status.targets.filter(n=>s.scope.names.includes(n));
   requireThat(names.length&&s.scope.stages.includes(active.name),'缺少对应服务或阶段的授权');
   requireThat(s.used+names.length<=s.limit,'本次请求将超过额度上限');
   requireThat(s.textUsed+names.length<=s.scope.until,'超过本次文字授权的请求次数');
   const base=clean(textFile(input,49152)+(active.round===2&&['review','revise'].includes(active.name)&&s.issues?'\n\n'+s.issues:''));
   const tasks=names.map(n=>{
    const c=selected(n);requireThat(c.model,'请先设置 '+n+' 模型');
    requireThat(JSON.stringify(destination(c))===JSON.stringify(s.scope.targets[n]),'服务地址、协议或模型变化，请重新核对外发授权和预览');
    const content=packet(n,base);
    const role=roleHint(s.profile||'general',n,active);
    const meta={n,stage:active.id,role,base:c.base,model:c.model,protocol:c.protocol,bytes:Buffer.byteLength(content),hash:digest(content)};
    return {n,c,content,meta,baseText:base};
   });
   const hashes=Object.fromEntries(tasks.map(t=>[t.n,t.meta.hash]));
   const previous=s.batches[active.id];
   if(previous)for(const t of tasks)requireThat(previous[t.n]===hashes[t.n],'同轮输入变化，不能将不同材料的结果拼在一起');
   return tasks;
  }
  switch(cmd){
   case 'state':case 'init':break;
   case 'select':{
    const [n,id]=args;
    requireThat([...providers,'image'].includes(n)&&active&&!status.unresolved.length,'请指定服务并先处理未知结果');
    requireThat(n==='image'?['image','full'].includes(s.mode):!['image','quick'].includes(s.mode),'该任务不使用此通道');
    requireThat((await api.catalog(n)).models.includes(id),'所选版本未列出');
    if(s.pins[n]===id)break;
    requireThat(!s.attempts.some(a=>a.stage===active.id&&a.n===n&&a.status==='success')||n==='image','同一轮已完成，下一阶段再换版本');
    s.pins[n]=id;if(n!=='image')delete s.scope;invalidate();log(cmd,{n,model:id});break;
   }
   case 'profile':{
    requireThat(Object.hasOwn(profiles,args[0])&&s.index===0&&!s.attempts.length&&!Object.keys(s.records).length,'请在首次记录前指定场景');
    s.profile=args[0];invalidate();log(cmd,{profile:s.profile});break;
   }
   case 'grade':{
    gate('verdict');const result=score(s.profile||'general',parseFile(args[0]));
    s.grade={...result,version:s.planHash,round:s.fixes+1};
    log(cmd,{total:result.total,pass:result.pass});break;
   }
   case 'charge':{
    const [id,amount,currency]=args;const attempt=s.attempts.find(x=>x.id===id);
    requireThat(attempt&&/^\d{1,8}(?:\.\d{1,6})?$/.test(amount)&&/^[A-Z]{3}$/.test(currency)&&(!s.currency||s.currency===currency),'按请求编号登记账单金额，使用统一的三位币种代码');
    requireThat(attempt.cost===undefined||args[3]==='correct','已登记，修正需附 correct');
    s.currency=currency;attempt.cost=Number(amount);log(cmd,{id,amount,currency});break;
   }
   case 'authorize':{
    requireThat(!['quick','image'].includes(s.mode)&&active,'当前无需外发');
    const scope=clean(textFile(args[0],8192));
    const names=args[1]==='both'?providers:[args[1]];
    const allowed=['propose','compare','synthesize','review','revise','accept','summary'];
    const stages=args[2]==='all'?allowed:(args[2]||'').split(',');
    const count=Number(args[3]);
    requireThat(names.every(n=>providers.includes(n))&&stages.every(n=>allowed.includes(n))&&Number.isInteger(count)&&count>0&&count<=s.limit-s.used,'授权需指定服务、允许阶段和剩余额度内的请求次数');
    const file='scope-'+randomUUID().slice(0,8)+'.md';atomic(at(file),scope);
    const targets=Object.fromEntries(providers.map(n=>[n,destination(selected(n))]));
    for(const n of names)if(targets[n].model&&api.catalog)s.pins[n]??=targets[n].model;
    s.scope={file,hash:digest(scope),targets,names,stages,separate:true,until:s.textUsed+count};log('authorize',s.scope);invalidate();break;
   }
   case 'excerpt':{
    requireThat(['compare','synthesize'].includes(status.step)&&members.includes(args[0]),'仅在比选或汇总前按作者提供摘录');
    requireThat(!s.batches[active.id]&&!active.actors.some(n=>s.records[key(active,n)]),'本轮已有人收到材料，不能混用新稿');
    store({id:'excerpt'},args[0],clean(textFile(args[1],49152)));invalidate();break;
   }
   case 'record':{
    requireThat(status.local,'当前不接收本地记录，检查 state 和方案批准');
    if(s.mode==='image')requireThat(status.images.length&&!status.unresolved.length,'尚无已确认的图片，请勿标记完成');
    store(active,'codex',textFile(args[0]));advance();break;
   }
   case 'blind':{
    requireThat(status.local&&['compare','synthesize'].includes(active.name),'当前没有本地去署名材料');
    return {...status,packet:blind('codex',active.name==='compare')};
   }
   case 'image-preview':{
    const input=path.resolve(args[0]||''),file='image-'+randomUUID()+'.png';
    const size=args[1]||'1024x1024',quality=args[2]||'medium';
    const {spec,hash}=picture(input,size,quality,file);
    api.image(spec,null,true);
    if(api.catalog)s.pins.image??=spec.model;
    s.picture={token:randomUUID(),input,file,size,quality,hash};save();
    return {...spec,token:s.picture.token,used:s.used,limit:s.limit,dryRun:true};
   }
   case 'image-send':{
    const p=s.picture;
    requireThat(p&&p.token===args[0]&&args[1]==='confirmed','缺少当前生图预览或明确确认');
    const {spec,c,hash}=picture(p.input,p.size,p.quality,p.file);
    requireThat(p.hash===hash,'生图输入或目标变化，请重新预览');
    const key=api.unlock(c);
    requireThat(key&&!spec.prompt.includes(key),'提示词包含凭据或生图密钥未配置');
    const a={id:randomUUID(),n:'image',stage:active.id,model:c.model,base:c.base,hash,time:now(),file:p.file,status:'pending'};
    s.attempts.push(a);s.used++;s.imageUsed++;invalidate();save();
    let measured;
    try{measured=await api.image(spec,key,false);a.durationMs=Date.now()-Date.parse(a.time);if(measured.diagnostic)Object.assign(a,{diagnostic:measured.diagnostic,http:measured.diagnostic.http,requestId:measured.diagnostic.requestId,responseType:measured.diagnostic.responseType})}catch(error){
     // Once the image CLI has been invoked, even an HTTP error may follow upstream work.
     // Keep it unresolved until the user checks provider billing and resolves it.
     a.status='pending';a.durationMs=Date.now()-Date.parse(a.time);
     if(error.diagnostic)Object.assign(a,{diagnostic:error.diagnostic,http:error.diagnostic.http,requestId:error.diagnostic.requestId,responseType:error.diagnostic.responseType});
     log('image-error',{id:a.id,status:a.status,...(error.diagnostic||{})});save();
     if(error.diagnostic)throw Error(error.message+' · 脱敏诊断 '+JSON.stringify(error.diagnostic));
     throw error;
    }
    const result={file:p.file,model:c.model,round:status.round,version:spec.version,hash:digest(fs.readFileSync(spec.out)),...measured};
    (s.images??=[]).push(result);a.status='success';log(cmd,result);break;
   }
   case 'preview':{
    const input=path.resolve(args[0]||'');
    const tasks=prepare(input);
    s.preview={token:randomUUID(),input,scope:s.scope.hash,tasks:tasks.map(t=>t.meta),version:s.planHash||null};
    save();
    return {...status,token:s.preview.token,requests:tasks.map(t=>({...t.meta,text:t.content}))};
   }
   case 'send':{
    const p=s.preview;
    requireThat(p&&p.token===args[0]&&s.scope?.hash===p.scope&&p.version===(s.planHash||null),'预览不存在或已失效');
    const tasks=prepare(p.input);
    requireThat(JSON.stringify(tasks.map(t=>t.meta))===JSON.stringify(p.tasks),'材料、步骤、模型或地址变化，请重新预览');
    const keys=tasks.map(t=>api.unlock(t.c));
    requireThat(keys.every(k=>k&&tasks.every(t=>!t.content.includes(k))),'输入包含凭据或未配置密钥');
    invalidate();
    s.batches[active.id]??=Object.fromEntries(status.targets.map(n=>[n,digest(packet(n,tasks[0].baseText))]));
    for(const t of tasks){
     t.attempt={id:randomUUID(),...t.meta,scope:s.scope.hash,time:now(),status:'pending'};
     s.attempts.push(t.attempt);s.used++;s.textUsed++;
    }
    save();
    const results=await Promise.allSettled(tasks.map(async(t,i)=>{
     let answer;
     const metrics={};t.c.metrics=metrics;
     try{answer=await api.ask(t.c,active.name,t.content,keys[i],fetch)}
     catch(e){
      Object.assign(t.attempt,metrics,{durationMs:Date.now()-Date.parse(t.attempt.time)});
      t.attempt.status=/超时|连接失败|无效|不是有效/.test(e.message)?'pending':'failed';
      t.attempt.error=/^HTTP [0-9]{3}$/.test(e.message)?e.message:'未获得可用响应';
      save();throw Error(t.n+' '+t.attempt.error+(t.attempt.status==='pending'?'，结果未知，可能已扣费':''));
     }
     Object.assign(t.attempt,metrics,{durationMs:Date.now()-Date.parse(t.attempt.time)});
     store(active,t.n,answer);
     t.attempt.status='success';save();
    }));
    advance();save();
    const errors=results.filter(x=>x.status==='rejected');
    if(errors.length)throw Error(errors.map(x=>x.reason.message).join(' / '));
    break;
   }
   case 'resolve':{
    const attempt=s.attempts.find(a=>a.id===args[0]&&a.status==='pending');
    requireThat(attempt&&args[1]==='retry-confirmed','请先核对未知请求及可能的费用');
    attempt.status='retry-confirmed';log('resolve',{id:attempt.id});invalidate();break;
   }
   case 'again':{
    gate('decision');requireThat(s.round<2,'审核已满两轮');
    if(args[0])s.issues=clean(focus(parseFile(args[0])).text);
    s.round++;s.index=pipeline(s).findIndex(r=>r.id==='review-2');delete s.approval;invalidate();log(cmd);break;
   }
   case 'approve':{
    gate('decision');requireThat(args[0]===s.planHash&&args[1]?.trim(),'批准版本不匹配或缺少用户决定');
    const note=clean(args[1].trim());
    const copy=fs.readFileSync(at('plan.md'));requireThat(digest(copy)===s.planHash,'批准版本已变化');
    const file='approved-'+randomUUID().slice(0,8)+'.md';atomic(at(file),copy);
    s.approval={version:s.planHash,note,time:now(),file};log(cmd,s.approval);s.index++;break;
   }
   case 'decide':{
    gate('verdict');const result=args[0];
    requireThat(['pass','fix','unknown'].includes(result),'结论应为 pass、fix 或 unknown');
    if(result==='pass')requireThat(!status.unresolved.length&&(!s.profile&&!currentScore()||currentScore()?.pass),'请补齐证据评分、消除致命项和未知请求后再通过');
    if(result==='fix')requireThat(s.fixes<2,'返工已满两轮，请报告未决问题');
    store(active,'codex',textFile(args[1]));log(cmd,{result,version:s.planHash});
    if(result==='fix'){s.fixes++;s.index++}
    else if(result==='unknown'){s.outcome='unknown'}
    else{s.outcome='pass';s.index++}
    break;
   }
   case 'resume':{
    gate('blocked');requireThat(s.fixes<2,'返工已满两轮');
    delete s.outcome;s.fixes++;s.index++;log(cmd);break;
   }
   case 'budget':{
    const cap=Number(args[0]);requireThat(s.mode!=='quick'&&Number.isInteger(cap)&&cap>=s.used&&cap<=999&&args[1]?.trim(),'需提供新额度及用户决定，不能低于已用次数');
    if(s.mode==='image'&&s.imageLimit===s.limit)s.imageLimit=cap;s.limit=cap;log(cmd,{cap,note:clean(args[1])});invalidate();break;
   }
   case 'image-budget':{
    const cap=Number(args[0]);requireThat(['full','image'].includes(s.mode)&&Number.isInteger(cap)&&cap>=s.imageUsed&&cap<=s.limit&&args[1]?.trim(),'生图上限不得低于已提交张数，并须附用户说明');
    s.imageLimit=cap;log(cmd,{cap,note:clean(args[1])});invalidate();break;
   }
   default:throw Error('未知命令。使用 state 查看进度。');
  }
  save();return snapshot();
 }finally{release()}
}
