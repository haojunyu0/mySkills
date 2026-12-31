# 质量角色与评分

`quality.mjs` 是任务内使用的离线规则。它不读取长期记忆、网络、密钥或本地配置，也不会替代 `flow.mjs` 的状态校验。

## 场景和角色

`profiles` 固定提供 `general`、`office`、`research`、`creative`、`code`。每个场景有三方角色、建议模板、权重和致命项。调用 `roleHint(profile, actor, stage)` 获取简短中文提示。

`actor` 使用 `codex`、`gemini` 或 `deepseek`。阶段可以是 `propose`、`compare`、`synthesize`、`review`、`revise`、`accept`、`summary`、`review-2` 或 `revise-2`，也可传阶段对象。第二轮只要求复核关键分歧，不重审已确定内容。

## 评分输入

`score(profile, object)` 的输入必须是以下 JSON 形状，字段不可多也不可少。

```json
{
  "scores": {
    "goal": {"points": 5, "evidence": "验收清单第 1 项与计划第 2 段一致"},
    "accuracy": {"points": 4, "evidence": "抽样复算表格 F12，结果与原始记录一致"},
    "delivery": {"points": 4, "evidence": "在目标环境打开并完成主路径"},
    "risk": {"points": 3, "evidence": "列出了数据缺口和回滚负责人"},
    "clarity": {"points": 5, "evidence": "读者测试记录显示行动项可定位"}
  },
  "fatal": []
}
```

五项分数均为 0 至 5 的整数。每项必须给出具体、可核对的证据。`fatal` 是致命问题字符串数组，没有致命项时填空数组。证据不足应写清楚缺口，不能写“通过”“暂无”“待核实”代替证据。

返回值为 `{profile,total,pass,fatal,items,reasons}`。`total` 是按场景权重计算的百分制。必须无致命项、总分至少 80 且每项至少 3 分才通过。任何致命项都会否决，即使总分很高。输入格式或分数非法会抛出错误。

## 二轮争点

仅在关键分歧仍可能改变推荐、范围、风险或可行性时调用 `focus({issues})`。`issues` 限 1 至 3 项。

```json
{
  "issues": [
    {
      "impact": "correctness",
      "question": "订单减少主要来自流量变化还是转化率变化？",
      "alternatives": "A 先补分渠道数据，B 先按汇总数交付",
      "test": "复算分解并核对分渠道分母"
    }
  ]
}
```

`impact` 只能是 `correctness`、`scope`、`risk` 或 `feasibility`。返回的 `text` 可附到第二轮材料中。二轮仍须保留证据和未决项，不能用投票取代验证。
