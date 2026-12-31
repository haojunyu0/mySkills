# mySkills

我的个人 Skill 合集。每个技能独立存放在 `skills/<技能名>/`，可以单独安装。

| 技能 | 用途 | 使用说明 |
| --- | --- | --- |
| [hjy-agent](skills/hjy-agent/) | 组织 Codex、Gemini 和 DeepSeek 独立提案、交叉评审和验收，也支持单独生图。 | [工作流程](skills/hjy-agent/SKILL.md) · [配置与演练](skills/hjy-agent/references/connection.md) |

## 在 Codex 中使用 hjy-agent

将仓库中的 `skills/hjy-agent` 整个目录复制到个人技能目录 `~/.agents/skills/`，确认入口为 `~/.agents/skills/hjy-agent/SKILL.md`。在新会话中输入 `$hjy-agent` 和任务要求。

使用 Node.js 22，在仓库根目录运行离线自检，无需配置密钥。

```sh
node skills/hjy-agent/scripts/panel.mjs test
```

文字和生图服务默认使用同一第三方中转，分别配置密钥。中转能看到发送的内容。使用前请核对[中转地址和本地配置方法](skills/hjy-agent/references/connection.md)，在线调用可能产生费用。

## 添加技能

在 `skills/` 下新建与技能同名的目录，将 `SKILL.md` 放在该目录第一层。按需添加 `agents/`、`scripts/`、`references/` 或 `assets/`，并在上表登记。密钥、本机配置、任务记录和生成文件请保存在仓库外。
