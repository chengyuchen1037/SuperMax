/** Identifiers shared by the server and client halves. Keep them stable: they are persisted in session logs. */

/** npm package name; also the client module id. */
export const PACKAGE_NAME = 'dsh-supermax'

/** Plugin namespace used for locale dictionaries and CSS markers. */
export const NS = 'supermax'

/** Slash command (without the leading slash). */
export const COMMAND = 'supermax'

/** Session projection key read by the client via useProjection(). */
export const PROJECTION_KEY = 'supermax'

/** `source.kind` stamped on every model-facing message SuperMax injects. Never `user` or `goal`. */
export const SOURCE_KIND = 'supermax'

/** Model-facing gate tools. */
export const PLAN_TOOL = 'supermax_plan'
export const SUBMIT_TOOL = 'supermax_submit'

/** Selectable soft iteration preference tiers surfaced in the composer popover and `/supermax 2|4|8`. */
export const ECHO_TIERS = [2, 4, 8] as const
export type EchoTier = (typeof ECHO_TIERS)[number]

/** Map any positive echo integer to the nearest UI tier badge (`2`, `4`, or `8`). */
export function normalizeEchoTier(value: number): EchoTier {
  if (value <= 2) return 2
  if (value >= 7) return 8
  return 4
}

/** Compute an adaptive soft upper prompt boundary for a chosen target echo preference. */
export function softMaxForTarget(targetEchoes: number, configuredSoftMax: number): number {
  if (targetEchoes <= 2) return Math.max(4, targetEchoes * 2)
  if (targetEchoes >= 8) return Math.max(configuredSoftMax, targetEchoes + 4)
  return Math.max(configuredSoftMax, targetEchoes * 2)
}

/** Defaults; every one is overridable from the plugin config row. */
export const DEFAULTS = {
  /** Start every new top-level session with SuperMax on (useful for headless/CI). */
  defaultOn: false,
  /** Reference minimum token multiplier for SuperMax runs. */
  tokenMultiplier: 4,
  /** Default target number of reviewed echo iterations when no session tier override is set. */
  minEchoes: 4,
  /** Soft suggestion; beyond this the model is asked to self-assess, never forced to stop. */
  softMaxEchoes: 8,
  /** Minimum weighted score (0–10) required to pass acceptance. */
  passScore: 8,
  /** Safety valve only for pure zero-tool refusal stalls; normal tool-using echoes have NO cap. */
  maxConsecutiveEmptySteers: 6,
  /** Optional bounded policy overlay evolved via Route A Regularized Harness RSI (<= 2000 chars). */
  policyGuidance: '',
  /** Optional bounded reviewer calibration overlay evolved via Route A Regularized Harness RSI (<= 2000 chars). */
  reviewerGuidance: '',
} as const
