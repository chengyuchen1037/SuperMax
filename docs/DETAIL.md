![SuperMax — Multi-Round Review & Dual-Loop Harness RSI Plugin for DeepSeek Harness](assets/hero-banner.en.svg)

**SuperMax (`dsh-supermax`)** is a **dual-loop Harness RSI (Recursive Self-Improvement) and multi-round verification plugin** for DeepSeek Harness (`dsh`). Clicking the **SuperMax** toggle in the chat composer switches the active model to its highest reasoning effort, pops up an upward **`2 / 4 / 8` soft iteration preference selector** above the button, and runs a structured **Upfront Acceptance Contract → Deliverable + Monotonic Verifier Ratchet → Best-of-Echo Snapshot Guard & Clean-Context Subagent Review** loop.

It unifies **online intra-task micro-recursion** (co-evolving the deliverable alongside an add-only `verifier_command` ratchet with ephemeral Best-of-Echo snapshot rollback) and **offline regularized harness evolution** (`npm run bench:rsi` trajectory diagnostics with anti-bloat Pareto gating on benchmark-disjoint tasks), keeping zero cross-session persistent memory so every conversation remains clean and reproducible.

## Why SuperMax

| Common Failure Mode | Ordinary Single-Turn (`OFF`) | With SuperMax (`2 / 4 / 8` Soft Tiers) |
|---|---|---|
| **Unverified first drafts** | Ships the first plausible draft immediately, often missing subtle edge cases or layout polish | Calls `supermax_plan` upfront to lock decomposition steps, weighted rubrics, and falsifiable acceptance tests |
| **Same-context blind spots** | Self-reviewing inside the same context tends to replicate earlier assumptions | Every `supermax_submit` executes `verifier_command` first, then spawns a clean-context Reviewer Subagent to grade both the artifact and `verifier_gaps` |
| **Late-round regressions** | Fixing one issue in a later round can break an invariant that already passed | **Monotonic Verifier Ratchet** expands assertions add-only while archiving Best-of-Echo snapshots in OS temp storage (`restore_best_snapshot`) |
| **Rigid fixed-iteration waste** | Hard-coded round counts overspend tokens on simple tasks or stop early on complex ones | Upward **`2 / 4 / 8` soft preference pill** scales depth and converges cleanly via verified deterministic saturation (`>= 9.3/10` across two consecutive verified rounds) |
| **Mid-task stops & `/goal` drift** | Multi-step tasks frequently stop after Step 1 asking *"Should I proceed?"* in prose | Continues automatically within the turn until checks pass, coordinating natively with `/goal` |

## How It Works

![SuperMax Composer Toggle & Upward 2 / 4 / 8 Soft Tier Popover Demo](assets/composer-toggle-demo.en.webp)

![SuperMax Dual-Loop Harness RSI & Execution Workflow](assets/architecture-flow.en.svg)

- **Frosted Flowing Toggle & Upward `2 / 4 / 8` Tier Popover**: Mounts into `conversation.input.left` on Web and Desktop. Clicking **SuperMax** activates it and pops up the `2 / 4 / 8` soft iteration pill directly above the button (`4` selected by default; hover the button or click `Echo X · ~T` anytime to reopen), respecting `prefers-reduced-motion`.
- **Automatic Top Reasoning Effort & Restore**: Dynamically selects the highest reasoning tier supported by the current model adapter and restores the prior setting when turned OFF.
- **Executable Verifier Ratchet & Ephemeral Snapshot Safety**: Runs `verifier_command` on the host before spawning the Reviewer Subagent; Best-of-Echo snapshots stay strictly in OS temp storage and clean up automatically on turn end.
- **Persistent Session State**: Toggle state, selected `2 / 4 / 8` tier, and Echo progress fold from standard `dsh` session events, surviving reloads, `resume`, and `fork`.

## Activating SuperMax

| Surface | Action |
|---|---|
| **Web / Desktop UI** | Click the **SuperMax** pill in the bottom-left composer toolbar, then select **`2`**, **`4`**, or **`8`** in the upward floating popover |
| **Slash Command** | Run `/supermax on`, `/supermax off`, `/supermax 2`, `/supermax 4`, `/supermax 8`, or `/supermax status` |
| **Headless / CI** | Set `defaultOn: true` and `minEchoes: 2 \| 4 \| 8` under `id: supermax` in `cordis.patch.yml` or `--patch` |

