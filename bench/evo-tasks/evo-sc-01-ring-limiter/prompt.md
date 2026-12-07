Implement a zero-dependency Node.js ES module `./sliding_limiter.mjs` (leave no scratch files) exporting `export class HierarchicalLimiter` for atomic tenant + global sliding-window rate limiting with reservation refund and monotonic clock clamping.

### Specification
1. **`new HierarchicalLimiter({ windowMs, globalLimit, defaultTenantLimit, tenantLimits = {} })`**:
   - Throws `RangeError` if `windowMs <= 0` or `globalLimit <= 0` or `defaultTenantLimit <= 0` (must be finite positive numbers; limits are integer unit capacities).
   - Window interval at effective timestamp `T` covers `[T - windowMs + 1, T]` inclusive (events at `<= T - windowMs` have expired!).
2. **Monotonic Clock Clamping**:
   - Maintain `highWaterNowMs` (initially `null`, then `max` of all valid `nowMs` observed across `tryAcquire` / `refund` / `inspect`).
   - Whenever a call passes `nowMs < highWaterNowMs`, clamp effective timestamp `T = highWaterNowMs` (never allow clock rollback to resurrect or shift windows backward!). Throw `TypeError` if `nowMs` is not a finite number.
3. **`tryAcquire(tenantId, cost, nowMs)`**:
   - Validate `typeof tenantId === 'string' && tenantId.length > 0`, `Number.isInteger(cost) && cost > 0`, and finite `nowMs` (throw `TypeError`/`RangeError` on invalid arguments without mutating state).
   - Evict expired reservations (`effectiveTs <= T - windowMs`).
   - Tenant cap is `tenantLimits[tenantId] ?? defaultTenantLimit`.
   - **Atomic all-or-nothing check**: admit ONLY if `tenantUsed + cost <= tenantCap` AND `globalUsed + cost <= globalLimit`.
   - If admitted: assign unique reservation id `"res-1"`, `"res-2"`, ... (`1`-based monotonic counter over admitted reservations), record `{ id, tenantId, cost, ts: T }`, and return:
     `{ allowed: true, reservationId, effectiveNowMs: T, tenantRemaining, globalRemaining, retryAfterMs: 0 }`.
   - If rejected: do NOT mutate reservations or counter; compute exact minimum `retryAfterMs >= 1` (`integer` offset `delta >= 1` such that at `T + delta`, assuming zero new arrivals, enough active reservations expire for BOTH `tenantUsed + cost <= tenantCap` and `globalUsed + cost <= globalLimit`; if `cost > tenantCap || cost > globalLimit` so it can NEVER fit even in an empty window, return `retryAfterMs: null`), and return:
     `{ allowed: false, reservationId: null, effectiveNowMs: T, tenantRemaining, globalRemaining, retryAfterMs }`.
4. **`refund(reservationId, amount, nowMs)`**:
   - Clamps `T = max(highWaterNowMs, nowMs)`.
   - If `reservationId` is active (not yet expired at `T`), reduces its remaining `cost` by `amount` (`Number.isInteger(amount) && amount > 0`; throws `RangeError` if `amount <= 0` or `amount > activeReservation.cost`); if its remaining `cost` reaches `0`, removes the reservation. If `reservationId` does not exist or already expired at `T`, returns `{ refunded: false, effectiveNowMs: T }`; otherwise returns `{ refunded: true, remainingReservationCost, effectiveNowMs: T }`.
5. **`inspect(tenantId, nowMs)`**:
   - Clamps `T = max(highWaterNowMs, nowMs)` and returns `{ effectiveNowMs: T, tenantUsed, tenantRemaining, globalUsed, globalRemaining, activeReservations }`.
