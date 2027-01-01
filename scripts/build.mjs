#!/usr/bin/env node
// Build src/client/*.js -> lib/client.js (minified) for DSH STORE byte bounds.
//
// The browser client is a single __ModuleLoader__ factory closure, so it cannot be
// split into real ES modules: the human-readable source lives in src/client/ as
// ordered fragments whose filename sort order is program order (01 -> 02 -> 03).
// This script concatenates them and minifies the whole program with esbuild;
// lib/client.js stays the bounded runtime artifact committed to git. Reproducible
// prepare contract: `node scripts/build.mjs` (requires esbuild, pinned via
// pnpm-lock.yaml).
//
// DSH STORE 自动审核对固定 Commit 内每个源码文件设 256 KiB(262,144 字节)单文件
// 上限,片段与压缩产物双双受检,任一超限即失败(不得靠跳过未读源码通过审核)。

import { readFileSync, writeFileSync, readdirSync, unlinkSync } from 'node:fs'
import { resolve, dirname, basename } from 'node:path'
import { SCNET_RATE_BY_CANON } from '../lib/scnet-credit-rates.js'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { brotliCompressSync, constants } from 'node:zlib'
import { transform, build } from 'esbuild'
import { runInNewContext } from 'node:vm'
import assert from 'node:assert/strict'
import { buildLanguagePacks, includeLanguageChoices, includeLocales } from './build-locales.mjs'
import { javascriptLiteral } from './javascript-literal.mjs'
import { withClientRegistration } from './client-registration.mjs'
import { SUBSCRIPTION_CATALOG } from '../lib/subscription-catalog.js'
import { sidebarLogoGeometry } from './sidebar-logo-geometry.mjs'
import { modelClientSource, quotaSectionSource } from './model-client.mjs'

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')

// Archive updates can leave only the profile's Zod 3 installed. Both host entry
// points use this pinned copy for RPC validation and session projections.
const zodLicense = readFileSync(resolve(projectRoot, 'node_modules/zod/LICENSE'), 'utf8').trim().replace(/\r\n/g, '\n')
await build({
  entryPoints: [resolve(projectRoot, 'src/host-zod.js')],
  outfile: resolve(projectRoot, 'lib/host-zod.js'),
  bundle: true, platform: 'node', format: 'esm', minify: true, target: 'node20', legalComments: 'inline',
  banner: { js: '// Generated from src/host-zod.js by scripts/build.mjs.\n/*!\n' + zodLicense + '\n*/' },
})
assert.ok(readFileSync(resolve(projectRoot, 'lib/host-zod.js')).length <= 262144, 'host Zod bundle exceeds DSH STORE bound')

writeFileSync(resolve(projectRoot, 'lib/codex-reset-forecast.js'),
  '// Generated from src/codex-reset-forecast.js by scripts/build.mjs.\n' + readFileSync(resolve(projectRoot, 'src/codex-reset-forecast.js'), 'utf8'))

// Only routing metadata is needed before the first RPC. Keep wire types in
// typert.host.js as the single source for validation and the public schema API.
const { TYPERT } = await import('../lib/typert.host.js')
const dispatchTable = JSON.stringify(TYPERT, (key, value) =>
  value?.mode === 'strict' && typeof value.create === 'function' ? value.typeSymbol : value, 2)
writeFileSync(resolve(projectRoot, 'lib/typert-dispatch.json'), dispatchTable + '\n')

// The standalone writer loads historical defaults when merging an older ledger.
// Store only JSON data in compressed form, keeping every module executable as
// ordinary source on the host. No filesystem access or dynamic code at runtime.
function packedCatalog(data) {
  const json = JSON.stringify(data)
  assert.deepEqual(JSON.parse(json), data, 'worker catalogs may contain only plain JSON data')
  const bytes = brotliCompressSync(json, { params: { [constants.BROTLI_PARAM_QUALITY]: 5 } })
  return "JSON.parse(decodeCatalog(Buffer.from('" + bytes.toString('base64') + "', 'base64')).toString('utf8'))"
}

