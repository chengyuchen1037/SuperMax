import { test } from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { CSS } from '../src/client/styles.ts'

interface VNode {
  type: unknown
  props: Record<string, any>
  children: unknown[]
}

function collectByClass(node: unknown, targetClass: string): VNode[] {
  if (!node || typeof node !== 'object') return []
  const v = node as VNode
  const cls = typeof v.props?.className === 'string' ? v.props.className.split(/\s+/) : []
  const out: VNode[] = cls.includes(targetClass) ? [v] : []
  for (const child of v.children ?? []) {
    out.push(...collectByClass(child, targetClass))
  }
  return out
}

test('active capsule & upward tier popover CSS avoid corner bleed, use smx_ prefixes, and respect reduced motion', () => {
  assert.doesNotMatch(CSS, /backdrop-filter\s*:/, 'frost rim must not rely on backdrop-filter')
  assert.doesNotMatch(CSS, /mask-image\s*:/, 'frost rim must not rely on mask-image')
  assert.match(CSS, /\.smx_btn\[data-on="true"\]\s*\.smx_clip\s*\{[^}]*clip-path:\s*inset\(0 round 999px\)/s)
  assert.match(CSS, /\.smx_btn\[data-on="true"\]\s*\.smx_clip\s*\{[^}]*isolation:\s*isolate/s)
  assert.match(CSS, /\.smx_tier_pop\s*\{[^}]*bottom:\s*calc\(100%\s*\+\s*7px\)/s, 'tier popover must anchor above button')

  const activeBtnRule = CSS.match(/\.smx_btn\[data-on="true"\],\s*\.smx_btn\[data-on="true"\]:hover:not\(:disabled\)\s*\{([^}]*)\}/s)
  assert.ok(activeBtnRule, 'active button rule should exist')
  assert.match(activeBtnRule[1]!, /background-color:\s*transparent/)
  assert.match(activeBtnRule[1]!, /background-image:\s*none/)
  assert.match(activeBtnRule[1]!, /animation:\s*smx-flow\b/)
  assert.match(CSS, /@media\s*\(prefers-reduced-motion:\s*reduce\)/)
})

test('SuperMaxControl renders 2/4/8 upward tier popover and nests wave/frost layers inside .smx_clip', async () => {
  const res = await build({
    entryPoints: ['src/client/index.tsx'],
    bundle: true,
    write: false,
    format: 'cjs',
    platform: 'browser',
    target: 'es2022',
    external: ['react'],
    jsx: 'transform',
    jsxFactory: 'React.createElement',
    jsxFragment: 'React.Fragment',
  })

  const executedCommands: string[] = []
  const reactStub = {
    Fragment: Symbol.for('react.fragment'),
    createElement(type: unknown, props: Record<string, any> | null, ...children: unknown[]): VNode {
      return { type, props: props ?? {}, children: children.flat() }
    },
    useState<T>(init: T): [T, (v: T | ((p: T) => T)) => void] {
      return [init, () => {}]
    },
    useRef<T>(init: T): { current: T } {
      return { current: init }
    },
    useEffect() {},
  }

  const mod = { exports: {} as any }
  const fn = new Function('module', 'exports', 'require', res.outputFiles[0]!.text)
  fn(mod, mod.exports, (id: string) => {
    if (id === 'react') return reactStub
    throw new Error(`unexpected import: ${id}`)
  })

  const plugin = mod.exports.default ?? mod.exports
  let registeredComponent: ((props: any) => VNode) | null = null
  plugin.apply({
    effect() {},
    locale: { register() {} },
    remote: {
      commands: {
        async execute(_sid: string, cmd: string) {
          executedCommands.push(cmd)
          return { ok: true, value: {} }
        },
      },
    },
    slots: {
      inject(_slot: string, factory: () => unknown) {
        factory()
      },
      register(_meta: unknown, comp: (props: any) => VNode) {
        registeredComponent = comp
      },
    },
  })

  assert.ok(registeredComponent, 'SuperMaxControl should register into conversation.input.left')
  const tree = (registeredComponent as (props: any) => VNode)({
    sessionId: 'sess-1',
    t: (k: string) => (k === 'button.label' ? 'SuperMax' : k),
    useProjection: () => ({
      on: true,
      pending: false,
      tokenMultiplier: 4,
      minEchoes: 8,
      preferredEchoes: 8,
      phase: 'idle',
      echo: 0,
      requiredEchoes: 8,
      lastScore: null,
      bestEcho: null,
      bestScore: null,
    }),
  })

  const btns = collectByClass(tree, 'smx_btn')
  assert.equal(btns.length, 1)
  assert.equal(btns[0]!.props['data-tier'], '8')
  const clips = collectByClass(btns[0], 'smx_clip')
  assert.equal(clips.length, 1)

  for (const layerClass of ['smx_wave_base', 'smx_wave_overtake', 'smx_frost_rim', 'smx_frost_grain']) {
    assert.equal(collectByClass(clips[0], layerClass).length, 1, `${layerClass} must be inside .smx_clip`)
    const directOutside = (btns[0]!.children as VNode[]).filter(
      (c) => typeof c?.props?.className === 'string' && c.props.className.split(/\s+/).includes(layerClass),
    )
    assert.equal(directOutside.length, 0, `${layerClass} must not sit unclipped on .smx_btn`)
  }

  const popovers = collectByClass(tree, 'smx_tier_pop')
  assert.equal(popovers.length, 1, 'upward tier popover must render')
  const tierOpts = collectByClass(popovers[0], 'smx_tier_opt')
  assert.equal(tierOpts.length, 3, 'must render exactly 2, 4, 8 tier buttons')
  assert.deepEqual(
    tierOpts.map((n) => n.props['data-supermax-tier']),
    ['2', '4', '8'],
  )
  assert.deepEqual(
    tierOpts.map((n) => n.props['data-active']),
    ['false', 'false', 'true'],
  )

  // Clicking tier 2 dispatches `/supermax 2`
  await tierOpts[0]!.props.onClick()
  assert.deepEqual(executedCommands, ['/supermax 2'])
})
