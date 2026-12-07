/**
 * SuperMax: browser half.
 *
 * Renders the pure-icon+label frosted-rim flowing pill in the composer tool row
 * (`conversation.input.left`) paired with:
 *   - An upward-popping soft iteration tier selector (`2`, `4`, `8` echoes) anchored
 *     directly above the SuperMax button upon activation
 *   - A minimal side status hint:
 *       OFF: token consumption warning ("注意：开启将极大增加token消耗")
 *       ON:  active iteration index + soft tier ("Echo 0 · ~4", "Echo 1 · ~8", ...)
 */
import * as React from 'react'
import {
  COMMAND,
  ECHO_TIERS,
  normalizeEchoTier,
  NS,
  PROJECTION_KEY,
  type EchoTier,
} from '../shared/constants.ts'
import { en, zh } from './i18n.ts'
import { CSS } from './styles.ts'

interface View {
  on: boolean
  pending: boolean
  tokenMultiplier: number
  minEchoes: number
  preferredEchoes: EchoTier
  phase: 'idle' | 'planning' | 'echo' | 'accepted'
  echo: number
  requiredEchoes: number
  lastScore: number | null
  bestEcho: number | null
  bestScore: number | null
}

interface SlotProps {
  sessionId: string
  useProjection?: (key: string) => unknown
  t?: (key: string, vars?: Record<string, unknown>) => string
}

function readView(raw: unknown): View | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const v = raw as Partial<View>
  if (typeof v.on !== 'boolean') return undefined
  const phase = v.phase === 'planning' || v.phase === 'echo' || v.phase === 'accepted' ? v.phase : 'idle'
  const minEchoes = typeof v.minEchoes === 'number' ? v.minEchoes : 4
  const preferredEchoes: EchoTier =
    v.preferredEchoes === 2 || v.preferredEchoes === 4 || v.preferredEchoes === 8
      ? v.preferredEchoes
      : normalizeEchoTier(minEchoes)
  return {
    on: v.on,
    pending: v.pending === true,
    tokenMultiplier: typeof v.tokenMultiplier === 'number' ? v.tokenMultiplier : 4,
    minEchoes,
    preferredEchoes,
    phase,
    echo: typeof v.echo === 'number' ? v.echo : 0,
    requiredEchoes: typeof v.requiredEchoes === 'number' ? v.requiredEchoes : preferredEchoes,
    lastScore: typeof v.lastScore === 'number' ? v.lastScore : null,
    bestEcho: typeof v.bestEcho === 'number' ? v.bestEcho : null,
    bestScore: typeof v.bestScore === 'number' ? v.bestScore : null,
  }
}

function BoltIcon(): React.ReactElement {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
      <path d="M9.2 1.5 3.6 9h3.7l-.9 5.5L12.4 7H8.6l.6-5.5Z" fill="currentColor" />
    </svg>
  )
}