const workerCatalogs = {
  name: 'worker-catalogs',
  setup(builder) {
    const decoder = "import { brotliDecompressSync as decodeCatalog } from 'node:zlib'\n"
    builder.onLoad({ filter: /[/\\]provider-prices-\d{4}-\d\d-\d\d\.js$/ }, async ({ path }) => {
      const data = await import(pathToFileURL(path))
      const body = Object.entries(data).map(([name, value]) => 'export const ' + name + ' = ' + packedCatalog(value))
      return { contents: decoder + body.join('\n'), loader: 'js' }
    })
    builder.onLoad({ filter: /[/\\]provider-prices\.js$/ }, ({ path }) => {
      const source = readFileSync(path, 'utf8')
      const catalog = /export const PROVIDER_PRICES_2026_10_03 = (\{[\s\S]*?\n\})/.exec(source)
      assert.ok(catalog, 'missing migration baseline in ' + path)
      const packed = packedCatalog(JSON.parse(catalog[1]))
      return { contents: decoder + source.replace(catalog[1], () => packed), loader: 'js' }
    })
  },
}

// The ledger subprocess has no DSH module resolver. Ship its dependency graph in
// one file, including the pure home-path helper, rather than importing host peers.
await build({ entryPoints: [resolve(projectRoot, 'src/ledger-writer-worker.js')], outfile: resolve(projectRoot, 'lib/ledger-writer-worker.js'), charset: 'utf8',
  bundle: true, platform: 'node', format: 'esm', minify: true, target: 'node20', legalComments: 'inline',
  plugins: [workerCatalogs],
  banner: { js: '// Generated from src/ledger-writer-worker.js by scripts/build.mjs; do not edit.' } })
assert.ok(Buffer.byteLength(readFileSync(resolve(projectRoot, 'lib/ledger-writer-worker.js'))) <= 262144, 'ledger worker exceeds DSH STORE bound')

// The first billable event must be synchronous. Resolve the host graph in one
// build so opening a conversation doesn't synchronously load 150+ source files.
// Extra entry points group shared code under STORE's 256 KiB limit. Only the
// runtime and its chunks are shipped, not the grouping entries themselves.
const hostDir = resolve(projectRoot, 'lib')
const hostBanner = '// Generated from lib/index.js by scripts/build.mjs; do not edit.'
const hostAdapters = [
  'quota-model-access', 'supergrok-auth', 'supergrok-gateway', 'bailian-cli', 'deepseek-projects', 'scnet-quota',
  'antigravity-acp-quota', 'openrouter-catalog', 'billion-context-billing', 'server-messages', 'opendesign-login', 'codex-reset-forecast',
]
const hostBuild = await build({
  absWorkingDir: projectRoot,
  entryPoints: {
    'host-runtime': 'lib/index.js',
    // Stable names for the two dynamic imports, including after an in-place upgrade.
    'host-runtime-backfill': 'lib/backfill.js',
    'host-runtime-history': 'lib/billion-context-history.js',
    'group-store': 'lib/store.js', 'group-pricing': 'lib/pricing.js', 'group-turns': 'lib/turn-cost.js',
  },
  stdin: { contents: hostAdapters.map(name => 'import "./' + name + '.js"').join('\n'), resolveDir: hostDir },
  outdir: hostDir, chunkNames: 'host-runtime-[hash]', splitting: true, write: false,
  bundle: true, platform: 'node', format: 'esm', minify: true, target: 'node20', charset: 'utf8', legalComments: 'inline',
  // Share the exact schema, settings and provider modules loaded by the bootstrap
  // and the public Typert entry. Host dependencies remain resolved by DSH.
  packages: 'external',
  external: [
    './typert.host.js', './host-zod.js', './quota-model-wire.js', './peak-timezone.js', './price-multiplier.js',
    './peak-schedule.js', './currency-catalog.js', './ui-locales.js', './commandcode-settings-namespace.js',
    './commandcode-settings.js', './commandcode-provider.js', './commandcode-auth.js', './query-accounts.js',
  ],
  plugins: [workerCatalogs], banner: { js: hostBanner },
})
const hostFiles = hostBuild.outputFiles.filter(file => basename(file.path).startsWith('host-runtime'))
for (const file of hostFiles) assert.ok(file.contents.length <= 262144, basename(file.path) + ' exceeds DSH STORE bound')
for (const file of hostFiles) writeFileSync(file.path, file.contents)
// Retire only previously generated chunks when their content hash changes.
for (const name of readdirSync(hostDir)) {
  if (!/^host-runtime-[A-Z0-9]{8}\.js$/.test(name) || hostFiles.some(file => basename(file.path) === name)) continue
  const path = resolve(hostDir, name)
  if (readFileSync(path, 'utf8').startsWith(hostBanner)) unlinkSync(path)
}

