Implement a zero-dependency Node.js ES module `./merkle_wal.mjs` (using only `node:crypto` built-ins; remove any scratch files) that implements a transactional, append-only Write-Ahead Log with RFC 6962 domain-separated SHA-256 Merkle proofs and savepoint rollback.

### Exported API (`export class MerkleWal` and `export function verifyInclusionProof`)

1. **`new MerkleWal()`**:
   - Initializes an empty log (`wal.size === 0`, `wal.activeTxDepth === 0`).
   - Each committed or staged record has a 0-based `seq` index (`0, 1, ...`), `payload` (UTF-8 string), `leafHash` (64-char lowercase hex), and `chainHash` (64-char lowercase hex).
2. **Cryptographic Hashing Rules (SHA-256, lowercase 64-char hex)**:
   - **Leaf hash** (RFC 6962 `0x00` domain separation):
     `leafHash(seq, payload) = sha256(Buffer.concat([Buffer.from([0x00]), Buffer.from(`${seq}:${payload}`, 'utf8')]))`
   - **Internal Merkle parent hash** (RFC 6962 `0x01` domain separation):
     `parentHash(leftHex, rightHex) = sha256(Buffer.concat([Buffer.from([0x01]), Buffer.from(leftHex, 'hex'), Buffer.from(rightHex, 'hex')]))`
   - **Merkle tree promotion rule (RFC 6962 / CT binary split, NO odd-leaf duplication!)**:
     - `n === 0` leaves: `merkleRoot()` returns `sha256(Buffer.alloc(0))` (`e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855`).
     - `n === 1` leaf: `merkleRoot()` returns `leaves[0].leafHash`.
     - `n > 1` leaves: let `k` be the largest power of 2 strictly less than `n` (`1 << Math.floor(Math.log2(n - 1))`, e.g. for `n=3`, `k=2`; for `n=4`, `k=2`; for `n=5`, `k=4`; for `n=6`, `k=4`).
       `root(leaves[0..n)) = parentHash(root(leaves[0..k)), root(leaves[k..n)))`.
   - **Hash chain (`chainHash`)**:
     - Let `GENESIS = '0'.repeat(64)`.
     - Record `0` has `prevChainHash = GENESIS`; record `i > 0` has `prevChainHash = records[i - 1].chainHash`.
     - `chainHash(i) = sha256(Buffer.from(`${prevChainHash}:${records[i].leafHash}`, 'utf8'))`.
3. **Core Log & Nested Transaction Methods**:
   - `append(payload)`:
     - `payload` must be a `string`; throw `TypeError` otherwise.
     - Appends record at current `seq = wal.size` (visible immediately to `size`, `get(seq)`, `merkleRoot()`, and `getProof(seq)` inside the current transaction view) and returns `{ seq, payload, leafHash, chainHash }`.
   - `get(seq)`: returns `{ seq, payload, leafHash, chainHash }` (defensive copy) or `undefined` if out of `[0, wal.size)`.
   - `beginTx()`: opens a nested transaction / savepoint (`activeTxDepth` increments by `1`) and returns the new depth (`1, 2, ...`).
   - `commitTx()`:
     - Throws `Error` if `activeTxDepth === 0`.
     - Decrements `activeTxDepth` by `1`, keeping appended records intact (if depth reaches `0`, changes become durable).
   - `abortTx()`:
     - Throws `Error` if `activeTxDepth === 0`.
     - Rolls back all records appended since the matching `beginTx()`, decrements `activeTxDepth` by `1`, and restores `size`, `merkleRoot()`, and subsequent `seq` numbering cleanly.
4. **Merkle Inclusion Proofs**:
   - `getProof(seq)`:
     - Throws `RangeError` if `!Number.isInteger(seq) || seq < 0 || seq >= wal.size`.
     - Returns `{ seq, treeSize: wal.size, leafHash, root: wal.merkleRoot(), auditPath }` where `auditPath` is an ordered bottom-up array of `{ side: 'left' | 'right', hash: string }` steps following the exact RFC 6962 `k`-split recursion (`side: 'left'` means the sibling subtree hash sits to the left of the target path, i.e., `parentHash(sibling, acc)`; `side: 'right'` means `parentHash(acc, sibling)`).
   - `verifyInclusionProof(proof, payload)`:
     - Pure standalone function verifying structure, `treeSize >= 1`, `0 <= seq < treeSize`, recomputing `leafHash(seq, payload)` matches `proof.leafHash`, checking that the `side` directions and `auditPath.length` are structurally valid for `(seq, treeSize)` under RFC 6962 `k`-split (rejecting forged extra/wrong-side nodes!), and verifying the folded root equals `proof.root` in constant/safe lowercase-hex comparison. Returns `boolean` (never throws on malformed proof objects — returns `false`).
5. **Snapshot Export & Tamper-Checked Import**:
   - `exportSnapshot()`:
     - Throws `Error` if `activeTxDepth > 0` (cannot snapshot uncommitted transactions).
     - Returns `{ version: 1, treeSize: wal.size, merkleRoot: wal.merkleRoot(), tipChainHash, records: [...] }`.
   - `static fromSnapshot(snapshot)`:
     - Validates `version === 1`, contiguous `seq` `0..treeSize-1`, every `leafHash`, every `chainHash` link, `tipChainHash`, and `merkleRoot`. Throws `Error` on any tampering or schema mismatch; otherwise returns a restored `MerkleWal` instance.
