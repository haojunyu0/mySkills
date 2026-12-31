# Codex 调度操作表

使用 Node.js 20.10+ 或 22 LTS。下文 P 表示 node 加本技能 scripts/panel.mjs 的绝对路径，D 表示独立任务目录的绝对路径。不要把 P、D 当成字面命令。文件名含空格时加引号。所有输入是 UTF-8 纯文本文件。工作流命令完成后读取 JSON，status、models、probe、default、test、demo 等另有文字输出；新会话、报错、执行前均运行 P state D。

## 模型选择与测试

双击技能内的 模型选择.cmd 直接切换。HTML 指南只生成单次指令。`HJY_*_MODEL` 环境变量可临时覆写指定服务的默认值，只作用于当前 shell 和其子进程。

    P settings
    P catalog
    P models gemini
    P probe gemini gemini-3.8-flash
    P default gemini gemini-3.8-flash confirmed
    P status

settings 离线显示三路当前版本与配置状态。catalog 联网分路查询，失败通道标记 error。models 仅列出匹配该通道前缀和格式的 ID，另报端点返回的总数。probe 先核对 ID，再发送短文本请求，每次可能计费。default 重查可用列表，并替换本机默认 ID。已锁定的任务版本不变。probe 独立于任务计数，只发固定测试内容，不携带任务资料。

## 任务初始化

    P status
    P init D full deepseek 12 compare
    P profile D office
    P select D gemini gemini-3.8-flash
    P select D deepseek deepseek-v4.1-flash-1214
    P state D

D 必须尚不存在，初始化会创建。模式填 quick、collab、review、full 或 image。主持人填 codex、gemini、deepseek。12 是建议的完整任务请求上限，按用户指定或实际需要减少。快速模式设 codex 0。仅在需要额外独立比选的完整模式末尾加 compare，其余省略。真实任务在 D 内另记 brief.md，包含用户目标、验收口径、资料约束和已同意范围。不要自动把本地任务书发给服务商。

## 指定版本与质量检查

三方任务先按实际内容指定场景，使用 general、office、research、creative 或 code。首次本地记录后不能修改场景。上面的 select 是可选示例，提交前联网核对版本，仅写任务目录。quick 不使用模型，image 只允许选图片，full 可用三路。换文字版本会撤销文字授权记录，按已获准范围重新登记。换任一版本后需重新预览。首次文字授权自动锁定对应通道，图片首次预览时锁定。state.models 显示锁定值。

    P focus 争点.json
    P again D 争点.json
    P score office 评分.json
    P grade D 评分.json
    P charge D 请求编号 0.015 CNY

focus 和 score 只做本地校验，不更新任务。decision 阶段的 again 会把争点附到第二轮 review 和 revise，外发前核对正文，避免重复拼接。verdict 阶段的 grade 按当前场景保存评分，绑定计划版本和返工轮次。显式选择场景后，pass 须满足总分至少 80，每项至少 3，且没有致命项。格式见 [评分与争点](quality.md)。改稿或返工后重新评分。charge 使用 state.requests 里的本地 id，金额最多六位小数，同一任务用同一币种，修正已录金额时末尾加 correct。billing.recorded 只包含已登记金额，unpriced 是待核对数量。

## 按状态操作

| 返回值或阶段 | 下一步 |
| --- | --- |
| step 为 image | 按 [出图步骤](images.md) 先生成并核验原件，再 record。完整模式出图在 evidence 录入前进行 |
| local 为 true | 用 Codex 完成该阶段的实际工作，写独立的文本结果，再用 P record D 结果文件。此命令只记当前阶段，不能代表外部模型 |
| targets 不为空 | 按下节准备可分享材料，核对授权、预览并发送。只对当前未完成且获准的服务发请求 |
| decision | 向用户展示计划版本和决策单。若需第二轮审核用 P again D 争点.json。批准时用 P approve D 完整version值 "用户实际决定" |
| verdict | P decide D pass 或 fix 或 unknown，最后另加一个证据说明文件路径，如 P decide D fix 问题清单.md |
| blocked | 证据不足。说明风险，取得新证据或明确补做指令后用 P resume D，消耗一轮返工 |
| done | 停止调用。交付成果，核对实际参与者、调用数和未决事项 |

