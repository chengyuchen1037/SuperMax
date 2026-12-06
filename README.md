![SuperMax — DeepSeek Harness 多轮审阅交付插件](docs/assets/hero-banner.svg)

<div align="center">

[![version](https://img.shields.io/badge/version-0.1.0-D97757?style=flat-square)](package.json)
[![dsh](https://img.shields.io/badge/dsh-%3E%3D0.2.2--rc.5-B85C3E?style=flat-square)](https://github.com/deepseek-ai/deepseek-harness)
[![Node](https://img.shields.io/badge/node-%3E%3D24.9.0-2E6F65?style=flat-square)](https://nodejs.org)
[![License: MIT](https://img.shields.io/badge/license-MIT-57524C?style=flat-square)](LICENSE)

**简体中文** · [English](README.en.md)

[核心能力](#为什么使用-supermax) · [工作流程](#工作流程) · [基准评测](#基准评测) · [快速开始](#快速开始) · [配置说明](#配置说明) · [开发指南](#开发指南)

</div>

---

**SuperMax (`dsh-supermax`)** 是面向 [DeepSeek Harness (`dsh`)](https://github.com/deepseek-ai/deepseek-harness) 的深度交付插件。开启输入框左下角的 **SuperMax** 按钮后，插件会自动将当前模型切换至最高思考档位，按「**制定验收标准 → 多轮实现自查 → 独立同模型子智能体审阅修正**」的闭环运行（默认至少完成 4 轮审阅），在全部验收项通过后再向用户输出最终结果。

---

## 为什么使用 SuperMax

常规单轮对话更追求响应速度，面对复杂编码、图表绘制或长链路分析时容易在初稿阶段匆忙收尾。SuperMax 将单轮直出升级为多轮审阅闭环：

| 常见问题 | 常规单轮模式 | 开启 SuperMax 后 |
|---|---|---|
| **首版草稿漏细节** | 给出第一版结果即结束，容易遗漏边界条件、计算核对或排版细节 | 先通过 `supermax_plan` 拆解步骤、设定评分维度与具体验收项，执行过程不再偏离目标 |
| **同上下文自查盲区** | 在同一对话上下文内自我检查，容易顺着原有思路忽略错误 | 每轮 `supermax_submit` 启动全新上下文的同模型子智能体独立检查工作区文件，给出具体修改项 |
| **做一半停下等确认** | 多步任务常在第一步后追问“是否继续”，打断自动化执行 | 未通过验收前自动在当前回合内续推；遇到确实需要用户拍板的分歧时通过提问工具交互 |
| **长任务衔接体验** | 多轮推进容易与 `/goal` 目标状态脱节 | 与 `dsh` 原生多智能体及 `/goal` 模式协同工作，当前轮验收通过后再推进目标完成状态 |

---

## 工作流程

![SuperMax 客户端输入栏开关对比（未开启 vs 开启流光态）](docs/assets/composer-toggle-demo.webp)

![SuperMax 工作流程与组件协作](docs/assets/architecture-flow.svg)

- **流光胶囊开关与简洁状态提示**：挂载于 Web 与 Desktop 输入栏左侧（`conversation.input.left`）。未开启时提示 `注意：开启将极大增加token消耗`；开启后呈现内圈磨砂横向流动效果，并在右侧显示当前轮次（`Echo 0`、`Echo 1`…），支持系统减少动态效果（`prefers-reduced-motion`）设置。
- **最高推理档位自动切换与恢复**：动态读取当前模型支持的推理档位并切换至最高档；中途切换模型时自动保持最高档，关闭 SuperMax 后恢复原有档位设置。
- **任务分级与弹性轮数**：编码、绘图、写作、调试、数据分析及信息核实任务默认至少完成 `4` 轮独立审阅（`minEchoes = 4`），在 `8` 轮（`softMaxEchoes = 8`）处提示评估边际收益，不设硬性截断。
- **跨刷新与恢复持久保存**：开关状态与当前轮次进度随 `dsh` 标准会话记录自动保存，刷新页面、恢复历史会话（`resume`）或分叉会话（`fork`）后保持一致。

---

## 基准评测

仓库内置 [`bench/`](bench/README.md) 定量基准套件，包含规则计算、受限写作与代码实现三大类共 6 道测试题，通过本地 Python 脚本自动判分，用于在相同模型下对比「未开启（`off`）→ 默认 4 轮（`default`）→ 深度 6 轮（`deep`）」的完成质量与会话树 Token 消耗：

![内置定量基准套件](docs/assets/benchmark-suite.svg)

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

### 2. 开启与使用

| 使用场景 | 操作方式 |
|---|---|
| **Web / Desktop 客户端** | 点击输入框左下方的 **SuperMax** 按钮切换开关 |
| **斜杠命令** | 在对话框输入 `/supermax on`、`/supermax off` 或 `/supermax status` |
| **Headless / CI 模式** | 在 `cordis.patch.yml` 或 `--patch` 配置文件中设置 `defaultOn: true` |

---

## 配置说明

可在 `cordis.patch.yml` 的 `id: supermax` 下调整以下配置项：

| 配置项 | 类型 | 默认值 | 说明 |
|---|---|---:|---|
| `defaultOn` | `boolean` | `false` | 新建会话时是否默认开启 SuperMax |
| `tokenMultiplier` | `integer` | `4` | 预计最低 Token 消耗倍数参考值 |
| `minEchoes` | `integer` | `4` | 任务放行前必须完成的最少独立审阅轮数 |
| `softMaxEchoes` | `integer` | `8` | 软建议轮数阈值（需大于等于 `minEchoes`） |
| `passScore` | `number` | `8` | 放行所需的最低综合得分（范围 `(0, 10]`） |
| `maxConsecutiveEmptySteers` | `integer` | `6` | 连续无工具调用空转时的安全退出上限 |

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
npm run check          # 类型检查 + 单元测试 + 构建 + 隐私扫描
npm run bench:selftest # 校验 6 道基准题判分脚本
npm run bench:charts   # 重新生成 docs/assets/ 下的双语 SVG 图表

# 运行定量基准（追加 -- --dry-run 可先预览运行计划）
npm run bench:smoke    # 1 题 × 2 模式快速冒烟
npm run bench:canary   # 1 题 × 3 模式（off / default / deep）对比
npm run bench:quick    # 3 类各 1 题 × 3 模式对比
npm run bench:full     # 全部 6 题 × 5 模式 × 3 次重复完整评测
```

### 目录结构

```text
SuperMax/
├── src/
│   ├── client/        # 输入框开关组件、流体磨砂样式与中英双语词典
│   ├── server/        # 宿主插件入口、状态折叠、规划/提交工具与评审子智能体调度
│   └── shared/        # 前后端共享常量
├── bench/             # 定量评测题库、快照观察插件与报告绘图脚本
├── test/              # 单元测试与端到端校验脚本
├── docs/              # DSH 插件详情文档（DETAIL*.md）与双语矢量图表（assets/）
├── locale/            # DSH 插件页中英双语展示元数据（en.json / zh.json）
├── scripts/           # 构建与隐私扫描脚本
├── icon.svg           # 插件图标
├── AGENT.md           # 仓库开发与入库规范
└── cordis.patch.yml   # dsh 插件声明
```

---

## 许可证

本项目基于 [MIT License](LICENSE) 开源。
