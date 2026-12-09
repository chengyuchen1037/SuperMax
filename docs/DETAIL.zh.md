![SuperMax — DeepSeek Harness 多轮审阅与双层 Harness RSI 交付插件](assets/hero-banner.svg)

**SuperMax (`dsh-supermax`)** 是面向 DeepSeek Harness (`dsh`) 的**双层 Harness RSI（递归自我改进）与多轮审阅交付插件**。点击输入框左下角的 **SuperMax** 按钮开启后，按钮正上方会弹出 **`2 / 4 / 8` 软迭代次数偏好档位浮层**，自动将当前模型切换至最高思考档位，并按「**锁定事前验收标准 → 产物与可执行校验棘轮双轨演进 → 最优快照防回退 + 独立子智能体审阅**」的闭环交付结果。

插件融合了**在线任务内微递归**（交付产物与 `verifier_command` 单调校验棘轮协同演进 + Best-of-Echo 临时快照回滚）与**离线隔离集正则化编排演化**（`npm run bench:rsi` 轨迹诊断与帕累托防膨胀门控），在不引入跨会话持久记忆污染的前提下兼顾交付精度与运行确定性。

## 为什么使用 SuperMax

| 常见问题 | 常规单轮模式（`OFF`） | 开启 SuperMax（`2 / 4 / 8` 软档位） |
|---|---|---|
| **首版草稿漏边界** | 给出第一版结果即结束，容易遗漏耦合约束、对账细节或排版瑕疵 | 先经 `supermax_plan` 锁定任务拆解、加权评分维度与可证伪验收项，执行过程不偏离目标 |
| **同上下文自查盲区** | 在同一对话上下文内自我检查，容易顺着原有思路忽略错误 | 每轮 `supermax_submit` 先跑宿主确定性校验，再派全新上下文同模型子智能体独立复核产物与漏测项（`verifier_gaps`） |
| **多轮迭代“越改越坏”** | 后一轮修补局部细节时可能破坏前一轮已通过的约束 | **单调校验棘轮**要求每轮只增不减回归断言，并在临时目录存档历史最高分快照，支持 `restore_best_snapshot` 回滚 |
| **固定死轮数的资源浪费** | 简单任务硬跑满高轮次浪费 Token，复杂任务轮数不足难收敛 | 上方弹出 **`2 / 4 / 8` 软迭代偏好**，达标且连续两轮通过确定性校验并零缺陷（`>= 9.3/10`）时智能饱和收敛 |
| **长任务与 `/goal` 衔接** | 多步推进常在第一步后追问“是否继续”或与 `/goal` 状态脱节 | 未通过验收前在回合内自动续推；原生协同 `/goal` 模式，本轮验收通过后才推进目标完成状态 |

## 工作流程

![SuperMax 输入栏开关与上方 2 / 4 / 8 软迭代档位浮层演示](assets/composer-toggle-demo.webp)

![SuperMax 双层 Harness RSI 工作流程与组件协作](assets/architecture-flow.svg)

- **流光胶囊开关与上方 `2 / 4 / 8` 档位浮层**：挂载于 Web 与 Desktop 输入栏左侧（`conversation.input.left`）。点击 **SuperMax** 开启时在按钮正上方弹出 `2 / 4 / 8` 三档软迭代偏好（默认 `4` 档；悬停按钮或点击右侧 `Echo X · ~T` 计数可随时重开），兼容 `prefers-reduced-motion` 设置。
- **最高推理档位自动切换与恢复**：动态读取当前模型支持的最高推理档位并保持锁定，关闭后恢复原有档位。
- **可执行校验棘轮与最优快照保护**：宿主在独立审阅前先运行 `verifier_command` 硬护栏；临时最优快照仅存于系统临时目录并在回合结束时清理，零工作区残留。
- **跨刷新、恢复与分叉持久一致**：开关状态、所选档位与轮次轨迹完全通过 `dsh` 标准会话事件折叠还原。

## 开启与使用

| 使用场景 | 操作方式 |
|---|---|
| **Web / Desktop 客户端** | 点击输入框左下方的 **SuperMax** 按钮，并在上方弹出的 **`2 / 4 / 8`** 浮层中选择软迭代档位 |
| **斜杠命令** | 输入 `/supermax on`、`/supermax off`、`/supermax 2`、`/supermax 4`、`/supermax 8` 或 `/supermax status` |
| **Headless / CI 模式** | 在 `cordis.patch.yml` 或 `--patch` 配置文件中设置 `defaultOn: true` 与 `minEchoes: 2 \| 4 \| 8` |