state 的 files 列出当前有效记录，值是 D 内的相对文件名。plan.md 是给用户看的完整定稿，version 是其内容指纹。批准时保存 approvedFile。lastChange.priorApproval 指向改动前的批准快照，用它解释差异。修改 plan.md 后原批准失效；二次审核期间发生变化会重置本轮意见。`textUsed` 与 `imageUsed` 分项记录，`used` 是合计，`limit` 是任务总上限，`imageLimit` 是生图上限。已记录的单项意见和状态文件不要手改。需要重新决策时保留新旧差异。备查明细在 D/state.json，含本地匿名映射、请求记录和授权依据，不外发。第一版的手写进度无法自动迁移；先逐项核对已付费结果，不确定时停在手工续办，不能直接重跑。

## 文本外发步骤

生图有独立的单次确认，文本 authorize 不授予生图权限。两者共用任务总额度。图片不扣文字授权余量。完整模式在出图前还要为最终验收预留两次文字请求。

    P authorize D 授权说明.md both propose,compare,synthesize,review,revise,accept,summary 12
    P preview D 本步可分享材料.md
    P send D 预览返回的token

授权说明记录用户的实际同意、用途和材料种类。指定对象为 both、gemini 或 deepseek。允许阶段按逗号分隔，只有全部都获准才填 all。末尾为本次允许的请求次数，不能超过任务剩余额度。新授权取代旧授权。仅允许单家时可分别授权，两家第一轮必须基于相同内容。若暂时没有另一家授权，保留已有结果并停止相应的三方环节。

脚本绑定接收方、地址、协议、模型、阶段和额度。文字中的材料范围、用户身份、意见质量和证据仍由 Codex 核实，脚本不能替你判断。preview 不联网，输出每家文本服务将收到的任务正文和目标信息。另有固定阶段指令及角色提示，见 panel.mjs 的 jobs 和 makeRequest。逐一读完正文，包括脚本加入的内容。材料、模型、授权或阶段变化时重新预览。send 只接受当前的单次 token。真实请求可能计费。

| step | 本地记录或外发输入的内容 |
| --- | --- |
| local | 快速模式实际结果与本地检查记录 |
| propose | 同一份脱敏目标和验收标准。协议明确仅要求各自独立提案 |
| compare | 只给任务背景与判断标准，脚本按评审者身份附上另两份。不要自己附提案 |
| synthesize | 给目标、模式、比较标准及获准分享的比选意见摘要。保留 A/B/C 编号，不写作者。脚本自动附三份首轮意见，未自动附比选结果。会审时强调只列问题 |
| review | 会审模式提供授权成果摘录和检查要求。完整模式提供目标、同一初稿或第二轮修订稿、未决事项 |
| revise | 提供当前稿、两方反馈、不能修改的事实及交付约束。要求逐项处理后给出完整定稿 |
| dispatch | 仅本地。确认批准版本后写执行清单，再按清单实际制作，留存文件路径 |
| evidence | 仅本地。逐项实测并记下依据、成品位置和未通过项。返工时先修复再录入新一轮证据 |
| accept | 提供获准分享的成品摘录、验收标准、实测证据和未验证内容 |
| summary | 给主持人各方验收意见和实测结果，请逐项判断通过、需改或证据不足 |

compare、synthesize 由 Codex 执行时用 P blind D 读取去署名材料。如有超长或不宜分享的提案，在本步任何一方开始前用 P excerpt D 作者代号 摘录文件 逐份替换可分享副本，原件保留。作者代号为 codex、gemini 或 deepseek。比选时保留正反论据；同一主持比较不能更换证据基础。若已启动本轮，不能混入修改后的材料。已参加的 Codex 仍有历史上下文，去署名无法保证完全匿名。

## 中断与失败

- 一家成功另一家失败时，先 state，再对原材料 preview。脚本保留已完成的请求，已发送的 token 不能重复使用。不要换目录绕开计数。失败尝试也计入上限。
- unresolved 非空代表可能已扣费，例如连接中断。核对供应商记录、费用和用户意愿。明确获准重试后，对每个未知编号执行 P resolve D 请求编号 retry-confirmed，再预览。此操作不直接发送。若用户不想重发，报告部分结果。
- 到达上限先暂停。用户另给预算时 P budget D 新的总上限 "用户决定"，再按新增外发权限记录 authorize。额度只计次数，不代表货币费用。
- 图片另设张数上限。根据用户已有授权运行 P image-budget D 张数 "用户实际决定"。不可超过任务总上限。
- 任务占用时等原进程完成。异常终止时，先确认 .running 中的进程已经退出且该任务无人操作，再只移走该锁文件。状态损坏或结果被改动时停止，保持现有文件并核对，不能靠删除记录重发。
- decide 是对真实验收意见的记录，脚本不替你审查事实。不通过时不得用 pass。最多两轮返工，仍未解决时选 unknown，报告未决项。
