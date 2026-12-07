![SuperMax — DeepSeek Harness 多轮审阅与双层 Harness RSI 交付插件](docs/assets/hero-banner.svg)

<div align="center">

[![version](https://img.shields.io/badge/version-0.2.1-D97757?style=flat-square)](package.json)
[![Architecture: Harness RSI](https://img.shields.io/badge/architecture-Harness_RSI-C96442?style=flat-square)](#研究脉络与参考文献)
[![dsh](https://img.shields.io/badge/dsh-%3E%3D0.2.2--rc.5-B85C3E?style=flat-square)](https://github.com/deepseek-ai/deepseek-harness)
[![Node](https://img.shields.io/badge/node-%3E%3D24.9.0-2E6F65?style=flat-square)](https://nodejs.org)
[![License: MIT](https://img.shields.io/badge/license-MIT-57524C?style=flat-square)](LICENSE)

**简体中文** · [English](README.en.md)

[核心能力](#为什么使用-supermax) · [双层架构与工作流程](#双层架构与工作流程) · [基准评测与实测结果](#基准评测与实测结果) · [研究脉络与参考文献](#研究脉络与参考文献) · [快速开始](#快速开始) · [配置说明](#配置说明) · [开发指南](#开发指南)

</div>

---

**SuperMax (`dsh-supermax`)** 是面向 [DeepSeek Harness (`dsh`)](https://github.com/deepseek-ai/deepseek-harness) 的**双层 Harness RSI（递归自我改进）与多轮审阅交付插件**。点击输入框左下角的 **SuperMax** 按钮开启后，按钮正上方会弹出 **`2 / 4 / 8` 软迭代次数偏好档位浮层**，自动将当前模型切换至最高思考档位，并按「**锁定事前验收标准 → 产物与可执行校验棘轮双轨演进 → 最优快照防回退 + 独立子智能体审阅**」的闭环交付结果。

SuperMax 同时结合了 **Harness 递归自我改进（Harness RSI）** 的两条互补技术路线（不引入跨会话持久记忆，保持各会话纯净独立）：

1. **在线任务内微递归（Intra-Task Micro-Recursion）**：在单次任务的多轮 Echo 内，智能体同步演进「交付产物」与「确定性可执行校验命令（`verifier_command` 单调棘轮）」，配合临时 **Best-of-Echo 最优快照回滚**与**确定性饱和收敛门控**，在防止后轮“改坏前轮已过约束”的同时消除冗余空转。
2. **离线正则化编排演化（Offline Regularized Harness RSI）**：在开发与发版阶段，通过 [`npm run bench:rsi`](bench/README.md) 在与盲测题库严格隔离的演化集（`bench/evo-tasks/`）上诊断完整会话轨迹，结合字符预算约束、防题库泄露审查与多目标帕累托筛选优化编排叠加层，线上运行时零额外推理开销。

---

## 为什么使用 SuperMax

常规单轮对话更追求首版响应速度，面对复杂编码、组合优化、多文件规范撰写或图表排版时容易出现初稿遗漏或后轮负优化。SuperMax 将单轮直出升级为具备确定性护栏的多轮审阅闭环：

| 常见问题 | 常规单轮模式（`OFF`） | 开启 SuperMax（`2 / 4 / 8` 软档位） |
|---|---|---|
| **首版草稿漏边界** | 给出第一版结果即结束，容易遗漏耦合约束、对账细节或排版瑕疵 | 先经 `supermax_plan` 锁定任务拆解、加权评分维度与可证伪验收项，执行过程不偏离目标 |
| **同上下文自查盲区** | 在同一对话上下文中既写产物又做自查，自测逻辑往往复刻作者同一盲区 | 每轮 `supermax_submit` 先跑宿主确定性校验，再派全新上下文同模型子智能体独立复核产物与漏测项（`verifier_gaps`） |
| **多轮迭代“越改越坏”** | 后一轮修补局部问题时可能无意破坏前一轮已通过的约束 | **单调校验棘轮**要求每轮只增不减回归断言，同时自动在临时目录存档历史最高分快照，支持 `restore_best_snapshot` 一键回滚 |
| **固定死轮数的资源浪费** | 简单任务硬跑满高轮次浪费 Token，复杂任务轮数过少又难以收敛 | 上方浮层提供 **`2 / 4 / 8` 软迭代偏好**：达标且连续两轮通过确定性硬校验并零缺陷（`>= 9.3/10`）时可智能饱和收敛 |
| **中途停下追问与 `/goal` 冲突** | 多步任务常在第一步后用纯文本追问“是否继续”，或过早结束长目标 | 未通过验收前在当前回合内自动续推；原生协同 `dsh` 多智能体与 `/goal` 模式，本轮验收放行后才允许推进目标完成态 |

---

## 双层架构与工作流程

![SuperMax 输入栏开关与上方 2 / 4 / 8 软迭代档位浮层演示](docs/assets/composer-toggle-demo.webp)

![SuperMax 双层 Harness RSI 工作流程与组件协作](docs/assets/architecture-flow.svg)

- **流光胶囊开关与上方 `2 / 4 / 8` 软档位浮层**：挂载于 Web 与 Desktop 输入栏左侧（`conversation.input.left`）。点击 **SuperMax** 开启时，按钮**正上方**弹出 `2 / 4 / 8` 三档软迭代次数偏好胶囊（默认 `4` 档；点击档位切换偏好，点击外部或按 `Esc` 收起，悬停按钮或点击右侧 `Echo X · ~T` 计数可随时重开），兼容 `prefers-reduced-motion` 减少动态效果设置。
- **最高推理档位自动切换与恢复**：动态读取当前模型支持的推理档位并切换至最高档（如 `Max`）；会话中途切换模型时自动保持最高档，关闭 SuperMax 后精确恢复原有档位。
- **可执行校验棘轮与最优快照保护**：`supermax_submit` 支持传入非破坏性 `verifier_command`，由宿主在工作区内执行真实校验并将退出码与输出注入独立评审子智能体；历史最优验证产物仅暂存至系统临时目录并在回合结束后自动清理，绝不污染用户工作区与 Git 状态。
- **跨刷新、恢复与分叉持久一致**：开关状态、所选 `2 / 4 / 8` 档位及轮次轨迹完全基于 `dsh` 标准会话事件通过 `sessionProjections` 折叠还原，刷新页面、恢复历史会话（`resume`）或分叉（`fork`）后保持一致。

---

## 基准评测与实测结果

仓库内置 [`bench/`](bench/README.md) 定量评测与隔离演化套件，共包含 **15 道本地零 Token Python 确定性判分任务**（12 道盲测题覆盖规则优化 `ro-01..04`、受限写作 `ct-01..04`、规范编码 `sc-01..04`，以及 3 道严格隔离的离线演化题 `evo-*`）：

![内置定量评测与隔离演化套件](docs/assets/benchmark-suite.svg)

### 沙箱全量实测汇总

在隔离的 Linux 虚拟化沙箱环境中，基于 `@deepseek-ai/dsh` 与 `DeepSeek-V4.1-Flash` 执行了 **69 个真实多智能体会话树**（12 题 × 5 模式共 60 个盲测会话 + 3 道隔离题 × 3 组候选共 9 个离线演化会话，累计消耗 **1,048 万**非缓存 I/O Token、含缓存读取共 **1.59 亿**总 Token）及 **21/21 项 Playwright 浏览器端到端 UI 验收**：

![沙箱全量实测：软迭代档位 Token 缩放与离线正则化演化门控](docs/assets/benchmark-results.svg)

| 对照模式 | 软迭代偏好 | 外部得分 (`0–100`) | 严格通过率 (`SPR`) | 平均执行审阅轮数 | 全树非缓存 I/O Token | 相对 `OFF` 倍率 (`ρ`) | 误放行率 (`FAR`) | 轮间回退率 (`ERR`) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| `off` | 未开启（默认思考） | **100.00** ± 0.00 | 100% | 0.0 | 53,992 | 1.00× | — | — |
| `off-max` | 未开启（仅最高思考） | **100.00** ± 0.00 | 100% | 0.0 | 52,118 | 0.97× | — | — |
| `tier-2` | **2 档**（`~2` 轮） | **100.00** ± 0.00 | 100% | 1.1 | 152,517 | **2.82×** | **0.0%** | **0.0%** |
| `default` | **4 档**（`~4` 轮，默认） | **100.00** ± 0.00 | 100% | 1.9 | 216,160 | **4.00×** | **0.0%** | **0.0%** |
| `deep` | **8 档**（`~8` 轮，高阈值） | **100.00** ± 0.00 | 100% | 3.9 | 327,113 | **6.06×** | **0.0%** | **0.0%** |

**核心实测结论与适用边界说明**：

1. **零误放行与零回退安全性**：在全部多轮审阅会话中，可执行校验棘轮与独立子智能体双审实现了 **`FAR = 0.0%`**（无任何未达标产物被误放行）与 **`ERR = 0.0%`**（无任何后轮负优化回退）。
2. **软档位可预测的 Token 缩放**：`2 / 4 / 8` 三档全树非缓存 Token 倍率实测分别为 **`2.82× / 4.00× / 6.06×`**（其中 `8` 档因确定性饱和门控在连续两轮零缺陷高分验证后提前收敛，显著低于硬跑满 8 轮的开销）。
3. **离线正则化防膨胀实证（Route A）**：在 3 道隔离演化题上，离线提议器生成的两组 `+647` / `+650` 字符附加指令虽同样取得 `100.00` 分，但令主会话非缓存 Token 暴涨 **`+83.9%` 至 `+98.6%`** 且增大了评审校准误差（`RCE` 从 `0.00` 升至 `0.90–1.00`），被帕累托门控精准拦截；与此同时，基于真实会话轨迹诊断发现审阅子智能体题目摘要截断（600 字）会导致额外探索开销，扩充至完整上下文（8,000 字）后 `ct-04` 审阅子智能体 Token 占比由 **`67.0%` 降至 `30.2%–40.6%`**。
4. **天花板效应与场景边界**：在带有完整工具链（`bash` / Python / Node REPL）且验收规则可被单文件脚本完全形式化自证的封闭基准题上，`DeepSeek-V4.1-Flash` 即使在 `off` 模式下也会在单回合内自发执行 14–40 步终端脚本验证直至满分；SuperMax 的多轮独立子智能体审阅在**缺乏现成自判公式的开放式工程任务**（跨模块重构、视觉图表布局审查、长报告交叉核实、防中途停顿及 `/goal` 长周期多轮协同）中收益最为显著。

---

## 研究脉络与参考文献

SuperMax 的双层编排设计吸收并工程化落地了近期 **Agent Harness Optimization** 与 **Recursive Self-Improvement (RSI)** 领域的代表性工作：

1. **Meta-Harness: End-to-End Optimization of Model Harnesses** — *Yoonho Lee, Roshen Nair, Qizheng Zhang, Kangwook Lee, Omar Khattab, Chelsea Finn* (`arXiv:2603.28052`, 2026). 提出编排优化器不应只看最终标量得分，而应审阅完整工具调用与会话轨迹；本项目 `bench/lib/tree-metrics.mjs` 与 `rsi.mjs` 据此从多帧 `zstd` 会话树中提取对比轨迹摘要定位编排瓶颈。
2. **Regularized Recursive Self-Improvement of Agent Harnesses (RRSI)** — *Xia et al.* (`arXiv:2609.24972`, 2026). 揭示无约束自演化易陷入“题库特征泄露”与“提示词无限膨胀（Prompt Bloat）”；本项目在离线演化中引入退火字符预算（`<= 2000` 字符上限）、禁用词防泄露审查及简洁度惩罚。
3. **ModularRSI: Preventing Overfitting in Agentic Harness Evolution** — *Wu et al.* (`arXiv:2609.14857`, 2026). 强调演化集与盲测集严格解耦；本项目将 `bench/evo-tasks/` 与 `bench/tasks/` 物理隔离并在 `bench:selftest` 中强制执行零重叠校验。
4. **AutoHarness: Synthesizing Verifiers and Guardrails for LLM Agents** — *Lou et al.* (`arXiv:2603.03329`, 2026) & **Self-Evolving Agent Harness** (`arXiv:2610.18813`, 2026). 提出在任务执行中动态合成确定性代码护栏；对应本项目在线微递归中的宿主可执行校验器（`src/server/verifier.ts` / `verifier_command`）。
5. **Harness²: Co-Evolving Orchestration and Verification** — *Xu, Lee, Pfister et al.* (`arXiv:2610.14224`, 2026). 提出执行产出与检验器的双轨协同演进；对应本项目评审子智能体同时输出产物缺陷与 `verifier_gaps`，驱动 `verifier_command` 跨轮单调变严。
6. **Darwin Gödel Machine (DGM)** — *Jenny Zhang, Shengran Hu, Cong Lu, Robert Lange, Jeff Clune* (`arXiv:2505.22954`, 2025) & **Live-SWE-agent** (*Xia et al.*, 2025). 启发了任务内实时工具/验证脚本自合成以及基于实证验证的 Best-of-Echo 快照回滚机制（`src/server/snapshots.ts`）。
7. **GEPA: Reflective Prompt Evolution** — *Lakshya A. Agrawal, Omar Khattab et al.* (`gepa-ai/gepa`, 2025). 启发了离线演化中基于「外部得分 × 零误放行 × 全树 Token 开销」的多目标帕累托前沿筛选。

---

## 快速开始

### 环境要求

- Node.js `>= 24.9.0`
- `@deepseek-ai/dsh` `>= 0.2.2-rc.5 < 0.3.0`

### 1. 安装插件

#### 方式一：通过 npm 安装（推荐）

- **DSH Desktop 客户端**：打开侧边栏 **插件 → 添加插件**，输入 `dsh-supermax` 并点击安装启用。
- **DSH Web / CLI Profile**：

```sh
# 安装到目标 dsh profile（如 web）
dsh plugin --profile web add dsh-supermax
```

> 提示：`dsh plugin --profile web` 仅安装到 `web` profile，不会出现在 DSH Desktop 中；Desktop 端请直接通过客户端「插件 → 添加插件」安装。

#### 方式二：从源码本地构建安装（开发与调试）

```sh
git clone https://github.com/chengyuchen1037/SuperMax.git
cd SuperMax
npm install && npm run build

# 链接安装到目标 dsh profile（如 web）
dsh plugin --profile web add .
```

如需卸载插件，可在客户端「插件」页移除，或执行：

```sh
dsh plugin --profile web remove dsh-supermax
```

### 2. 开启与切换档位

| 使用场景 | 操作方式 |
|---|---|
| **Web / Desktop 客户端** | 点击输入框左下方的 **SuperMax** 按钮开启，并在按钮上方弹出的 **`2 / 4 / 8`** 档位胶囊中选择软迭代偏好（悬停按钮或点击 `Echo` 计数可随时重开档位浮层） |
| **斜杠命令** | 输入 `/supermax on`、`/supermax off`、`/supermax 2`、`/supermax 4`、`/supermax 8` 或 `/supermax status` |
| **Headless / CI 模式** | 在 `cordis.patch.yml` 或 `--patch` 配置文件中设置 `defaultOn: true` 与 `minEchoes: 2 \| 4 \| 8` |

---

## 配置说明

可在 `cordis.patch.yml` 的 `id: supermax` 下调整以下配置项：

| 配置项 | 类型 | 默认值 | 说明 |
|---|---|---:|---|
| `defaultOn` | `boolean` | `false` | 新建顶层会话时是否默认开启 SuperMax |
| `tokenMultiplier` | `integer` | `4` | 预计默认档位全会话树 Token 消耗倍数参考值 |
| `minEchoes` | `integer` | `4` | 默认软迭代偏好轮数（UI 未手动改档时生效，常用 `2`、`4`、`8`） |
| `softMaxEchoes` | `integer` | `8` | 软建议上限轮数阈值（需大于等于 `minEchoes`） |
| `passScore` | `number` | `8` | 放行所需的最低加权综合得分（范围 `(0, 10]`） |
| `maxConsecutiveEmptySteers` | `integer` | `6` | 连续无工具调用空转时的安全退出上限 |
| `policyGuidance` | `string` | `""` | 可选的离线演化主策略补充指引（受 `<= 2000` 字符防膨胀预算约束） |
| `reviewerGuidance` | `string` | `""` | 可选的离线演化独立评审校准指引（受 `<= 2000` 字符防膨胀预算约束） |

配置示例：

```yaml
- id: supermax
  name: dsh-supermax
  config:
    defaultOn: false
    minEchoes: 4
    softMaxEchoes: 8
    passScore: 8.5
```

---

## 开发指南

克隆仓库进行开发时，请先启用提交前隐私扫描钩子（详见 [AGENT.md](AGENT.md)）：

```sh
git config core.hooksPath .githooks
```

常用命令：

```sh
npm run check          # 类型检查 + 38 项单元测试 + 双端构建 + 全仓隐私扫描
npm run bench:selftest # 零 Token 校验全部 15 道（12 盲测 + 3 演化）Python 判分器与隔离性
npm run bench:charts   # 重新生成 docs/assets/ 下的 8 张双语 SVG 图表

# 运行定量基准与离线正则化演化（追加 -- --dry-run 可先预览运行计划）
npm run bench:smoke    # 1 题 × 2 模式快速冒烟
npm run bench:canary   # 1 题 × 4 模式（off / tier-2 / default / deep）档位递进对比
npm run bench:quick    # 3 领域前沿题 × 4 模式横向对比
npm run bench:full     # 全部 12 题 × 5 模式完整盲测矩阵（支持 -- --concurrency 12）
npm run bench:rsi      # 在 3 道隔离演化题上运行离线正则化编排演化
```

### 目录结构

```text
SuperMax/
├── src/
│   ├── client/        # 输入框流光胶囊、上方 2/4/8 软档位浮层、样式隔离与双语词典
│   ├── server/        # 宿主入口、状态投影、规划/提交工具、可执行校验器、快照回滚与评审调度
│   └── shared/        # 前后端共享档位常量与辅助函数
├── bench/             # 12 道盲测题库、3 道隔离演化题库、正则化演化引擎、观察插件与图表脚本
├── test/              # 单元测试与 Playwright / Headless 端到端校验脚本
├── docs/              # DSH 插件详情文档（DETAIL*.md）、交互动图与双语矢量图表（assets/）
├── locale/            # DSH 插件页中英双语展示元数据（en.json / zh.json）
├── scripts/           # 构建打包与全仓隐私扫描脚本
├── icon.svg           # 插件图标
├── AGENT.md           # 仓库开发与入库规范
└── cordis.patch.yml   # dsh 插件声明
```

---

## 许可证

本项目基于 [MIT License](LICENSE) 开源。