// A single import installs the local proxy observer before loading price/UI
// dependencies. Only a matching proxy launch loads the parser.
await build({ entryPoints: [resolve(projectRoot, 'src/bootstrap.js')], outfile: resolve(projectRoot, 'lib/bootstrap.js'),
  bundle: true, platform: 'node', format: 'esm', external: ['./host-runtime.js'], minify: true, target: 'node20', legalComments: 'inline',
  banner: { js: '// Generated from src/bootstrap.js by scripts/build.mjs; do not edit.' } })
assert.ok(Buffer.byteLength(readFileSync(resolve(projectRoot, 'lib/bootstrap.js'))) <= 262144, 'bootstrap exceeds DSH STORE bound')

const ORDERED_FRAGMENT = /^\d{2}-[a-z0-9-]*\.js$/
const clientDir = resolve(projectRoot, 'src/client')
const fragments = readdirSync(clientDir).filter(name => name.endsWith('.js')).sort()
if (fragments.length === 0) {
  console.error('✗ src/client/ contains no .js source fragments')
  process.exit(1)
}
const unexpected = fragments.filter(name => !ORDERED_FRAGMENT.test(name))
if (unexpected.length > 0) {
  console.error(`✗ unexpected file(s) in src/client/ (must match NN-name.js so sort order stays program order): ${unexpected.join(', ')}`)
  process.exit(1)
}
for (const name of fragments) {
  // 与 DSH STORE 审核同口径:UTF-8 字节,中文文案算多字节。
  const bytes = Buffer.byteLength(readFileSync(resolve(clientDir, name), 'utf8'), 'utf8')
  if (bytes > 262144) {
    console.error(`✗ src/client/${name} exceeds 262144 bytes (${bytes}) — split the fragment`)
    process.exit(1)
  }
}

