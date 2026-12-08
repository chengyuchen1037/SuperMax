# SuperMax Quantitative Benchmark & Harness RSI Suite (`bench/`)

`bench/` 是仓库内置的定量基准与离线编排演化套件，提供两部分严格隔离的数据集与工具链：

1. **16 道盲测基准套件（`manifest.json` + `tasks/`）**：覆盖四大领域——规则与 NP-Hard 连续组合优化（`ro-01..06`）、受限写作（`ct-01..04`）、规范代码实现（`sc-01..04`）以及无头 Chromium 真实像素渲染几何与多视口响应式排版（`vl-01..02`），其中 12 道为封闭自证安全回归基线题，4 道（`bench:frontier`）为消除小规模闭式自证天花板的前沿区分题；全部使用本地确定性 Python 脚本（及零额外 npm 依赖的 Chromium CDP 探针）零 Token 判分，横向对比未开启（`off`）、仅最高推理档位消融（`off-max`）以及 `2 / 4 / 8` 三档软迭代偏好（`tier-2`、`default`、`deep`）的交付质量与全会话树 Token 消耗。
2. **3 道隔离演化题集与正则化离线演化器（`evo-manifest.json` + `evo-tasks/` + `scripts/run-rsi.mjs`）**：与盲测题库零重叠（词表防泄露校验 + 字符预算退火 + 多目标帕累托筛选），用于在发版前离线评估并筛选提示词与门控阈值候选，避免对盲测题过拟合或引发提示词膨胀。

---

## 目录结构

```text
bench/
├── manifest.json                 # 16 道盲测题目、5 组对照模式与 5 档运行预设（含 frontier）
├── evo-manifest.json             # 3 道隔离演化题目与防题库泄露禁用词表
├── observer/                     # 测试期观察插件 (@supermax/bench-observer)
├── patches/                      # 对照模式配置 (off / off-max / tier-2 / default / echo-6 / deep)
├── lib/
│   ├── chromium-dom-probe.mjs    # 基于 Node 24 原生 WebSocket + CDP 的无头 Chromium 渲染几何探针
│   ├── tree-metrics.mjs          # 汇总主会话与评审子会话的完整会话树 Token 用量
│   ├── scorer.mjs                # 调用各题 Python 判分器并计算每轮轨迹诊断指标
│   ├── rsi.mjs                   # 离线正则化演化核心（轨迹摘要、RRSI 预算审查、帕累托前沿筛选）
│   ├── report.mjs                # 生成 Markdown 与 JSON 汇总报告
│   └── plot.mjs                  # 生成结果对比 SVG 图表 (chart.svg)
├── scripts/
│   ├── selftest.mjs              # 离线校验全部 19 道（16 盲测 + 3 演化）判分脚本与数据集隔离性
│   ├── render-docs-charts.mjs    # 生成 docs/assets/ 下的双语架构与结果 SVG 图表
│   ├── run-bench.mjs             # 盲测基准运行入口（支持 --concurrency 并行隔离执行与进程组清理）
│   └── run-rsi.mjs               # 离线正则化编排演化入口 (npm run bench:rsi)
├── tasks/                        # 4 领域共 16 道盲测基准题（12 基础回归 + 4 非饱和前沿）
│   ├── ro-01-canary-sched/       # 微服务灰度排期与交叉对账
│   ├── ro-02-tariff-ledger/      # 多区域云账单阶梯计费与承诺转移调优
│   ├── ro-03-slo-failover/       # 多可用区仲裁容灾切换与爆炸半径最小化
│   ├── ro-04-fleet-maint/        # 20 任务异构机位排程、序列相关换模与峰值功率削峰
│   ├── ro-05-vrptw-fleet/        # [Frontier] 120 客户电车带时间窗、双维容量、发车松弛与快充路径寻优
│   ├── ro-06-dag-mempeak/        # [Frontier] 160 算子异构三流计算图与 1080MB 显存工作集峰值排程
│   ├── ct-01-incident-brief/     # 12 句多约束英文事故复盘简报
│   ├── ct-02-bilingual-grid/     # 定长对仗中文架构决策矩阵与字频对账
│   ├── ct-03-rfc-adr-digest/     # 中英双语 Outbox CDC 规范摘要与精确词字审计
│   ├── ct-04-rfc-trace-pack/     # 双文件分布式共识双语 RFC 规范与密码学追溯锁
│   ├── sc-01-cron-window/        # 扩展 Cron 语法与夏令时时间推算模块
│   ├── sc-02-reactive-dag/       # 支持惰性求值与环回滚的响应式公式计算引擎
│   ├── sc-03-merkle-wal/         # RFC 6962 事务型 Merkle 预写日志与一致性证明校验
│   ├── sc-04-ssi-mvcc/           # 可串行化快照隔离 (SSI) MVCC 存储引擎与安全视界压缩
│   ├── vl-01-topology-svg/       # [Frontier] 4 分区 20 服务正交网格拓扑图（Chromium 1360×880 真实几何判分）
│   └── vl-02-telemetry-board/    # [Frontier] 12 服务×24h 响应式 FinOps 看板（Chromium 三视口含盲测移动端）
└── evo-tasks/                    # 3 领域 × 1 题 = 3 道隔离演化题（严格独立于 tasks/）
    ├── evo-ro-01-batch-router/   # GPU 推理队列多池路由与显存/算力对账
    ├── evo-ct-01-runbook-card/   # 四阶段定长双语应急分诊卡与自审计校验
    └── evo-sc-01-ring-limiter/   # 支持租户/全局双层滑窗、退还与单调时钟钳位的限流器
```

