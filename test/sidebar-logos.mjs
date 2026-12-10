// Offline provenance/geometry/mapping checks; not a renderer or visual acceptance test.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { sidebarLogoGeometry } from '../scripts/sidebar-logo-geometry.mjs'
import { CUSTOM_BALANCE_ICON_LOGOS, PLAN_ICON_LOGOS, PLAN_ICON_MARKS, customBalanceLogo, sidebarIconLogo } from '../src/sidebar-icons/presentation.js'
const data = JSON.parse(readFileSync(new URL('../src/sidebar-icons/logos.json', import.meta.url), 'utf8'))
const logos = sidebarLogoGeometry(data)
assert.equal(Object.keys(logos).length, 17)
// 火山 Agent Plan 是已核实的火山引擎产品,沿用 Volcengine 标志(issue #660);品牌标志本身没有新增。
assert.equal(Object.keys(PLAN_ICON_LOGOS).length, 14)
assert.equal(new Set(Object.values(PLAN_ICON_LOGOS)).size, 13)
assert.equal(PLAN_ICON_LOGOS['volcengine-agent'], 'volcengine')
assert.equal(Object.keys(CUSTOM_BALANCE_ICON_LOGOS).length, 1)
// The one locally traced mark is not LobeHub content: it must carry its own provenance record and
// no `file`/`sha256` (there is no upstream SVG to point at or hash).
assert.equal(data.logos.tokenrhythm.origin, 'custom')
assert.equal(data.logos.tokenrhythm.file, undefined)
assert.equal(data.logos.tokenrhythm.sha256, undefined)
assert.equal(data.custom.tokenrhythm.rasterSha256.length, 64)
assert.equal(createHash('sha256').update(JSON.stringify(logos.tokenrhythm.paths)).digest('hex'), data.custom.tokenrhythm.geometrySha256, 'traced geometry matches its pinned digest')
// A swapped path with a stale digest must fail, otherwise the geometry is not actually pinned.
const retraced = structuredClone(data)
retraced.logos.tokenrhythm.paths[0].d = 'M0 0 24 0 24 24 0 24Z'
assert.throws(() => sidebarLogoGeometry(retraced), /geometry/i)
// Only a built-in adapter owns a brand; a user-defined HTTP card keeps the neutral wallet glyph.
assert.equal(customBalanceLogo('tokenrhythm'), 'tokenrhythm')
assert.equal(customBalanceLogo('custom'), null)
assert.equal(customBalanceLogo(undefined), null)
assert.equal(customBalanceLogo('constructor'), null)
assert.equal(sidebarIconLogo('customBalance'), null, 'the bare key carries no adapter, so no brand')
for (const [id, key] of Object.entries(PLAN_ICON_LOGOS)) {
  assert.ok(Object.hasOwn(PLAN_ICON_MARKS, id))
  assert.ok(Object.hasOwn(logos, key))
  assert.equal(sidebarIconLogo('plan', id), key)
}
for (const id of ['opendesign', 'scnet', 'factory', 'unknown', 'toString', '__proto__', 'constructor']) assert.equal(sidebarIconLogo('plan', id), null)
for (const [kind, key] of [['balance', 'deepseek'], ['codex', 'openai'], ['claude', 'claude'], ['go', 'opencode']]) assert.equal(sidebarIconLogo(kind), key)
for (const kind of ['customBalance', 'today', 'budget', 'models', 'localSavings', 'peak', 'unknown']) assert.equal(sidebarIconLogo(kind), null)
assert.equal(sidebarIconLogo('gateway', 'openai'), null, 'user-controlled names/IDs must not impersonate providers')
for (const invalid of [{ href: 'https://example.invalid/logo.svg' }, { onLoad: 'code' }, { style: 'color:red' }, { fill: 'url(#external)' }, { fillOpacity: 'NaN' }, { d: '<script>' }]) {
  const changed = structuredClone(data)
  Object.assign(changed.logos.openai.paths[0], invalid)
  assert.throws(() => sidebarLogoGeometry(changed))
}
const chunk = readFileSync(new URL('../lib/client.sidebar-icons.js', import.meta.url), 'utf8')
assert.doesNotMatch(chunk, /https?:\/\/|<svg\b|dangerouslySetInnerHTML|createElement\(["']img|fetch\(/, 'geometry is bundled, not remote images or raw HTML')
const notice = readFileSync(new URL('../THIRD_PARTY_NOTICES.md', import.meta.url), 'utf8')
assert.match(notice, /Copyright \(c\) 2023 LobeHub/)
assert.ok(notice.includes(data.source.commit))
const style = readFileSync(new URL('../src/sidebar-icons/style.css', import.meta.url), 'utf8')
assert.match(style, /\.cm-icons-logo\{width:18px;height:18px/)
assert.match(style, /\.cm-icons-logo\[data-cm-logo=kimi\]\{width:16px;height:16px/)
assert.match(data.logos.kimi.paths[0].d, /^M21\.846 0a1\.923 1\.923/)
const kimiDotExtent = (Math.hypot(21.846 - 12, 1.923 - 12) + 1.923) * 16 / 24
assert.ok(kimiDotExtent < 11, 'Kimi corner dot remains inside the 12px ring minus its 1px half-stroke')
console.log('[ok] sidebar logos: 17 pinned monochrome assets (16 LobeHub + 1 locally traced), 14 plan identities over 13 brands (Agent Plan shares the Volcengine mark), unchanged fallbacks, theme sizing and safe geometry (not visual acceptance)')
