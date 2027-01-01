// Exercise the same release metadata and version comparator as dshmarket's card.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const market = resolve(process.argv[2], 'node_modules/dshmarket/lib/discovery-compatibility.js')
const { manifestFacts, deriveHostCompatibility } = await import(pathToFileURL(market))
const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url)))
const old = { name: pkg.name, version: '1.9.112', engines: {
  dsh: '>=0.2.0-rc.1 <0.3.0-0 || 0.3.0-alpha.1 || 0.3.0-rc.1',
} }
const verdict = (manifest, host) => deriveHostCompatibility(manifestFacts(manifest), host, {}).status
assert.equal(verdict(old, '0.3.0-rc.2'), 'incompatible')
for (const host of ['0.0.0', '0.1.7', '0.2.0-rc.1', '0.3.0-rc.2', '0.3.0-rc.3', '0.3.0-rc.4', '0.3.0-rc.5', '0.3.0', '0.3.1-rc.1', '0.4.0-alpha.1', '0.4.0-alpha.2', '0.4.0-rc.1', '0.4.0-rc.2', '0.4.0-beta.1', '0.4.1-alpha.1', '0.4.1-alpha.2', '0.4.1-alpha.3', '0.4.1', '0.4.2-rc.1', '1.0.0', '5.2.1']) {
  assert.equal(verdict(pkg, host), 'compatible', host)
}
console.log('[ok] #696: dshmarket distinguishes stale v1.9.112 from', pkg.version)
