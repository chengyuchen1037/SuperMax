![SuperMax — Multi-Round Review & Delivery Plugin for DeepSeek Harness](assets/hero-banner.en.svg)

**SuperMax (`dsh-supermax`)** is a deep-delivery plugin for DeepSeek Harness (`dsh`). Enabling the **SuperMax** toggle in the chat composer switches the active model to its highest reasoning effort and runs an iterative **Plan → Execute & Self-Check → Independent Subagent Review** loop (at least 4 review rounds by default), delivering the final answer once all acceptance checks pass.

## Why SuperMax

| Common Issue | Ordinary Single-Turn (`OFF`) | With SuperMax (`ON`) |
|---|---|---|
| **Unverified first drafts** | Ships the first plausible draft immediately, often missing edge cases or formatting details | Calls `supermax_plan` upfront to break down steps, scoring dimensions, and concrete acceptance checks |
| **Same-context blind spots** | Self-reviewing inside the same conversation context tends to overlook earlier mistakes | Every `supermax_submit` spawns a clean-context Reviewer Subagent on the same model to inspect workspace files directly |
| **Mid-task interruptions** | Multi-step tasks frequently pause after Step 1 to ask *"Should I proceed?"* in plain text | Continues automatically within the turn until checks pass, using the question tool only when user input is genuinely needed |
| **`/goal` coordination** | Custom continuation loops can conflict with `/goal` progress tracking | Integrates cleanly with `dsh` multi-agent sessions and `/goal`, unlocking goal completion after round acceptance |

## How It Works

![SuperMax Composer Control Comparison (OFF vs Active Flowing ON)](assets/composer-toggle-demo.en.webp)

![SuperMax Execution & Review Workflow](assets/architecture-flow.en.svg)

- **Frosted Flowing Toggle & Minimal Counter**: Mounts into `conversation.input.left` on Web and Desktop. Shows a token-cost reminder when OFF, and switches on activation to a frosted-rim flowing capsule paired with a minimal `Echo 0`, `Echo 1`, ... progress counter (respecting `prefers-reduced-motion`).
- **Automatic Top Reasoning Effort & Restore**: Dynamically selects the highest reasoning tier supported by the current model adapter, keeps it active across mid-session model switches, and restores the prior setting when turned off.
- **Task Scoping & Flexible Iteration Count**: Coding, charting, writing, debugging, data analysis, and fact-checking tasks run at least `4` reviewed iterations (`minEchoes = 4`), with a soft prompt at `8` iterations (`softMaxEchoes = 8`) and no forced cutoff.
- **Persistent Session State**: Toggle state and iteration progress are reconstructed from standard `dsh` session events, surviving page reloads, session `resume`, and `fork`.

## Activating SuperMax

| Surface | Action |
|---|---|
| **Web / Desktop UI** | Click the **SuperMax** pill in the bottom-left composer toolbar |
| **Slash Command** | Run `/supermax on`, `/supermax off`, or `/supermax status` |
| **Headless / CI** | Set `defaultOn: true` under `id: supermax` in `cordis.patch.yml` or `--patch` |

## Configuration

Override options under `id: supermax` in your profile `cordis.patch.yml`:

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

## Quantitative Benchmark Suite

![Built-In Quantitative Benchmark Suite](assets/benchmark-suite.en.svg)

The repository includes a 6-task deterministic Python benchmark suite under `bench/` comparing `off`, `default` (`4` echoes), and `deep` (`6` echoes) modes on quality and full-tree token usage.
