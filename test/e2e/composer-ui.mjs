// Playwright UI verification for the SuperMax composer toggle & 2/4/8 upward tier popover:
//   node test/e2e/composer-ui.mjs <url> [outDir]
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

const [url, out = './shots'] = process.argv.slice(2)
mkdirSync(out, { recursive: true })
const report = { checks: [] }
const check = (name, pass, detail) => report.checks.push({ name, pass: !!pass, detail })

const browser = await chromium.launch()

async function openPage(opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'zh-CN', ...opts })
  const page = await ctx.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 300)))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text().slice(0, 300))
  })
  await page.goto(url, { waitUntil: 'networkidle', timeout: 60000 })
  await page.waitForTimeout(2500)
  for (const label of ['Continue', '继续', '我知道了']) {
    const b = page.getByRole('button', { name: label })
    if (await b.count()) {
      await b.first().click().catch(() => {})
      await page.waitForTimeout(800)
    }
  }
  await page.waitForTimeout(1000)
  return { ctx, page, errors }
}

const btnSel = '[data-supermax-button]'
const hintSel = '[data-supermax-hint]'
const popSel = '[data-supermax-tiers]'
const effortChip = async (page) => {
  const txt = await page.locator('button:has-text("DeepSeek-")').first().innerText().catch(() => '')
  return txt.replace(/\s+/g, ' ').trim()
}

{
  const { ctx, page, errors } = await openPage()
  const btn = page.locator(btnSel).first()
  const pop = page.locator(popSel).first()
  check('button renders', (await btn.count()) === 1)
  check('starts OFF', (await btn.getAttribute('data-on')) === 'false')
  check('tier popover closed when OFF', (await pop.getAttribute('data-open')) === 'false')

  const hintOff = await page.locator(hintSel).first().innerText().catch(() => '')
  check('token warning visible when OFF', /token/i.test(hintOff) && hintOff.length > 0, hintOff)
  const chip0 = await effortChip(page)
  await page.screenshot({ path: join(out, '01-off.png') }).catch(() => {})

  await btn.click()
  await page
    .waitForFunction((s) => document.querySelector(s)?.getAttribute('data-on') === 'true', btnSel, { timeout: 15000 })
    .catch(() => {})
  await page.waitForTimeout(1000)
  check('click turns ON', (await btn.getAttribute('data-on')) === 'true')

  // Verify 2/4/8 upward tier popover opens above button
  const popOpen = await pop.getAttribute('data-open')
  check('tier popover opens upon clicking SuperMax', popOpen === 'true', popOpen)
  const btnBox = await btn.boundingBox()
  const popBox = await pop.boundingBox()
  check(
    'tier popover positioned strictly above SuperMax button',
    Boolean(btnBox && popBox && popBox.y + popBox.height <= btnBox.y + 2),
    { btnBox, popBox },
  )
  const tierLabels = await page.locator('[data-supermax-tier]').allInnerTexts()
  check('tier popover shows 2, 4, 8 tiers', tierLabels.join(',') === '2,4,8', tierLabels)
  check('tier 4 active by default', (await page.locator('[data-supermax-tier="4"]').getAttribute('data-active')) === 'true')
  await page.screenshot({ path: join(out, '02-on-popover-4.png') }).catch(() => {})

  // Switch soft preference to 8
  await page.locator('[data-supermax-tier="8"]').first().click()
  await page
    .waitForFunction(() => document.querySelector('[data-supermax-button]')?.getAttribute('data-tier') === '8', null, {
      timeout: 15000,
    })
    .catch(() => {})
  await page.waitForTimeout(800)
  check('selecting tier 8 updates active tier', (await btn.getAttribute('data-tier')) === '8')
  const hintOn8 = await page.locator(hintSel).first().innerText().catch(() => '')
  check('hint reflects Echo counter & ~8 tier', /^Echo \d+.*8/.test(hintOn8), hintOn8)
  await page.screenshot({ path: join(out, '03-on-tier-8.png') }).catch(() => {})

  // Switch soft preference to 2
  await btn.hover()
  await page.waitForTimeout(300)
  await page.locator('[data-supermax-tier="2"]').first().click()
  await page
    .waitForFunction(() => document.querySelector('[data-supermax-button]')?.getAttribute('data-tier') === '2', null, {
      timeout: 15000,
    })
    .catch(() => {})
  await page.waitForTimeout(800)
  check('selecting tier 2 updates active tier', (await btn.getAttribute('data-tier')) === '2')

  const chip1 = await effortChip(page)
  if (chip1) check('effort chip shows Max when ON', /max/i.test(chip1), chip1)
  check('no inner badge crowding button', (await page.locator('[data-supermax-badge]').count()) === 0)
  const anim = await btn.evaluate((el) => getComputedStyle(el).animationName)
  check('flowing animation active when ON', Boolean(anim && anim !== 'none'), anim)

  await page.reload({ waitUntil: 'networkidle' })
  await page.waitForTimeout(3000)
  check('ON persists across reload', (await page.locator(btnSel).first().getAttribute('data-on')) === 'true')
  check('selected tier 2 persists across reload', (await page.locator(btnSel).first().getAttribute('data-tier')) === '2')

  await page.locator(btnSel).first().click()
  await page
    .waitForFunction((s) => document.querySelector(s)?.getAttribute('data-on') === 'false', btnSel, { timeout: 15000 })
    .catch(() => {})
  await page.waitForTimeout(1200)
  check('click turns OFF', (await page.locator(btnSel).first().getAttribute('data-on')) === 'false')
  const chip2 = await effortChip(page)
  if (chip0 || chip2) check('effort restored after OFF', chip2 === chip0, `${chip0} -> ${chip2}`)
  check('no page errors', errors.length === 0, errors.slice(0, 5))
  await ctx.close()
}

{
  const { ctx, page } = await openPage({ viewport: { width: 580, height: 800 } })
  const long = await page.locator('.smx_hint_long').first().isVisible().catch(() => null)
  const short = await page.locator('.smx_hint_short').first().isVisible().catch(() => null)
  check('narrow viewport: long hint hidden, short shown', long === false && short === true, { long, short })
  await ctx.close()
}

{
  const { ctx, page } = await openPage({ reducedMotion: 'reduce' })
  const btn = page.locator(btnSel).first()
  await btn.click()
  await page.waitForTimeout(1500)
  const anim = await btn.evaluate((el) => getComputedStyle(el).animationName)
  check('reduced motion disables animation', anim === 'none', anim)
  await btn.click()
  await page.waitForTimeout(1500)
  await ctx.close()
}

await browser.close()
report.passed = report.checks.filter((c) => c.pass).length
report.total = report.checks.length
console.log(JSON.stringify(report, null, 2))
if (report.passed !== report.total) process.exit(1)
