Implement a self-contained ES module in `./cron_matcher.mjs` (Node.js 24 built-ins only, zero external packages) exporting two functions:

```js
export function parseCron(expr)
export function nextOccurrences(expr, startIsoUtc, count, options = {})
```

### 1. Cron Grammar & Validation (`parseCron(expr)`)
`expr` must be a string of **exactly 5 whitespace-separated fields**:
`minute (0-59)` `hour (0-23)` `dom (1-31)` `month (1-12)` `dow (0-7)`

- **Standard operators** (supported in all 5 fields):
  - `*`: every valid value in the field's range.
  - `*/step`: every `step` values starting from field minimum (`step` must be an integer `>= 1`).
  - `a`: exact value.
  - `a-b` and `a-b/step`: inclusive range; **wrap-around ranges** where `a > b` are valid (`22-2` in `hour` means `22,23,0,1,2`; `FRI-MON` in `dow` means `5,6,0,1`).
  - Comma-separated lists combining any valid items for that field (e.g., `0,15,30-45/5`).
- **Aliases & Sunday Normalization**:
  - `month` accepts case-insensitive `JAN,FEB,MAR,APR,MAY,JUN,JUL,AUG,SEP,OCT,NOV,DEC` (`1..12`).
  - `dow` accepts case-insensitive `SUN,MON,TUE,WED,THU,FRI,SAT` (`0..6`), and numeric `7` maps to `0` (`Sunday`). Note: for wrap-around `5-7`, `7` wraps/maps cleanly so `5,6,0` are matched.
- **Extended `dom` and `dow` Modifiers**:
  - In `dom`: `L` matches the **last calendar day of that month** (`28`, `29`, `30`, or `31`), strictly obeying the Gregorian leap-year rule (`year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)` — e.g., `2000` is leap, `2100` is NOT leap). `L` may appear inside comma lists (e.g., `15,L`).
  - In `dow`:
    - `<d>L` (where `<d>` is `0-7` or `SUN-SAT`) matches the **last occurrence of weekday `<d>`** in that month (e.g., `5L` or `FRIL` = last Friday of the month).
    - `<d>#<n>` (where `<n>` is `1..5`) matches the **`n`-th occurrence of weekday `<d>`** in that month (e.g., `1#3` or `MON#3` = 3rd Monday; if a month has only 4 Mondays, `MON#5` simply matches no day in that month).
- **Strict Validation**:
  - `parseCron` MUST throw an `Error` on non-string/empty input, wrong field count, out-of-range numbers, `step <= 0`, `#n` outside `1..5`, unknown names, or `L`/`#` used in `minute`/`hour`/`month`.

### 2. POSIX `dom` vs `dow` Combination Rule
Define a field as **wildcard** if and only if its raw token is literally `"*"` (note: `"*/2"` is NOT literally `"*"`, so it is **restricted**):
- If BOTH `dom` and `dow` are `"*"`: every day of matching months matches.
- If ONE of `dom` or `dow` is `"*"` and the other is restricted: only the restricted field must match.
- If NEITHER `dom` nor `dow` is `"*"` (both restricted): a calendar date matches when **EITHER `dom` matches OR `dow` matches**.

### 3. Next Occurrences & DST Transition Rules (`nextOccurrences(expr, startIsoUtc, count, options)`)
- Returns an array of `count` (`count >= 0`) ISO-8601 UTC strings (`YYYY-MM-DDTHH:mm:00.000Z`) in strictly ascending UTC order, all **strictly greater than** `Date.parse(startIsoUtc)` (if `startIsoUtc` has seconds/ms or falls right on a boundary, the first candidate UTC minute is `floorToMinute(Date.parse(startIsoUtc)) + 60_000`).
- **Timezone & Explicit DST Descriptor (`options.tzRule`)**:
  - Default when omitted: UTC (`{ baseOffsetMinutes: 0 }`).
  - When provided:
    ```js
    {
      baseOffsetMinutes: number,      // e.g. -300 (UTC-5)
      dstOffsetMinutes?: number,      // e.g. -240 (UTC-4)
      dstStartUtc?: string,           // ISO UTC instant when offset jumps from base -> dst
      dstEndUtc?: string              // ISO UTC instant when offset jumps from dst -> base
    }
    ```
    For any UTC instant `u`, active offset is `dstOffsetMinutes` when `dstStartUtc && dstEndUtc && u >= Date.parse(dstStartUtc) && u < Date.parse(dstEndUtc)`, otherwise `baseOffsetMinutes`.
  - **Spring-Forward Nonexistent Wall-Clock Gap (`options.gapPolicy = "skip" | "shift_forward"`, default `"skip"`)**:
    When `dstOffsetMinutes > baseOffsetMinutes` at `u_jump = Date.parse(dstStartUtc)`, local wall-clock jumps forward by `G = dstOffsetMinutes - baseOffsetMinutes` minutes, skipping nominal local minutes in `[local(u_jump - G*60000) + 1min ... local(u_jump) - 1min]` (specifically `[localBeforeJump, localAfterJump)`):
    - `"skip"`: skipped local minutes never fire.
    - `"shift_forward"`: if **one or more** nominal local minutes inside that nonexistent gap match the cron schedule AND `u_jump > Date.parse(startIsoUtc)`, emit `new Date(u_jump).toISOString()` **once** (deduplicated even if multiple gap minutes match, and if `u_jump` itself also matches naturally at `localAfterJump`, still emit `u_jump` only once!).
  - **Fall-Back Ambiguous Fold (Repeated Wall-Clock Hour)**:
    When `dstOffsetMinutes > baseOffsetMinutes` ends at `u_end = Date.parse(dstEndUtc)`, local wall-clock repeats `F = dstOffsetMinutes - baseOffsetMinutes` minutes: the first pass occurs during `[u_end - F*60000, u_end)` (in DST), and the second pass occurs during `[u_end, u_end + F*60000)` (in base offset).
    - **First-fold-only rule**: Any local wall-clock timestamp that occurs twice because of this fold MUST match **only on its first occurrence** (`[u_end - F*60000, u_end)`) and MUST NOT fire again during `[u_end, u_end + F*60000)`! (Wait: if `startIsoUtc` is already past the first occurrence, e.g. `startIsoUtc >= firstOccurrenceUtc`, the second occurrence is still suppressed because that wall-clock date+hour+minute already happened once that day!)
- **Performance Requirement**:
  - Sparse multi-year queries such as `nextOccurrences("0 0 29 2 *", "2097-03-01T00:00:00Z", 2)` (crossing non-leap `2100` to reach `2104-02-29` and `2108-02-29`) MUST complete in **`< 200ms`** by skipping non-matching months/days rather than stepping minute-by-minute across decades.
