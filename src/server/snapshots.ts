/**
 * Ephemeral Best-of-Echo workspace snapshot archive (Route B — Anti-Regression Guard).
 *
 * Inspired by Darwin Gödel Machine (arXiv:2505.22954) stepping-stone archiving:
 * stores the highest-scoring verified artifact snapshot outside the user's
 * workspace (`os.tmpdir()`) so late-echo regressions (`ERR`) can be detected
 * and cleanly rolled back without polluting project directories or git status.
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'

const MAX_SNAPSHOT_FILE_BYTES = 4 * 1024 * 1024

interface SnapshotManifest {
  readonly echo: number
  readonly score: number
  readonly files: readonly string[]
}

function sanitizeSessionKey(sessionId: string): string {
  const cleaned = sessionId.replace(/[^A-Za-z0-9_.-]/g, '_').slice(0, 80)
  return cleaned || 'default-session'
}

function sessionSnapshotRoot(sessionId: string): string {
  return join(tmpdir(), 'dsh-supermax-snapshots', sanitizeSessionKey(sessionId))
}

export function safeResolveWorkspaceArtifact(
  workspaceDir: string,
  candidatePath: string,
): { abs: string; rel: string } | null {
  if (!candidatePath || typeof candidatePath !== 'string') return null
  const root = resolve(workspaceDir)
  const target = isAbsolute(candidatePath) ? resolve(candidatePath) : resolve(root, candidatePath)
  const rel = relative(root, target)
  if (!rel || rel.startsWith('..') || isAbsolute(rel)) return null
  return { abs: target, rel: rel.replace(/\\/g, '/') }
}

/** Save the current workspace artifacts as the new Best-of-Echo checkpoint in OS temp storage. */
export function captureBestEchoSnapshot(opts: {
  sessionId: string
  workspaceDir: string
  echo: number
  score: number
  artifactPaths: readonly string[]
}): string[] {
  if (!opts.sessionId || !opts.artifactPaths.length) return []
  const root = sessionSnapshotRoot(opts.sessionId)
  const filesDir = join(root, 'best-files')
  const captured: string[] = []
  const seen = new Set<string>()

  try {
    rmSync(filesDir, { recursive: true, force: true })
    mkdirSync(filesDir, { recursive: true })

    for (const raw of opts.artifactPaths) {
      const resolved = safeResolveWorkspaceArtifact(opts.workspaceDir, raw)
      if (!resolved || seen.has(resolved.rel)) continue
      seen.add(resolved.rel)
      if (!existsSync(resolved.abs)) continue
      const st = statSync(resolved.abs)
      if (!st.isFile() || st.size > MAX_SNAPSHOT_FILE_BYTES) continue
      const dest = join(filesDir, resolved.rel)
      mkdirSync(dirname(dest), { recursive: true })
      copyFileSync(resolved.abs, dest)
      captured.push(resolved.rel)
    }

    const manifest: SnapshotManifest = {
      echo: opts.echo,
      score: opts.score,
      files: captured,
    }
    writeFileSync(join(root, 'manifest.json'), JSON.stringify(manifest), 'utf8')
    return captured
  } catch {
    return []
  }
}

/** Restore previously captured Best-of-Echo artifacts back into the workspace on regression rollback. */
export function restoreBestEchoSnapshot(opts: {
  sessionId: string
  workspaceDir: string
}): { restoredEcho: number | null; restoredFiles: string[] } {
  if (!opts.sessionId) return { restoredEcho: null, restoredFiles: [] }
  const root = sessionSnapshotRoot(opts.sessionId)
  const manifestPath = join(root, 'manifest.json')
  const filesDir = join(root, 'best-files')
  if (!existsSync(manifestPath) || !existsSync(filesDir)) {
    return { restoredEcho: null, restoredFiles: [] }
  }

  try {
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as SnapshotManifest
    const restored: string[] = []
    for (const relPath of manifest.files ?? []) {
      const resolved = safeResolveWorkspaceArtifact(opts.workspaceDir, relPath)
      if (!resolved) continue
      const src = join(filesDir, resolved.rel)
      if (!existsSync(src)) continue
      mkdirSync(dirname(resolved.abs), { recursive: true })
      copyFileSync(src, resolved.abs)
      restored.push(resolved.rel)
    }
    return {
      restoredEcho: typeof manifest.echo === 'number' ? manifest.echo : null,
      restoredFiles: restored,
    }
  } catch {
    return { restoredEcho: null, restoredFiles: [] }
  }
}

/** Clean up ephemeral OS temp snapshots for a finished or aborted session turn. */
export function cleanupSessionSnapshots(sessionId: string | undefined): void {
  if (!sessionId) return
  try {
    rmSync(sessionSnapshotRoot(sessionId), { recursive: true, force: true })
  } catch {
    /* best effort */
  }
}
