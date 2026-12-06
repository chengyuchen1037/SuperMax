Implement a transactional, glitch-free reactive formula engine in `./reactive_sheet.mjs` (Node.js 24 built-ins only, zero external packages) exporting `createSheet()`:

```js
export function createSheet()
```

### 1. Sheet API
`const sheet = createSheet()` must expose:
- `setLiteral(cell, value)`: Sets numeric literal (`number`, finite) on a valid cell ID (`^[A-Z]+[1-9][0-9]*$`, e.g. `"A1"`, `"AA12"`); throws `Error` on invalid cell ID or non-finite literal. Unset cells evaluate to `0`.
- `setFormula(cell, expr)`: Sets a formula string (with or without a leading `"="`, e.g. `"=A1 + B1 * 2"` or `"IF(A1 > 0, B1 / A1, 0)"`) on `cell`. Throws `Error` on invalid cell ID, syntax error, unknown function, or static dependency cycle (error message or `error.name` MUST match `/cycle/i` on cycles).
- `getValue(cell)`: Returns the current evaluated `number` or error code string (`"#DIV/0!"`, `"#VAL!"`, `"#REF!"`). Throws `Error` on malformed cell ID syntax.
- `batch(fn)`: Executes `fn(sheet)` as an **atomic transaction**:
  - Defers ALL downstream formula recomputations and `subscribe` callbacks until `fn` finishes;
  - If `fn` throws ANY error (including a `CycleError` or syntax error on the 3rd statement of `fn`), **atomically rolls back all `setLiteral` and `setFormula` mutations performed inside `fn`** (leaving all cell values, formulas, dependency edges, subscribers, and `recomputeCount` exactly as they were before `batch` started) and rethrows the error!
- `subscribe(cell, listener)`: Registers `listener(newValue, oldValue)` on `cell`, returning an `unsubscribe()` function.
  - Invoked **at most once** per top-level `setLiteral`, `setFormula`, or committed `batch`, and **ONLY** when the committed value of `cell` actually changed (`!Object.is(newValue, oldValue)`).
- `getStats()` and `resetStats()`:
  - `getStats()` returns `{ recomputeCount }` where `recomputeCount` is the cumulative number of formula evaluations executed.
  - `resetStats()` resets `recomputeCount` to `0`.

### 2. Formula Grammar & Lazy Semantics
- **Literals & References**: Finite numbers (`42`, `3.14`), single cells (`A1`), and rectangular cell ranges (`A1:C3`, valid inside aggregate functions `SUM`, `MIN`, `MAX`, `AVG`, where `C1:A3` or `A1:C3` expands over `minCol..maxCol` and `minRow..maxRow` using standard Excel base-26 column letters `A..Z`, `AA..ZZ`).
- **Operators (standard precedence, left-associative binary ops)**:
  1. Parentheses `(...)`
  2. Unary `+x`, `-x`
  3. Multiplicative `*`, `/` (`x / 0` yields `"#DIV/0!"` without throwing JS error)
  4. Additive `+`, `-`
  5. Comparisons `=`, `!=`, `<`, `<=`, `>`, `>=` (returning `1` if true, `0` if false)
- **Built-in Functions (case-insensitive names)**:
  - `SUM(...)`, `MIN(...)`, `MAX(...)`, `AVG(...)`: accept 1 or more scalar expressions or `Range` (`A1:B2`) arguments (`AVG` over empty args not possible if >=1 arg; propagate first encountered error code `"#..."`).
  - `ABS(x)`, `ROUND(x, digits = 0)`.
  - **`IF(cond, thenExpr, elseExpr)` — STRICT LAZY SHORT-CIRCUIT**:
    - Evaluate `cond` first; if `cond` evaluates to an error string (`"#..."`), return that error string without evaluating `thenExpr` or `elseExpr`.
    - If `cond !== 0`, evaluate and return **ONLY `thenExpr`** (do NOT evaluate `elseExpr`, so `IF(1, 42, 1/0)` returns `42`, NOT `"#DIV/0!"`, and if `elseExpr` references a cell `Z9` that holds `"#DIV/0!"`, `IF(1, 42, Z9)` still returns `42`!).
    - If `cond === 0`, evaluate and return **ONLY `elseExpr`**.
- **Error Propagation**: For eager operators and aggregate functions, if any evaluated operand is an error string (`"#..."`), propagate the first such error string left-to-right.

### 3. Static Cycle Detection, Topological Glitch-Freedom & Equality Cutoff
- **Static Cycle Detection**: Static dependencies of a formula include ALL cell references and range cells appearing in its AST (including both branches of `IF`). Any self-dependency (`A1 = A1 + 1`) or multi-hop cycle (`A1 -> B1 -> C1 -> A1`) MUST be rejected synchronously with an `Error` matching `/cycle/i`, leaving sheet state completely unchanged.
- **Glitch-Free Topological Order**: In a diamond graph (`A1` feeds `B1` and `C1`, and `D1 = B1 + C1`), changing `A1` MUST recompute `B1` and `C1` before `D1`, recomputing `D1` **at most once** (`recomputeCount` increases by `3`, never `4`), and `subscribe("D1", ...)` never observes an intermediate inconsistent value.
- **Equality Cutoff Optimization**: During topological propagation, if recomputing a formula cell produces a value identical (`Object.is`) to its previous value (for example `B1 = MIN(A1, 10)` when `A1` changes from `20` to `30`), downstream cells that depend **only** on unchanged parents (`C1 = B1 * 2`) MUST NOT be recomputed (`recomputeCount` does NOT increment for `C1`!).
