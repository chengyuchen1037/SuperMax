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

/** Defaults; every one is overridable from the plugin config row. */
export const DEFAULTS = {
  /** Start every new top-level session with SuperMax on (useful for headless/CI). */
  defaultOn: false,
  /** Reference minimum token multiplier for SuperMax runs. */
  tokenMultiplier: 4,
  /** Hard minimum number of echo iterations before delivery is allowed. */
  minEchoes: 4,
  /** Soft suggestion; beyond this the model is asked to self-assess, never forced to stop. */
  softMaxEchoes: 8,
  /** Minimum weighted score (0–10) required to pass acceptance. */
  passScore: 8,
  /** Safety valve only for pure zero-tool refusal stalls; normal tool-using echoes have NO cap. */
  maxConsecutiveEmptySteers: 6,
} as const
