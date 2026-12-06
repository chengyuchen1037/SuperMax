# SuperMax Quantitative Benchmark Suite (`bench/`)

`bench/` 是仓库内置的定量基准套件，用于在相同模型下对比不同编排模式的任务完成质量与会话树 Token 消耗。

---

## 目录结构

```text
bench/
├── manifest.json                 # 6 道题目、5 组对照模式与 4 档运行预设
├── observer/                     # 测试期观察插件 (@supermax/bench-observer)
├── patches/                      # 对照模式配置 (off / off-max / default / echo-6 / deep)
├── lib/
│   ├── tree-metrics.mjs          # 汇总主会话与评审子会话的完整 Token 用量
│   ├── scorer.mjs                # 调用各题 Python 判分器并计算每轮轨迹指标
│   ├── report.mjs                # 生成 Markdown 与 JSON 汇总报告
│   └── plot.mjs                  # 生成结果对比 SVG 图表 (chart.svg)
├── scripts/
│   ├── selftest.mjs              # 离线校验全部 6 道判分脚本的分值阶梯
│   ├── render-docs-charts.mjs    # 生成 docs/assets/ 下的文档图表
│   └── run-bench.mjs             # 评测运行入口
└── tasks/                        # 3 类 × 2 题 = 6 道测试题
    ├── ro-01-canary-sched/       # 微服务灰度排期与交叉对账
    ├── ro-02-tariff-ledger/      # 多区域云账单阶梯计费与配额调优
    ├── ct-01-incident-brief/     # 12 句多约束英文事故简报
    ├── ct-02-bilingual-grid/     # 定长对仗中文架构决策表与字频统计
    ├── sc-01-cron-window/        # 扩展 Cron 语法与夏令时时间推算模块
    └── sc-02-reactive-dag/       # 支持惰性求值与事务回滚的公式计算引擎
```

---

## 使用方法

### 1. 本地自检

校验全部 6 道 Python 判分脚本与配置文件完整性：

```sh
npm run bench:selftest
```

预览运行计划与预计 Token 用量：

```sh
node bench/scripts/run-bench.mjs --preset canary --dry-run
```

### 2. 环境准备与运行

在测试环境的 `dsh` 中挂载主插件与测试观察插件后即可按档位执行：

```sh
npm run build
dsh plugin add .
dsh plugin add ./bench/observer

npm run bench:smoke    # 1 题 × 2 模式 (off / default)
npm run bench:canary   # 1 题 × 3 模式 (off / default / deep)
npm run bench:quick    # 3 类各 1 题 × 3 模式
npm run bench:full     # 全部 6 题 × 5 模式 × 3 次重复
```

常用可选参数：

```sh
# 指定题目子集、模式或重复次数
node bench/scripts/run-bench.mjs --tasks sc-01-cron-window,ro-01-canary-sched --modes off,default,deep --repeats 2

# 断点续跑未完成的评测目录
node bench/scripts/run-bench.mjs --preset full --resume bench/results/<run-dir>

# 对已有结果目录重新打分并生成 report.md 与 chart.svg
node bench/scripts/run-bench.mjs --rescore bench/results/<run-dir>
```

---

## 输出指标说明

每次运行在 `bench/results/<timestamp>-<preset>/` 下生成 `summary.json`、`report.md` 与 `chart.svg`：

- **`Score` / `Strict Pass`**：本地确定性判分总分（`0–100`）与全部硬性条件零违例通过率。
- **`Full-Tree I/O Tokens`**：主会话与所有独立评审子会话的非缓存输入输出 Token 总和。
- **`η`（pts / 10K eq-tok）**：每增加 1 万等价 Token 带来的平均外部得分提升。
- **`ERR`（Echo Regression Rate）**：相邻两轮提交间外部得分出现下降的比例。
- **`RCE` / `FAR`**：内部评审打分与外部脚本真实得分的平均偏差，以及硬性条件未全过却被放行的比例。
