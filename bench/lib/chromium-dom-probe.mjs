#!/usr/bin/env node
/**
 * Zero-dependency Headless Chromium CDP DOM & SVG Geometry Probe (Node >= 24).
 *
 * Launches a local headless Chromium/Chrome/Edge instance via DevTools Protocol
 * over Node 24's built-in WebSocket, renders the target HTML or SVG file across
 * one or more viewports, and executes a deterministic geometry/contrast probe
 * inside Blink's live layout engine (0 LLM tokens).
 */
import { execFileSync, spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

let cachedBrowserBin = null

function findPlaywrightChromiumInDir(cacheRoot) {
  if (!cacheRoot || !existsSync(cacheRoot)) return null
  try {
    const dirs = readdirSync(cacheRoot)
      .filter((d) => d.startsWith('chromium-'))
      .sort()
      .reverse()
    for (const dir of dirs) {
      const candidates = [
        join(cacheRoot, dir, 'chrome-linux', 'chrome'),
        join(cacheRoot, dir, 'chrome-linux64', 'chrome'),
        join(cacheRoot, dir, 'chrome-win', 'chrome.exe'),
        join(cacheRoot, dir, 'chrome-win64', 'chrome.exe'),
      ]
      for (const c of candidates) {
        if (existsSync(c)) return c
      }
    }
  } catch {
    /* ignore permission errors */
  }
  return null
}

export function resolveChromiumExecutable() {
  if (cachedBrowserBin && existsSync(cachedBrowserBin)) return cachedBrowserBin

  const envBin = process.env.CHROME_BIN || process.env.CHROMIUM_BIN
  if (envBin && existsSync(envBin)) {
    cachedBrowserBin = envBin
    return envBin
  }

  if (process.platform === 'win32') {
    const roots = [
      process.env['PROGRAMFILES'],
      process.env['PROGRAMFILES(X86)'],
      process.env['LOCALAPPDATA'],
    ].filter(Boolean)
    const relPaths = [
      ['Google', 'Chrome', 'Application', 'chrome.exe'],
      ['Microsoft', 'Edge', 'Application', 'msedge.exe'],
      ['Chromium', 'Application', 'chrome.exe'],
    ]
    for (const r of roots) {
      for (const rel of relPaths) {
        const full = join(r, ...rel)
        if (existsSync(full)) {
          cachedBrowserBin = full
          return full
        }
      }
    }
    const pwWin = findPlaywrightChromiumInDir(join(process.env['LOCALAPPDATA'] || '', 'ms-playwright'))
    if (pwWin) {
      cachedBrowserBin = pwWin
      return pwWin
    }
  } else {
    const binNames = [
      'google-chrome',
      'google-chrome-stable',
      'chromium',
      'chromium-browser',
      'microsoft-edge',
      'microsoft-edge-stable',
    ]
    for (const name of binNames) {
      try {
        const found = execFileSync('which', [name], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
        if (found && existsSync(found)) {
          cachedBrowserBin = found
          return found
        }
      } catch {
        /* try next */
      }
    }
    const pwRoots = [
      process.env.PLAYWRIGHT_BROWSERS_PATH,
      join(homedir(), '.cache', 'ms-playwright'),
      '/ms-playwright',
    ].filter(Boolean)
    for (const r of pwRoots) {
      const pwBin = findPlaywrightChromiumInDir(r)
      if (pwBin) {
        cachedBrowserBin = pwBin
        return pwBin
      }
    }
  }

  throw new Error(
    'No headless Chromium/Chrome/Edge executable found. Install Chromium/Chrome or set CHROME_BIN.',
  )
}

function connectCdpWebSocket(wsUrl, timeoutMs) {
  return new Promise((resolvePromise, rejectPromise) => {
    const ws = new WebSocket(wsUrl)
    let nextId = 1
    const pending = new Map()
    const eventWaiters = new Map()

    const timer = setTimeout(() => {
      try {
        ws.close()
      } catch {
        /* ignore */
      }
      rejectPromise(new Error(`CDP WebSocket connection timed out after ${timeoutMs}ms`))
    }, timeoutMs)

    ws.addEventListener('open', () => {
      clearTimeout(timer)
      resolvePromise({
        send(method, params = {}) {
          return new Promise((res, rej) => {
            const id = nextId++
            const callTimer = setTimeout(() => {
              pending.delete(id)
              rej(new Error(`CDP call ${method} timed out`))
            }, timeoutMs)
            pending.set(id, { res, rej, callTimer })
            ws.send(JSON.stringify({ id, method, params }))
          })
        },
        waitForEvent(method, waitMs = timeoutMs) {
          return new Promise((res, rej) => {
            const evTimer = setTimeout(() => {
              eventWaiters.delete(method)
              rej(new Error(`Timed out waiting for CDP event ${method}`))
            }, waitMs)
            eventWaiters.set(method, { res, evTimer })
          })
        },
        close() {
          try {
            ws.close()
          } catch {
            /* ignore */
          }
        },
      })
    })

    ws.addEventListener('message', (ev) => {
      let msg
      try {
        msg = JSON.parse(typeof ev.data === 'string' ? ev.data : String(ev.data))
      } catch {
        return
      }
      if (typeof msg.id === 'number' && pending.has(msg.id)) {
        const entry = pending.get(msg.id)
        pending.delete(msg.id)
        clearTimeout(entry.callTimer)
        if (msg.error) entry.rej(new Error(`CDP ${msg.error.message || JSON.stringify(msg.error)}`))
        else entry.res(msg.result)
      } else if (msg.method && eventWaiters.has(msg.method)) {
        const waiter = eventWaiters.get(msg.method)
        eventWaiters.delete(msg.method)
        clearTimeout(waiter.evTimer)
        waiter.res(msg.params)
      }
    })

    ws.addEventListener('error', (err) => {
      clearTimeout(timer)
      for (const [, entry] of pending) {
        clearTimeout(entry.callTimer)
        entry.rej(new Error('CDP WebSocket error'))
      }
      pending.clear()
      rejectPromise(new Error(`CDP WebSocket error: ${err?.message ?? 'connection failed'}`))
    })
  })
}

async function waitForPageWebSocketUrl(port, timeoutMs) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    try {
      const resp = await fetch(`http://127.0.0.1:${port}/json/list`)
      if (resp.ok) {
        const targets = await resp.json()
        const page = Array.isArray(targets)
          ? targets.find((t) => t.type === 'page' && t.webSocketDebuggerUrl)
          : null
        if (page) return page.webSocketDebuggerUrl
      }
    } catch {
      /* retry */
    }
    await new Promise((r) => setTimeout(r, 40))
  }
  throw new Error(`Timed out discovering CDP page target on port ${port}`)
}

