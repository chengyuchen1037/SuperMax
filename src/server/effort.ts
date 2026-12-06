/** Pure helpers for the reasoning-effort override (no host imports; unit-tested). */

export interface Selection { provider: string; model: string; reasoningEffort?: string }

/**
 * Highest effort for a model. Adapters list efforts least → greatest
 * (dsh-llm contract), so the last entry is the maximum. Returns undefined when
 * the model exposes no reasoning control.
 */
export function highestEffort(efforts: readonly { id: string }[] | undefined): string | undefined {
  if (!efforts || efforts.length === 0) return undefined
  return efforts[efforts.length - 1]!.id
}

export function sameRoute(a: Selection | null | undefined, b: Selection | null | undefined): boolean {
  return !!a && !!b && a.provider === b.provider && a.model === b.model
}

/** Selection that forces `max` on the current route, or undefined when nothing needs to change. */
export function maxSelection(current: Selection | undefined, max: string | undefined): Selection | undefined {
  if (!current || !max || current.reasoningEffort === max) return undefined
  return { provider: current.provider, model: current.model, reasoningEffort: max }
}

/**
 * Selection to restore when SuperMax turns off.
 *
 * - Same route as when SuperMax turned on: restore that exact effort, or the
 *   adapter default when none was pinned.
 * - The user switched models while SuperMax was on: keep the new route and fall
 *   back to its adapter default effort (we never undo a user's model switch).
 */
export function restoreSelection(current: Selection | undefined, before: Selection | null): Selection | undefined {
  if (!current) return undefined
  const base = { provider: current.provider, model: current.model }
  if (before && sameRoute(before, current) && before.reasoningEffort !== undefined) {
    return { ...base, reasoningEffort: before.reasoningEffort }
  }
  return base
}
