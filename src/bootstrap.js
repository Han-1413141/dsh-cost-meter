import { createRequire } from 'node:module'
import { readFileSync, statSync } from 'node:fs'
import { join, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { resolveDshHome } from '@deepseek-ai/dsh-home-paths'
import { readLedgerConfigBackup } from '../lib/ledger-config-backup.js'
import { installBillionAuto } from '../lib/billion-context-auto.js'
import { applyGui } from '../lib/gui-startup.js'

// A native proxy may spawn while Cordis imports both plugins in parallel.
// Before ctx exists, only trust an installed sibling in this profile. Do
// not search other profiles or fall back to arbitrary global Node paths.
function observeInstalledPeer() {
  const location = fileURLToPath(import.meta.url)
  const modules = location.indexOf(sep + 'node_modules' + sep)
  const profile = modules > 0 ? location.slice(0, modules) : process.env.DSH_PROFILE_DIR
  if (!profile) return
  const root = join(profile, 'node_modules', 'billion-context')
  try {
    const file = join(root, 'package.json')
    const stat = statSync(file)
    if (!stat.isFile() || stat.size > 256 * 1024) return
    if (JSON.parse(readFileSync(file, 'utf8')).name !== 'billion-context') return
    if (!statSync(join(root, 'dist', 'index.js')).isFile()) return
    const path = join(resolveDshHome(), 'storages', 'cost-meter', 'ledger.json')
    if (readLedgerConfigBackup(path)?.config?.billionContextEnabled === false) return
    return installBillionAuto()
  } catch { return }
}

const releaseLoading = observeInstalledPeer()
const require = createRequire(import.meta.url)
export const name = 'cost-meter'
const [settings, { TYPERT }] = await Promise.all([
  import(new URL('./commandcode-settings-namespace.js', import.meta.url).href),
  import(new URL('./typert-registration.js', import.meta.url).href),
])
export const Config = settings.Config ?? await settings.prepareCommandCodeConfig()
const entry = require.resolve('./host-runtime.js')
const core = new URL('./host-runtime.js', import.meta.url)
core.search = new URL(import.meta.url).search
// Hot reloads use the loader's revision. Older Node versions use an ESM import.
const loaded = !process.features.require_module || require.cache[entry] ? await import(core.href) : undefined
const loadCore = () => loaded ?? require(entry)

const loadingTimer = releaseLoading && setTimeout(releaseLoading, 0)
loadingTimer?.unref?.()

const webApp = '@deepseek-ai/dsh-web-app'
function usesGui(ctx) {
  // Cordis imports sibling plugins concurrently. The patched runtime row is
  // already present even when webApp has not yet been provided.
  let disabled = false
  try {
    const loader = ctx.get?.('loader')
    if (typeof loader?.entries === 'function') {
      for (const entry of loader.entries()) {
        if (entry.options?.name !== webApp || entry.options.group) continue
        if (!entry.disabled) return true
        disabled = true
      }
    }
  } catch { /* Older loaders may not expose the full tree during startup. */ }
  if (disabled) return false
  if (ctx.get?.('webApp')) return true
  // Older and embedded hosts may only expose the launch bundle list or name.
  const profile = ctx.get?.('profileContext')
  if (Array.isArray(profile?.startedBundles)) return profile.startedBundles.includes(webApp)
  return profile?.name === 'web' || profile?.name === 'desktop'
}

export function apply(ctx) {
  clearTimeout(loadingTimer)
  try {
    if (usesGui(ctx)) return applyGui(ctx, loadCore, TYPERT)
    return loadCore().apply(ctx)
  } finally { releaseLoading?.() }
}
