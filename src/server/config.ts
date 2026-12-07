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
  readonly policyGuidance: string
  readonly reviewerGuidance: string
}

const KEYS = Object.keys(DEFAULTS) as (keyof SuperMaxConfig)[]
const MAX_GUIDANCE_CHARS = 2000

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
  const guidance = (k: 'policyGuidance' | 'reviewerGuidance'): string => {
    const v = input[k] ?? DEFAULTS[k]
    if (typeof v !== 'string') throw new Error(`SuperMax config \`${k}\` must be a string`)
    if (v.length > MAX_GUIDANCE_CHARS) {
      throw new Error(`SuperMax config \`${k}\` exceeds RRSI budget (${MAX_GUIDANCE_CHARS} chars)`)
    }
    return v.trim()
  }

  const cfg: SuperMaxConfig = {
    defaultOn: bool('defaultOn'),
    tokenMultiplier: int('tokenMultiplier', 1),
    minEchoes: int('minEchoes', 1),
    softMaxEchoes: int('softMaxEchoes', 1),
    passScore: score(),
    maxConsecutiveEmptySteers: int('maxConsecutiveEmptySteers', 1),
    policyGuidance: guidance('policyGuidance'),
    reviewerGuidance: guidance('reviewerGuidance'),
  }
  if (cfg.softMaxEchoes < cfg.minEchoes) throw new Error('SuperMax config `softMaxEchoes` must be >= `minEchoes`')
  return cfg
}
