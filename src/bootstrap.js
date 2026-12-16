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
const entry = require.resolve('./index.js')
const core = new URL('./index.js', import.meta.url)
core.search = new URL(import.meta.url).search
// Hot reloads use the loader's revision. Older Node versions use an ESM import.
const loaded = !process.features.require_module || require.cache[entry] ? await import(core.href) : undefined
const loadCore = () => loaded ?? require(entry)

const loadingTimer = releaseLoading && setTimeout(releaseLoading, 0)
loadingTimer?.unref?.()

export function apply(ctx) {
  clearTimeout(loadingTimer)
  try {
    const profile = ctx.get?.('profileContext')?.name
    if (profile === 'web' || profile === 'desktop') return applyGui(ctx, loadCore, TYPERT)
    return loadCore().apply(ctx)
  } finally { releaseLoading?.() }
}
