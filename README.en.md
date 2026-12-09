![SuperMax — Multi-Round Review & Dual-Loop Harness RSI Plugin for DeepSeek Harness](docs/assets/hero-banner.en.svg)

<div align="center">

[![version](https://img.shields.io/badge/version-0.2.1-D97757?style=flat-square)](package.json)
[![Architecture: Harness RSI](https://img.shields.io/badge/architecture-Harness_RSI-C96442?style=flat-square)](#research-lineage--references)
[![dsh](https://img.shields.io/badge/dsh-%3E%3D0.2.2--rc.5-B85C3E?style=flat-square)](https://github.com/deepseek-ai/deepseek-harness)
[![Node](https://img.shields.io/badge/node-%3E%3D24.9.0-2E6F65?style=flat-square)](https://nodejs.org)
[![License: MIT](https://img.shields.io/badge/license-MIT-57524C?style=flat-square)](LICENSE)

[简体中文](README.md) · **English**

[Why SuperMax](#why-supermax) · [Dual-Loop Architecture](#dual-loop-architecture--workflow) · [Visual Showcase](#visual-showcase-procedural-threejs-mascot-on-bicycle) · [Benchmark & Empirical Results](#benchmark-suite--empirical-results) · [Research Lineage & References](#research-lineage--references) · [Quick Start](#quick-start) · [Configuration](#configuration) · [Development](#development)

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

## Visual Showcase: Procedural Three.js Mascot-on-Bicycle

Inspired by the classic *"Pelican riding a bicycle"* visual benchmark, we tested `dsh` (`DeepSeek-V4.1-Flash`) inside an isolated Linux virtualization sandbox using the same chibi blue whale-maid mascot reference ([`showcase/reference.jpg`](showcase/reference.jpg)) and an identical prompt requiring a **100% procedural Three.js** interactive 3D riding scene—strictly forbidding SVG, 2D Canvas, external 3D models, and pre-rendered animations—across **`OFF` / `Tier 2` / `Tier 4` / `Tier 8`** with zero manual post-edits:

![SuperMax 4-Tier Procedural Three.js Mascot-on-Bicycle Animated Showcase](docs/assets/mascot-bicycle-showcase.en.webp)

> **Interactive 3D Comparison**: All four **unmodified offline single-file HTMLs** and an interactive comparison studio live under [`showcase/`](showcase/)—open [`showcase/index.html`](showcase/index.html) locally in any modern browser to orbit each live WebGL scene, compare two tiers side by side, or browse the high-resolution static comparison grid ([`docs/assets/mascot-bicycle-grid.en.webp`](docs/assets/mascot-bicycle-grid.en.webp)).

<details>
<summary>Expand exact shared prompt & headless Chromium verification checks</summary>

The verbatim prompt issued to all four isolated workspaces (each containing only `reference.jpg`, instructed to inspect it via `read_image` and write `index.html`):

> 使用 Three.js 创建一个精致、可交互的 3D 网页场景：一只我图片中所展示女角色正在骑自行车。
>
> 女角色、自行车、环境、动画、灯光、摄像机和交互均通过程序实现。女角色需要真实地骑自行车，并具有协调的腿部、脚踏、车轮和身体运动。
>
> 不要使用 SVG、2D Canvas、外部 3D 模型或预渲染动画。
>
> 最终输出一个可以直接在现代浏览器中运行的完整 HTML 文件。

- **Compliance & Runtime Audit**: Every deliverable passed automated static checks and headless Chromium WebGL verification with **0 console/page errors, 0 `<svg>` elements, 0 2D Canvas / `CanvasTexture` calls, 0 external 3D models, 0 external URLs (inlined Three.js for offline execution)**, and **35/35 (100%) consecutive animated frame transitions**.

</details>

| Mode | Reasoning Effort | Lines | Offline Size | UI Controls | Full-Tree Non-Cached Tok | Raw Deliverable | Empirical Visual & Review Notes |
|---|---|---:|---:|---:|---:|---|---|
| **`off`** | `high` | 2,854 | 710 KB | 4 | 178,424 | [`showcase/off.html`](showcase/off.html) | Single-turn baseline: sunset sea and simple stone pier, rougher character proportions and minimal HUD |
| **`tier-2`** (Tier 2) | `max` | 6,525 | 820 KB | 6 | 784,509 | [`showcase/tier-2.html`](showcase/tier-2.html) | *TIDELINE*: Echo 1 independent review scored `7.49/10` (5 defects); Echo 2 refined white balustrade promenade, hydrangea urns & sailboat |
| **`default`** (Tier 4) | `max` | 4,573 | 822 KB | 8 | 376,992 | [`showcase/default.html`](showcase/default.html) | *Tide Song Promenade*: herringbone brick boardwalk, floral vine archway, lighthouse island, plushie in basket, dusk toggle, bell & speedometer |
| **`deep`** (Tier 8) | `max` | 4,574 | 780 KB | 9 | 613,164 | [`showcase/deep.html`](showcase/deep.html) | *Tide Messenger*: Echo 1 review (`7.45/10`) caught 8 defects; Echo 2 fixed eye-occluding bangs, ear-fin bow, headband & blue-hour pier lighting |

---

## Benchmark Suite & Empirical Results

The [`bench/`](bench/README.md) directory ships **19 deterministic 0-token Python-scored tasks**—**16 held-out benchmark tasks** across rule & NP-hard combinatorial optimization (`ro-01..06`), constrained writing (`ct-01..04`), specification coding (`sc-01..04`), and headless Chromium real-rendered visual geometry & multi-viewport responsive UI (`vl-01..02`), plus **3 strictly disjoint evolution tasks** (`evo-*`):

![Quantitative Benchmark & Disjoint RSI Suite](docs/assets/benchmark-suite.en.svg)

### Full Sandbox Empirical Verification

Evaluated inside an isolated Linux virtualization sandbox running `@deepseek-ai/dsh` with `DeepSeek-V4.1-Flash` across **89 live multi-agent session trees** (`20` non-saturating frontier sessions across `4 frontier tasks × 5 modes` + `60` regression baseline sessions across `12 closed-form tasks × 5 modes` + `9` disjoint evolution sessions across `3 candidates × 3 evo-tasks`, totaling **15.54M** non-cached full-tree I/O tokens) alongside **21/21 Playwright Chromium E2E UI checks**:

![Sandbox Empirical Verification: Frontier Quality Gains, Token Scaling & Anti-Bloat RSI](docs/assets/benchmark-results.en.svg)

#### 1. Non-Saturating Frontier Suite (`bench:frontier`, 4 Tasks × 5 Modes = 20 Live Sessions)

On large-scale continuous anytime optimization (no closed-form self-oracle) and headless Chromium Blink-rendered DOM geometry / held-out viewport tasks, the 5 control modes show clear quality progression and variance reduction:

| Mode | Soft Tier Preference | External Score (`0–100`) | Strict Pass (`SPR`) | Avg Executed Echoes | Full-Tree Non-Cached I/O Tokens | vs `OFF` (`ρ`) | Reviewer Calib. Error (`RCE`) | False Accept (`FAR`) | Echo Regression (`ERR`) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `off` | OFF (Default Effort) | **91.97** ± 11.18 | 100% | 0.0 | 119,561 | 1.00× | — | — | — |
| `off-max` | OFF (`effort: max` only) | **97.25** ± 1.57 | 100% | 0.0 | 158,010 | 1.32× | — | — | — |
| `tier-2` | **Tier 2** (`~2` echoes) | **97.17** ± 3.56 | 100% | 0.8 | 218,363 | **1.83×** | 11.18 | **0.0%** | — |
| `default` | **Tier 4** (`~4` echoes, default) | **97.52** ± 2.74 | 100% | 1.0 | 311,947 | **2.61×** | **6.04** | **0.0%** | **0.0%** |
| `deep` | **Tier 8** (`~8` echoes, strict) | **98.35** ± 2.00 | 100% | 3.3 | 457,690 | **3.83×** | **5.81** | **0.0%** | **0.0%** |

**Per-Task Frontier Breakdown & Live Echo Trajectories**:

| Task ID | Domain & Oracle Mechanism | `off` | `off-max` | `tier-2` | `default` | `deep` | Empirical Trajectory & Diagnostic Notes |
|---|---|---:|---:|---:|---:|---:|---|
| `ro-05-vrptw-fleet` | 120-Customer EV VRPTW & Fast-Charging | 76.30 | 97.43 | **100.00** | 99.61 | 97.42 | `off` omitted depot departure slack (`4854m` wait, `J=58,291`); `tier-2` reached `J=36,689`; `deep` climbed `[86.5→96.2→97.4]` |
| `ro-06-dag-mempeak` | 160-Op 3-Stream DAG under `1080MB` HBM Cap | **100.00** | 99.21 | 96.03 | **100.00** | **100.00** | `default` stalled at `79.05` in Echo 1 and jumped **`+20.95` pts to `100.00`** after Reviewer rejection; `deep` `[87.3→100.0]` hit best `J=34,538` |
| `vl-01-topology-svg` | 4-Zone 20-Service Mesh SVG (Chromium `1360×880`) | **100.00** | 96.97 | **100.00** | 94.37 | **100.00** | 100% strict pass on Blink live text/node bbox collision & WCAG contrast; `deep` energy `56.22` (`0` foreign pill piercings) |
| `vl-02-telemetry-board` | 12-Svc × 24h FinOps UI (3 Viewports incl. `412×915`) | 91.56 | 95.40 | 92.63 | **96.10** | 95.97 | Continuous ergonomic penalty reduction: `off` `43.98` (`1297px` desktop height) → `off-max` `24.14` → `deep` `21.27` (`900px` zero scroll) → `default` **`20.64`** |

#### 2. Closed-Form Safety & Regression Baseline (`ro-01..04 / ct-01..04 / sc-01..04`, 12 Tasks × 5 Modes = 60 Live Sessions)

Across the 12 closed-form engineering and specification tasks where constraints admit exhaustive single-script verification, all 60 sessions achieved **`100.00 ± 0.00` (`SPR = 100%`, `FAR = 0.0%`, `ERR = 0.0%`)**, scaling full-tree non-cached I/O tokens across `off: 53,992 (1.00×)`, `off-max: 52,118 (0.97×)`, `tier-2: 152,517 (2.82×)`, `default: 216,160 (4.00×)`, and `deep: 327,113 (6.06×)` as a release-time regression and cost-calibration baseline.

**Key Empirical Findings & Scope Boundaries**:

1. **Non-Saturated Quality Progression & Tail-Risk Compression**: Once small-instance enumeration and closed-form self-oracles are removed, mean external score rises monotonically from **`91.97 ± 11.18`** (`off`) to **`97.52 ± 2.74`** (`default`, `+5.55` pts) and **`98.35 ± 2.00`** (`deep`, `+6.38` pts), cutting cross-task standard deviation by **`5.6×`** (raising worst-task score from `76.30` to `95.97`).
2. **Decomposing Reasoning Effort (`effort: max`) vs. Multi-Echo Review**: The `off → off-max` ablation isolates **`+5.28` pts at `1.32×` tokens** (`η = +0.28 pts / 10K eq-tok`) from top reasoning effort alone, eliminating unreviewed first-draft omissions (`ro-05` departure slack, `vl-02` above-the-fold desktop density). On top of max effort, independent Reviewer echoes provide **local-optimum escape and tighter calibration**: when an initial max-effort submission stalls (`ro-06` Echo 1 at `79.05` in `default` and `87.32` in `deep`), clean-context review rejects the local optimum and drives Echo 2 to **`100.00`**, while tightening Reviewer Calibration Error (`RCE: 11.18 → 6.04 → 5.81`).
3. **Zero False Accepts & Zero Regressions Across All 80 Held-Out Runs**: Across both the 20 frontier runs and 60 baseline runs, pairing host `verifier_command` execution with independent clean-context review maintained **`FAR = 0.0%`** and **`ERR = 0.0%`**, with verified deterministic saturation bounding Tier 8 full-tree tokens to **`3.83×` (frontier) – `6.06×` (baseline)**.
4. **Offline Anti-Bloat Regularization & Trajectory Diagnosis**: On the disjoint evolution suite, two LLM-proposed `+647` / `+650`-character overlays achieved `100.00` external score but inflated parent non-cached I/O tokens by **`+83.9%` to `+98.6%`** and raised `RCE` (`0.00 → 0.90–1.00`); the GEPA Pareto gate cleanly rejected both bloated candidates. Inspecting multi-frame `zstd` session logs also exposed a `600`-character truncation on Reviewer task snippets; expanding Reviewer task context to `8,000` characters cut Reviewer token share on `ct-04-rfc-trace-pack` from **`67.0%` down to `30.2%–40.6%`**.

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
npm run check          # Typecheck + 39 unit tests + server/client build + privacy scan
npm run bench:selftest # Verify all 19 (16 held-out + 3 disjoint evo) Python scorers & disjointness
npm run bench:charts   # Regenerate all 8 bilingual SVG figures in docs/assets/

# Run tiered benchmarks & offline RSI (append -- --dry-run to preview execution plans)
npm run bench:smoke    # 1 task × 2 modes (off vs default)
npm run bench:canary   # 1 task × 4 modes (off / tier-2 / default / deep)
npm run bench:quick    # 3 frontier domain tasks × 4 modes
npm run bench:frontier # 4 non-saturating frontier tasks (NP-hard + Chromium CDP) × 5 modes
npm run bench:full     # All 16 held-out tasks × 5 modes (supports -- --concurrency 12)
npm run bench:rsi      # Offline Regularized Harness RSI over 3 disjoint evolution tasks
```

### Repository Structure

```text
SuperMax/
├── src/
│   ├── client/        # Frosted liquid pill, upward 2/4/8 tier popover, scoped styles & i18n
│   ├── server/        # Host entry, event projection, plan/submit tools, verifier, snapshots & reviewer
│   └── shared/        # Shared tier constants & helpers
├── bench/             # 16 held-out tasks (incl. Chromium CDP probe), 3 disjoint evo tasks & RSI engine
├── test/              # Unit tests & Playwright / headless E2E verification scripts
├── docs/              # DSH plugin detail docs (DETAIL*.md), animated WebP demos & SVG figures
├── showcase/          # 4-tier procedural Three.js mascot-on-bicycle offline HTMLs & live comparison studio
├── locale/            # Bilingual display metadata for DSH Plugins UI (en.json / zh.json)
├── scripts/           # Dual-target bundler & full-tree privacy scanner
├── icon.svg           # Plugin icon
├── AGENT.md           # Development & repository guidelines
└── cordis.patch.yml   # dsh bundle patch manifest
```

---

## License

Released under the [MIT License](LICENSE).