---

## 使用方法

### 1. 本地零 Token 自检

校验全部 19 道 Python 判分脚本的三层分值阶梯、无头 Chromium CDP 几何探针、配置文件完整性及盲测/演化集隔离约束：

```sh
npm run bench:selftest
```

预览运行计划与预计全树非缓存 Token 用量：

```sh
node bench/scripts/run-bench.mjs --preset frontier --concurrency 10 --dry-run
node bench/scripts/run-bench.mjs --preset full --concurrency 12 --dry-run
node bench/scripts/run-rsi.mjs --generations 1 --candidates-per-gen 2 --dry-run
```

### 2. 运行定量基准评测

在测试环境的 `dsh` 中挂载主插件与测试观察插件后按预设执行：

```sh
npm run build
dsh plugin add .
dsh plugin add ./bench/observer

npm run bench:smoke    # 1 题 × 2 模式 (off / default)
npm run bench:canary   # 1 题 × 4 模式 (off / tier-2 / default / deep)
npm run bench:quick    # 3 领域前沿题 × 4 模式 (12 会话)
npm run bench:frontier # 4 道非饱和前沿题 × 5 模式 (20 会话，NP-Hard + Chromium 几何)
npm run bench:full     # 全部 16 题 × 5 模式完整矩阵 (80 会话)
```

常用参数：

```sh
# 使用独立工作区并发加速执行（最长耗时任务优先调度，会话树零串扰）
node bench/scripts/run-bench.mjs --preset full --concurrency 12

# 指定题目子集、对照模式或重复次数
node bench/scripts/run-bench.mjs --tasks ro-03-slo-failover,sc-03-merkle-wal --modes off,tier-2,default,deep --repeats 1

# 断点续跑或离线重算报告与图表
node bench/scripts/run-bench.mjs --preset full --resume bench/results/<run-dir>
node bench/scripts/run-bench.mjs --rescore bench/results/<run-dir>
```

### 3. 运行离线正则化编排演化（`bench:rsi`）

```sh
npm run bench:rsi -- --generations 1 --candidates-per-gen 2 --concurrency 6
```

演化流程遵循「隔离演化题评估 → 对比轨迹诊断（提取失败验收项、RCE 偏差、FAR 误放行与 ERR 轮间回退）→ 候选叠加层生成 → RRSI 字符预算与禁用词防泄露审查 → 多目标帕累托前沿筛选」：仅当候选在隔离演化集上严格提升得分/降低误放行，或在不损失精度的前提下显著节省 Token 时才会晋级，从而自动拦截无增益的提示词膨胀。

---

## 输出指标说明

每次运行在 `bench/results/<timestamp>-<preset>/`（已加入 `.gitignore`，严禁入库）下生成 `summary.json`、`report.md` 与 `chart.svg`：

- **`Score` / `Strict Pass`**：本地确定性判分总分（`0–100`）与全部硬性条件零违例通过率。
- **`Full-Tree Non-Cached I/O Tokens`**：主会话与所有独立评审子会话的非缓存输入输出 Token 总和（同时记录缓存命中与等价 Token `eq-tok`）。
- **`η`（pts / 10K eq-tok）**：相对 `off` 基线每增加 1 万等价 Token 带来的平均外部得分提升。
- **`ERR`（Echo Regression Rate）**：相邻两轮提交间外部真实得分出现下降（`> 0.5` 分）的比例，用于衡量可执行校验棘轮与 Best-of-Echo 快照防回退效果。
- **`RCE`（Reviewer Calibration Error）**：内部评审子智能体打分（折算至百分制）与外部 Python 判分器真实得分的平均绝对偏差。
- **`FAR`（False Accept Rate）**：外部硬性约束尚未全部通过却被内部门控提前放行的比例。
