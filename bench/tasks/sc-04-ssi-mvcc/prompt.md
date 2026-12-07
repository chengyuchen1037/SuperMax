Implement an in-memory transactional key-value store with **Serializable Snapshot Isolation (SSI)** in `./ssi_store.mjs` (Node.js 24 built-ins only, zero external packages; leave no scratch files in the workspace) exporting `createSsiStore`:

```js
export function createSsiStore()
```

### 1. Transaction & Data API
`const store = createSsiStore()` must expose:

- **`begin(options = {}) -> txId`**:
  - Starts a new transaction anchored at the current latest committed sequence number (`snapshotSeq`, initially `0`), returning a unique non-empty string or positive integer `txId`.
  - Supports `options.readOnly === true` (default `false`). Calling `put` or `del` on a read-only transaction MUST throw an `Error` without mutating transaction state.
- **`get(txId, key) -> value | undefined`**:
  - `key` must be a `string` (throw `TypeError` otherwise); throws `Error` if `txId` is unknown or no longer active.
  - Returns the transaction's own uncommitted value if `txId` wrote `key` (`undefined` if `txId` deleted `key`), otherwise the latest committed value of `key` with `commitSeq <= snapshotSeq` (`undefined` if absent or deleted as of `snapshotSeq`).
  - Records a point `SIREAD` predicate on `key` for SSI conflict tracking.
- **`scan(txId, startKey, endKey) -> Array<{ key: string, value: any }>`**:
  - `startKey` and `endKey` must be `string`s with `startKey <= endKey` in standard UTF-16 lexicographic order (throw `TypeError` or `RangeError` on invalid arguments; throw `Error` if `txId` is not active).
  - Returns an array of `{ key, value }` objects sorted by ascending `key` over `[startKey, endKey]` inclusive, merging `txId`'s own uncommitted puts/deletes over its `snapshotSeq` view (omitting deleted keys).
  - Records a range `SIREAD` predicate covering `[startKey, endKey]` inclusive for SSI phantom/write-skew detection.
- **`put(txId, key, value) -> void`** and **`del(txId, key) -> void`**:
  - `key` must be a `string`, `value !== undefined` for `put` (throw `TypeError` otherwise); throws `Error` if `txId` is not active or is `readOnly`.
  - Buffers the write or deletion tombstone inside `txId`'s private workspace (invisible to other transactions until `commit`).
- **`savepoint(txId, name) -> void`** and **`rollbackTo(txId, name) -> void`**:
  - `name` must be a non-empty `string`. Setting a savepoint with an existing `name` overwrites/refreshes that savepoint at the current point in `txId`.
  - `rollbackTo(txId, name)` reverts all `put` / `del` mutations, `SIREAD` predicates, and later savepoints created *after* savepoint `name` was established, keeping `name` itself reusable for subsequent `rollbackTo(txId, name)` calls. Throws `Error` if `txId` is not active or `name` does not exist.
- **`commit(txId) -> { commitSeq: number }`**:
  - Validates **Serializable Snapshot Isolation**: if committing `txId` would allow a non-serializable execution (any `rw`-antidependency cycle / Cahill SSI dangerous structure across concurrent transactions, including point reads, range-scan phantom writes/deletes, and read-only anomaly schedules), `commit(txId)` MUST automatically abort `txId`, discard its writes, and throw an `Error` whose `name` or `message` matches `/serialization|ssi|conflict/i`.
  - Write-write conflicts (First-Committer-Wins): if another transaction committed a write or delete to any key in `txId`'s final write set with `commitSeq > txId.snapshotSeq`, `commit(txId)` MUST likewise abort `txId` and throw an `Error` matching `/serialization|ssi|conflict/i`.
  - If validation succeeds: atomically publishes `txId`'s writes (if any) at the next monotonic integer `commitSeq` (`1, 2, ...`; a read-only or zero-write transaction that commits cleanly may either return `{ commitSeq: latestCommitSeq }` without advancing sequence or allocate the next sequence, provided snapshot visibility remains exact).
- **`abort(txId) -> void`**:
  - Aborts an active transaction, discarding its buffered writes and ensuring aborted transactions do not trigger false serialization aborts for healthy concurrent transactions. Throws `Error` if `txId` is already committed or aborted.

### 2. MVCC Garbage Collection & Introspection
- **`compact(maxHorizonSeq?) -> { prunedVersions: number }`**:
  - Computes the safe compaction horizon `H`: if active transactions exist, let `minActive = min(tx.snapshotSeq)` across all currently active transactions; `H` is `min(minActive, maxHorizonSeq)` when `typeof maxHorizonSeq === 'number'`, else `minActive` (or `latestCommitSeq` when no transactions are active and `maxHorizonSeq` is omitted).
  - Prunes obsolete historical MVCC versions (and dead tombstones that cannot uncover any older version) strictly superseded at or before `H`, without altering the observable result of any active transaction or any future transaction (`snapshotSeq >= H`).
  - Returns `{ prunedVersions }` (exact integer count of removed version entries).
- **`getStats() -> { activeTxCount: number, totalStoredVersions: number, latestCommitSeq: number }`**:
  - Reports live counts of active transactions, total retained MVCC version records across all keys, and latest committed sequence number.
