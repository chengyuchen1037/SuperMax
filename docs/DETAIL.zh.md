![SuperMax — DeepSeek Harness 多轮审阅交付插件](assets/hero-banner.svg)

**SuperMax (`dsh-supermax`)** 是面向 DeepSeek Harness (`dsh`) 的深度交付插件。开启输入框左下角的 **SuperMax** 按钮后，插件会自动将当前模型切换至最高思考档位，按「**制定验收标准 → 多轮实现自查 → 独立同模型子智能体审阅修正**」的闭环运行（默认至少完成 4 轮审阅），在全部验收项通过后再向用户输出最终结果。

## 为什么使用 SuperMax

| 常见问题 | 常规单轮模式 | 开启 SuperMax 后 |
|---|---|---|
| **首版草稿漏细节** | 给出第一版结果即结束，容易遗漏边界条件、计算核对或排版细节 | 先通过 `supermax_plan` 拆解步骤、设定评分维度与具体验收项，执行过程不再偏离目标 |
| **同上下文自查盲区** | 在同一对话上下文内自我检查，容易顺着原有思路忽略错误 | 每轮 `supermax_submit` 启动全新上下文的同模型子智能体独立检查工作区文件，给出具体修改项 |
| **做一半停下等确认** | 多步任务常在第一步后追问“是否继续”，打断自动化执行 | 未通过验收前自动在当前回合内续推；遇到确实需要用户拍板的分歧时通过提问工具交互 |
| **长任务衔接体验** | 多轮推进容易与 `/goal` 目标状态脱节 | 与 `dsh` 原生多智能体及 `/goal` 模式协同工作，当前轮验收通过后再推进目标完成状态 |

## 工作流程

![SuperMax 客户端输入栏开关对比（未开启 vs 开启流光态）](assets/composer-toggle-demo.webp)

![SuperMax 工作流程与组件协作](assets/architecture-flow.svg)

- **流光胶囊开关与简洁状态提示**：挂载于 Web 与 Desktop 输入栏左侧（`conversation.input.left`）。未开启时提示 `注意：开启将极大增加token消耗`；开启后呈现内圈磨砂横向流动效果，并在右侧显示当前轮次（`Echo 0`、`Echo 1`…），支持系统减少动态效果（`prefers-reduced-motion`）设置。
- **最高推理档位自动切换与恢复**：动态读取当前模型支持的推理档位并切换至最高档；中途切换模型时自动保持最高档，关闭 SuperMax 后恢复原有档位设置。
- **任务分级与弹性轮数**：编码、绘图、写作、调试、数据分析及信息核实任务默认至少完成 `4` 轮独立审阅（`minEchoes = 4`），在 `8` 轮（`softMaxEchoes = 8`）处提示评估边际收益，不设硬性截断。
- **跨刷新与恢复持久保存**：开关状态与当前轮次进度随 `dsh` 标准会话记录自动保存，刷新页面、恢复历史会话（`resume`）或分叉会话（`fork`）后保持一致。

## 开启与使用

| 使用场景 | 操作方式 |
|---|---|
| **Web / Desktop 客户端** | 点击输入框左下方的 **SuperMax** 按钮切换开关 |
| **斜杠命令** | 在对话框输入 `/supermax on`、`/supermax off` 或 `/supermax status` |
| **Headless / CI 模式** | 在 `cordis.patch.yml` 或 `--patch` 配置文件中设置 `defaultOn: true` |

## 配置说明

可在 profile 的 `cordis.patch.yml` 的 `id: supermax` 下调整以下配置项：

| 配置项 | 类型 | 默认值 | 说明 |
|---|---|---:|---|
| `defaultOn` | `boolean` | `false` | 新建会话时是否默认开启 SuperMax |
| `tokenMultiplier` | `integer` | `4` | 预计最低 Token 消耗倍数参考值 |
| `minEchoes` | `integer` | `4` | 任务放行前必须完成的最少独立审阅轮数 |
| `softMaxEchoes` | `integer` | `8` | 软建议轮数阈值（需大于等于 `minEchoes`） |
| `passScore` | `number` | `8` | 放行所需的最低综合得分（范围 `(0, 10]`） |
| `maxConsecutiveEmptySteers` | `integer` | `6` | 连续无工具调用空转时的安全退出上限 |

```yaml
- id: supermax
  name: dsh-supermax
  config:
    defaultOn: false
    minEchoes: 4
    softMaxEchoes: 8
    passScore: 8.5
```

## 内置定量基准套件

![内置定量基准套件](assets/benchmark-suite.svg)

仓库内置 `bench/` 定量基准套件，包含 6 道确定性 Python 自动判分任务，用于横向对比 `off`、`default`（4 轮）与 `deep`（6 轮）模式的完成质量与全会话树 Token 消耗。
