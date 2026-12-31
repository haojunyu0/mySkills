// Offline integration checks. No process credentials, transport or real task files.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import {flow} from './flow.mjs';
import {config,ask} from './panel.mjs';
import {classifyImageError} from './image.mjs';
import {score,focus,roleHint} from './quality.mjs';

export async function checks(demoPath){
 const scratch=demoPath?path.resolve(demoPath):fs.mkdtempSync(path.join(os.tmpdir(),'triad-check-'));
 if(demoPath)fs.mkdirSync(scratch);
 let passed=0;
 const ok=label=>{console.log('✓',label);passed++};
 function fixture(id){
  const dir=path.join(scratch,id);
  const write=(name,body)=>{const file=path.join(scratch,id+'-'+name+'.md');fs.writeFileSync(file,body);return file};
  const brief=write('brief','虚构案例。上季 1000 位访客、100 单，本季 1200 位访客、96 单。仅讨论汇总数。');
  const scope=write('scope','演练授权。只用虚构汇总数和评审文本，模拟两家服务，不发送任何网络请求。');
  const calls=[];
  const opts={model:'sample',fail:'',hold:null};
  const api={
   config:n=>n==='image'?{n,base:'https://example.org/v1',model:'gpt-image-2',protocol:'openai',key:'mock-image'}:config(n,{HJY_GEMINI_BASE_URL:'https://example.org/v1',HJY_DEEPSEEK_BASE_URL:'https://example.org/v1',HJY_GEMINI_PROTOCOL:'native',HJY_GEMINI_API_KEY:'fake-gemini',HJY_DEEPSEEK_API_KEY:'fake-deepseek',HJY_GEMINI_MODEL:opts.model,HJY_DEEPSEEK_MODEL:opts.model},{}),
   image:(spec,key,dry)=>{
    if(dry)return;
    assert.equal(key,'mock-image');calls.push({n:'image'});
    fs.writeFileSync(spec.out,'MOCK image fixture');
    return {width:1024,height:1024};
   },
   unlock:c=>c.key,
   ask:(c,stage,text,key)=>ask(c,stage,text,key,async(url,r)=>{
    calls.push({n:c.n,stage,text});
    assert.equal(r.redirect,'error');
    if(opts.hold)await opts.hold;
    if(opts.fail==='timeout')throw Error('offline timeout');
    if(opts.fail===c.n)return {ok:false,status:429};
    const msg='[模拟] '+c.n+' '+stage+' '+({propose:'核查渠道结构变化。',synthesize:'转化率下降 2 个百分点，原因待查。',revise:'先做汇总复盘，再补分渠道数据。',accept:'按摘要检查，净减少 4 单。',summary:'仅核对模拟证据。'}[stage]||'保留反例，区分贡献和原因。');
    return {ok:true,json:async()=>c.n==='gemini'?{candidates:[{finishReason:'STOP',content:{parts:[{text:msg}]}}]}:{choices:[{finish_reason:'stop',message:{content:msg}}]}};
   })
  };
  const cmd=(action,...args)=>flow([action,dir,...args],api);
  const record=async(text='本地独立建议，按相同分母复算。')=>cmd('record',write('local',text));
  const init=async(mode='full',chair='codex',cap='12',...rest)=>{
   await cmd('init',mode,chair,cap,...rest);
   if(!['quick','image'].includes(mode))await cmd('authorize',scope,'both','all',cap);
  };
  const preview=()=>cmd('preview',brief);
  const send=async()=>cmd('send',(await preview()).token);
  return {dir,brief,write,cmd,opts,init,record,calls,preview,send,api};
 }
 async function progress(f,until='done'){
  for(let i=0;i<36;i++){
   const s=await f.cmd('state');
   if(s.step===until)return s;
   if(s.local)await f.record(({dispatch:'制作销售复盘。按访客数复核转化率。',evidence:'模拟算例。转化率 10% 降至 8%，订单变化 +20 −24 = −4。',revise:'按 A 方案展示数字与局限。'}[s.step]||'演练意见。先核对事实，再看反例。'));
   else if(s.targets.length)await f.send();
   else if(s.step==='decision')await f.cmd('approve',s.version,'模拟用户批准按 A 制作');
   else if(s.step==='verdict')await f.cmd('decide','pass',f.write('result','仅演练。算术复核通过，未生成真实成品。'));
   else throw Error('unexpected step '+s.step);
  }
  throw Error('workflow stalled');
 }
 try{
  if(demoPath){
   const f=fixture('simulation');await f.init('full','deepseek','12','compare');
   const end=await progress(f);
   assert.equal(end.outcome,'pass');assert.equal(end.approved,end.version);
   const report=[
    '# 季度销售复盘 · 离线演练','',
    '此处使用固定样本和模拟响应，未调用外部 API。批准和验收均为演示，未实际制作报表或幻灯片。','',
    '## 任务与分工','',
    '想弄清订单为什么少了。由 DeepSeek 主持归因讨论，Gemini 提供替代解释，Codex 复算指标并管理步骤。','',
    '## 拍板示例','',
    '上季 1,000 位访客成交 100 单，本季 1,200 位访客成交 96 单。假设统计口径相同且每人至多一单，转化率从 10% 降至 8%。流量变化贡献 +20 单，转化率变化贡献 −24 单，合计 −4 单。','',
    'A　先报告可核实的变化，暂不归咎于某个渠道。B　补齐分渠道数据后再给归因结论。模拟用户选择 A。','',
    '## 进度与证据','',
    '共模拟 '+end.used+' 次服务请求，实际外部请求 0 次。计划、批准快照和运行记录都在 simulation 文件夹。','',
    '- [定稿](simulation/plan.md)','- [批准快照](simulation/'+end.approvedFile+')','- [完整进度](simulation/state.json)','',
    ...Object.entries(end.files).map(([k,v])=>'- ['+k+'](simulation/'+v+')')
   ];
   fs.writeFileSync(path.join(scratch,'演练结果.md'),report.join('\n')+'\n',{flag:'wx'});
   console.log('演练完成。所有意见均为模拟，不代表服务已接通。',path.join(scratch,'演练结果.md'));return;
  }
  {
   const f=fixture('preview');await f.cmd('init','full','codex','12');
   await assert.rejects(f.preview());await f.record();await assert.rejects(f.preview());
   await f.cmd('authorize',f.write('scope','允许发送虚构数字'),'both','all','12');
   const {token}=await f.preview();fs.writeFileSync(f.brief,'变更的明细');
   await assert.rejects(f.cmd('send',token),/变化|预览/);
   const p=await f.preview();f.opts.model='changed';
   await assert.rejects(f.cmd('send',p.token),/变化|预览/);
   assert.equal(f.calls.length,0);ok('未授权、预览后换材料或模型均不发送');
  }
  {
   const f=fixture('partial');await f.init();await f.record();f.opts.fail='deepseek';
   const p=await f.preview();await assert.rejects(f.cmd('send',p.token),/429/);
   const s=await f.cmd('state');assert.deepEqual(s.targets,['deepseek']);assert.equal(s.used,2);
   await assert.rejects(f.cmd('send',p.token));
   f.opts.fail='';await f.send();assert.deepEqual(f.calls.map(x=>x.n),['gemini','deepseek','deepseek']);
   ok('限流后只补失败方，已用票据不能重放');
  }
  {
   const f=fixture('approval');await f.init();const s=await progress(f,'decision');
   await assert.rejects(f.record());await assert.rejects(f.cmd('approve','old','批准'));
   await f.cmd('approve',s.version,'演练确认');fs.appendFileSync(path.join(f.dir,'plan.md'),'改稿');
   await assert.rejects(f.record(),/批准|版本|变化/);
   assert.equal((await f.cmd('state')).step,'decision');ok('未批准不执行，计划变更使旧批准失效');
  }
  for(const chair of ['codex','gemini','deepseek']){
   const f=fixture(chair);await f.init('full',chair,'12','compare');
   const end=await progress(f);assert.equal(end.used,8);
   for(const c of f.calls.filter(x=>x.stage==='compare')){
    assert.doesNotMatch(c.text,/gemini|deepseek|codex/i);
    assert.equal((c.text.match(/## 方案/g)||[]).length,2);
   }
   ok('完整流程、去署名比选及验收，主持人 '+chair);
  }
  for(const mode of ['quick','review','collab']){
   const f=fixture(mode);await f.init(mode,'codex',mode==='quick'?'0':'3');
   await progress(f);assert.equal(f.calls.length,mode==='quick'?0:2);ok(mode+' 模式按约定停止');
  }
  {
   const f=fixture('timeout');await f.init();await f.record();f.opts.fail='timeout';
   await assert.rejects(f.send(),/未知/);
   const s=await f.cmd('state');assert.equal(s.unresolved.length,2);
   await assert.rejects(f.preview(),/未知/);
   for(const id of s.unresolved)await f.cmd('resolve',id,'retry-confirmed');
   f.opts.fail='';await f.send();assert.equal((await f.cmd('state')).used,4);ok('超时保留计费风险，须明确处理才补调');
  }
  {
   const f=fixture('scope');await f.init();await f.record();
   f.opts.model='new-target';
   await assert.rejects(f.preview(),/授权/);assert.equal(f.calls.length,0);
   await f.cmd('authorize',f.write('scope','同意更新目标'),'both','all','12');
   await f.send();ok('改变模型后重新核定授权对象');
  }
  {
   const f=fixture('mask');await f.init('full','gemini','12','compare');
   await f.record('作者：某作者\n这是Codex建议。');await f.send();
   const {packet}=await f.cmd('blind');assert.doesNotMatch(packet,/这是|作者|gemini|deepseek/i);
   await f.record('独立比较');await f.send();
   const q=f.calls.at(-1);assert.equal(q.n,'deepseek');
   assert.doesNotMatch(q.text,/Codex|某作者|deepseek|gemini/i);
   const {requests}=await f.preview();assert.equal((requests[0].text.match(/## 方案/g)||[]).length,3);
   ok('中文署名过滤、跳过自己的提案、主持人能看到三份');
  }
  {
   const f=fixture('scope-limit');await f.init();await f.record();
   const file=f.write('auth','仅提案');await f.cmd('authorize',file,'deepseek','propose','1');
   await f.send();assert.deepEqual(f.calls.map(c=>c.n),['deepseek']);await assert.rejects(f.preview(),/授权/);
   await f.cmd('authorize',file,'gemini','propose','1');await f.send();await f.record();
   await assert.rejects(f.preview(),/授权/);assert.equal(f.calls.length,2);
   ok('授权限收件方、阶段、次数，分次授权可续办');
  }
  {
   const f=fixture('version');await f.init('full','gemini');await progress(f,'decision');
   await f.cmd('again');await f.record('第二轮审核意见');
   fs.writeFileSync(path.join(f.dir,'plan.md'),'人工版 A');
   const reset=await f.cmd('state');assert.equal(reset.step,'review');assert.equal(reset.local,true);
   await progress(f,'decision');fs.writeFileSync(path.join(f.dir,'plan.md'),'人工版 B');
   const draft=await f.cmd('state');const approved=await f.cmd('approve',draft.version,'批准 B');
   assert.equal(fs.readFileSync(path.join(f.dir,approved.approvedFile),'utf8'),'人工版 B');
   await progress(f);fs.writeFileSync(path.join(f.dir,'plan.md'),'人工版 C');
   const changed=await f.cmd('state');assert.equal(changed.step,'decision');
   assert(!Object.keys(changed.files).some(x=>x.startsWith('verdict')));ok('二审改稿撤销旧意见，批准快照可追溯，旧验收不混入新版本');
  }
  {
   const f=fixture('recovery');await f.init('full','deepseek');await progress(f,'decision');
   const file=path.join(f.dir,'state.json'),journal=JSON.parse(fs.readFileSync(file));
   journal.index--;delete journal.planHash;fs.writeFileSync(file,JSON.stringify(journal));
   fs.writeFileSync(path.join(f.dir,'plan.md'),'中断后用户修改');
   const s=await f.cmd('state');assert(s.lastChange);
   assert.equal(fs.readFileSync(path.join(f.dir,'plan.md'),'utf8'),'中断后用户修改');ok('定稿写入中断后保留用户改稿');
  }
  {
   const f=fixture('excerpt');await f.init('full','gemini');await f.record('长'.repeat(17000));await f.send();
   await assert.rejects(f.preview(),/精简/);
   await f.cmd('excerpt','codex',f.write('short','精简后的计划'));
   const p=await f.preview();assert.match(p.requests[0].text,/精简后的计划/);
   ok('超长提案可保留原件并单独提供脱敏摘录');
  }
  {
   const f=fixture('integrity');await f.init();await f.record();
   const s=await f.cmd('state');fs.appendFileSync(path.join(f.dir,Object.values(s.files)[0]),'变更');
   await assert.rejects(f.preview(),/改动/);assert.equal(f.calls.length,0);ok('历史记录损坏时停止');
  }
  {
   const f=fixture('budget');await f.init('full','codex','1');await f.record();
   await assert.rejects(f.send(),/额度|上限/);assert.equal(f.calls.length,0);ok('并发前检查总额度');
  }
  {
   const f=fixture('lock');await f.init();await f.record();
   const p=await f.preview();let go;f.opts.hold=new Promise(done=>{go=done});
   const work=f.cmd('send',p.token);
   await assert.rejects(f.cmd('send',p.token),/锁|运行/);go();await work;
   assert.equal(f.calls.length,2);ok('同一任务互斥，禁止重复并发');
  }
  {
   const f=fixture('rounds');await f.init('full','codex','14');await progress(f,'decision');
   await f.cmd('again');await progress(f,'decision');await assert.rejects(f.cmd('again'),/两轮/);
   for(let i=0;i<2;i++){await progress(f,'verdict');await f.cmd('decide','fix',f.write('fix','需补充证据'))}
   await progress(f,'verdict');await assert.rejects(f.cmd('decide','fix',f.write('fix','未通过')),/两轮/);
   const s=await f.cmd('decide','unknown',f.write('why','缺少必要的渲染证据'));assert.equal(s.step,'blocked');
   ok('复审和返工分别限两轮，证据不足暂停');
  }
  {
   const f=fixture('images');await f.init('image','codex','1');
   const p=await f.cmd('image-preview',f.brief,'1024x1024');
   assert.equal(f.calls.length,0);assert(!fs.existsSync(p.out));
   await assert.rejects(f.cmd('image-send',p.token),/确认/);
   fs.writeFileSync(f.brief,'新的测试提示');
   await assert.rejects(f.cmd('image-send',p.token,'confirmed'),/变化/);
   const q=await f.cmd('image-preview',f.brief,'1024x1024');
   const result=await f.cmd('image-send',q.token,'confirmed');
   assert.equal(result.images.length,1);assert.equal(result.used,1);
   await assert.rejects(f.cmd('image-send',q.token,'confirmed'));
   await assert.rejects(f.cmd('image-preview',f.brief),/额度/);
   await f.record('仅模拟的验收记录');assert.equal((await f.cmd('state')).step,'done');
   ok('生图仅预览不计费，改词重审、单次确认和额度检查');
  }
  {
   const f=fixture('full-image');await f.init();
   await assert.rejects(f.cmd('image-preview',f.brief));
   await progress(f,'evidence');
   const p=await f.cmd('image-preview',f.brief);
   fs.appendFileSync(path.join(f.dir,'plan.md'),'新稿');
   await assert.rejects(f.cmd('image-send',p.token,'confirmed'),/批准|版本/);
   assert(!f.calls.some(c=>c.n==='image'));ok('完整模式未批准、批准后改稿均不能出图');
  }
  {
   const f=fixture('image-error');await f.init('image','codex','2');
   const preview=await f.cmd('image-preview',f.brief);
   f.api.image=()=>{const error=Error('image request failed');error.diagnostic={status:1,http:'400',kind:'APIStatusError',tags:['model_not_found']};throw error};
   await assert.rejects(f.cmd('image-send',preview.token,'confirmed'),/image request failed/);
   const s=await f.cmd('state');assert.equal(s.unresolved.length,1);assert.equal(s.used,1);
   assert.deepEqual(JSON.parse(fs.readFileSync(path.join(f.dir,'state.json'))).attempts[0].diagnostic.tags,['model_not_found']);
   await assert.rejects(f.cmd('image-preview',f.brief),/结果未知/);
   ok('生图错误保留脱敏诊断且阻止盲目重发');
  }
  {
   const c=config('gemini',{HJY_GEMINI_MODEL:'task-only'},{base:'https://example.org/v1',protocol:'openai',model:'saved'});
   assert.equal(c.model,'task-only');
   assert.equal(config('gemini',{}, {base:'https://example.org/v1',protocol:'openai',model:'saved'}).model,'saved');
   ok('每次任务可用环境变量临时覆盖默认模型');
  }
  {
   assert.match(roleHint('creative','gemini','propose'),/创意/);
   assert.throws(()=>roleHint('office','image','propose'),/参与方/);
   const grade={scores:Object.fromEntries(Object.keys((await import('./quality.mjs')).profiles.office.weights).map(key=>[key,{points:4,evidence:'已核对目标文件与验收项 1–4'}])),fatal:[]};
   assert.equal(score('office',grade).pass,true);grade.fatal=['原件包含未经批准的客户信息'];assert.equal(score('office',grade).pass,false);
   assert.throws(()=>score('office',{...grade,fatal:['无'],scores:{}}));
   assert.equal(focus({issues:[{impact:'risk',question:'发布前是否保留现状？',alternatives:'A 保持不变，B 发布修订',test:'核对回滚和批准记录'}]}).issues.length,1);
   ok('按任务选择专业角色、权重评分和限量二轮争点');
  }
  {
   const d=classifyImageError('openai.BadRequestError: Error code: 400 - model_not_found upstream detail: Authorization: Bearer secret-token',1);
   assert.equal(d.http,'400');assert.equal(d.kind,'BadRequestError');assert.deepEqual(d.tags,['model_not_found']);
   assert.doesNotMatch(JSON.stringify(d),/secret-token|upstream detail/i);
   assert.equal(classifyImageError('',null,{name:'TimeoutError',code:'ETIMEDOUT'}).kind,'TimeoutError');
   ok('生图诊断只记录脱敏 HTTP 类型，不保存服务原文或密钥');
  }
  {
   const f=fixture('split');await f.init('full','codex','7');await progress(f,'evidence');
   const p=await f.cmd('image-preview',f.brief);const state=await f.cmd('image-send',p.token,'confirmed');
   assert.equal(state.allowance.remaining,3);assert.equal(state.imageUsed,1);assert.equal(state.textUsed,4);
   await assert.rejects(f.cmd('image-preview',f.brief),/上限|额度/);
   const end=await progress(f);assert.equal(end.textUsed,6);
   const s=await f.cmd('charge',end.requests[0].id,'0.013','CNY');assert.equal(s.billing.recorded,'0.013000');
   assert.equal(s.billing.unpriced,6);ok('图片分项、文字授权余额、验收预留与账单登记');
  }
  {
   const f=fixture('select-version');await f.cmd('init','full','codex','10');
   f.api.catalog=async()=>({models:['alt']});await f.cmd('profile','office');
   await assert.rejects(f.cmd('select','gemini','missing'),/未列出/);
   await f.cmd('select','gemini','alt');await f.cmd('authorize',f.write('scope','演示材料'),'both','all','10');
   await f.record();const preview=await f.preview();assert.equal(preview.requests[0].model,'alt');
   assert.match(preview.requests[0].role,/办公/);await f.cmd('send',preview.token);
   await progress(f,'verdict');const evidence=f.write('evidence','核对样例');
   await assert.rejects(f.cmd('decide','pass',evidence),/评分/);
   const scores=Object.fromEntries(['goal','accuracy','risk','delivery','clarity'].map(k=>[k,{points:4,evidence:'已逐条复核样本 A12'}]));
   await f.cmd('grade',f.write('grade',JSON.stringify({scores,fatal:[]})));
   assert.equal((await f.cmd('decide','pass',evidence)).outcome,'pass');ok('任务模型锁定和按场景评分验收');
  }
  {
   const f=fixture('focus-verify');await f.init('full','deepseek','15');await progress(f,'decision');
   const issues=f.write('issues',JSON.stringify({issues:[{impact:'risk',question:'能否提交公开稿？',alternatives:'延期或脱敏',test:'检查敏感字段'}]}));
   await f.cmd('again',issues);await f.record();
   const p=await f.preview();assert.match(p.requests[0].text,/检查敏感字段/);
   assert.match(p.requests[0].role,/关键分歧/);ok('二轮只处理指定分歧，预览包含核对方法');
  }
  {
   const f=fixture('pinned');f.api.catalog=async()=>({models:['alt']});
   await f.init('collab');await f.record();f.opts.model='new';
   const p=await f.preview();assert.equal(p.requests[0].model,'sample');
   await assert.rejects(f.cmd('select','image','alt'),/不使用/);
   const s=await f.cmd('select','deepseek','alt');assert.equal(s.scope,undefined);
   await assert.rejects(f.cmd('send',p.token),/失效/);assert.equal(f.calls.length,0);
   ok('切换默认不影响已锁定任务，主动改版本撤销旧预览和文字授权');
  }
  console.log(passed+' 组工作流检查通过。外部请求 0 次。');
 } finally{
  if(!demoPath && path.dirname(scratch)===path.resolve(os.tmpdir()) && path.basename(scratch).startsWith('triad-check-'))fs.rmSync(scratch,{recursive:true});
 }
}
