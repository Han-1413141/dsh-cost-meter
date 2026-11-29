/** Observe a matching proxy launch while Cordis discovers the package. */
import { createRequire } from 'node:module'
import { installBillionAuto } from '../lib/billion-context-auto.js'

const releaseLoading = installBillionAuto()
const require = createRequire(import.meta.url)
export const name = 'cost-meter'
const settings = await import(new URL('./commandcode-settings-namespace.js', import.meta.url).href)
export const Config = await settings.prepareCommandCodeConfig()
const { applyGui } = await import(new URL('./gui-startup.js', import.meta.url).href)
const entry = require.resolve('./index.js')
const core = new URL('./index.js', import.meta.url)
core.search = new URL(import.meta.url).search
// Hot reloads use the loader's revision. Older Node versions use an ESM import.
const loaded = !process.features.require_module || require.cache[entry] ? await import(core.href) : undefined
const loadCore = () => loaded ?? require(entry)
const loadingTimer = setTimeout(releaseLoading, 0)
loadingTimer.unref?.()

export function apply(ctx) {
  clearTimeout(loadingTimer)
  try {
    const profile = ctx.get?.('profileContext')?.name
    if (profile === 'web' || profile === 'desktop') return applyGui(ctx, loadCore)
    return loadCore().apply(ctx)
  } finally { releaseLoading() }
}