let src = fragments.map(name => readFileSync(resolve(clientDir, name), 'utf8')).join('')
// Encode each plan row as a pair. Keep the public objects and order intact.
const planRows = src.match(/const CODING_PLAN_ROWS = (\[[\s\S]*?\n    \])/)
assert.ok(planRows, 'quota card list not found')
const rows = runInNewContext(planRows[1], Object.create(null), { timeout: 1000 })
const pairsSource = javascriptLiteral(Array.from(rows, ({ id, labelKey }) => [id, labelKey]))
const planList = pairsSource + '.map(([id,labelKey])=>({id,labelKey}))'
assert.equal(JSON.stringify(runInNewContext(planList, Object.create(null), { timeout: 1000 })), JSON.stringify(rows))
src = src.replace(planRows[0], () => 'const CODING_PLAN_ROWS = ' + planList)
src = src.replace('/* QWEN_CREDIT_RATES_SOURCE */', () => readFileSync(resolve(projectRoot, 'lib/qwen-credit-rates.js'), 'utf8').replace(/^export /gm, ''))
// Store bilingual dictionary keys once; rebuild the same public dictionaries.
// This leaves source translations readable and frees space for turn details.
const messagesMatch = src.match(/const MESSAGES = (\{[\s\S]*?\n    \})\s*\n/)
if (!messagesMatch) throw new Error('client messages source not found')
const messages = runInNewContext(`(${messagesMatch[1]})`, Object.create(null), { timeout: 1000 })
buildLanguagePacks(projectRoot, messages)
src = includeLocales(src)
const messageKeys = [...new Set(Object.values(messages).flatMap(dict => Object.keys(dict)))]
// One separator replaces the quotes/commas around each key and translation.
// Pick an unused ASCII character and round-trip the complete dictionaries before
// emitting code; no wording, key, empty string or missing translation is lost.
const dictionaryStrings = [...messageKeys, ...Object.values(messages).flatMap(Object.values)]
const separator = ['|', '~', '^', '`'].find(char => dictionaryStrings.every(value => !value.includes(char)))
assert.ok(separator && dictionaryStrings.every(value => !value.includes('\0')), 'dictionary needs an unused separator')
const packedMessages = Object.entries(messages).map(([locale, dict]) => [locale, messageKeys.map(key => dict[key] ?? '\0').join(separator)])
let packedMessageKeys = messageKeys.join(separator)
// Repeated phrases consume much of the remaining runtime byte budget.
// Replace only profitable phrases with unused private-use characters, then
// restore them before exposing dictionaries. All translations round-trip below.
const phraseCounts = new Map()
for (const value of dictionaryStrings) {
  for (const match of value.matchAll(/[A-Za-z][A-Za-z0-9'-]{2,}/g)) {
    phraseCounts.set(match[0], (phraseCounts.get(match[0]) ?? 0) + 1)
  }
  const words = [...value.matchAll(/[A-Za-z][A-Za-z0-9'-]*(?: [A-Za-z][A-Za-z0-9'-]*)+/g)]
  for (const match of words) {
    const parts = match[0].split(' ')
    for (let i = 0; i < parts.length; i++) for (let n = 2; n <= 7 && i + n <= parts.length; n++) {
      const phrase = parts.slice(i, i + n).join(' ')
      if (phrase.length >= 8) phraseCounts.set(phrase, (phraseCounts.get(phrase) ?? 0) + 1)
    }
  }
  for (const match of value.matchAll(/[\u3400-\u9fff]{2,}/g)) {
    for (let i = 0; i < match[0].length; i++) for (let n = 2; n <= 16 && i + n <= match[0].length; n++) {
      const phrase = match[0].slice(i, i + n)
      phraseCounts.set(phrase, (phraseCounts.get(phrase) ?? 0) + 1)
    }
  }
}
// Camel-case keys share words too; restore their exact spelling before dictionary lookup.
for (const key of messageKeys) {
  for (const [word] of key.matchAll(/[A-Z]?[a-z]+|[A-Z]+(?=[A-Z]|$)/g)) {
    if (word.length >= 3) phraseCounts.set(word, (phraseCounts.get(word) ?? 0) + 1)
  }
}
const phrases = []
// Token 用 UTF-8 只占 2 字节的区间(拉丁扩展-B),而不是 3 字节的 U+E000 私用区:
// 每次替换省 1 字节,短短语也因此变得划算。产物贴着 DSH STORE 单文件上限时,
// 这是唯一能靠构建解决、又不改动任何界面文案的字节来源。
const TOKEN_BYTES = 2
const tokenBase = 0x0180
const tokenLast = 0x07ff
const tokenRange = `[${String.fromCharCode(tokenBase)}-${String.fromCharCode(tokenLast)}]`
assert.ok(dictionaryStrings.every(value => !new RegExp(tokenRange).test(value)), 'phrase tokens must be unused')
const phraseBytes = phrase => Buffer.byteLength(phrase)
const candidates = [...phraseCounts].filter(([, count]) => count >= 2)
  .sort((a, b) => (phraseBytes(b[0]) - TOKEN_BYTES) * b[1] - (phraseBytes(a[0]) - TOKEN_BYTES) * a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
for (const [phrase] of candidates) {
  const count = packedMessages.reduce((sum, [, packed]) => sum + packed.split(phrase).length - 1, packedMessageKeys.split(phrase).length - 1)
  // 短语表里一条的成本是 len + 1(分隔符),每次出现省 (len - TOKEN_BYTES);只收净赚的。
  if (count * (phraseBytes(phrase) - TOKEN_BYTES) <= phraseBytes(phrase) + 1) continue
  const token = String.fromCharCode(tokenBase + phrases.length)
  phrases.push(phrase)
  for (const row of packedMessages) row[1] = row[1].split(phrase).join(token)
  packedMessageKeys = packedMessageKeys.split(phrase).join(token)
  // U+0180..U+07FF 都是 UTF-8 双字节，实际使用前验证它们未出现在字典中。
  if (phrases.length === tokenLast - tokenBase + 1) break
}
// Common pairs and triples left after word packing (including punctuation) can
// share the same two-byte tokens. Store expanded phrases so the client still decodes once.
const pairs = new Map()
for (const packed of [packedMessageKeys, ...packedMessages.map(row => row[1])]) {
  let previous = ''
  for (const char of packed) {
    if (char === separator) { previous = ''; continue }
    const chars = [...previous, char]
    for (let size = 2; size <= chars.length; size++) {
      const pair = chars.slice(-size).join('')
      pairs.set(pair, (pairs.get(pair) ?? 0) + 1)
    }
    previous = chars.slice(-2).join('')
  }
}
for (const [pair] of [...pairs].filter(([, count]) => count >= 2).sort((a, b) => b[1] - a[1])) {
  if (phrases.length >= tokenLast - tokenBase + 1) break
  const saving = phraseBytes(pair) - TOKEN_BYTES
  if (saving <= 0) continue
  const expanded = pair.replace(new RegExp(tokenRange, 'g'), char => phrases[char.charCodeAt(0) - tokenBase])
  const count = packedMessages.reduce((sum, [, value]) => sum + value.split(pair).length - 1, packedMessageKeys.split(pair).length - 1)
  if (count * saving <= phraseBytes(expanded) + 1) continue
  const token = String.fromCharCode(tokenBase + phrases.length)
  phrases.push(expanded)
  packedMessageKeys = packedMessageKeys.split(pair).join(token)
  for (const row of packedMessages) row[1] = row[1].split(pair).join(token)
}
const restorePhrases = packed => packed.replace(new RegExp(tokenRange, 'g'), token => phrases[token.charCodeAt(0) - tokenBase])
assert.deepEqual(restorePhrases(packedMessageKeys).split(separator), messageKeys, 'dictionary packing must preserve every key')
const unpacked = Object.fromEntries(packedMessages.map(([locale, packed]) => {
  const values = restorePhrases(packed).split(separator)
  return [locale, Object.fromEntries(messageKeys.map((key, i) => [key, values[i]]).filter(([, value]) => value !== '\0'))]
}))
assert.deepEqual(unpacked, JSON.parse(JSON.stringify(messages)), 'dictionary packing must preserve every translation')
src = src.replace(messagesMatch[0], () => `const messagePhrases=${javascriptLiteral(phrases.join(separator))}.split(${javascriptLiteral(separator)});const restoreMessagePhrases=packed=>packed.replace(/${tokenRange}/g,token=>messagePhrases[token.charCodeAt(0)-${tokenBase}]);const messageKeys=restoreMessagePhrases(${javascriptLiteral(packedMessageKeys)}).split(${javascriptLiteral(separator)});const MESSAGES=Object.fromEntries(${javascriptLiteral(packedMessages)}.map(([locale,packed])=>{const values=restoreMessagePhrases(packed).split(${javascriptLiteral(separator)});return [locale,Object.fromEntries(messageKeys.map((key,i)=>[key,values[i]]).filter(([,value])=>value!=="\\0"))]}));\n`)
// CSS 在源码保留逐行审阅形式；发布时先按 CSS 语法压缩，再嵌入同一客户端。
// 不删除规则、不调整选择器优先级，所有样式仍在受字节门禁检查的 bundle 内。
const cssMatch = src.match(/const css = (\[[\s\S]*?\]\.join\('\\n'\))/)
if (!cssMatch) throw new Error('client CSS source not found')
const css = runInNewContext(cssMatch[1], Object.create(null), { timeout: 1000 })
const cssResult = await transform(css, { loader: 'css', minify: true, charset: 'utf8', target: 'es2022' })
if (cssResult.warnings.length) throw new Error('client CSS contains build warnings')
// Store repeated native-theme and component prefixes once; restore before injection.
// This is lossless text packing: the actual stylesheet and cascade do not change.
const compactCss = cssResult.code.trim()
// Neighbouring sorted windows share prefixes wherever CSS text repeats, even
// across declaration boundaries. Bound the window to keep the search linear
// in storage and skip prefixes ending or starting inside a surrogate pair.
const windows = Array.from({ length: compactCss.length }, (_, i) => compactCss.slice(i, i + 64)).sort()
const cssCandidates = new Set()
for (let i = 1; i < windows.length; i++) {
  const prev = windows[i - 1], next = windows[i]
  let length = 0
  while (length < prev.length && prev[length] === next[length]) length++
  if (length < 4) continue
  const phrase = next.slice(0, length)
  if (!/[~\uD800-\uDFFF]/u.test(phrase)) cssCandidates.add(phrase)
}
const cssPhrases = [], cssTokenBase = 0x0180, cssTokenCount = 384
// Prefer unused one-byte markers for the first phrases; preserve the exact CSS on decode.
const cssAsciiMarkers = ['`', '|', '$', '&', '?', '@'].filter(value => !compactCss.includes(value)).join('')
const cssTokenRange = `[${cssAsciiMarkers}${String.fromCharCode(cssTokenBase)}-${String.fromCharCode(cssTokenBase + cssTokenCount - 1)}]`
const cssTokenIndex = token => token.charCodeAt(0) >= cssTokenBase ? token.charCodeAt(0) - cssTokenBase : cssAsciiMarkers.indexOf(token)
assert.ok(!new RegExp(cssTokenRange).test(compactCss), 'CSS packing markers must be unused')
let packedCss = compactCss
// Rank once by potential savings, then recount in the remaining text. Only
// store a phrase when it pays for its own table entry and separator.
const ranked = [...cssCandidates].map(phrase => {
  const bytes = Buffer.byteLength(phrase)
  const count = compactCss.split(phrase).length - 1
  // Prefer longer repeats before short prefixes split them into smaller pieces.
  return { phrase, bytes, gain: (count * (bytes - 2) - bytes - 1) * bytes }
}).filter(item => item.gain > 0).sort((a, b) => b.gain - a.gain)
for (const { phrase, bytes } of ranked) {
  if (cssPhrases.length >= cssTokenCount) break
  const parts = packedCss.split(phrase)
  if ((parts.length - 1) * (bytes - 2) <= bytes + 1) continue
  packedCss = parts.join(cssAsciiMarkers[cssPhrases.length] ?? String.fromCharCode(cssTokenBase + cssPhrases.length))
  cssPhrases.push(phrase)
}
// Long selectors in the dictionary itself share shorter entries. References
// only point forward, so one reverse pass restores the table without recursion.
const encodedCssPhrases = cssPhrases.map((phrase, i) => {
  for (let j = i + 1; j < cssPhrases.length; j++) {
    if (phrase.includes(cssPhrases[j])) phrase = phrase.replaceAll(cssPhrases[j], String.fromCharCode(cssTokenBase + j))
  }
  return phrase
})
const restoredCssPhrases = encodedCssPhrases.slice()
const restoreCss = text => text.replace(new RegExp(cssTokenRange, 'g'), token => restoredCssPhrases[cssTokenIndex(token)])
for (let i = restoredCssPhrases.length - 1; i >= 0; i--) restoredCssPhrases[i] = restoreCss(restoredCssPhrases[i])
assert.deepEqual(restoredCssPhrases, cssPhrases)
assert.equal(restoreCss(packedCss), compactCss)
src = src.replace(cssMatch[0], () => `const cssPhrases=${javascriptLiteral(encodedCssPhrases.join('~'))}.split("~");const restoreCss=text=>text.replace(/${cssTokenRange}/g,token=>cssPhrases[token.charCodeAt(0)>=${cssTokenBase}?token.charCodeAt(0)-${cssTokenBase}:${javascriptLiteral(cssAsciiMarkers)}.indexOf(token)]);for(let i=cssPhrases.length-1;i>=0;i--)cssPhrases[i]=restoreCss(cssPhrases[i]);const css=restoreCss(${javascriptLiteral(packedCss)})`)
const result = await transform(withClientRegistration(src), {
  minify: true,
  keepNames: false,
  legalComments: 'none',
  target: 'es2022',
  format: 'esm',
  // 宿主模块路由按 text/javascript; charset=utf-8 下发、页面亦为 utf-8:中文按原文 3 字节
  // 输出,比默认 \uXXXX 转义(每字 6 字节)省一半以上,给 256 KiB 单文件上限留出余量。
  charset: 'utf8',
})
// Separate the registration IIFE from any preceding script in a combined bundle.
const header = '// Generated from src/client/*.js by node scripts/build.mjs; do not edit.\n;'
const outPath = resolve(projectRoot, 'lib/client.ui.js')
writeFileSync(outPath, header + result.code)
// 字节口径与 test/verify.mjs 的门禁一致(UTF-8 字节而非 UTF-16 字符数,中文文案算多字节)。
const bytes = Buffer.byteLength(header + result.code, 'utf8')
console.log(`src/client/*.js (${fragments.length} fragments) -> lib/client.ui.js ${bytes} bytes`)
if (bytes > 262144) {
  console.error(`✗ lib/client.ui.js still exceeds 262144 bytes (${bytes})`)
  process.exit(1)
}
console.log('✓ lib/client.ui.js within DSH STORE per-file bound (262144)')

// DSH's initial module graph downloads this entry with the host UI.
const entry = readFileSync(resolve(projectRoot, 'src/client-entry.js'), 'utf8')
const bootstrap = await transform(withClientRegistration(entry), { minify: true, target: 'es2022', charset: 'utf8' })
writeFileSync(resolve(projectRoot, 'lib/client.js'), '// Generated from src/client-entry.js by scripts/build.mjs.\n;' + bootstrap.code)

// DSH 0.2.0-rc.2 package-local chunks use the host's require.async contract.
// Each on-demand screen has readable source and a bounded runtime asset.
for (const chunk of ['billing-storage', 'settings-overview', 'statistics', 'billing-page', 'commandcode', 'openrouter', 'community', 'pricing', 'display', 'codex', 'peak', 'session-list', 'sidebar-order', 'plan-settings', 'plan-accounts', 'quota-models', 'notices', 'local-savings', 'sidebar-icons', 'agy-quota', 'trae-quota', 'subscriptions-quota', 'supergrok-auth', 'footer-chip']) {
  const input = chunk === 'plan-accounts' ? 'src/plan-settings/index.js'
    : chunk === 'plan-settings' ? 'src/plan-settings/legacy.js' : `src/${chunk}/index.js`
  let source = chunk === 'quota-models' ? modelClientSource() : readFileSync(resolve(projectRoot, input), 'utf8')
  if (['peak', 'display', 'pricing'].includes(chunk)) source = source.replace('factory: (require, defineStyles) => {', 'factory: (require, defineStyles) => {\n' + readFileSync(resolve(projectRoot, 'lib/peak-timezone.js'), 'utf8').replace(/^export /gm, '') + (chunk === 'peak' ? '' : readFileSync(resolve(projectRoot, 'src/peak/timezone-control.js'), 'utf8')))
  if (chunk === 'trae-quota') source = source.replace('/* TRAE_QUOTA_SOURCE */', () => readFileSync(resolve(projectRoot, 'lib/trae-quota.js'), 'utf8').replace(/^export /gm, ''))
  if (chunk === 'agy-quota') source = source.replace('/* AGY_POOL_SOURCE */', () => readFileSync(resolve(projectRoot, 'lib/agy-link-pool.js'), 'utf8').replace(/^export /gm, ''))
  if (chunk === 'subscriptions-quota' || chunk === 'codex') source = source.replace('/* SUBSCRIPTIONS_QUOTA_SOURCE */', () => readFileSync(resolve(projectRoot, 'lib/subscriptions-quota.js'), 'utf8').replace(/^export /gm, ''))
  if (chunk === 'codex') {
    const code = name => readFileSync(resolve(projectRoot, 'src/codex/' + name + '.js'), 'utf8').replace(/^export /gm, '')
    source = source.replace('/* RESET_ADVICE_SOURCE */', () => [code('advice'), code('reset-events'), code('alerts')].join('\n'))
    const styles = await transform(readFileSync(resolve(projectRoot, 'src/codex/alerts.css'), 'utf8'), { loader: 'css', minify: true })
    source = source.replace("'RESET_ALERT_STYLES'", () => javascriptLiteral(styles.code))
  }
  if (chunk === 'pricing') {
    source = source.replace('/* PEAK_PANEL_SOURCE */', readFileSync(resolve(projectRoot, 'src/pricing/peak-panel.js'), 'utf8'))
    const logo = readFileSync(resolve(projectRoot, 'src/pricing/cheso.png')).toString('base64')
    source = source.replace('/* CHESO_OVERVIEW_LOGO */ null', () => javascriptLiteral('data:image/png;base64,' + logo))
  }
  if (chunk === 'plan-accounts') {
    const styles = await transform(readFileSync(resolve(projectRoot, 'src/plan-settings/quota-finder.css'), 'utf8'), { loader: 'css', minify: true })
    source = source.replace('/* FINDER_STYLE */', () => styles.code)
    const logo = readFileSync(resolve(projectRoot, 'src/plan-settings/modelgo.svg')).toString('base64')
    source = source.replace('/* MODELGO_LOGO_SOURCE */ null', () => javascriptLiteral('data:image/svg+xml;base64,' + logo))
    source = source.replace('/* SUBSCRIPTION_CATALOG_SOURCE */ {}', () => javascriptLiteral(SUBSCRIPTION_CATALOG))
    const headerFilter = readFileSync(resolve(projectRoot, 'lib/secret-headers.js'), 'utf8').replace('export function', 'function')
    source = source.replace('/* SECRET_HEADER_FILTER */', () => headerFilter)
    // Compact the two embedded fragments before assembly. Keep names intact
    // here: the enclosing factory supplies shared React and settings helpers.
    for (const [slot, fragment] of [
      ['/* QUOTA_SECTION_SOURCE */', quotaSectionSource()],
      ['/* CUSTOM_BALANCE_EDITOR_SOURCE */', readFileSync(resolve(projectRoot, 'src/plan-settings/custom-balance.js'), 'utf8')],
    ]) {
      assert.ok(Buffer.byteLength(fragment) <= 262144, slot + ' exceeds DSH STORE bound')
      const compact = await transform(fragment, { minifyWhitespace: true, target: 'es2022', charset: 'utf8' })
      source = source.replace(slot, () => compact.code)
    }
    source = source.replace('/* BALANCE_LOGIN_SITES_SOURCE */', () => readFileSync(resolve(projectRoot, 'lib/balance-login-sites.js'), 'utf8').replace(/^export /gm, ''))
  }
  if (chunk === 'display') {
    source = source.replace('/* DISPLAY_NATIVE_SOURCE */', readFileSync(resolve(projectRoot, 'src/display/native.js'), 'utf8'))
    source = source.replace('/* DISPLAY_APPEARANCE_SOURCE */', readFileSync(resolve(projectRoot, 'src/display/appearance.js'), 'utf8'))
    for (const part of ['parts', 'sidebar', 'controls', 'examples']) source = source.replace(`/* DISPLAY_${part.toUpperCase()}_SOURCE */`, readFileSync(resolve(projectRoot, `src/display/${part}.js`), 'utf8'))
    source = includeLanguageChoices(source)
    const styles = await transform(readFileSync(resolve(projectRoot, 'src/display/preview.css'), 'utf8'), { loader: 'css', minify: true })
    source = source.replace("'DISPLAY_STYLE_SOURCE'", () => javascriptLiteral(styles.code))
  }
  if (chunk === 'settings-overview') {
    const styles = await transform(readFileSync(resolve(projectRoot, 'src/settings-overview/usage.css'), 'utf8'), { loader: 'css', minify: true })
    source = source.replace("'USAGE_STYLE_SOURCE'", () => javascriptLiteral(styles.code))
  }
  if (chunk === 'sidebar-icons' || chunk === 'billing-page') {
    const logos = sidebarLogoGeometry(JSON.parse(readFileSync(resolve(projectRoot, 'src/sidebar-icons/logos.json'), 'utf8')))
    source = source.replace('/* ICON_LOGOS_SOURCE */ {}', () => javascriptLiteral(logos))
    if (chunk === 'billing-page') {
      source = source.replace('/* PLAN_CREDIT_SOURCES */', () => readFileSync(resolve(projectRoot, 'src/billing-page/credit-sources.js'), 'utf8'))
        .replace('/* SCNET_RATES */ {}', () => javascriptLiteral(SCNET_RATE_BY_CANON))
    }
    if (chunk === 'sidebar-icons') source = source.replace('/* ICON_HELPERS_SOURCE */', readFileSync(resolve(projectRoot, 'src/sidebar-icons/presentation.js'), 'utf8').replace(/^export /gm, ''))
    const styles = await transform(readFileSync(resolve(projectRoot, 'src', chunk, 'style.css'), 'utf8'), { loader: 'css', minify: true })
    source = source.replace(chunk === 'billing-page' ? "'BILLING_STYLE_SOURCE'" : "'SIDEBAR_ICONS_STYLE_SOURCE'", () => javascriptLiteral(styles.code))
  }
  if (chunk === 'peak') {
    source = source.replace('/* PEAK_COMPONENT_SOURCE */', readFileSync(resolve(projectRoot, 'src/peak/component.js'), 'utf8'))
    source = source.replace('/* PEAK_ALERT_SOURCE */', readFileSync(resolve(projectRoot, 'src/peak/alert.js'), 'utf8'))
    const styles = await transform(readFileSync(resolve(projectRoot, 'src/peak/style.css'), 'utf8'), { loader: 'css', minify: true })
    source = source.replace("'PEAK_STYLE_SOURCE'", () => javascriptLiteral(styles.code))
  }
  let registration
  runInNewContext(source, { window: { __ModuleLoader__: { load: value => { registration = value } } } })
  assert.equal(registration?.id, 'dsh-cost-meter', `${chunk}: wrong client owner`)
  assert.equal(registration?.chunk, `client.${chunk}.js`, `${chunk}: missing or incorrect chunk registration`)
  const result = await transform(withClientRegistration(source), { minify: true, target: 'es2022', charset: 'utf8', legalComments: 'none' })
  const code = ';' + result.code
  for (const [name, text] of [[input, source], [`lib/client.${chunk}.js`, code]]) {
    if (Buffer.byteLength(text) > 262144) throw new Error(`${name} exceeds the 262144-byte bound`)
  }
  writeFileSync(resolve(projectRoot, `lib/client.${chunk}.js`), code)
  console.log(`✓ lib/client.${chunk}.js ${Buffer.byteLength(code)} bytes (loaded on demand)`)
}
await import('./build-model-connect.mjs')

// Check hand-written host modules as well as generated chunks.
for (const dir of ['lib', 'src', 'test']) {
  const root = resolve(projectRoot, dir)
  for (const name of readdirSync(root, { recursive: true })) {
    if (!/\.[cm]?js$/.test(name)) continue
    const bytes = readFileSync(resolve(root, name)).byteLength
    assert.ok(bytes <= 262144, `${dir}/${name} exceeds DSH STORE limit (${bytes} UTF-8 bytes)`)
  }
}
