![SuperMax — Multi-Round Review & Dual-Loop Harness RSI Plugin for DeepSeek Harness](docs/assets/hero-banner.en.svg)

<div align="center">

[![version](https://img.shields.io/badge/version-0.2.1-D97757?style=flat-square)](package.json)
[![Architecture: Harness RSI](https://img.shields.io/badge/architecture-Harness_RSI-C96442?style=flat-square)](#research-lineage--references)
[![dsh](https://img.shields.io/badge/dsh-%3E%3D0.2.2--rc.5-B85C3E?style=flat-square)](https://github.com/deepseek-ai/deepseek-harness)
[![Node](https://img.shields.io/badge/node-%3E%3D24.9.0-2E6F65?style=flat-square)](https://nodejs.org)
[![License: MIT](https://img.shields.io/badge/license-MIT-57524C?style=flat-square)](LICENSE)

[简体中文](README.md) · **English**

[Why SuperMax](#why-supermax) · [Dual-Loop Architecture](#dual-loop-architecture--workflow) · [Benchmark & Empirical Results](#benchmark-suite--empirical-results) · [Research Lineage & References](#research-lineage--references) · [Quick Start](#quick-start) · [Configuration](#configuration) · [Development](#development)

</div>

---

**SuperMax (`dsh-supermax`)** is a **dual-loop Harness RSI (Recursive Self-Improvement) and multi-round verification plugin** for [DeepSeek Harness (`dsh`)](https://github.com/deepseek-ai/deepseek-harness). Clicking the **SuperMax** pill in the bottom-left composer activates maximum reasoning effort, pops up an upward **`2 / 4 / 8` soft iteration preference selector** directly above the button, and runs a structured **Upfront Acceptance Contract → Deliverable + Monotonic Verifier Ratchet → Best-of-Echo Snapshot Guard & Clean-Context Subagent Review** loop before delivering the final response.

SuperMax unifies two complementary **Harness Recursive Self-Improvement (Harness RSI)** paradigms while keeping zero cross-session persistent memory so every conversation starts clean and reproducible:

1. **Online Intra-Task Micro-Recursion**: Across Echoes within a single task, the agent co-evolves both its deliverable and a deterministic executable check (`verifier_command` add-only ratchet), backed by ephemeral **Best-of-Echo workspace snapshots** for instant rollback on late regressions and **verified deterministic saturation** to avoid wasted rounds once quality plateaus.
2. **Offline Regularized Harness RSI**: At development/release time, [`npm run bench:rsi`](bench/README.md) inspects full execution trajectories over a strictly benchmark-disjoint evolution set (`bench/evo-tasks/`), screening proposed prompt/threshold overlays through annealed character budgets, anti-leakage token checks, and multi-objective quality-vs-token Pareto selection—adding zero runtime latency.

---

## Why SuperMax

Standard single-turn chat optimizes for fast first-draft answers, which can leave edge-case bugs, coupled-constraint drift, or mid-loop regressions in complex tasks. SuperMax pairs independent multi-round critique with deterministic verification guardrails:

| Common Failure Mode | Ordinary Single-Turn (`OFF`) | With SuperMax (`2 / 4 / 8` Soft Tiers) |
|---|---|---|
| **Unverified first drafts** | Ships the first plausible draft immediately, often missing subtle edge cases or layout polish | Calls `supermax_plan` upfront to lock decomposition steps, weighted rubrics, and falsifiable acceptance tests |
| **Same-context blind spots** | Self-checking inside the same context tends to replicate the author's original assumptions | Every `supermax_submit` executes `verifier_command` first, then spawns a clean-context Reviewer Subagent on the same model to audit both the artifact and `verifier_gaps` |
| **Late-round regressions** | Fixing one detail in round 3 can accidentally break an invariant that passed in round 2 | **Monotonic Verifier Ratchet** accumulates assertions add-only across echoes while archiving Best-of-Echo snapshots in OS temp storage (`restore_best_snapshot`) |
| **Rigid fixed-iteration waste** | Hard-coded round counts overspend tokens on clean tasks or stop too early on subtle ones | Upward **`2 / 4 / 8` soft preference pill** adapts depth and converges early via verified deterministic saturation once two consecutive verified echoes pass with zero defects (`>= 9.3/10`) |
| **Mid-task stops & `/goal` drift** | Multi-step runs often stop after Step 1 asking *"Should I proceed?"* in prose | Intercepts premature stops automatically within the turn and coordinates cleanly with `/goal`, gating goal completion on round acceptance |

---

## Dual-Loop Architecture & Workflow

![SuperMax Composer Toggle & Upward 2 / 4 / 8 Soft Tier Popover Demo](docs/assets/composer-toggle-demo.en.webp)

![SuperMax Dual-Loop Harness RSI & Execution Workflow](docs/assets/architecture-flow.en.svg)

- **Frosted Flowing Toggle & Upward `2 / 4 / 8` Tier Popover**: Mounts into `conversation.input.left` on Web and Desktop. Clicking **SuperMax** turns it ON and opens the floating `2 / 4 / 8` soft iteration selector strictly above the button (`4` selected by default; dismisses on outside click or `Escape`, and re-opens anytime by hovering the button or clicking the `Echo X · ~T` counter), respecting `prefers-reduced-motion`.
- **Automatic Top Reasoning Effort & Restore**: Dynamically selects the highest reasoning tier supported by the active model adapter (e.g. `Max`), preserves it across mid-session model switches, and restores the prior setting when turned OFF.
- **Executable Verifier Ratchet & Ephemeral Snapshot Safety**: `supermax_submit` runs optional non-destructive `verifier_command` checks in the workspace before spawning the Reviewer Subagent; Best-of-Echo snapshots live strictly under the OS temp directory and are cleaned up automatically at turn end, leaving zero untracked files in the workspace.
- **Durable Event-Projected State**: Toggle state, selected `2 / 4 / 8` preference, and Echo trajectory are folded from standard `dsh` events via `sessionProjections`, surviving page reloads, session `resume`, and `fork`.

---

## Benchmark Suite & Empirical Results

The [`bench/`](bench/README.md) directory ships **15 deterministic 0-token Python-scored tasks**—**12 held-out benchmark tasks** across rule optimization (`ro-01..04`), constrained writing (`ct-01..04`), and specification coding (`sc-01..04`), plus **3 strictly disjoint evolution tasks** (`evo-*`):

![Quantitative Benchmark & Disjoint RSI Suite](docs/assets/benchmark-suite.en.svg)

### Full Sandbox Empirical Verification

Evaluated inside an isolated Linux virtualization sandbox running `@deepseek-ai/dsh` with `DeepSeek-V4.1-Flash` across **69 live multi-agent session trees** (`60` held-out sessions spanning all `12 tasks × 5 modes` + `9` disjoint evolution sessions across `3 candidates × 3 evo-tasks`, totaling **10.48M** non-cached full-tree I/O tokens and **159.07M** total tokens including KV-cache reads) alongside **21/21 Playwright Chromium E2E UI checks**:

![Sandbox Empirical Verification: Soft-Tier Token Scaling & Regularized RSI Gate](docs/assets/benchmark-results.en.svg)

| Mode | Soft Tier Preference | External Score (`0–100`) | Strict Pass (`SPR`) | Avg Executed Echoes | Full-Tree Non-Cached I/O Tokens | vs `OFF` (`ρ`) | False Accept (`FAR`) | Echo Regression (`ERR`) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| `off` | OFF (Default Effort) | **100.00** ± 0.00 | 100% | 0.0 | 53,992 | 1.00× | — | — |
| `off-max` | OFF (`effort: max` only) | **100.00** ± 0.00 | 100% | 0.0 | 52,118 | 0.97× | — | — |
| `tier-2` | **Tier 2** (`~2` echoes) | **100.00** ± 0.00 | 100% | 1.1 | 152,517 | **2.82×** | **0.0%** | **0.0%** |
| `default` | **Tier 4** (`~4` echoes, default) | **100.00** ± 0.00 | 100% | 1.9 | 216,160 | **4.00×** | **0.0%** | **0.0%** |
| `deep` | **Tier 8** (`~8` echoes, strict) | **100.00** ± 0.00 | 100% | 3.9 | 327,113 | **6.06×** | **0.0%** | **0.0%** |

**Key Empirical Findings & Scope Boundaries**:

1. **Zero False Accepts & Zero Regressions**: Across all multi-echo sessions, pairing host `verifier_command` execution with independent clean-context review achieved **`FAR = 0.0%`** and **`ERR = 0.0%`**.
2. **Predictable Soft-Tier Cost Scaling**: The `2 / 4 / 8` soft preferences scaled full-tree non-cached I/O tokens by **`2.82× / 4.00× / 6.06×`** relative to `OFF`, with verified deterministic saturation moderating Tier 8 well below an uncurbed 8× cost.
3. **Offline Anti-Bloat Regularization & Trajectory Diagnosis**: On the disjoint evolution suite, two LLM-proposed `+647` / `+650`-character overlays achieved `100.00` external score but inflated parent non-cached I/O tokens by **`+83.9%` to `+98.6%`** and raised `RCE` (`0.00 → 0.90–1.00`); the GEPA Pareto gate cleanly rejected both bloated candidates. Conversely, inspecting full multi-frame `zstd` session logs exposed a `600`-character truncation on Reviewer task snippets; expanding Reviewer task context to `8,000` characters reduced Reviewer token share on `ct-04-rfc-trace-pack` from **`67.0%` down to `30.2%–40.6%`**.
4. **Ceiling Effect & Practical Scope**: On self-contained tasks whose constraints can be exhaustively checked by an in-turn `bash` script, `DeepSeek-V4.1-Flash` inside `dsh` autonomously runs 14–40 shell verification steps even in `off` mode, reaching ceiling on closed-form benchmarks. SuperMax's independent multi-echo review provides its strongest leverage on **open-ended deliverables without a trivial self-oracle**—cross-file refactoring, visual UI/chart layout auditing, long-form technical synthesis, preventing premature mid-turn stops, and multi-round `/goal` execution.

---

## Research Lineage & References

SuperMax synthesizes design principles from recent literature and open-source systems on **Agent Harness Optimization** and **Recursive Self-Improvement (RSI)**:

1. **Meta-Harness: End-to-End Optimization of Model Harnesses** — *Yoonho Lee, Roshen Nair, Qizheng Zhang, Kangwook Lee, Omar Khattab, Chelsea Finn* (`arXiv:2603.28052`, 2026). Demonstrates that harness optimizers should inspect full execution traces rather than scalar scores alone; informs `bench/lib/tree-metrics.mjs` and contrastive trajectory diagnostics in `bench/lib/rsi.mjs`.
2. **Regularized Recursive Self-Improvement of Agent Harnesses (RRSI)** — *Xia et al.* (`arXiv:2609.24972`, 2026). Identifies benchmark leakage and unbounded prompt bloat as primary failure modes of unregularized RSI; motivates our annealed character budgets (`<= 2000` chars), forbidden-token leakage critic, and conciseness regularization.
3. **ModularRSI: Preventing Overfitting in Agentic Harness Evolution** — *Wu et al.* (`arXiv:2609.14857`, 2026). Establishes strict separation between evolution tasks and held-out evaluation tasks; enforced programmatically between `bench/evo-tasks/` and `bench/tasks/` in `bench:selftest`.
4. **AutoHarness: Synthesizing Verifiers and Guardrails for LLM Agents** — *Lou et al.* (`arXiv:2603.03329`, 2026) & **Self-Evolving Agent Harness** (`arXiv:2610.18813`, 2026). Inspire runtime synthesis of deterministic code guardrails via `verifier_command` (`src/server/verifier.ts`).
5. **Harness²: Co-Evolving Orchestration and Verification** — *Xu, Lee, Pfister et al.* (`arXiv:2610.14224`, 2026). Motivates co-evolving the deliverable alongside its verification suite by having the Reviewer audit `verifier_gaps` to tighten assertions monotonically across echoes.
6. **Darwin Gödel Machine (DGM)** — *Jenny Zhang, Shengran Hu, Cong Lu, Robert Lange, Jeff Clune* (`arXiv:2505.22954`, 2025) & **Live-SWE-agent** (*Xia et al.*, 2025). Inform online intra-task verification synthesis and empirical Best-of-Echo checkpoint rollback (`src/server/snapshots.ts`).
7. **GEPA: Reflective Prompt Evolution** — *Lakshya A. Agrawal, Omar Khattab et al.* (`gepa-ai/gepa`, 2025). Informs quality-vs-token multi-objective Pareto frontier selection during offline harness evolution.

---

## Quick Start

### Prerequisites

- Node.js `>= 24.9.0`
- `@deepseek-ai/dsh` `>= 0.2.2-rc.5 < 0.3.0`

### 1. Install

#### Option 1: Install from npm (Recommended)

- **DSH Desktop**: Open **Plugins → Add plugin** in the sidebar, enter `dsh-supermax`, and enable it.
- **DSH Web / CLI Profile**:

```sh
# Install into a target dsh profile (e.g. web)
dsh plugin --profile web add dsh-supermax
```

> Note: `dsh plugin --profile web` installs into the `web` profile only and does not appear in DSH Desktop. On Desktop, install via **Plugins → Add plugin** inside the app.

#### Option 2: Build & Install from Source (Development)

```sh
git clone https://github.com/chengyuchen1037/SuperMax.git
cd SuperMax
npm install && npm run build

# Link into a target dsh profile (e.g. web)
dsh plugin --profile web add .
```

To remove the plugin, uninstall it from the Plugins page or run:

```sh
dsh plugin --profile web remove dsh-supermax
```

### 2. Activating SuperMax & Selecting Tiers

| Surface | Action |
|---|---|
| **Web / Desktop UI** | Click the **SuperMax** pill in the bottom-left composer toolbar, then pick **`2`**, **`4`**, or **`8`** in the floating popover above the button (hover the button or click the `Echo` hint anytime to reopen) |
| **Slash Command** | Run `/supermax on`, `/supermax off`, `/supermax 2`, `/supermax 4`, `/supermax 8`, or `/supermax status` |
| **Headless / CI** | Set `defaultOn: true` and `minEchoes: 2 \| 4 \| 8` under `id: supermax` in `cordis.patch.yml` or `--patch` |

---

## Configuration

Configure options under `id: supermax` in `cordis.patch.yml`:

| Option | Type | Default | Description |
|---|---|---:|---|
| `defaultOn` | `boolean` | `false` | Enable SuperMax automatically on new top-level sessions |
| `tokenMultiplier` | `integer` | `4` | Reference full-tree token multiplier for default tier |
| `minEchoes` | `integer` | `4` | Default soft iteration count preference (`2`, `4`, or `8` recommended) |
| `softMaxEchoes` | `integer` | `8` | Soft upper iteration prompt threshold (`>= minEchoes`) |
| `passScore` | `number` | `8` | Minimum weighted score in `(0, 10]` required to pass |
| `maxConsecutiveEmptySteers` | `integer` | `6` | Safety limit for consecutive zero-tool turns |
| `policyGuidance` | `string` | `""` | Optional offline-evolved policy guidance overlay (`<= 2000` chars RRSI budget) |
| `reviewerGuidance` | `string` | `""` | Optional offline-evolved reviewer calibration overlay (`<= 2000` chars RRSI budget) |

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

## Development

Enable the pre-commit privacy hook after cloning (see [AGENT.md](AGENT.md)):

```sh
git config core.hooksPath .githooks
```

Common commands:

```sh
npm run check          # Typecheck + 38 unit tests + server/client build + privacy scan
npm run bench:selftest # Verify all 15 (12 held-out + 3 disjoint evo) Python scorers & disjointness
npm run bench:charts   # Regenerate all 8 bilingual SVG figures in docs/assets/

# Run tiered benchmarks & offline RSI (append -- --dry-run to preview execution plans)
npm run bench:smoke    # 1 task × 2 modes (off vs default)
npm run bench:canary   # 1 task × 4 modes (off / tier-2 / default / deep)
npm run bench:quick    # 3 frontier domain tasks × 4 modes
npm run bench:full     # All 12 held-out tasks × 5 modes (supports -- --concurrency 12)
npm run bench:rsi      # Offline Regularized Harness RSI over 3 disjoint evolution tasks
```

### Repository Structure

```text
SuperMax/
├── src/
│   ├── client/        # Frosted liquid pill, upward 2/4/8 tier popover, scoped styles & i18n
│   ├── server/        # Host entry, event projection, plan/submit tools, verifier, snapshots & reviewer
│   └── shared/        # Shared tier constants & helpers
├── bench/             # 12 held-out tasks, 3 disjoint evo tasks, regularized RSI engine & SVG plots
├── test/              # Unit tests & Playwright / headless E2E verification scripts
├── docs/              # DSH plugin detail docs (DETAIL*.md), animated WebP demos & SVG figures
├── locale/            # Bilingual display metadata for DSH Plugins UI (en.json / zh.json)
├── scripts/           # Dual-target bundler & full-tree privacy scanner
├── icon.svg           # Plugin icon
├── AGENT.md           # Development & repository guidelines
└── cordis.patch.yml   # dsh bundle patch manifest
```

---

## License

Released under the [MIT License](LICENSE).