export async function probeDocumentInChromium({
  targetPath,
  viewports,
  probeExpression,
  timeoutMs = 15_000,
}) {
  const executable = resolveChromiumExecutable()
  const absTarget = resolve(targetPath)
  if (!existsSync(absTarget)) {
    throw new Error(`Target deliverable does not exist: ${absTarget}`)
  }
  const fileUrl = pathToFileURL(absTarget).href
  const profileDir = mkdtempSync(join(tmpdir(), 'smx-cdp-'))

  const child = spawn(
    executable,
    [
      '--headless=new',
      '--disable-gpu',
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--disable-dev-shm-usage',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-extensions',
      '--disable-background-networking',
      '--mute-audio',
      '--hide-scrollbars',
      '--force-color-profile=srgb',
      '--remote-debugging-port=0',
      `--user-data-dir=${profileDir}`,
      'about:blank',
    ],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  )

  let cdp = null
  try {
    const port = await new Promise((res, rej) => {
      let stderrBuf = ''
      const bootTimer = setTimeout(() => {
        rej(new Error(`Chromium failed to emit DevTools port within ${timeoutMs}ms: ${stderrBuf.slice(-400)}`))
      }, timeoutMs)

      const onData = (chunk) => {
        stderrBuf += chunk.toString('utf8')
        const m = stderrBuf.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//)
        if (m) {
          clearTimeout(bootTimer)
          child.stderr?.off('data', onData)
          res(Number(m[1]))
        }
      }
      child.stderr?.on('data', onData)
      child.once('error', (err) => {
        clearTimeout(bootTimer)
        rej(err)
      })
      child.once('exit', (code) => {
        clearTimeout(bootTimer)
        rej(new Error(`Chromium exited prematurely (code=${code}): ${stderrBuf.slice(-400)}`))
      })
    })

    const pageWsUrl = await waitForPageWebSocketUrl(port, timeoutMs)
    cdp = await connectCdpWebSocket(pageWsUrl, timeoutMs)
    await cdp.send('Page.enable')
    await cdp.send('Runtime.enable')

    const resultsByViewport = {}
    for (const vp of viewports) {
      await cdp.send('Emulation.setDeviceMetricsOverride', {
        width: vp.width,
        height: vp.height,
        deviceScaleFactor: 1,
        mobile: false,
      })

      const loadPromise = cdp.waitForEvent('Page.loadEventFired', timeoutMs).catch(() => null)
      await cdp.send('Page.navigate', { url: fileUrl })
      await loadPromise

      // Settle fonts and two animation frames so layout & SVG BBoxes are finalized
      const evalExpr = `(async () => {
        if (document.fonts && document.fonts.ready) {
          try { await Promise.race([document.fonts.ready, new Promise(r => setTimeout(r, 400))]); } catch {}
        }
        await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
        const fn = ${probeExpression};
        return await fn(${JSON.stringify(vp)});
      })()`

      const evalRes = await cdp.send('Runtime.evaluate', {
        expression: evalExpr,
        awaitPromise: true,
        returnByValue: true,
      })
      if (evalRes?.exceptionDetails) {
        const desc =
          evalRes.exceptionDetails.exception?.description ||
          evalRes.exceptionDetails.text ||
          'Probe script threw exception'
        throw new Error(`In-page probe exception (${vp.name}): ${desc}`)
      }
      resultsByViewport[vp.name] = evalRes?.result?.value ?? null
    }

    return { executable, viewports: resultsByViewport }
  } finally {
    try {
      cdp?.close()
    } catch {
      /* ignore */
    }
    try {
      child.kill('SIGKILL')
    } catch {
      /* ignore */
    }
    // Wait briefly on Windows for file locks to release before cleaning temp profile
    await new Promise((r) => setTimeout(r, 80))
    try {
      rmSync(profileDir, { recursive: true, force: true })
    } catch {
      /* ignore transient lock */
    }
  }
}

// CLI mode: `node chromium-dom-probe.mjs <spec.json>`
const isMain = Boolean(process.argv[1]) && pathToFileURL(resolve(process.argv[1])).href === import.meta.url
if (isMain) {
  const specPath = process.argv[2]
  if (!specPath) {
    console.error('Usage: node chromium-dom-probe.mjs <probe-spec.json>')
    process.exit(2)
  }
  const spec = JSON.parse(readFileSync(resolve(specPath), 'utf8'))
  probeDocumentInChromium(spec)
    .then((out) => {
      process.stdout.write(JSON.stringify(out))
    })
    .catch((err) => {
      process.stderr.write(`${err?.stack || err?.message || err}\n`)
      process.exit(1)
    })
}
