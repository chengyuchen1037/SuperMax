#!/usr/bin/env node
/**
 * Privacy scan: blocks commits that contain machine-local paths, private
 * network addresses, or credential-shaped strings.
 *
 *   node scripts/privacy-scan.mjs            # scan staged files (pre-commit)
 *   node scripts/privacy-scan.mjs --all      # scan every tracked file
 *
 * Extra, personal patterns (user names, host names, ...) live in the
 * git-ignored file `.privacy-patterns.local`, one JavaScript regex source per
 * line, so the scanner itself never leaks them.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'

const GENERIC = [
  ['windows user path', /\b[A-Za-z]:[\\/]+(?:Users|Documents and Settings)[\\/]/i],
  ['windows drive path', /\b[A-Za-z]:\\\\?[A-Za-z0-9_.-]+\\/],
  ['macOS user path', /\/Users\/[A-Za-z0-9_.-]+\//],
  ['linux home path', /\/home\/[A-Za-z0-9_.-]+\//],
  ['root home path', /\/root\/[A-Za-z0-9_.-]+/],
  ['private IPv4 (10/8)', /\b10\.\d{1,3}\.\d{1,3}\.\d{1,3}\b/],
  ['private IPv4 (192.168/16)', /\b192\.168\.\d{1,3}\.\d{1,3}\b/],
  ['private IPv4 (172.16/12)', /\b172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}\b/],
  ['api key (sk-)', /\bsk-[A-Za-z0-9]{20,}\b/],
  ['github token', /\bgh[pousr]_[A-Za-z0-9]{20,}\b/],
  ['aws access key', /\bAKIA[0-9A-Z]{16}\b/],
  ['private key block', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ['url token param', /[?&](?:token|key|apikey|access_token)=[A-Za-z0-9_-]{16,}/i],
]

const SKIP = [/\.png$/i, /\.jpe?g$/i, /\.gif$/i, /\.webp$/i, /\.ico$/i, /\.woff2?$/i, /(^|\/)package-lock\.json$/, /(^|\/)pnpm-lock\.yaml$/]

function git(args) {
  return execFileSync('git', args, { encoding: 'utf8' })
}

function localPatterns() {
  const file = '.privacy-patterns.local'
  if (!existsSync(file)) return []
  return readFileSync(file, 'utf8')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'))
    .map((src, i) => [`local pattern #${i + 1}`, new RegExp(src, 'i')])
}

const all = process.argv.includes('--all')
const files = (all
  ? git(['ls-files', '--cached', '--others', '--exclude-standard'])
  : git(['diff', '--cached', '--name-only', '--diff-filter=ACMR'])
).split('\n').filter(Boolean).filter((f) => !SKIP.some((re) => re.test(f)))

const rules = [...GENERIC, ...localPatterns()]
const hits = []
for (const f of files) {
  let text
  try {
    text = all ? readFileSync(f, 'utf8') : git(['show', `:${f}`])
  } catch {
    continue
  }
  // the path itself can leak too
  for (const [label, re] of rules) if (re.test(f)) hits.push(`${f}: path matches ${label}`)
  text.split(/\r?\n/).forEach((line, i) => {
    for (const [label, re] of rules) {
      if (re.test(line)) hits.push(`${f}:${i + 1}: ${label}`)
    }
  })
}

if (hits.length) {
  console.error('privacy-scan: blocked. Remove machine-local or secret data:')
  for (const h of hits) console.error('  ' + h)
  process.exit(1)
}
console.log(`privacy-scan: ok (${files.length} file(s))`)
