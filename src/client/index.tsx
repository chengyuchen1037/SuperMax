/**
 * SuperMax: browser half.
 *
 * Renders the pure-icon+label frosted-rim flowing pill in the composer tool row
 * (`conversation.input.left`) paired with a minimal side hint:
 *   - OFF: token consumption warning ("注意：开启将极大增加token消耗")
 *   - ON:  active iteration index only ("Echo 0", "Echo 1", ...)
 */
import * as React from 'react'
import { COMMAND, NS, PROJECTION_KEY } from '../shared/constants.ts'
import { en, zh } from './i18n.ts'
import { CSS } from './styles.ts'

interface View {
  on: boolean
  pending: boolean
  tokenMultiplier: number
  minEchoes: number
  phase: 'idle' | 'planning' | 'echo' | 'accepted'
  echo: number
  requiredEchoes: number
  lastScore: number | null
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
  return {
    on: v.on,
    pending: v.pending === true,
    tokenMultiplier: typeof v.tokenMultiplier === 'number' ? v.tokenMultiplier : 4,
    minEchoes: typeof v.minEchoes === 'number' ? v.minEchoes : 4,
    phase,
    echo: typeof v.echo === 'number' ? v.echo : 0,
    requiredEchoes: typeof v.requiredEchoes === 'number' ? v.requiredEchoes : 4,
    lastScore: typeof v.lastScore === 'number' ? v.lastScore : null,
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
      const [error, setError] = React.useState<string | null>(null)

      if (!view) return null

      const on = view.on
      const pending = busy || view.pending

      const toggle = async (): Promise<void> => {
        if (pending) return
        setBusy(true)
        setError(null)
        try {
          const command = `/${COMMAND} ${on ? 'off' : 'on'}`
          const result = await ctx.remote.commands.execute(props.sessionId, command, [])
          if (result && result.ok === false) {
            const e = result.error ?? {}
            setError(t('error.failed', { message: `${e.message ?? 'unknown error'}${e.code ? ` (${e.code})` : ''}` }))
          } else if (result && result.ok && result.value === undefined) {
            setError(t('error.failed', { message: `unknown command ${command}` }))
          }
        } catch (e) {
          setError(t('error.failed', { message: e instanceof Error ? e.message : String(e) }))
        } finally {
          setBusy(false)
        }
      }

      const title = pending ? t('button.pending') : on ? t('button.on') : t('button.off', { minEchoes: view.minEchoes })
      // Active echo number: 0 while idle/planning, 1..N while actively executing that echo
      const activeEcho = view.phase === 'echo' ? view.echo + 1 : view.echo
      const hintLong = on ? t('hint.echo', { echo: activeEcho }) : t('hint.off')
      const hintShort = on ? t('hint.echo', { echo: activeEcho }) : t('hint.offShort')
      const hintDetail = on ? hintLong : t('hint.detail', { minEchoes: view.minEchoes })

      return (
        <span className="smx_root" data-supermax-root="">
          <button
            type="button"
            className="smx_btn"
            data-supermax-button=""
            data-on={String(on)}
            data-pending={String(pending)}
            data-phase={view.phase}
            aria-pressed={on}
            aria-label={title}
            title={error ?? title}
            disabled={pending}
            onClick={toggle}
          >
            <span className="smx_clip" aria-hidden="true">
              <span className="smx_wave_base" />
              <span className="smx_wave_overtake" />
            </span>
            <span className="smx_frost_rim" aria-hidden="true" />
            <span className="smx_frost_grain" aria-hidden="true" />
            <span className="smx_fg">
              <BoltIcon />
              <span className="smx_label">{t('button.label')}</span>
            </span>
          </button>
          <span className="smx_hint" data-supermax-hint="" data-on={String(on)} title={hintDetail}>
            <span className="smx_hint_long">{hintLong}</span>
            <span className="smx_hint_short">{hintShort}</span>
          </span>
          {error ? <span className="smx_err" role="alert">{error}</span> : null}
        </span>
      )
    }
  },
}