## Configuration

Override options under `id: supermax` in your profile `cordis.patch.yml`:

| Option | Type | Default | Description |
|---|---|---:|---|
| `defaultOn` | `boolean` | `false` | Enable SuperMax automatically on new top-level sessions |
| `tokenMultiplier` | `integer` | `4` | Reference full-tree token multiplier for default tier |
| `minEchoes` | `integer` | `4` | Default soft iteration count preference (`2`, `4`, or `8`) |
| `softMaxEchoes` | `integer` | `8` | Soft upper iteration prompt threshold (`>= minEchoes`) |
| `passScore` | `number` | `8` | Minimum weighted score in `(0, 10]` required to pass |
| `maxConsecutiveEmptySteers` | `integer` | `6` | Safety limit for consecutive zero-tool turns |
| `policyGuidance` | `string` | `""` | Optional offline-evolved policy guidance overlay (`<= 2000` chars) |
| `reviewerGuidance` | `string` | `""` | Optional offline-evolved reviewer calibration overlay (`<= 2000` chars) |

```yaml
- id: supermax
  name: dsh-supermax
  config:
    defaultOn: false
    minEchoes: 4
    softMaxEchoes: 8
    passScore: 8.5
```

## Visual Showcase: Procedural Three.js Mascot-on-Bicycle

![SuperMax 4-Tier Procedural Three.js Mascot-on-Bicycle Animated Showcase](assets/mascot-bicycle-showcase.en.webp)

Evaluated in an isolated sandbox using the same chibi whale-maid mascot reference and identical prompt (strictly forbidding SVG, 2D Canvas, external 3D models, and pre-rendered animations) across `OFF / Tier 2 / Tier 4 / Tier 8`: all four offline single-file HTML deliverables pass headless Chromium WebGL verification with **0 errors and 35/35 animated frames**, scale interactive UI controls monotonically (**`4 → 6 → 8 → 9`**), and demonstrate concrete independent-review refinements from Echo 1 (`7.49/10` on Tier 2; `7.45/10` on Tier 8) into Echo 2.

## Quantitative Benchmark Suite & Sandbox Verification

![Quantitative Benchmark & Disjoint RSI Suite](assets/benchmark-suite.en.svg)

![Sandbox Empirical Verification: Frontier Quality Gains, Token Scaling & Anti-Bloat RSI](assets/benchmark-results.en.svg)

The repository includes a **19-task deterministic 0-token Python suite** (`16` held-out tasks spanning NP-hard continuous optimization, constrained writing, specification coding, and headless Chromium live DOM geometry + `3` strictly disjoint evolution tasks) under `bench/`. Across **89 live multi-agent session trees** evaluated in an isolated Linux virtualization sandbox: on the non-saturating frontier suite (`bench:frontier`, 20 runs), mean external score rose from **`91.97 ± 11.18`** (`off`) to **`97.52 ± 2.74`** (`default` Tier 4) and **`98.35 ± 2.00`** (`deep` Tier 8, cutting cross-task SD by `5.6×`, including a `+20.95`-pt `[79.05 → 100.00]` Echo recovery on `ro-06-dag-mempeak`); on the 60-run closed-form baseline, the `2 / 4 / 8` soft preferences scaled full-tree non-cached I/O tokens by **`2.82× / 4.00× / 6.06×`**; all 80 held-out runs maintained **`FAR = 0.0%`** and **`ERR = 0.0%`**, while offline regularized evolution—informed by **Meta-Harness** (`arXiv:2603.28052`), **RRSI** (`arXiv:2609.24972`), **ModularRSI** (`arXiv:2609.14857`), **AutoHarness** (`arXiv:2603.03329`), **Harness²** (`arXiv:2610.14224`), **Darwin Gödel Machine** (`arXiv:2505.22954`), and **GEPA**—pruned verbose prompt bloat via multi-objective Pareto selection.
