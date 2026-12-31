// 只有场景定义和纯函数。调用方负责本次任务的版本、证据和授权。
const dimensions={
 goal:'目标与硬约束',accuracy:'事实与依据',delivery:'可执行性',risk:'风险控制',clarity:'表达与可用性'
};
export const profiles={
 general:{
  label:'通用决策',
  roles:{codex:'核对输入、依赖和执行条件',gemini:'从受众角度提出替代选项',deepseek:'检查取舍逻辑、代价和反例'},
  template:'目标、备选、推荐依据、代价、改选条件、下一步',
  weights:{goal:25,accuracy:25,delivery:20,risk:20,clarity:10},
  fatal:'遗漏硬约束或越权执行'
 },
 office:{
  label:'办公',
  roles:{codex:'复算关键值，检查原件和导出效果',gemini:'按读者需求检查信息层次和行动建议',deepseek:'核对单位、分母、勾稽关系和异常值'},
  template:'受众与用途、结论、数据口径、页码或单元格、责任人与期限、交付格式',
  weights:{goal:20,accuracy:30,delivery:20,risk:10,clarity:20},
  fatal:'关键数字错误、文件打不开或敏感信息外泄'
 },
 research:{
  label:'研究',
  roles:{codex:'核查原始出处、日期和计算过程',gemini:'提出竞争性解释和被遗漏的样本',deepseek:'检查证据强度、偏差和因果边界'},
  template:'问题与范围、结论、出处与日期、事实和推断、反证、结论失效条件',
  weights:{goal:20,accuracy:35,delivery:15,risk:20,clarity:10},
  fatal:'伪造来源或把未证实的核心推断当作事实'
 },
 creative:{
  label:'创意',
  roles:{codex:'核对素材授权、尺寸和实际交付格式',gemini:'给出不同的创意切入点和可试读样稿',deepseek:'检查承诺依据、叙事一致性和误读风险'},
  template:'受众、渠道、核心信息、创意样稿、素材要求、效果验证方法',
  weights:{goal:25,accuracy:15,delivery:15,risk:15,clarity:30},
  fatal:'违反品牌硬约束、未经许可使用受限素材或虚假宣传'
 },
 code:{
  label:'代码',
  roles:{codex:'核查改动范围，实测主路径和回归用例',gemini:'检查用户路径、错误提示和兼容体验',deepseek:'推演边界输入、失败恢复和数据一致性'},
  template:'预期行为、改动范围、接口约束、测试用例与结果、回滚方式',
  weights:{goal:20,accuracy:25,delivery:25,risk:25,clarity:5},
  fatal:'核心路径失败、数据丢失或虚报测试结果'
 }
};

function getProfile(key){
 if(typeof key!=='string'||!Object.hasOwn(profiles,key))throw Error('未知场景，请选择 '+Object.keys(profiles).join(' / '));
 return profiles[key];
}

const instructions={
 propose:'独立提案，可按以下顺序写',
 compare:'只按编号比较，逐项引证，先剔除违反硬约束的方案。',
 synthesize:'按任务范围汇总，保留最强反证和改变结论的条件。',
 review:'按严重度提出有位置、证据和影响的意见。',
 revise:'逐项说明取舍理由，附完整修订稿。',
 'review-2':'只复核列出的关键分歧，按编号给出支持或反对的证据、裁决条件和未决项。不要重审已定内容。',
 'revise-2':'只处理列出的关键分歧，按编号说明裁决、证据和剩余风险。保留其余已定内容，附完整修订稿。',
 accept:'按证据逐项验收，未提供的证据标为待核实。',
 summary:'区分已验证、需修复和证据不足，保留未决异议。'
};
export function roleHint(profile,actor,stage){
 const p=getProfile(profile);
 if(typeof actor!=='string'||!Object.hasOwn(p.roles,actor))throw Error('未知参与方');
 const id=typeof stage==='string'?stage:stage?.id??(stage?.name+'-'+(stage?.round??1));
 const name=id.replace(/-\d+$/,'');
 const action=Object.hasOwn(instructions,id)?instructions[id]:Object.hasOwn(instructions,name)?instructions[name]:'按本阶段要求检查并记录证据。';
 const detail=name==='propose'?'（'+p.template+'）。':id.endsWith('-2')&&['review','revise'].includes(name)?'':'重点排查'+p.fatal+'。';
 return '【'+p.label+'】'+p.roles[actor]+'。'+action+detail;
}

function exactFields(value,fields,label){
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length!==fields.length||
    !fields.every(k=>Object.hasOwn(value,k)))throw Error(label+' 应包含且仅包含 '+fields.join('、'));
}
function evidence(value,label){
 if(typeof value!=='string'||!value.trim()||/^(?:待核实|待补|暂无|无|通过|未知|未验证|未知原因|unknown|ok|n\/?a|todo|[.。…?？—-]+)$/iu.test(value.trim()))
  throw Error(label+' 须提供可核对的证据或具体缺口');
 return value.trim();
}

export function score(profile,object){
 const {weights}=getProfile(profile);
 exactFields(object,['scores','fatal'],'评分表');
 exactFields(object.scores,Object.keys(dimensions),'scores');
 if(!Array.isArray(object.fatal))throw Error('fatal 应为致命项说明数组，无致命项填 []');
 const fatal=Array.from(object.fatal,v=>evidence(v,'fatal'));
 const reasons=fatal.map(v=>'致命项否决 · '+v);
 const items=Object.entries(dimensions).map(([key,label])=>{
  const row=object.scores[key];
  exactFields(row,['points','evidence'],label);
  const {points}=row;
  if(!Number.isInteger(points)||points<0||points>5)throw Error(label+' 分数必须为 0–5 的整数');
  if(points<3)reasons.push(label+' 低于 3 分');
  const weight=weights[key];
  return {key,label,points,weight,weighted:points*weight/5,evidence:evidence(row.evidence,label)};
 });
 const total=items.reduce((sum,item)=>sum+item.weighted,0);
 if(total<80)reasons.push('加权总分低于 80');
 return {profile,total,pass:!reasons.length,fatal,items,reasons};
}

// 将二轮讨论限制在真正会改变结论的分歧。返回结构可直接附在外发材料末尾。
export function focus(object){
 exactFields(object,['issues'],'争点清单');
 if(!Array.isArray(object.issues)||object.issues.length<1||object.issues.length>3)
  throw Error('issues 应包含 1 至 3 个关键分歧');
 const allowed=new Set(['correctness','scope','risk','feasibility']);
 const issues=object.issues.map((row,index)=>{
  exactFields(row,['impact','question','alternatives','test'],'争点 '+(index+1));
  if(!allowed.has(row.impact))throw Error('争点 '+(index+1)+' impact 应为 correctness、scope、risk 或 feasibility');
  return {id:index+1,impact:row.impact,question:evidence(row.question,'争点问题'),
   alternatives:evidence(row.alternatives,'争点选项'),test:evidence(row.test,'争点检验')};
 });
 const text=['仅讨论以下关键分歧，已确定内容不重复审查。'];
 for(const issue of issues)text.push(
  issue.id+'．'+issue.question+'（'+issue.impact+'）',
  '选项：'+issue.alternatives,
  '检验：'+issue.test
 );
 return {issues,text:text.join('\n')};
}