export default {
  inject: ['slots', 'remote', 'remote.commands', 'locale'],

  apply(ctx: any): void {
    ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'supermax: dictionaries')

    ctx.effect(() => {
      if (typeof document === 'undefined') return () => {}
      const marker = `${NS}/client.css`
      if (document.querySelector(`style[data-plugin-css="${marker}"]`)) return () => {}
      const tag = document.createElement('style')
      tag.dataset.plugin = NS
      tag.dataset.pluginCss = marker
      tag.textContent = CSS
      document.head.appendChild(tag)
      return () => tag.remove()
    }, 'supermax: styles')

    ctx.slots.inject('conversation.input.left', () =>
      ctx.slots.register(
        {
          name: 'conversation.input.left',
          id: NS,
          order: 30,
          locale: NS,
        },
        SuperMaxControl,
      ),
    )

    function SuperMaxControl(props: SlotProps): React.ReactElement | null {
      const t = typeof props.t === 'function' ? props.t : (k: string) => k
      const view = readView(props.useProjection?.(PROJECTION_KEY))
      const [busy, setBusy] = React.useState(false)
      const [popoverOpen, setPopoverOpen] = React.useState(false)
      const [pinnedOpen, setPinnedOpen] = React.useState(false)
      const [error, setError] = React.useState<string | null>(null)
      const rootRef =
        typeof React.useRef === 'function'
          ? React.useRef<HTMLSpanElement | null>(null)
          : ({ current: null } as { current: HTMLSpanElement | null })
      const hoverTimerRef =
        typeof React.useRef === 'function'
          ? React.useRef<ReturnType<typeof setTimeout> | null>(null)
          : ({ current: null } as { current: ReturnType<typeof setTimeout> | null })
      const prevOnRef =
        typeof React.useRef === 'function'
          ? React.useRef<boolean>(Boolean(view?.on))
          : ({ current: Boolean(view?.on) } as { current: boolean })

      const on = view?.on === true

      const clearHoverTimer = () => {
        if (hoverTimerRef.current !== null) {
          clearTimeout(hoverTimerRef.current)
          hoverTimerRef.current = null
        }
      }

      if (typeof React.useEffect === 'function') {
        React.useEffect(() => {
          const wasOn = prevOnRef.current
          prevOnRef.current = on
          if (!wasOn && on) {
            setPopoverOpen(true)
            setPinnedOpen(true)
          } else if (wasOn && !on) {
            setPopoverOpen(false)
            setPinnedOpen(false)
          }
        }, [on])

        React.useEffect(() => {
          if (!on || !popoverOpen || typeof document === 'undefined') return
          const onDocPointer = (ev: MouseEvent) => {
            const el = rootRef.current
            if (el && ev.target instanceof Node && !el.contains(ev.target)) {
              setPopoverOpen(false)
              setPinnedOpen(false)
            }
          }
          const onDocKey = (ev: KeyboardEvent) => {
            if (ev.key === 'Escape') {
              setPopoverOpen(false)
              setPinnedOpen(false)
            }
          }
          document.addEventListener('mousedown', onDocPointer, true)
          document.addEventListener('keydown', onDocKey, true)
          return () => {
            document.removeEventListener('mousedown', onDocPointer, true)
            document.removeEventListener('keydown', onDocKey, true)
          }
        }, [on, popoverOpen])
      }

      if (!view) return null

      const pending = busy || view.pending
      const activeTier = view.preferredEchoes

      const runCommand = async (arg: string): Promise<boolean> => {
        if (pending) return false
        setBusy(true)
        setError(null)
        try {
          const command = `/${COMMAND} ${arg}`
          const result = await ctx.remote.commands.execute(props.sessionId, command, [])
          if (result && result.ok === false) {
            const e = result.error ?? {}
            setError(t('error.failed', { message: `${e.message ?? 'unknown error'}${e.code ? ` (${e.code})` : ''}` }))
            return false
          } else if (result && result.ok && result.value === undefined) {
            setError(t('error.failed', { message: `unknown command ${command}` }))
            return false
          }
          return true
        } catch (e) {
          setError(t('error.failed', { message: e instanceof Error ? e.message : String(e) }))
          return false
        } finally {
          setBusy(false)
        }
      }

      const toggle = async (): Promise<void> => {
        if (pending) return
        clearHoverTimer()
        if (!on) {
          const ok = await runCommand('on')
          if (ok) {
            setPopoverOpen(true)
            setPinnedOpen(true)
          }
        } else {
          setPopoverOpen(false)
          setPinnedOpen(false)
          await runCommand('off')
        }
      }

      const selectTier = async (tier: EchoTier): Promise<void> => {
        if (pending) return
        clearHoverTimer()
        if (on && tier === activeTier) {
          setPopoverOpen(true)
          return
        }
        const ok = await runCommand(String(tier))
        if (ok) {
          setPopoverOpen(true)
          setPinnedOpen(true)
        }
      }

      const title = pending
        ? t('button.pending')
        : on
          ? t('button.on', { tier: activeTier })
          : t('button.off', { minEchoes: activeTier })
      const activeEcho = view.phase === 'echo' ? view.echo + 1 : view.echo
      const hintLong = on ? t('hint.echo', { echo: activeEcho, tier: activeTier }) : t('hint.off')
      const hintShort = on ? t('hint.echo', { echo: activeEcho, tier: activeTier }) : t('hint.offShort')
      const hintDetail = on ? t('hint.detail', { tier: activeTier }) : t('hint.off')
      const showTiers = on && popoverOpen

      return (
        <span ref={rootRef} className="smx_root" data-supermax-root="">
          <span
            className="smx_anchor"
            onMouseEnter={() => {
              clearHoverTimer()
              if (on) setPopoverOpen(true)
            }}
            onMouseLeave={() => {
              clearHoverTimer()
              if (on && !pinnedOpen) {
                hoverTimerRef.current = setTimeout(() => {
                  setPopoverOpen(false)
                }, 180)
              }
            }}
          >
            <span
              className="smx_tier_pop"
              role="group"
              aria-label={t('tier.groupLabel')}
              data-supermax-tiers=""
              data-open={String(showTiers)}
            >
              <span className="smx_tier_tag">{t('tier.prefix')}</span>
              {ECHO_TIERS.map((tier) => {
                const isSelected = activeTier === tier
                return (
                  <button
                    key={tier}
                    type="button"
                    className="smx_tier_opt"
                    data-supermax-tier={String(tier)}
                    data-active={String(isSelected)}
                    aria-pressed={isSelected}
                    title={t('tier.optionTitle', { tier })}
                    disabled={pending}
                    onClick={() => selectTier(tier)}
                  >
                    {tier}
                  </button>
                )
              })}
            </span>

            <button
              type="button"
              className="smx_btn"
              data-supermax-button=""
              data-on={String(on)}
              data-tier={String(activeTier)}
              data-pending={String(pending)}
              data-phase={view.phase}
              aria-pressed={on}
              aria-expanded={showTiers}
              aria-label={title}
              title={error ?? title}
              disabled={pending}
              onClick={toggle}
            >
              <span className="smx_clip" aria-hidden="true">
                <span className="smx_wave_base" />
                <span className="smx_wave_overtake" />
                <span className="smx_frost_rim" />
                <span className="smx_frost_grain" />
              </span>
              <span className="smx_fg">
                <BoltIcon />
                <span className="smx_label">{t('button.label')}</span>
              </span>
            </button>
          </span>

          <span
            className="smx_hint"
            data-supermax-hint=""
            data-on={String(on)}
            title={hintDetail}
            onClick={() => {
              if (on) {
                setPopoverOpen((prev) => {
                  const next = !prev
                  setPinnedOpen(next)
                  return next
                })
              }
            }}
          >
            <span className="smx_hint_long">{hintLong}</span>
            <span className="smx_hint_short">{hintShort}</span>
          </span>
          {error ? <span className="smx_err" role="alert">{error}</span> : null}
        </span>
      )
    }
  },
}
