# 接入与试用

技能名为 hjy-agent。仅放在桌面时，可以在 Codex 中用 @ 引用文件夹内的 SKILL.md，请它按该技能执行。需要长期使用时再将整个文件夹复制到个人技能目录 %USERPROFILE%\.agents\skills\ 下，保留目录结构，在新会话用 $hjy-agent 发起任务。

## 直接选模型

双击桌面 hjy-agent-模型选择.cmd，或在解压后的 hjy-agent 内双击 模型选择.cmd。Windows 端需要 PATH 中的 Node.js 22 和带 Tk 的 Python 3.9+。若窗口没有打开，可在技能目录运行 python -B scripts/picker.py 查看启动提示。

1. 启动时只读本机设置和随包型号快照。点击“刷新在线列表”查询三路型号，离线快照可能过期。切换下拉框只改变待选项。
2. 点击对应行“设为默认”并确认，联网核对后只更改该服务的本机默认值。若有环境变量覆盖，请在未设置覆盖的窗口操作。
3. 仅改单次任务时选择含 state.json 的已有任务目录，再点“用于任务”。取消关联只关闭窗口中的关联。已有锁定值优先，后续切换默认不会影响它。没有任务目录时可直接告诉 Codex 要用的版本。
4. “短测”在确认后发送一条固定文本请求，可能计费。图片行只有版本选择。HTML 指南是离线指令生成器。这里的切换只影响 hjy-agent 外部接口，Codex 主对话模型保持不变。

## 这台电脑的接入方式

Codex 由当前会话提供。三路外部服务共用用户指定的中转地址 https://fast.vcrauo.lat/v1，通过 OpenAI 兼容协议访问。每路各用自己的凭据。

| 名称 | 初始配置示例 | 任务 |
| --- | --- | --- |
| gemini | gemini-3.1-pro-preview | 创意、提案、主持或评审 |
| deepseek | deepseek-v4.1-flash | 推理、核对、主持或评审 |
| image | gpt-image-2 | 文生图，按 [出图步骤](images.md) 操作 |

在技能文件夹中运行以下 PowerShell 命令。日常使用由 Codex 执行。Node.js 20.10+，图片功能另需本机 Codex imagegen、Python、OpenAI SDK 和 Pillow。

    node .\scripts\panel.mjs status
    node .\scripts\panel.mjs test
    node .\scripts\panel.mjs models gemini
    node .\scripts\panel.mjs models deepseek
    node .\scripts\panel.mjs models image

status 和 test 不联网。models 使用对应密钥向指定地址读取列表并筛选该服务型号。模型列表不能证明实际对话或生图成功。对话探测会发送一条短请求，可能收费。

    node .\scripts\panel.mjs probe gemini gemini-3.8-flash
    node .\scripts\panel.mjs default gemini gemini-3.8-flash confirmed

省略版本时 probe 当前默认。default 会向中转核对版本后更新本机默认。桌面 HTML 下拉选择可复制一次性任务设置。页面本身不联网，也不改密钥。

## 本地保存与迁移

本机按服务分别保存在 %LOCALAPPDATA%\CodexTriad，沿用原配置目录以兼容旧记录。当前 Windows 用户的 DPAPI 保护密钥，同用户运行的其他程序仍可能读取。技能文件和 ZIP 不包含凭据。若原密钥仍在明文文件中，请妥善保管，不要随任务资料一起上传。

在新电脑上或需要更换对应密钥时，使用 setup，如下任选一条。核对服务与地址后输入 YES、实际模型 ID，并在本地隐藏输入密钥。无需在聊天里粘贴。

    node .\scripts\panel.mjs setup gemini
    node .\scripts\panel.mjs setup deepseek
    node .\scripts\panel.mjs setup image

还可以使用仅供本技能的环境变量。每路前缀分别为 HJY_GEMINI、HJY_DEEPSEEK、HJY_IMAGE，追加 _MODEL、_BASE_URL、_API_KEY。要使用环境密钥，必须同时指定本路 HTTPS 基础地址。与本地配置地址或协议不同则不复用本地密钥。此版本不直接读取其他应用配置的通用密钥。旧版独立环境变量用户请改用上述前缀。更换服务前检查 status，出站范围改变时重新取得用户授权。

## 试用

先在 Codex 中引用 SKILL.md，发送下列任一句。是否发给外部服务由你决定。

- 仅本地演练。按完整模式展示为社区读书会策划活动时如何分工，先不要调用 API。
- 三方协作，比较线上与线下两种读书会的优缺点。允许将这句公开需求发给 Gemini 和 DeepSeek，各提案一次，由 Codex 主持汇总。
- 完整模式，为新员工制作一份入职指南。先告诉我准备外发哪些内容，等我确认方案再制作。
- 仅会审现有月报，优先检查数据口径，只输出修改清单。

## 完整离线演练

在技能目录执行下面的命令，选择一个尚不存在的本地目录。例如在 PowerShell 里运行

    node .\scripts\panel.mjs demo "$env:TEMP\triad-demo-01"
    node .\scripts\panel.mjs state "$env:TEMP\triad-demo-01\simulation"

这会用虚构销售数据，模拟 DeepSeek 主持、独立比选、确认和验收。目录里有每轮文本、plan.md、批准快照和 state.json。它仅验证调度，未制作真实报表，未联系服务商。再次演练换新目录。

真实协作由 Codex 按 [操作表](commands.md) 调度。旧版 run 和 --send 已停用。单次输入含去署名提案最多 48 KiB，默认超时 120 秒。每次每家一个请求，不自动重试。401 或 403 核对授权，404 核对模型与路径，429 检查额度。错误信息省略原始服务响应。模型名称、令牌价格及账户权限以服务商为准。