## 配置说明

可在 profile 的 `cordis.patch.yml` 的 `id: supermax` 下调整以下配置项：

| 配置项 | 类型 | 默认值 | 说明 |
|---|---|---:|---|
| `defaultOn` | `boolean` | `false` | 新建顶层会话时是否默认开启 SuperMax |
| `tokenMultiplier` | `integer` | `4` | 预计默认档位全树 Token 消耗倍数参考值 |
| `minEchoes` | `integer` | `4` | 默认软迭代偏好轮数（常用 `2`、`4`、`8`） |
| `softMaxEchoes` | `integer` | `8` | 软建议上限轮数阈值（需大于等于 `minEchoes`） |
| `passScore` | `number` | `8` | 放行所需的最低综合得分（范围 `(0, 10]`） |
| `maxConsecutiveEmptySteers` | `integer` | `6` | 连续无工具调用空转时的安全退出上限 |
| `policyGuidance` | `string` | `""` | 可选的离线演化主策略补充指引（`<= 2000` 字符上限） |
| `reviewerGuidance` | `string` | `""` | 可选的离线演化评审校准指引（`<= 2000` 字符上限） |

```yaml
- id: supermax
  name: dsh-supermax
  config:
    defaultOn: false
    minEchoes: 4
    softMaxEchoes: 8
    passScore: 8.5
```

## 直观视觉对比（纯程序化 Three.js 蓝鲸女仆娘骑车）

![SuperMax 四档「蓝鲸女仆娘骑车」纯程序化 Three.js 动态对比](assets/mascot-bicycle-showcase.webp)

在隔离沙箱中使用同一张蓝鲸女仆参考图与同一提示词（严格禁用 SVG、2D Canvas、外部 3D 模型与预渲染动画），横向实测 `OFF / 2 档 / 4 档 / 8 档` 产出的离线单文件 Three.js 3D 交互场景：四份产出均通过无头 Chromium WebGL **零报错与 35/35 帧动画校验**，交互控件数随档位呈 **`4 → 6 → 8 → 9`** 单调增强，且 `2 档`（Echo 1 `7.49/10` → Echo 2）与 `8 档`（Echo 1 `7.45/10` → Echo 2，修复刘海遮眼、耳鳍蝴蝶结与蓝调夕阳栈桥光影）均展现了独立子智能体视觉评审驱动的精准迭代。

## 定量基准套件与沙箱实测

![内置定量评测与隔离演化套件](assets/benchmark-suite.svg)

![沙箱全量实测：前沿套件质量递进、软档位 Token 缩放与离线防膨胀门控](assets/benchmark-results.svg)

仓库内置 `bench/` 定量基准，共 **19 道零 Token 确定性判分任务**（16 道盲测题覆盖 NP-Hard 组合优化、受限写作、规范编码与无头 Chromium 真实 DOM 几何排版 + 3 道严格隔离的离线演化题）。在 **89 个真实多智能体会话树**沙箱实测中：非饱和前沿套件（`bench:frontier`，20 会话）外部均分由 `off` 的 **`91.97 ± 11.18`** 稳步提升至 4 档 `default` 的 **`97.52 ± 2.74`** 与 8 档 `deep` 的 **`98.35 ± 2.00`**（如 `ro-06` 单会话经独立评审驳回后由 `79.05` 跃升至 `100.00`），跨题标准差压缩 `5.6×`；封闭回归基线（60 会话）`2 / 4 / 8` 软档位全树非缓存 Token 倍率分别为 **`2.82× / 4.00× / 6.06×`**，全部 80 个盲测会话保持 **`FAR = 0.0%`**（零误放行）与 **`ERR = 0.0%`**（零轮间回退）；离线正则化演化（吸收 **Meta-Harness** `arXiv:2603.28052`、**RRSI** `arXiv:2609.24972`、**ModularRSI** `arXiv:2609.14857`、**AutoHarness** `arXiv:2603.03329`、**Harness²** `arXiv:2610.14224`、**DGM** `arXiv:2505.22954` 与 **GEPA** 等研究方法）通过帕累托门控有效拦截无质量增益的提示词膨胀。
