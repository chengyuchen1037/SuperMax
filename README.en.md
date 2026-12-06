![SuperMax — Multi-Round Review & Delivery Plugin for DeepSeek Harness](docs/assets/hero-banner.en.svg)

<div align="center">

[![version](https://img.shields.io/badge/version-0.1.1-D97757?style=flat-square)](package.json)
[![dsh](https://img.shields.io/badge/dsh-%3E%3D0.2.2--rc.5-B85C3E?style=flat-square)](https://github.com/deepseek-ai/deepseek-harness)
[![Node](https://img.shields.io/badge/node-%3E%3D24.9.0-2E6F65?style=flat-square)](https://nodejs.org)
[![License: MIT](https://img.shields.io/badge/license-MIT-57524C?style=flat-square)](LICENSE)

[简体中文](README.md) · **English**

[Why SuperMax](#why-supermax) · [How It Works](#how-it-works) · [Benchmark Suite](#benchmark-suite) · [Quick Start](#quick-start) · [Configuration](#configuration) · [Development](#development)

</div>

---

**SuperMax (`dsh-supermax`)** is a deep-delivery plugin for [DeepSeek Harness (`dsh`)](https://github.com/deepseek-ai/deepseek-harness). Enabling the **SuperMax** toggle in the chat composer switches the active model to its highest reasoning effort and runs an iterative **Plan → Execute & Self-Check → Independent Subagent Review** loop (at least 4 review rounds by default), delivering the final answer once all acceptance checks pass.

---

## Why SuperMax

Standard single-turn chat optimizes for fast first-draft responses, which often leaves subtle edge-case bugs, arithmetic mismatches, or layout flaws in complex work. SuperMax introduces structured multi-round verification:

| Common Issue | Ordinary Single-Turn (`OFF`) | With SuperMax (`ON`) |
|---|---|---|
| **Unverified first drafts** | Ships the first plausible draft immediately, often missing edge cases or formatting details | Calls `supermax_plan` upfront to break down steps, scoring dimensions, and concrete acceptance checks |
| **Same-context blind spots** | Self-reviewing inside the same conversation context tends to overlook earlier mistakes | Every `supermax_submit` spawns a clean-context Reviewer Subagent on the same model to inspect workspace files directly |
| **Mid-task interruptions** | Multi-step tasks frequently pause after Step 1 to ask *"Should I proceed?"* in plain text | Continues automatically within the turn until checks pass, using the question tool only when user input is genuinely needed |
| **`/goal` coordination** | Custom continuation loops can conflict with `/goal` progress tracking | Integrates cleanly with `dsh` multi-agent sessions and `/goal`, unlocking goal completion after round acceptance |

---

## How It Works

![SuperMax Composer Control Comparison (OFF vs Active Flowing ON)](docs/assets/composer-toggle-demo.en.webp)

![SuperMax Execution & Review Workflow](docs/assets/architecture-flow.en.svg)

- **Frosted Flowing Toggle & Minimal Counter**: Mounts into `conversation.input.left` on Web and Desktop. Displays a clear token-cost warning when OFF, and switches on activation to a frosted-rim horizontal liquid animation paired with a minimal `Echo 0`, `Echo 1`, ... progress counter (respecting `prefers-reduced-motion`).
- **Automatic Top Reasoning Effort & Restore**: Dynamically selects the highest reasoning tier supported by the current model adapter, keeps it active across mid-session model switches, and restores the prior setting when turned off.
- **Task Scoping & Flexible Iteration Count**: Coding, charting, writing, debugging, data analysis, and fact-checking tasks run at least `4` reviewed iterations (`minEchoes = 4`), with a soft prompt at `8` iterations (`softMaxEchoes = 8`) and no forced cutoff.
- **Persistent Session State**: Toggle state and iteration progress are reconstructed from standard `dsh` session events, surviving page reloads, session `resume`, and `fork`.

---

## Benchmark Suite

The [`bench/`](bench/README.md) directory provides a built-in 6-task evaluation suite spanning rule calculation, constrained writing, and code synthesis. Tasks are graded by local deterministic Python scripts to compare completion quality and full-tree token usage across `off`, `default` (`4` echoes), and `deep` (`6` echoes) modes:

![Built-In Quantitative Benchmark Suite](docs/assets/benchmark-suite.en.svg)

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

### 2. Activating SuperMax

| Surface | Action |
|---|---|
| **Web / Desktop UI** | Click the **SuperMax** pill in the bottom-left composer toolbar |
| **Slash Command** | Run `/supermax on`, `/supermax off`, or `/supermax status` |
| **Headless / CI** | Set `defaultOn: true` under `id: supermax` in `cordis.patch.yml` or `--patch` |

---

## Configuration

Configure options under `id: supermax` in `cordis.patch.yml`:

| Option | Type | Default | Description |
|---|---|---:|---|
| `defaultOn` | `boolean` | `false` | Enable SuperMax automatically on new top-level sessions |
| `tokenMultiplier` | `integer` | `4` | Reference minimum token multiplier |
| `minEchoes` | `integer` | `4` | Minimum number of reviewed iterations required before delivery |
| `softMaxEchoes` | `integer` | `8` | Soft iteration threshold (`>= minEchoes`) |
| `passScore` | `number` | `8` | Minimum weighted score in `(0, 10]` required to pass |
| `maxConsecutiveEmptySteers` | `integer` | `6` | Safety limit for consecutive zero-tool turns |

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
npm run check          # Typecheck + unit tests + build + privacy scan
npm run bench:selftest # Verify all 6 deterministic Python benchmark scorers
npm run bench:charts   # Regenerate bilingual SVG figures in docs/assets/

# Run tiered benchmarks (append -- --dry-run to preview the execution plan)
npm run bench:smoke    # 1 task × 2 modes (off vs default)
npm run bench:canary   # 1 task × 3 modes (off / default / deep)
npm run bench:quick    # 3 domains × 3 modes
npm run bench:full     # All 6 tasks × 5 modes × 3 repeats
```

### Repository Structure

```text
SuperMax/
├── src/
│   ├── client/        # Composer button component, frosted liquid styles & zh/en dictionaries
│   ├── server/        # Host plugin entry, state projection, plan/submit tools & reviewer runner
│   └── shared/        # Shared constants
├── bench/             # Quantitative benchmark suite, snapshot observer & SVG report generator
├── test/              # Unit tests & E2E verification scripts
├── docs/              # DSH plugin detail docs (DETAIL*.md) & bilingual SVG figures (assets/)
├── locale/            # Bilingual display metadata for DSH Plugins UI (en.json / zh.json)
├── scripts/           # Build bundler & privacy scanner
├── icon.svg           # Plugin icon
├── AGENT.md           # Development & repository guidelines
└── cordis.patch.yml   # dsh bundle patch manifest
```

---

## License

Released under the [MIT License](LICENSE).
