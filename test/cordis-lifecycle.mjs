import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { codexRuntimeEnabled } from '../lib/codex-subscription-compat.js'
import { readProviderProfileSection } from '../lib/host-settings.js'
import { ourFreeModelStatus } from '../lib/our-free-model.js'

const fiber = { isLive: true, isReady: true, isDisposed: false, config: { baseURL: 'https://example.invalid' } }
const loader = { entries: () => ['dsh-codex-subscription', 'dsh-our-free-model'].map(name => ({ options: { name, id: name }, fiber })) }
const host = { get: key => ['loader', 'configEditor'].includes(key) ? loader : undefined }
function checkReady(expected) {
  assert.equal(codexRuntimeEnabled(host), expected)
  assert.equal(Boolean(ourFreeModelStatus(host)), expected)
  assert.equal(readProviderProfileSection(host, 'dsh-codex-subscription', expected), expected ? fiber.config : undefined)
}
checkReady(true)
fiber.isDisposed = true
checkReady(false) // permanent disposal starts while the fiber can still be ACTIVE
Object.assign(fiber, { isDisposed: false, isReady: false, state: 2 })
checkReady(false)
delete fiber.isReady
checkReady(true)
fiber.state = 1
checkReady(false)

// Exercise the shipped lazy entry, including disposal while the UI is being fetched.
const source = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8')
for (const mode of ['use', 'plugin', 'disposed', 'stopping', 'legacy-disposed']) {
  let plugin, applied = 0, mounted = 0, finish
  const loader = { async: () => new Promise(resolve => { finish = resolve }) }
  const load = mod => { plugin = mod.factory(loader) }
  runInNewContext(source, { window: { __ModuleLoader__: { load } } })
  const child = { fiber: { isLive: true, isDisposed: false } }
  function mount(activate) {
    mounted++
    return activate(child)
  }
  const parent = { get() {}, inject() {}, plugin: mount }
  if (mode !== 'plugin' && mode !== 'legacy-disposed') {
    parent.use = mount
    parent.plugin = () => assert.fail('prefer ctx.use when available')
  }
  const pending = plugin.apply(new Proxy(parent, {
    get(target, key) {
      if (key === 'use' && !(key in target)) throw new Error('cannot get property "use" without inject')
      return target[key]
    },
  }))
  assert.equal(mounted, 1)
  if (mode === 'disposed') child.fiber.isDisposed = true
  if (mode === 'stopping') child.fiber.isLive = false
  if (mode === 'legacy-disposed') child.fiber = { uid: null }
  finish({ apply() { applied++ } })
  await pending
  assert.equal(applied, Number(mode === 'use' || mode === 'plugin'), mode)
}
console.log('[ok] Cordis readiness, settings invalidation, legacy mounting and deferred UI disposal')
