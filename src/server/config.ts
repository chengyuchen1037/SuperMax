/**
 * Plugin configuration. Validated by hand (no schemastery dependency) so the
 * plugin fails loudly at load on a malformed row instead of silently ignoring it.
 */
import { DEFAULTS } from '../shared/constants.ts'

export interface SuperMaxConfig {
  readonly defaultOn: boolean
  readonly tokenMultiplier: number
  readonly minEchoes: number
  readonly softMaxEchoes: number
  readonly passScore: number
  readonly maxConsecutiveEmptySteers: number
}

const KEYS = Object.keys(DEFAULTS) as (keyof SuperMaxConfig)[]

export function resolveConfig(raw: unknown): SuperMaxConfig {
  const input = (raw ?? {}) as Record<string, unknown>
  if (typeof input !== 'object' || Array.isArray(input)) throw new Error('SuperMax config must be an object')
  const unknown = Object.keys(input).filter((k) => !(KEYS as string[]).includes(k))
  if (unknown.length > 0) throw new Error(`SuperMax config has unknown key(s): ${unknown.join(', ')}`)

  const bool = (k: 'defaultOn'): boolean => {
    const v = input[k] ?? DEFAULTS[k]
    if (typeof v !== 'boolean') throw new Error(`SuperMax config \`${k}\` must be a boolean`)
    return v
  }
  const int = (k: 'tokenMultiplier' | 'minEchoes' | 'softMaxEchoes' | 'maxConsecutiveEmptySteers', min: number): number => {
    const v = input[k] ?? DEFAULTS[k]
    if (typeof v !== 'number' || !Number.isInteger(v) || v < min) throw new Error(`SuperMax config \`${k}\` must be an integer >= ${min}`)
    return v
  }
  const score = (): number => {
    const v = input.passScore ?? DEFAULTS.passScore
    if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0 || v > 10) {
      throw new Error('SuperMax config `passScore` must be a number in (0, 10]')
    }
    return v
  }

  const cfg: SuperMaxConfig = {
    defaultOn: bool('defaultOn'),
    tokenMultiplier: int('tokenMultiplier', 1),
    minEchoes: int('minEchoes', 1),
    softMaxEchoes: int('softMaxEchoes', 1),
    passScore: score(),
    maxConsecutiveEmptySteers: int('maxConsecutiveEmptySteers', 1),
  }
  if (cfg.softMaxEchoes < cfg.minEchoes) throw new Error('SuperMax config `softMaxEchoes` must be >= `minEchoes`')
  return cfg
}
