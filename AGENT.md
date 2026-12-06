# AGENT.md — Repository & Development Guidelines

本文档定义 `dsh-supermax` 仓库的开发、文档与入库规范。所有贡献者与自动化编码智能体在修改代码、编写文档或提交变更前必须遵守以下约束。

---

## 1. 版本号规范

- 统一采用语义化版本（SemVer：`MAJOR.MINOR.PATCH`），当前初始基线版本为 `0.1.0`。
- 升级版本号时，必须同步更新以下文件并重新执行构建：
  - `package.json`
  - `bench/manifest.json`
  - `bench/observer/package.json`
- 禁止在代码注释、测试用例、配置文件、图表或提交说明中引入内部开发阶段代号、里程碑编号或临时试验后缀。

---

## 2. 严禁入库清单

以下内容在任何情况下均**不得提交至 Git 仓库**（含提交说明与历史记录）：

1. **开发计划与过程草稿**
   - 开发计划、任务拆解清单、设计草稿、阶段验收记录、临时验证脚本等中间文档。
   - 来自外部提示词的指令复述、内部审阅过程记录或临时调试说明。
2. **测试与运行原始产物**
   - 构建产物目录：`dist/`、`build/`、`coverage/`。
   - 评测输出与运行快照：`bench/results/`、`bench/.runs/`。
   - 会话日志、轨迹与截图：`*.jsonl`、`*.zstd`、`*.log`、`sessions/`、`traces/`、`shots/`、`scratch/`、`tmp/`。
3. **本地环境与隐私敏感信息**
   - 任何本机盘符目录路径、操作系统用户主目录路径或测试环境绝对路径。
   - 本机用户名、主机名、开发容器环境配置及私有网段 IP 地址。
   - API Key、访问令牌、私钥证书以及任何 `*.local` 本地配置文件（如 `.privacy-patterns.local`、`dsh.local.yml`）。

---

## 3. 文档与代码规范

- **表达清晰自然**：文档、图表与注释应直接说明功能、用法与技术机制；避免堆砌生造术语、过度保守的免责声明或脱离上下文的晦涩示例。
- **双语与图表同步**：功能或配置变更时同步维护 `README.md` 与 `README.en.md`；涉及架构或评测视图调整时修改 `bench/scripts/render-docs-charts.mjs` 并运行 `npm run bench:charts` 重新生成 `docs/assets/` 下的 SVG 资源。
- **架构边界**：
  - 服务端入口（`src/server/`）通过 `sessionProjections` 基于 `dsh` 标准会话事件折叠状态，不写入自定义会话事件类型，确保会话恢复（`resume`）与分叉（`fork`）兼容。
  - 客户端入口（`src/client/`）保持无额外第三方运行时依赖，样式统一使用 `smx_` 前缀隔离并兼容 `prefers-reduced-motion`。

---

## 4. 提交前必检流程

克隆仓库后，首先启用提交前隐私扫描钩子：

```sh
git config core.hooksPath .githooks
```

每次提交或推送前必须依次执行并通过以下检查：

```sh
npm run check          # 类型检查 + 单元测试 + 双端构建 + 全仓隐私扫描
npm run bench:selftest # 校验基准题库配置与本地 Python 判分脚本
git status --short     # 逐项核对暂存文件，确保无未预期产物混入
```
